// 용량 줄이기 — PDF·HWP·HWPX 안의 그림을 단계별로 다시 압축한다. 원본은 건드리지 않고 새 바이트를 돌려준다.
// 그림을 풀고 다시 만드는 일(codec)은 밖에서 넘겨받는다(브라우저: shrink-codec.js). 그래서 상자(PDF 객체,
// HWP 복합 파일, HWPX ZIP)를 다루는 이 파일은 Node에서도 시험할 수 있다.
//
// codec = {
//   decode(bytes, mime) → Promise<{ w, h, alpha, handle }>        (JPEG·PNG·BMP·GIF 파일)
//   decodeRaw({ w, h, channels, pixels }) → Promise<{ w, h, alpha, handle }>   (PDF의 풀린 화소)
//   encode(handle, w, h, mime, quality) → Promise<Uint8Array>     (mime: image/jpeg | image/png)
//   renderPdfPages?(bytes, dpi, quality) → Promise<[{ jpeg, wPx, hPx, wPt, hPt }]>   (쪽 전체를 그림으로)
// }
import { PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFArray, PDFDict, PDFRef } from 'pdf-lib';
import { readCfb, writeCfb, isCfb } from './cfb.js';
import { readZip, writeZip, inflateRaw, deflateRaw, deflateRawBest } from './zip.js';

export const LEVELS = [
  { id: 'lossless', label: '화질 그대로', maxEdge: Infinity, quality: null },
  // ppi: 한글 문서에서 그림이 쪽에 놓인 크기 기준으로 이만큼(1인치에 화소 수)보다 크면 그만큼만 남긴다
  { id: 'q1', label: '아주 조금', maxEdge: 2400, quality: 0.85, ppi: 300 },
  { id: 'q2', label: '조금', maxEdge: 1800, quality: 0.8, ppi: 250 },
  { id: 'q3', label: '보통', maxEdge: 1400, quality: 0.72, ppi: 200 },
  { id: 'q4', label: '많이', maxEdge: 1000, quality: 0.62, ppi: 150 },
  { id: 'q5', label: '아주 많이', maxEdge: 800, quality: 0.5, ppi: 120 },
];
export const RASTER_LEVELS = [
  { id: 'r150', label: '쪽 전체를 그림으로(150 dpi)', raster: true, dpi: 150, quality: 0.72 },
  { id: 'r100', label: '쪽 전체를 그림으로(100 dpi)', raster: true, dpi: 100, quality: 0.6 },
];

export function levelsFor(kind) {
  return kind === 'pdf' ? [...LEVELS, ...RASTER_LEVELS] : LEVELS;
}

export function describeLevel(level, kind) {
  if (level.raster) return `글자를 찾거나 복사할 수 없게 됩니다.`;
  if (!level.quality) return '화질 그대로';
  const fit = (kind === 'hwp' || kind === 'hwpx') && level.ppi ? ` 또는 쪽에 놓인 크기의 ${level.ppi}ppi` : '';
  return `긴 변 최대 ${level.maxEdge}px${fit}, 화질 ${Math.round(level.quality * 100)}%`;
}

const IMG_MAGIC = [
  [[0xff, 0xd8, 0xff], 'image/jpeg'],
  [[0x89, 0x50, 0x4e, 0x47], 'image/png'],
  [[0x42, 0x4d], 'image/bmp'],
  [[0x47, 0x49, 0x46, 0x38], 'image/gif'],
];
export function sniffImage(b) {
  for (const [m, mime] of IMG_MAGIC) if (m.every((x, i) => b[i] === x)) return mime;
  return null;
}
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/bmp': 'bmp', 'image/gif': 'gif' };

/** 그림 하나를 단계에 맞춰 다시 만든다. 더 작아지지 않으면 null. canChange: 형식(PNG·BMP→JPEG)을 바꿔도 되는지.
 *  돌려준 handle(풀린 그림)은 받은 쪽이 미리 보기에 쓰거나 놓아 준다(codec.release). */
