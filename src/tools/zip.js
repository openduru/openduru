// 작은 ZIP 읽기·쓰기 (HWPX 용량 줄이기, PDF→이미지 묶음 내려받기용).
// 압축은 브라우저·Node에 있는 CompressionStream('deflate-raw')를 쓴다. ZIP64와 암호 ZIP은 다루지 않는다.
import pako from 'pako';

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(data) {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function pipe(data, stream) {
  const out = new Response(new Blob([data]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}
export const deflateRaw = (data) => pipe(data, new CompressionStream('deflate-raw'));
/** 가장 세게 압축(level 9). CompressionStream은 수준을 고를 수 없어 pako로 한다. */
export const deflateRawBest = async (data) => pako.deflateRaw(data, { level: 9 });
/** 풀었을 때 이보다 커지면 그만둔다(압축 폭탄으로 메모리가 차지 않게). ZIP은 안에 든 것을 모두 더해 센다 */
export const MAX_UNPACKED = 1 << 30;
const tooBig = () => new Error('압축을 풀면 너무 커지는 파일이라 열지 않았습니다.');
/**
 * 압축 풀기. 한글 문서 속 스트림은 압축 끝 뒤에 몇 바이트(대개 8바이트)가 더 붙어 있는데,
 * 크로미움은 이것을 "끝 뒤 쓰레기"로 보고 오류를 낸다(Node는 넘어감). 그래서 나온 데까지 모으고,
 * 끝까지 풀렸는데 뒤에 남은 바이트 때문에 난 오류면 그 결과를 쓴다. 정말 깨진 데이터면 오류.
 */
export async function inflateRaw(data, max = MAX_UNPACKED) {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts = [];
  let n = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      parts.push(value); n += value.length;
      if (n > max) { reader.cancel().catch(() => {}); throw tooBig(); }
    }
  } catch (e) {
    if (!/junk|trailing|after end/i.test(String(e && e.message))) throw e;
    // 크로미움은 끝 뒤 바이트를 만나면 아직 내보내지 않은 풀린 내용(마지막 64KB 묶음 등)을 버리고 오류를 낸다.
    // 그래서 나온 데까지만 쓰면 큰 그림이 128KB에서 잘린다. 끝을 스스로 아는 pako로 다시 푼다.
    const inf = new pako.Inflate({ raw: true }), keep = inf.onData; let size = 0;
    inf.onData = function (chunk) { size += chunk.length; if (size > max) throw tooBig(); keep.call(this, chunk); };
    inf.push(data, true);
    if (inf.err) throw new Error(inf.msg || '압축이 깨졌습니다.');
    return inf.result;
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/** ZIP 바이트 → [{ name, method, data(풀린 내용), raw(압축된 원래 내용), crc, time, date, extra, comment, attr }] (중앙 목록 순서). only: 이 이름만 푼다 */
export async function readZip(bytes, only = null) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('ZIP 끝 표시를 찾지 못했습니다.');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const out = [];
  let left = MAX_UNPACKED;
  for (let k = 0; k < count; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('ZIP 중앙 목록이 깨졌습니다.');
    const flags = dv.getUint16(p + 8, true);
    const method = dv.getUint16(p + 10, true);
    const time = dv.getUint16(p + 12, true), date = dv.getUint16(p + 14, true);
    const crc = dv.getUint32(p + 16, true);
    const csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
    const attr = dv.getUint32(p + 38, true);
    const lho = dv.getUint32(p + 42, true);
    const nameBytes = bytes.subarray(p + 46, p + 46 + nlen);
    const name = flags & 0x800 ? dec.decode(nameBytes) : dec.decode(nameBytes); // HWPX 이름은 ASCII
    p += 46 + nlen + xlen + clen;
    if (only && !(typeof only === 'function' ? only(name) : name === only)) continue;
    const lnlen = dv.getUint16(lho + 26, true), lxlen = dv.getUint16(lho + 28, true);
    const start = lho + 30 + lnlen + lxlen;
    const raw = bytes.subarray(start, start + csize);
    let data;
    if (method === 0) data = raw;
    else if (method === 8) { data = await inflateRaw(raw, left); left -= data.length; }
    else throw new Error(`지원하지 않는 ZIP 압축 방식(${method})`);
    out.push({ name, method, data, raw, crc, time, date, attr });
  }
  return out;
}

/** 풀지 않고 목록만: [{ name, crc, size(풀었을 때) }] */
export function listZip(z) {
  const dv = new DataView(z.buffer, z.byteOffset, z.byteLength), dec = new TextDecoder(), out = []; let end = z.length - 22;
  while (end >= 0 && dv.getUint32(end, true) !== 0x06054b50) end--;
  for (let k = dv.getUint16(end + 10, true), p = dv.getUint32(end + 16, true); k--;) { if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('ZIP 목록이 깨졌습니다'); const n = dv.getUint16(p + 28, true); out.push({ name: dec.decode(z.subarray(p + 46, p + 46 + n)), crc: dv.getUint32(p + 16, true), size: dv.getUint32(p + 24, true) }); p += 46 + n + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true); }
  return out;
}
/** 두 ZIP의 부품이 같은가. 이름과 CRC만 본다. skip: 견주지 않을 이름 */
export function sameParts(a, b, skip = /^$/) {
  const list = (z) => listZip(z).filter((f) => !skip.test(f.name)).map((f) => `${f.name} ${f.crc}`).sort().join('\n');
  try { return list(a) === list(b); } catch { return false; }
}

function dosTime(d = new Date()) {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

/**
 * [{ name, data, method?(0 저장 | 8 압축, 기본 8), time?, date? }] → ZIP 바이트.
 * 이름은 UTF-8로 쓰고 그 표시(비트 11)를 단다.
 */
export async function writeZip(files) {
  const enc = new TextEncoder();
  const now = dosTime();
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const f of files) {
    const nameBytes = enc.encode(f.name);
    const utf8 = /[^\x20-\x7e]/.test(f.name) ? 0x800 : 0;
    const method = f.method ?? 8;
    const crc = crc32(f.data);
    let body = f.data;
    let m = method;
    if (method === 8) {
      body = await deflateRaw(f.data);
      if (body.length >= f.data.length) { body = f.data; m = 0; }
    }
    const time = f.time ?? now.time, date = f.date ?? now.date;
    const lh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(6, utf8, true); lv.setUint16(8, m, true);
    lv.setUint16(10, time, true); lv.setUint16(12, date, true); lv.setUint32(14, crc, true);
    lv.setUint32(18, body.length, true); lv.setUint32(22, f.data.length, true); lv.setUint16(26, nameBytes.length, true);
    lh.set(nameBytes, 30);
    const ch = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(8, utf8, true);
    cv.setUint16(10, m, true); cv.setUint16(12, time, true); cv.setUint16(14, date, true); cv.setUint32(16, crc, true);
    cv.setUint32(20, body.length, true); cv.setUint32(24, f.data.length, true); cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(38, f.attr ?? 0, true); cv.setUint32(42, offset, true);
    ch.set(nameBytes, 46);
    locals.push(lh, body);
    centrals.push(ch);
    offset += lh.length + body.length;
  }
  const cdSize = centrals.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true); ev.setUint32(16, offset, true);
  const all = [...locals, ...centrals, end];
  const out = new Uint8Array(all.reduce((n, a) => n + a.length, 0));
  let o = 0;
  for (const a of all) { out.set(a, o); o += a.length; }
  return out;
}