async function recodeImage(codec, bytes, mime, level, canChange, fit = null) {
  if (!level.quality) return null;
  let img;
  try { img = await codec.decode(bytes, mime); } catch { return null; }
  const done = (v) => { if (!v) codec.release?.(img.handle); return v; };
  let scale = Math.min(1, level.maxEdge / Math.max(img.w, img.h));
  const fs = fitScale(fit, img.w, img.h, level.ppi);
  if (fs < scale) scale = fs;
  const w = Math.max(1, Math.round(img.w * scale)), h = Math.max(1, Math.round(img.h * scale));
  let outMime;
  if (mime === 'image/jpeg') outMime = 'image/jpeg';
  else if (!img.alpha && canChange && mime !== 'image/gif') outMime = 'image/jpeg';
  else if (mime === 'image/png' && scale < 1) outMime = 'image/png';
  else return done(null);
  let out = null;
  try { out = await codec.encode(img.handle, w, h, outMime, level.quality); } catch { out = null; }
  if (!out || out.length >= bytes.length * 0.95) return done(null);
  return { bytes: out, mime: outMime, handle: img.handle, before: { w: img.w, h: img.h, size: bytes.length, mime }, after: { w, h, size: out.length, mime: outMime } };
}

// ---------------------------------------------------------------- 쪽에 놓인 크기·같은 그림
const HWPUNIT = 7200; // 1인치

/**
 * 쪽에 놓인 크기에 맞춘 배율(1 이하). fit = { w, h(HWPUNIT, 그림 전체가 쪽에 놓였을 때의 가장 큰 크기), cropped }
 * 잘라 쓴 그림(얼마나 잘렸는지 모르는 것)이나 놓인 크기를 모르면 1.
 * 가로·세로 가운데 더 많이 남겨야 하는 쪽을 따른다(쪽에 놓인 크기보다 작아지지 않게).
 */
export function fitScale(fit, w, h, ppi) {
  if (!fit || !ppi || fit.cropped || !(fit.w > 0) || !(fit.h > 0)) return 1;
  // 잘린 곳이 없다고 적혀 있어도 그림과 가로세로 비가 크게 다르면 믿지 않는다
  if (fit.aspect && Math.abs(fit.aspect / (w / h) - 1) > 0.02) return 1;
  const needW = (fit.w / HWPUNIT) * ppi, needH = (fit.h / HWPUNIT) * ppi;
  return Math.min(1, Math.max(needW / w, needH / h));
}

/** 그림 내용이 같은지 보기 위한 지문(SHA-256 앞 16바이트) */
async function fingerprint(bytes) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  let s = '';
  for (let i = 0; i < 16; i++) s += d[i].toString(16).padStart(2, '0');
  return `${bytes.length}:${s}`;
}

/** 같은 그림끼리 묶는다: items = [{ key, raw }] → [[첫째, ...같은 것들]] (둘 이상인 묶음만) */
async function sameGroups(items) {
  const groups = new Map();
  for (const it of items) {
    const f = await fingerprint(it.raw);
    if (!groups.has(f)) groups.set(f, []);
    groups.get(f).push(it);
  }
  return [...groups.values()].filter((g) => g.length > 1);
}

/** 쪽에 놓인 크기를 모은다: Map(key → { w, h, cropped, aspect }), 여러 번 쓰였으면 가장 큰 것, 하나라도 잘렸으면 cropped */
function addPlacement(map, key, w, h, cropped, aspect) {
  const p = map.get(key) || { w: 0, h: 0, cropped: false, aspect: 0 };
  p.w = Math.max(p.w, w); p.h = Math.max(p.h, h);
  if (cropped) p.cropped = true;
  if (aspect && !p.aspect) p.aspect = aspect;
  else if (aspect && Math.abs(p.aspect / aspect - 1) > 0.02) p.cropped = true; // 서로 다르게 잘려 쓰임
  map.set(key, p);
}

/** 바뀐 그림 목록에 더하고, 미리 보기용으로 가장 큰 그림 하나의 풀린 모습만 남긴다 */
function makeCollector(codec) {
  const changed = [];
  let best = null;
  return {
    changed,
    add(key, r) {
      const item = { key, before: r.before, after: r.after };
      changed.push(item);
      const px = r.before.w * r.before.h;
      if (!best || px > best.px) {
        if (best) codec.release?.(best.handle);
        best = { px, handle: r.handle, toBytes: r.bytes, mime: r.mime, key };
      } else codec.release?.(r.handle);
    },
    result(bytes, extra = {}) { return { bytes, changed, preview: best ? { from: best.handle, toBytes: best.toBytes, mime: best.mime, key: best.key } : null, ...extra }; },
  };
}

// ---------------------------------------------------------------- PDF
const zlibInflate = async (data) => new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
const zlibDeflate = async (data) => new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());

function filters(dict) {
  const f = dict.get(PDFName.of('Filter'));
  if (!f) return [];
  if (f instanceof PDFName) return [f.asString()];
  if (f instanceof PDFArray) return f.asArray().map((x) => (x instanceof PDFName ? x.asString() : String(x)));
  return ['?'];
}
function colorInfo(doc, dict) {
  let cs = dict.get(PDFName.of('ColorSpace'));
  if (cs instanceof PDFRef) cs = doc.context.lookup(cs);
  if (cs instanceof PDFName) {
    const n = cs.asString();
    if (n === '/DeviceRGB') return 3;
    if (n === '/DeviceGray') return 1;
    return 0;
  }
  if (cs instanceof PDFArray && cs.get(0) === PDFName.of('ICCBased')) {
    const s = doc.context.lookup(cs.get(1));
    const n = s?.dict?.get(PDFName.of('N'));
    return n instanceof PDFNumber && (n.asNumber() === 3 || n.asNumber() === 1) ? n.asNumber() : 0;
  }
  return 0;
}
function unpredictPng(data, w, h, colors) {
  const bpp = colors, row = w * colors;
  const out = new Uint8Array(row * h);
  let p = 0;
  for (let y = 0; y < h; y++) {
    const type = data[p++];
    const o = y * row;
    for (let x = 0; x < row; x++) {
      const raw = data[p++] ?? 0;
      const a = x >= bpp ? out[o + x - bpp] : 0;
      const b = y > 0 ? out[o - row + x] : 0;
      const c = x >= bpp && y > 0 ? out[o - row + x - bpp] : 0;
      let v;
      if (type === 0) v = raw;
      else if (type === 1) v = raw + a;
      else if (type === 2) v = raw + b;
      else if (type === 3) v = raw + ((a + b) >> 1);
      else { const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); v = raw + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); }
      out[o + x] = v & 0xff;
    }
  }
  return out;
}

/** PDF 안의 그림 XObject 목록 (다시 압축할 수 있는 것만) */
async function pdfImages(doc) {
  const masks = new Set();
  const all = [];
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    const d = obj.dict;
    if (d.get(PDFName.of('Subtype')) !== PDFName.of('Image')) continue;
    const sm = d.get(PDFName.of('SMask')); if (sm instanceof PDFRef) masks.add(sm.toString());
    const mk = d.get(PDFName.of('Mask')); if (mk instanceof PDFRef) masks.add(mk.toString());
    all.push([ref, obj]);
  }
  const out = [];
  for (const [ref, obj] of all) {
    if (masks.has(ref.toString())) continue;
    const d = obj.dict;
    if (d.get(PDFName.of('ImageMask')) || d.get(PDFName.of('Decode'))) continue;
    const ch = colorInfo(doc, d);
    if (!ch) continue;
    const f = filters(d);
    const w = d.get(PDFName.of('Width'))?.asNumber?.(), h = d.get(PDFName.of('Height'))?.asNumber?.();
    const bpc = d.get(PDFName.of('BitsPerComponent'))?.asNumber?.();
    if (!w || !h) continue;
    if (f.length === 1 && f[0] === '/DCTDecode') out.push({ ref, obj, kind: 'jpeg', w, h, channels: ch });
    else if (f.length === 1 && f[0] === '/FlateDecode' && bpc === 8) out.push({ ref, obj, kind: 'flate', w, h, channels: ch });
  }
  return out;
}

async function shrinkPdf(bytes, level, codec, onProgress) {
  if (level.raster) {
    if (!codec.renderPdfPages) throw new Error('쪽을 그림으로 그릴 수 없습니다.');
    const pages = await codec.renderPdfPages(bytes, level.dpi, level.quality, onProgress);
    const out = await PDFDocument.create();
    for (const p of pages) {
      const img = await out.embedJpg(p.jpeg);
      const page = out.addPage([p.wPt, p.hPt]);
      page.drawImage(img, { x: 0, y: 0, width: p.wPt, height: p.hPt });
    }
    return { bytes: await out.save({ objectsPerTick: 1500 }), changed: [], preview: null, rasterPages: pages.length };
  }
  const doc = await PDFDocument.load(bytes, { parseSpeed: 1500, updateMetadata: false });
  if (doc.context.trailerInfo.Encrypt) throw new Error('암호가 걸린 PDF는 줄일 수 없습니다.');
  const col = makeCollector(codec);
  const imgs = level.quality ? await pdfImages(doc) : [];
  let k = 0;
  for (const im of imgs) {
    onProgress?.(++k / imgs.length);
    const d = im.obj.dict;
    let r = null;
    try {
      if (im.kind === 'jpeg') {
        r = await recodeImage(codec, im.obj.contents, 'image/jpeg', level, true);
      } else {
        let px = await zlibInflate(im.obj.contents);
        const parms = d.get(PDFName.of('DecodeParms'));
        const pred = parms instanceof PDFDict ? parms.get(PDFName.of('Predictor'))?.asNumber?.() : 1;
        if (pred && pred >= 10) px = unpredictPng(px, im.w, im.h, im.channels);
        else if (pred && pred > 1) continue;
        if (px.length < im.w * im.h * im.channels) continue;
        let dec = null;
        try { dec = await codec.decodeRaw({ w: im.w, h: im.h, channels: im.channels, pixels: px }); } catch { dec = null; }
        if (dec) {
          const scale = Math.min(1, level.maxEdge / Math.max(im.w, im.h));
          const w = Math.max(1, Math.round(im.w * scale)), h = Math.max(1, Math.round(im.h * scale));
          const jpg = await codec.encode(dec.handle, w, h, 'image/jpeg', level.quality);
          if (jpg && jpg.length < im.obj.contents.length * 0.95) r = { bytes: jpg, mime: 'image/jpeg', handle: dec.handle, before: { w: im.w, h: im.h, size: im.obj.contents.length, mime: 'image/png' }, after: { w, h, size: jpg.length, mime: 'image/jpeg' } };
          else codec.release?.(dec.handle);
        }
      }
    } catch { r = null; }
    if (!r) continue;
    const nd = d.clone(doc.context);
    nd.set(PDFName.of('Filter'), PDFName.of('DCTDecode'));
    nd.delete(PDFName.of('DecodeParms'));
    nd.set(PDFName.of('Width'), PDFNumber.of(r.after.w));
    nd.set(PDFName.of('Height'), PDFNumber.of(r.after.h));
    nd.set(PDFName.of('BitsPerComponent'), PDFNumber.of(8));
    nd.set(PDFName.of('ColorSpace'), PDFName.of('DeviceRGB')); // 캔버스가 만드는 JPEG는 RGB
    nd.set(PDFName.of('Length'), PDFNumber.of(r.bytes.length));
    doc.context.assign(im.ref, PDFRawStream.of(nd, r.bytes));
    col.add(im.ref.toString(), r);
  }
  // 압축하지 않은 스트림은 Flate로 (화질과 무관)
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream) || obj.dict.get(PDFName.of('Filter')) || obj.contents.length < 256) continue;
    if (obj.dict.get(PDFName.of('Type')) === PDFName.of('Metadata')) continue;
    const z = await zlibDeflate(obj.contents);
    if (z.length >= obj.contents.length) continue;
    const nd = obj.dict.clone(doc.context);
    nd.set(PDFName.of('Filter'), PDFName.of('FlateDecode'));
    nd.set(PDFName.of('Length'), PDFNumber.of(z.length));
    doc.context.assign(ref, PDFRawStream.of(nd, z));
  }
  return col.result(await doc.save({ objectsPerTick: 1500, useObjectStreams: true, addDefaultPage: false, updateFieldAppearances: false }));
}

// ---------------------------------------------------------------- HWP (복합 파일)
const HWPTAG_BIN_DATA = 18;
const HWPTAG_CTRL_HEADER = 71;
const HWPTAG_SHAPE_COMPONENT = 76;
const HWPTAG_SHAPE_COMPONENT_PICTURE = 85;
const PIC_BIN_OFF = 71; // 그림 개체 레코드에서 BinData 번호(1부터) 자리

/** FileHeader 성질: { compressed, encrypted, distributed } */
export function hwpHeaderFlags(cfb) {
  const fh = cfb.entries.find((e) => e.path === 'FileHeader');
  if (!fh) return null;
  const dv = new DataView(fh.data.buffer, fh.data.byteOffset, fh.data.byteLength);
  const p = dv.getUint32(36, true);
  return { compressed: !!(p & 1), encrypted: !!(p & 2), distributed: !!(p & 4) };
}

/** HWP 레코드 목록: [{ tag, level, off(내용 시작), size }] */
function hwpRecords(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const out = [];
  let p = 0;
  while (p + 4 <= buf.length) {
    const hdr = dv.getUint32(p, true);
    p += 4;
    let size = hdr >>> 20;
    if (size === 0xfff) { if (p + 4 > buf.length) break; size = dv.getUint32(p, true); p += 4; }
    out.push({ tag: hdr & 0x3ff, level: (hdr >>> 10) & 0x3ff, off: p, size });
    p += size;
  }
  return out;
}

/** DocInfo의 BIN_DATA 레코드들(순서대로, index는 1부터): 문서에 넣은 그림이면 { id, extOff, extLen, ext } */
function binDataRecords(docinfo) {
  const dv = new DataView(docinfo.buffer, docinfo.byteOffset, docinfo.byteLength);
  const list = [];
  for (const r of hwpRecords(docinfo)) {
    if (r.tag !== HWPTAG_BIN_DATA) continue;
    const rec = { index: list.length + 1, embedded: false, off: r.off, attr: r.size >= 2 ? dv.getUint16(r.off, true) : 0 };
    if (r.size >= 6 && (dv.getUint16(r.off, true) & 0xf) === 1) { // 문서에 넣은 그림(Embedding)
      const len = dv.getUint16(r.off + 4, true);
      if (r.size >= 6 + len * 2) {
        let ext = '';
        for (let i = 0; i < len; i++) ext += String.fromCharCode(dv.getUint16(r.off + 6 + i * 2, true));
        Object.assign(rec, { embedded: true, id: dv.getUint16(r.off + 2, true), extOff: r.off + 6, extLen: len, ext });
      }
    }
    list.push(rec);
  }
  return list;
}
function setBinRecord(docinfo, rec, id, ext) {
  const dv = new DataView(docinfo.buffer, docinfo.byteOffset, docinfo.byteLength);
  dv.setUint16(rec.off + 2, id, true);
  for (let i = 0; i < rec.extLen; i++) dv.setUint16(rec.extOff + i * 2, ext.charCodeAt(i), true);
  rec.id = id; rec.ext = ext;
}

/**
 * 본문 스트림 하나에서 그림이 쪽에 놓인 크기를 모으고(BinData 번호 기준), remap에 있는 번호는 바꿔 적는다.
 * 놓인 크기: 그림 개체(gso)의 크기와 개체 요소의 지금 크기 가운데 큰 것(묶음 안 그림은 묶음 크기까지). 덜 줄이는 쪽으로 잰다.
 * 잘라 쓴 그림: 왼쪽·위를 잘랐으면 cropped, 아니면 자르기 영역의 가로세로 비(aspect)를 그림과 견주어 본다.
 */
function scanHwpSection(raw, remap, placements) {
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const recs = hwpRecords(raw);
  let changed = false;
  for (let i = 0; i < recs.length; i++) {
    const r = recs[i];
    if (r.tag !== HWPTAG_SHAPE_COMPONENT_PICTURE || r.size < PIC_BIN_OFF + 2) continue;
    let idx = dv.getUint16(r.off + PIC_BIN_OFF, true);
    if (remap.has(idx)) { idx = remap.get(idx); dv.setUint16(r.off + PIC_BIN_OFF, idx, true); changed = true; }
    let gso = null, comp = null;
    for (let j = i - 1; j >= 0; j--) {
      const q = recs[j];
      if (!comp && q.tag === HWPTAG_SHAPE_COMPONENT && q.level === r.level - 1 && q.size >= 36) comp = q;
      if (q.tag === HWPTAG_CTRL_HEADER && q.level < r.level && q.size >= 24 && dv.getUint32(q.off, true) === 0x67736f20) { gso = q; break; } // 'gso '
    }
    let w = 0, h = 0;
    if (gso) { w = dv.getInt32(gso.off + 16, true); h = dv.getInt32(gso.off + 20, true); }
    if (comp) {
      const t = dv.getUint32(comp.off, true) === dv.getUint32(comp.off + 4, true) ? 8 : 4; // 맨 위 개체는 컨트롤 ID가 두 번
      if (comp.size >= t + 28) { w = Math.max(w, dv.getInt32(comp.off + t + 20, true)); h = Math.max(h, dv.getInt32(comp.off + t + 24, true)); }
    }
    const [cl, ct, cr, cb] = [44, 48, 52, 56].map((o) => dv.getInt32(r.off + o, true));
    const cropped = cl !== 0 || ct !== 0 || !(cr > 0) || !(cb > 0);
    if (w > 0 && h > 0) addPlacement(placements, idx, w, h, cropped, cropped ? 0 : cr / cb);
  }
  return changed;
}

async function shrinkHwp(bytes, level, codec, onProgress) {
  const cfb = readCfb(bytes);
  const flags = hwpHeaderFlags(cfb);
  if (!flags) throw new Error('HWP 파일 머리(FileHeader)가 없습니다.');
  if (flags.encrypted) throw new Error('암호가 걸린 문서는 줄일 수 없습니다.');
  if (flags.distributed) throw new Error('배포용 문서는 줄일 수 없습니다.');
  const col = makeCollector(codec);
  const unpack = async (e) => (flags.compressed ? inflateRaw(e.data) : e.data.slice());
  const pack = async (raw) => (flags.compressed ? deflateRawBest(raw) : raw);
  const di = cfb.entries.find((e) => e.path === 'DocInfo');
  if (!di) throw new Error('HWP 문서 정보(DocInfo)가 없습니다.');
  const docinfo = await unpack(di);
  const binRecs = binDataRecords(docinfo);
  let docinfoDirty = false;
  const bins = cfb.entries.filter((e) => e.type === 2 && e.data?.length && /^BinData\/BIN([0-9A-F]{4})\.(\w+)$/i.test(e.path))
    .map((e) => ({ e, id: parseInt(/BIN([0-9A-F]{4})\./i.exec(e.path)[1], 16) }));
  const binRaw = async (e) => { if (sniffImage(e.data)) return e.data; try { return await inflateRaw(e.data); } catch { return e.data; } };

  // 1) 같은 그림 하나로: 나중 것의 BIN_DATA 레코드가 앞 것의 저장 번호를 가리키게 하고, 본문 그림도 앞 것을 가리키게 한 뒤 나중 스트림은 비운다.
  //    (레코드 순서·개수와 디렉터리 나무는 그대로 두어 다른 참조가 흐트러지지 않게 한다)
  const remap = new Map(); // 레코드 번호(나중 것) → 레코드 번호(앞 것)
  const dedup = { count: 0, bytes: 0 };
  const byId = new Map(binRecs.filter((r) => r.embedded).map((r) => [r.id, r]));
  const items = [];
  for (const b of bins) items.push({ ...b, raw: await binRaw(b.e) });
  for (const g of await sameGroups(items)) {
    g.sort((x, y) => x.id - y.id);
    const keep = g[0], keepRec = byId.get(keep.id);
    if (!keepRec) continue;
    for (const d of g.slice(1)) {
      const rec = byId.get(d.id);
      if (!rec || rec.extLen !== keepRec.extLen || rec.attr !== keepRec.attr) continue; // 압축·종류 성질이 같을 때만
      setBinRecord(docinfo, rec, keepRec.id, keepRec.ext);
      docinfoDirty = true;
      remap.set(rec.index, keepRec.index);
      dedup.count++; dedup.bytes += d.e.data.length;
      d.e.data = new Uint8Array(0);
    }
  }

  // 2) 본문: 그림 참조를 맞추고, 그림이 쪽에 놓인 크기를 모은다
  const placements = new Map(); // 레코드 번호 → 놓인 크기
  for (const e of cfb.entries) {
    if (e.type !== 2 || !/^BodyText\/Section\d+$/.test(e.path)) continue;
    let raw;
    try { raw = await unpack(e); } catch { continue; }
    if (scanHwpSection(raw, remap, placements)) e.data = await pack(raw);
  }
  if (docinfoDirty) di.data = await pack(docinfo);

  // 3) 글·표 스트림(그리고 '화질 그대로'에서는 그림 묶음도)을 가장 세게 다시 압축한다. 화질과 무관하다.
  const repack = async (filter) => {
    for (const e of cfb.entries) {
      if (e.type !== 2 || !e.data?.length || !filter(e.path)) continue;
      let raw;
      try { raw = await inflateRaw(e.data); } catch { continue; }
      const z = await deflateRawBest(raw);
      if (z.length < e.data.length) e.data = z;
    }
  };
  const textStream = (p) => (flags.compressed && (p === 'DocInfo' || /^BodyText\/Section\d+$/.test(p)));
  if (!level.quality) {
    await repack((p) => textStream(p) || /^BinData\//.test(p));
    return col.result(writeCfb(cfb), { dedup });
  }
  await repack(textStream);

  // 4) 그림 다시 만들기: 단계의 긴 변 한도와 쪽에 놓인 크기(ppi) 가운데 작은 쪽
  const fitById = new Map();
  for (const [idx, fit] of placements) {
    const rec = binRecs[idx - 1];
    if (rec?.embedded) addPlacement(fitById, rec.id, fit.w, fit.h, fit.cropped, fit.aspect);
  }
  const live = bins.filter((b) => b.e.data.length);
  let k = 0;
  for (const { e, id } of live) {
    onProgress?.(++k / live.length);
    const m = /^BinData\/BIN([0-9A-F]{4})\.(\w+)$/i.exec(e.path);
    let raw = e.data, packed = false;
    if (!sniffImage(raw)) {
      try { raw = await inflateRaw(e.data); packed = true; } catch { continue; }
    }
    const mime = sniffImage(raw);
    if (!mime) continue;
    const recs = binRecs.filter((r) => r.embedded && r.id === id);
    const canChange = recs.length > 0 && recs.every((r) => r.extLen === 3) && /^[A-Za-z]{3}$/.test(m[2]);
    const r = await recodeImage(codec, raw, mime, level, canChange, fitById.get(id));
    if (!r) continue;
    let data = r.bytes;
    if (packed) data = await deflateRaw(data);
    if (data.length >= e.data.length) { codec.release?.(r.handle); continue; }
    e.data = data;
    if (r.mime !== mime) {
      const ext = EXT[r.mime];
      // 스트림 이름과 DocInfo의 확장자를 함께 바꾼다(길이가 같아 디렉터리 나무 순서는 그대로)
      const name = `BIN${m[1]}.${ext}`;
      const raw128 = e.raw.slice();
      for (let i = 0; i < name.length; i++) { raw128[i * 2] = name.charCodeAt(i); raw128[i * 2 + 1] = 0; }
      e.raw = raw128; e.name = name;
      for (const rec of recs) setBinRecord(docinfo, rec, rec.id, ext);
      docinfoDirty = true;
    }
    col.add(e.path, r);
  }
  if (docinfoDirty) di.data = await pack(docinfo);
  return col.result(writeCfb(cfb), { dedup });
}

// ---------------------------------------------------------------- HWPX (ZIP)
const attrOf = (tag, name) => { const m = new RegExp(`\\b${name}="([^"]*)"`).exec(tag); return m ? m[1] : null; };
const numAttr = (tag, name) => Number(attrOf(tag, name)) || 0;
const firstTag = (xml, name) => new RegExp(`<${name}\\b[^>]*>`).exec(xml)?.[0] || '';

/** 본문 XML의 그림(hp:pic)이 쪽에 놓인 크기를 모은다: binaryItemIDRef → 놓인 크기(그림 전체 기준) */
function scanHwpxPictures(xml, placements) {
  for (const m of xml.matchAll(/<hp:pic\b[\s\S]*?<\/hp:pic>/g)) {
    const pic = m[0];
    const ref = attrOf(firstTag(pic, 'hc:img'), 'binaryItemIDRef');
    if (!ref) continue;
    const sz = firstTag(pic, 'hp:sz'), cur = firstTag(pic, 'hp:curSz'), org = firstTag(pic, 'hp:orgSz');
    const nested = numAttr(firstTag(pic, 'hp:pic'), 'groupLevel') > 0;
    let w = Math.max(numAttr(sz, 'width'), numAttr(cur, 'width'), nested ? numAttr(org, 'width') : 0);
    let h = Math.max(numAttr(sz, 'height'), numAttr(cur, 'height'), nested ? numAttr(org, 'height') : 0);
    if (!(w > 0 && h > 0)) continue;
    const clip = firstTag(pic, 'hp:imgClip'), dim = firstTag(pic, 'hp:imgDim');
    const dw = numAttr(dim, 'dimwidth'), dh = numAttr(dim, 'dimheight');
    const cl = numAttr(clip, 'left'), cr = numAttr(clip, 'right'), ct = numAttr(clip, 'top'), cb = numAttr(clip, 'bottom');
    if (dw > 0 && dh > 0 && cr > cl && cb > ct) {
      // 잘라 쓴 만큼 되돌려 그림 전체가 놓였을 때의 크기로
      w *= dw / (cr - cl); h *= dh / (cb - ct);
      addPlacement(placements, ref, w, h, false, dw / dh);
    } else {
      const cropped = cl !== 0 || ct !== 0 || !(cr > 0) || !(cb > 0);
      addPlacement(placements, ref, w, h, cropped, cropped ? 0 : cr / cb);
    }
  }
}

async function shrinkHwpx(bytes, level, codec, onProgress) {
  let files = await readZip(bytes);
  const col = makeCollector(codec);
  const dec = new TextDecoder(), enc = new TextEncoder();
  const hpf = files.find((f) => /(^|\/)content\.hpf$/i.test(f.name));
  const items = hpf ? [...dec.decode(hpf.data).matchAll(/<opf:item\b[^>]*>/g)].map((m) => ({ tag: m[0], id: attrOf(m[0], 'id'), href: attrOf(m[0], 'href') })) : [];
  const idOfHref = new Map(items.filter((i) => i.id && i.href).map((i) => [i.href, i.id]));
  const hrefOfId = new Map(items.filter((i) => i.id && i.href).map((i) => [i.id, i.href]));
  const xmlFiles = () => files.filter((f) => /^Contents\/.*\.xml$/i.test(f.name));

  // 1) 같은 그림 하나로: 나중 것을 가리키던 binaryItemIDRef를 앞 것으로 바꾸고, 나중 그림 파일과 목록 항목을 뺀다
  const dedup = { count: 0, bytes: 0 };
  const remap = new Map(); // 항목 id(나중) → 항목 id(앞)
  const drop = new Set();
  const bins = files.filter((f) => /^BinData\//i.test(f.name) && idOfHref.has(f.name) && sniffImage(f.data));
  const nat = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true });
  for (const g of await sameGroups(bins.map((f) => ({ f, raw: f.data })))) {
    g.sort((x, y) => nat(x.f, y.f));
    const keepId = idOfHref.get(g[0].f.name);
    for (const d of g.slice(1)) {
      remap.set(idOfHref.get(d.f.name), keepId);
      drop.add(d.f.name);
      dedup.count++; dedup.bytes += d.f.data.length;
    }
  }
  if (remap.size) {
    for (const f of xmlFiles()) {
      const s = dec.decode(f.data);
      const t = s.replace(/binaryItemIDRef="([^"]*)"/g, (all, id) => (remap.has(id) ? `binaryItemIDRef="${remap.get(id)}"` : all));
      if (t !== s) f.data = enc.encode(t);
    }
    const dropRe = [...drop].map((h) => h.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    for (const f of files) {
      if (!/(content\.hpf|META-INF\/manifest\.xml)$/i.test(f.name)) continue;
      let s = dec.decode(f.data);
      for (const h of dropRe) s = s.replace(new RegExp(`\\s*<[^<>]*"${h}"[^<>]*/>`, 'g'), '');
      f.data = enc.encode(s);
    }
    files = files.filter((f) => !drop.has(f.name));
  }

  // 2) 그림이 쪽에 놓인 크기(파일 이름 기준)
  const placements = new Map();
  if (level.quality) {
    const byRef = new Map();
    for (const f of xmlFiles()) scanHwpxPictures(dec.decode(f.data), byRef);
    for (const [ref, p] of byRef) { const href = hrefOfId.get(ref); if (href) addPlacement(placements, href, p.w, p.h, p.cropped, p.aspect); }
  }

  // 3) 그림 다시 만들기
  const renames = [];
  if (level.quality) {
    const list = files.filter((f) => /^BinData\//i.test(f.name));
    let k = 0;
    for (const f of list) {
      onProgress?.(++k / list.length);
      const mime = sniffImage(f.data);
      if (!mime) continue;
      const r = await recodeImage(codec, f.data, mime, level, true, placements.get(f.name));
      if (!r) continue;
      f.data = r.bytes;
      if (r.mime !== mime) {
        const to = f.name.replace(/\.[^./]+$/, '') + '.' + EXT[r.mime];
        renames.push({ from: f.name, to, mime: r.mime });
        f.name = to;
      }
      col.add(f.name, r);
    }
  }
  if (renames.length) {
    for (const f of files) {
      if (!/(content\.hpf|META-INF\/manifest\.xml)$/i.test(f.name)) continue;
      let s = dec.decode(f.data);
      for (const r of renames) {
        const esc = r.from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        s = s.replace(new RegExp(`(<[^>]*?)href="${esc}"([^>]*?)media-type="[^"]*"`, 'g'), `$1href="${r.to}"$2media-type="${r.mime}"`);
        s = s.replace(new RegExp(`(<[^>]*?)media-type="[^"]*"([^>]*?)href="${esc}"`, 'g'), `$1media-type="${r.mime}"$2href="${r.to}"`);
        s = s.split(`"${r.from}"`).join(`"${r.to}"`);
      }
      f.data = enc.encode(s);
    }
  }
  const out = await writeZip(files.map((f) => ({ name: f.name, data: f.data, method: f.name === 'mimetype' ? 0 : 8, time: f.time, date: f.date })));
  return col.result(out, { dedup });
}

/** kind: 'pdf' | 'hwp' | 'hwpx' */
export async function shrinkDocument(bytes, kind, level, codec, onProgress) {
  if (kind === 'pdf') return shrinkPdf(bytes, level, codec, onProgress);
  if (kind === 'hwp') {
    if (!isCfb(bytes)) throw new Error('HWP 5.x 문서만 줄일 수 있습니다.');
    return shrinkHwp(bytes, level, codec, onProgress);
  }
  if (kind === 'hwpx') return shrinkHwpx(bytes, level, codec, onProgress);
  throw new Error('PDF·HWP·HWPX만 줄일 수 있습니다.');
}
