// HWP·HWPX 문서 어댑터 — rhwp(MIT) WebAssembly 엔진을 쓴다.
import { marks } from './ui/marks.js';
import init, { HwpDocument } from '@rhwp/core';
import { notADocument } from './file-sniff.js';
import { unlock, lock, passwordError } from './doc-password.js';
import { putLock } from './write-lock.js';
import wasmUrl from '@rhwp/core/rhwp_bg.wasm?url';
import { fontInstalled } from './fonts.js';
import { registerWidths } from './font-widths.js';
import { scopeSvgIds } from './svg-scope.js';
import { equationFallback } from './equation-fonts.js';
import { legacySymbols } from './legacy-symbols.js';
import { fillOutlines } from './text-art-draw.js';
import { PictureUrls } from './picture-urls.js';
import { patch } from './svg-patch.js';
import { guard, guarded, ready as spareEngine, onEngineStart } from './engine-guard.js';

let ready = null;
let docCounter = 0;
/** 화면이 그려지고 단추가 눌릴 틈을 준다. 창이 뒤에 있어도 늦어지지 않는다(setTimeout은 1초에 한 번으로 준다) */
const breathe = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });
const STEP = 120, PEEK = 250; // 한 걸음에 쓸 시간과, 첫 쪽을 먼저 보일 만큼 오래 걸린다고 볼 시간(밀리초)
const LEAST = 256; // 한 걸음의 가장 적은 문단 수. 걸음마다 따로 드는 시간이 있어, 이보다 잘게 나누면 느린 기기에서 몇 배 오래 걸린다(docs/OPEN-SPEED.md)
onEngineStart(() => HwpAdapter.onEngine?.());


// rhwp는 줄바꿈·정렬을 계산할 때 글자 폭을 JavaScript에 묻는다.
// 이 창의 글꼴(설치된 글꼴 + 사용자가 불러온 글꼴)로 재므로, 정품과 같은 글꼴이 있으면 같은 폭이 나온다.
let measureCtx = null;
let lastFont = '';
globalThis.measureTextWidth = (font, text) => {
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
  if (font !== lastFont) { measureCtx.font = font; lastFont = font; }
  return measureCtx.measureText(text).width;
};

export function initHwp() {
  if (!ready) { ready = init({ module_or_path: typeof __WEB__ !== 'undefined' && __WEB__ ? import('./web/engine-file.js').then((m) => m.fetchPacked(`${wasmUrl}.bin`)) : wasmUrl }); ready.then(() => setTimeout(spareEngine, 4000), () => {}); } // 예비 엔진은 첫 문서를 다 연 뒤에
  return ready;
}

/**
 * PDF → HWP·HWPX '모양 그대로'. 엔진이 PDF의 글자·선·그림을 쪽마다 제자리에 놓은 한글 문서로 만든다.
 * 모양은 비슷하게 남지만 글이 글상자·개체로 들어가 문단처럼 이어 고치기는 어렵다. 이어 고칠 문서는 convert/pdf-to-hwp가 만든다.
 * pages: 0부터 센 쪽 번호 목록(생략하면 전부). → { bytes, pages, warnings }
 */
export async function importPdfToHwp(pdfBytes, { format = 'hwp', pages = null } = {}) {
  await initHwp();
  if (typeof HwpDocument.importPdf !== 'function') throw new Error('이 엔진은 PDF 가져오기를 지원하지 않습니다.');
  const options = pages && pages.length ? { sourcePages: pages } : {};
  const d = HwpDocument.importPdf(new Uint8Array(pdfBytes), options);
  try {
    const bytes = format === 'hwpx' ? d.exportHwpx() : d.exportHwp();
    let warnings = [];
    try { warnings = (JSON.parse(d.getPdfImportDiagnostics()).warnings || []).map((w) => (typeof w === 'string' ? w : w.message || w.code || '')).filter(Boolean); } catch { /* 진단 없음 */ }
    return { bytes, pages: d.pageCount(), warnings };
  } finally { try { d.free(); } catch { /* 이미 해제 */ } }
}

/**
 * <text>의 글자 위치(x)와 기준선(y)을 k(화면 픽셀/문서 px) 격자에 맞춘다.
 * rhwp는 글자마다 소수 위치에 놓아, 100%에서 글자마다 다른 픽셀 위상으로 그려져 번져 보인다.
 * 한글(정품)처럼 화면에서는 픽셀에 맞춘다. 인쇄·PDF에는 쓰지 않는다.
 */
export function snapTextBaselines(svg, k) {
  if (!(k > 0)) return svg;
  const snap = (v) => String(Math.round(Number(v) * k) / k);
  return svg.replace(/<text\b[^>]*>/g, (tag) => tag
    .replace(/(\sy=")(-?[\d.]+)"/, (_, a, y) => `${a}${snap(y)}"`)
    .replace(/(\sx=")([-\d.\s,]+)"/, (_, a, xs) => `${a}${xs.trim().split(/[\s,]+/).map(snap).join(' ')}"`));
}

/**
 * rhwp는 굵은 글꼴이 없는 글꼴의 굵게를 글자 테두리(stroke)로 흉내 낸다.
 * 크로미움은 테두리 있는 글자를 PDF에 글꼴 대신 도형(Type 3)으로 넣어 파일이 8배쯤 커지고, 테두리가 양쪽으로 붙어 정품보다 굵어 보인다.
 * 정품 한글처럼 같은 글자를 오른쪽으로 조금 밀어 한 번 더 찍는 방식으로 바꾼다(글꼴은 그대로 PDF에 들어간다).
 */
/**
 * 화면용: 기기 픽셀 1칸보다 가는 선(표 테두리 0.1mm 등)을 1칸 굵기로 올린다.
 * 0.1mm 선은 화면 배율 125%·쪽 100%에서 0.47칸이라 반투명 회색으로 번져 보였다(정품 화면은 진한 1칸 선). 인쇄·PDF에는 쓰지 않는다.
 */
/** 크로미움이 굵은 모양 없는 글꼴을 스스로 굵게 만들지 않게 한다(정품과 같게). 화면·인쇄·그림 PDF 모두. */
export function noSyntheticBold(svg) {
  return svg.replace(/<svg\b([^>]*)>/, (all, attrs) => (/\sstyle="/.test(attrs)
    ? all.replace(/\sstyle="/, ' style="font-synthesis:none;')
    : `<svg${attrs} style="font-synthesis:none">`));
}

/** 화면용: 줄의 굵기를 화면 화소의 수로 맞춘다(적어도 1). 1.4화소짜리 줄은 놓인 자리에 따라 1이나 2화소로 그려져, 한 표의 줄이 들쭉날쭉해 보인다 */
export function thickenThinLines(svg, k) {
  if (!(k > 0)) return svg;
  const min = 1 / k;
  return svg.replace(/<(line|rect|path|polyline|polygon)\b([^>]*)>/g, (all, tag, attrs) => {
    const m = attrs.match(/\sstroke-width="([\d.]+)"/);
    if (!m || /\sstroke="none"/.test(attrs)) return all;
    const w = Number(m[1]);
    if (!(w > 0) || w * k >= 4 || (tag === 'path' && w >= min)) return all;
    return `<${tag}${attrs.replace(m[0], ` stroke-width="${+(Math.max(1, Math.round(w * k)) / k).toFixed(6)}"`)}>`;
  });
}

export function fauxBoldToDoubleDraw(svg) {
  // 한글(정품)은 굵은 글꼴이 없는 글자를 "글자 크기의 약 2% 두께 외곽선"으로 굵게 찍는다(정품 PDF의 Tr 2 · 선 두께 분석).
  // 크로미움 PDF는 외곽선 글자를 Type 3 그림 글꼴로 넣어 커지므로, 같은 글자를 위·아래·왼쪽·오른쪽으로 조금씩 옮겨 네 번 찍어 흉내 낸다.
  // 옮기는 거리 = 외곽선 두께 × 0.4 (가로로만 옮기던 0.1.5보다 정품 외곽선 모양과 훨씬 가깝다)
  return svg.replace(/<text\b([^>]*)>([^<]*)<\/text>/g, (all, attrs, txt) => {
    const sw = attrs.match(/\sstroke-width="([\d.]+)"/);
    const strokeColor = (attrs.match(/\sstroke="([^"]*)"/) || [])[1];
    const fillColor = (attrs.match(/\sfill="([^"]*)"/) || [])[1];
    // 채움과 외곽선 색이 같을 때만 '굵게'다(속 빈 외곽선 글자는 그대로 둔다)
    const stroked = strokeColor && sw && strokeColor !== 'none' && (!fillColor || fillColor === strokeColor);
    // font-weight="bold"는 '굵은 글꼴 모양이 있으면 그것으로'라는 뜻이다. 정품은 굵은 모양이 없는 글꼴(HY헤드라인M 등)을
    // 굵게 흉내 내지 않고 그대로 찍는다(정품 PDF: Tr 0). 그래서 여기서는 외곽선 굵게(정품 Tr 2)만 바꾸고, 흉내 굵게는
    // noSyntheticBold()로 막는다.
    if (!stroked) return all;
    const base = attrs.replace(/\sstroke="[^"]*"/, '').replace(/\sstroke-width="[^"]*"/, '');
    if (!/\sx="/.test(base) || !/\sy="/.test(base)) return `<text${base}>${txt}</text>`;
    const w = Number(sw[1]);
    const p = Math.max(0.08, w * 0.4);
    const move = (a, name, d) => a.replace(new RegExp(`(\\s${name}=")([-\\d.\\s,]+)"`), (_, k, vs) => `${k}${vs.trim().split(/[\s,]+/).map((v) => String(Math.round((Number(v) + d) * 1000) / 1000)).join(' ')}"`);
    const at = (dx, dy, hidden) => `<text${move(move(base, 'x', dx), 'y', dy)}${hidden ? ' aria-hidden="true"' : ''}>${txt}</text>`;
    return at(-p, 0, false) + at(p, 0, true) + at(0, -p, true) + at(0, p, true);
  });
}

/**
 * 큰 PNG(바탕이 비치지 않는 것)를 JPEG(품질 0.88)로 바꾸고, 인쇄에 필요한 해상도(300dpi)보다 크면 줄인다.
 * 크로미움 PDF는 PNG를 무손실(Flate)로 넣어 그림 한 장이 몇 MB가 되기 때문이다. 투명한 곳이 있으면 그대로 둔다.
 */
export async function compressLargeImages(svg, { minBytes = 300_000, dpi = 300, quality = 0.88 } = {}) {
  // 이 문서 17쪽의 PNG(2520×3290, 4MB)는 가장자리 0.14%만 살짝 비친다(알파 최소 206): JPEG로 바꿔도 흰 종이 위에서 같다
  if (typeof document === 'undefined' || typeof createImageBitmap === 'undefined') return svg;
  const re = /<image\b([^>]*?)href="data:image\/png;base64,([^"]+)"/g;
  const jobs = [];
  for (const m of svg.matchAll(re)) {
    if (m[2].length * 0.75 < minBytes) continue;
    const w = Number((m[1].match(/\swidth="([\d.]+)"/) || [])[1]);
    const h = Number((m[1].match(/\sheight="([\d.]+)"/) || [])[1]);
    jobs.push({ b64: m[2], w, h });
  }
  for (const job of jobs) {
    try {
      const bin = Uint8Array.from(atob(job.b64), (c) => c.charCodeAt(0));
      const bmp = await createImageBitmap(new Blob([bin], { type: 'image/png' }));
      // 문서 px(96dpi) 기준 표시 크기 → 300dpi에 필요한 픽셀
      const need = job.w > 0 ? (job.w * dpi) / 96 : bmp.width;
      const k = Math.min(1, need / bmp.width);
      const cw = Math.max(1, Math.round(bmp.width * k)), ch = Math.max(1, Math.round(bmp.height * k));
      const c = document.createElement('canvas');
      c.width = cw; c.height = ch;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(bmp, 0, 0, cw, ch);
      bmp.close?.();
      // 거의 불투명한 그림(가장자리만 살짝 비침)은 흰 종이에 얹은 것으로 보고 JPEG로. 많이 비치는 곳이 있으면 PNG 그대로.
      const px = g.getImageData(0, 0, cw, ch).data;
      let transparent = false;
      for (let a = 3; a < px.length; a += 4 * 3) if (px[a] < 200) { transparent = true; break; }
      if (transparent) continue;
      g.globalCompositeOperation = 'destination-over';
      g.fillStyle = '#fff';
      g.fillRect(0, 0, cw, ch);
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', quality));
      if (!blob || blob.size >= bin.length * 0.9) continue;
      const jpg = new Uint8Array(await blob.arrayBuffer());
      let s = ''; for (let o = 0; o < jpg.length; o += 0x8000) s += String.fromCharCode(...jpg.subarray(o, o + 0x8000));
      svg = svg.replace(`data:image/png;base64,${job.b64}`, `data:image/jpeg;base64,${btoa(s)}`);
    } catch { /* 그대로 둔다 */ }
  }
  return svg;
}


// rhwp가 글꼴 목록 끝에 붙이는 공통 대체 글꼴(다른 이름으로 치지 않는다)
const COMMON_FALLBACK = /^(Malgun Gothic|맑은 고딕|Apple SD Gothic Neo|HCR (Dotum|Batang.*)|함초롬(돋움|바탕.*)|Noto .*|Pretendard|RHWP .*|Segoe UI Emoji|Haansoft (Batang|Dotum)|Batang|바탕|Nanum Myeongjo|AppleMyungjo|sans-serif|serif|monospace)$/i;

// XML 문서에서 아직 옮기지 못하는 것 가운데 눈에 보이는 것
const HML_LOST = { FIELDBEGIN: '누름틀과 필드 (글은 남음)', CONTAINER: '묶은 개체', POLYGON: '다각형', LINE: '선', ELLIPSE: '타원', ARC: '호', CURVE: '곡선', CONNECTLINE: '연결선', OLE: '차트와 OLE 개체', FOOTNOTE: '각주', ENDNOTE: '미주', BOOKMARK: '책갈피', TEXTART: '글맵시', HIDDENCOMMENT: '숨은 설명', DUTMAL: '덧말', COMPOSE: '겹친 글자', INDEXMARK: '찾아보기 표시', PAGEHIDING: '감추기', NEWNUM: '새 번호', OUTLINE: '외곽선 글자', EQUATION: '수식의 일부', SHADOW: '글자 그림자' };
/** 한글의 XML 문서(HWPML) → { bytes: HWPX, lost: [옮기지 못한 것] } */
export function readHml(bytes) {
  const d = new HwpDocument(bytes);
  try {
    const n = new Map();
    for (const w of JSON.parse(d.getHmlOpenMetadata()).warnings || []) { const t = HML_LOST[String(w.xmlPath || w.path || '').split('/').pop()]; if (t) n.set(t, (n.get(t) || 0) + 1); }
    return { bytes: d.exportHwpx(), lost: [...n].map(([t, k]) => (k > 1 ? `${t} ${k}곳` : t)) };
  } finally { d.free(); }
}

const CONTROLS = { tbl: '표', gso: '그림이나 도형', eqed: '수식', head: '머리말', foot: '꼬리말', fn: '각주', en: '미주', form: '양식 개체', bokm: '책갈피', tcmt: '숨은 설명' };
/** 저장 전후를 견줄 것: 글(빈칸은 빼고), 컨트롤 갈래마다의 수. 쪽 번호 위치는 HWPX에서 겹친 것이 하나로 합쳐지므로 세지 않는다 */
function contents(doc) {
  const count = new Map();
  for (const { ctrlId } of JSON.parse(doc.getControls())) { const k = ctrlId.trim(); if (k !== 'pgnp') count.set(k, (count.get(k) || 0) + 1); }
  return { count, text: JSON.parse(doc.getScanItems()).map((x) => x.text).join('').replace(/\s+/g, '') };
}

/** ODT인가: 이름이나, 파일 맨 앞에 적힌 형식 이름으로 안다 */
export const isOdt = (b, name = '') => b?.[0] === 0x50 && b[1] === 0x4b && (/\.odt$/i.test(name) || new TextDecoder('latin1').decode(b.subarray(30, 120)).startsWith('mimetypeapplication/vnd.oasis.opendocument.text'));

export class HwpAdapter {
  /** 설정 '글자를 화면 픽셀에 맞추기': auto(쪽 배율 100% 이하만) · on · off (main.js가 바꾼다) */
  static snapMode = 'auto';
  /** 화면에 쪽을 그린 뒤 부른다(보기 탭의 격자·안내선·한자 발음) */
  static onPaint = null;
  /** 엔진이 멈춰 문서를 되살린 뒤 부른다(adapter, { lost: 마지막 고치기 말고도 빠진 것이 있는가 }) */
  static onRevive = null;
  /** 엔진이 멈춘 뒤 새 엔진이 떴을 때 */
  static onEngine = null;

  vector = true;
  /** 확대·축소 때마다 그 배율로 다시 그린다(글자 기준선을 화면 픽셀에 맞추려고). */
  rerenderOnZoom = true;

  /** 저장하지 않은 고친 내용이 있는가. edits는 고칠 때마다 늘어, 저장하는 동안 더 고쳤는지 알 수 있다 */
  edits = 0; #dirty = false;
  get dirty() { return this.#dirty; }
  set dirty(on) { this.#dirty = on; if (on) this.edits += 1; }

  /**
   * 한글 문서나 ODT를 연다. ODT는 HWPX로 바꿔 열고 저장할 때 다시 ODT로 적는다. odt: { hancom, lost: 열 때 옮기지 못한 것 }
   * prepare(adapter): 쪽을 다 나누기 전에 글꼴을 불러온다. onFirst(adapter): 오래 걸리면 첫 쪽이 되었을 때, onProgress(나눈 쪽 수), signal: 그만두기
   */
  static async open(bytes, name, password = null, how = {}) {
    if (!isOdt(bytes, name)) return HwpAdapter.#inSteps(bytes, name, password, how);
    const { fromOdt } = await import('./convert/doc/odt.js'), { bytes: hwpx, ...odt } = await fromOdt(bytes), a = await HwpAdapter.#inSteps(hwpx, name, null, how);
    return Object.assign(a, { odt });
  }

  /** 읽은 다음 앞쪽부터 조금씩 나눈다. 그동안 화면이 멈추지 않는다. 결과는 한꺼번에 연 것과 같다(엔진 패치 0053) */
  static async #inSteps(bytes, name, password, { prepare, onFirst, onProgress, signal }) {
    const whole = async () => { const a = new HwpAdapter(bytes, name, password); try { await prepare?.(a); } catch (e) { a.dispose(); throw e; } return a; };
    if (password != null || !HwpDocument.openInSteps || notADocument(bytes)) return whole();
    const read = () => HwpDocument.openInSteps(bytes, -new Date().getTimezoneOffset());
    let doc;
    try { doc = read(); } catch (e) {
      if (/VIEWPORT_STANDARD_EDITOR_REQUIRED/.test(String(e?.message || e))) return whole(); // 배포용·암호·옛 형식
      throw passwordError(e);
    }
    const a = new HwpAdapter(bytes, name, null, doc), from = performance.now(); let shown = false;
    const grow = async (pages) => {
      for (let budget = pages > 2 ? LEAST : 64, rest = performance.now(); ;) {
        const t = performance.now(), p = JSON.parse(a.doc.advanceViewportLayout(pages, budget)), now = performance.now(), ms = now - t;
        if (p.complete || p.readyPages > pages) return;
        budget = ms < STEP / 2 ? Math.min(4096, budget * 2) : ms > STEP * 1.5 ? Math.max(LEAST, budget >> 1) : budget;
        if (!shown && pages > 2 && p.readyPages && now - from > PEEK) { shown = true; a.#measure(); onFirst?.(a); }
        if (now - rest > STEP / 3) { onProgress?.(p.readyPages); await breathe(); rest = performance.now(); if (signal?.aborted) throw Object.assign(new Error('cancelled'), { cancelled: true }); }
      }
    };
    a.opening = { again: false };
    try {
      await breathe(); await grow(2); a.#measure();
      if (prepare) { await prepare(a); await breathe(); }
      if (a.opening.again) { a.#renew(read()); await breathe(); } // 새로 불러온 글꼴의 폭으로 처음부터 나눈다
      if (signal?.aborted) throw Object.assign(new Error('cancelled'), { cancelled: true });
      await grow(0xffffffff); await breathe();
      a.doc.finishOpening(); await breathe();
      a.opening = null; a.#watch(a.doc); a.#dropPictures(); a.#measure();
      return a;
    } catch (e) { a.dispose(); throw e?.odStopped ? passwordError(e) : e; }
  }
  #renew(doc) { try { this.doc.free?.(); } catch { /* 이미 풀림 */ } this.doc = doc; this.marked = ''; this.pictures.renew(); this.#dropPictures(); }

  /** password: 저장할 때 걸 암호(없으면 null), openPassword: 원본 바이트를 여는 암호, doc: 이미 열어 둔 엔진의 문서 */
  constructor(bytes, name, password = null, doc = null) {
    this.name = name;
    this.password = this.openPassword = password;
    const notDoc = notADocument(bytes);
    if (notDoc) throw new Error(notDoc);
    this.bytes = bytes;
    this.doc = doc || this.#open();
    this.format = (() => { try { return this.doc.getSourceFormat(); } catch { return name.toLowerCase().endsWith('.hwpx') ? 'hwpx' : 'hwp'; } })();
    this.svgCache = new Map(); // 사진을 품은 그림(인쇄·PDF·그림 저장·쪽 목록). 부호는 뺀다
    this.viewCache = new Map(); // 화면 그림. 사진은 blob 주소이고, 켜 둔 부호가 함께 보인다
    this.plainCache = new Map(); // 부호를 켜 두었을 때 부호를 뺀 화면 그림(쪽 목록)
    this.pictures = new PictureUrls();
    this.painted = new Set(); // 그림을 얹은 쪽의 요소
    this.marked = '';
    this.printCache = new Map();
    this.uid = ++docCounter;
    this.sizes = [];
    this.highlights = new Map(); // page -> rects
    this.dirty = false;
    if (doc) return; // 조금씩 여는 중이면 쪽이 아직 없다
    try { this.#measure(); } catch (e) { try { this.doc.free(); } catch { /* 엔진이 이미 버렸다 */ } throw e; }
  }

  /** 원본을 연다. 변경 기록도 그대로 들고 열고, 엔진이 멈춰도 고친 내용이 남게 지킨다(engine-guard.js) */
  #open() {
    const password = this.openPassword, open = (H, b) => unlock(H, b, password, true), doc = open(HwpDocument, this.bytes);
    return this.#watch(doc, open);
  }
  #watch(doc, open = (H, b) => unlock(H, b, this.openPassword, true)) {
    guard(doc, this.bytes, open, { onFresh: () => this.pictures.renew(), onRevive: (info) => HwpAdapter.onRevive?.(this, info) });
    try { doc.setFileName(this.name); } catch { /* 선택 기능 */ }
    return doc;
  }
  /** 되살린 뒤: 그림을 버리고, 이제 갈 수 없는 되돌리기를 뺀다. lost: 화면에 보이던 내용과 달라졌는가 */
  revived(lost) {
    const st = guarded(this.doc); if (st) this.editState?.history.prune((id) => st.has(id));
    this.outlineCache = null; this.#dropPictures(); this.#measure(); this.editState?.ops.layoutChanged();
    if (lost) { this.highlights.clear(); this.dirty = true; }
  }

  #measure() {
    const n = this.doc.pageCount();
    this.sizes = [];
    for (let i = 0; i < n; i++) {
      const info = JSON.parse(this.doc.getPageInfo(i));
      this.sizes.push({ width: info.width, height: info.height });
    }
  }

  pageCount() { return this.sizes.length; }
  pageSize(i) { return this.sizes[i]; }

  /** 사진까지 품어 어디서나 그대로 보이는 SVG: rhwp가 그린 그대로(굵은 글자는 외곽선으로 굵게) */
  screenSvg(i) {
    let s = this.svgCache.get(i);
    if (!s) {
      const on = this.marked;
      this.#engineMarks('');
      try { s = this.#draw(i); } finally { this.#engineMarks(on); } // 커서 자리 셈이 화면과 같게 도로 켠다
      this.svgCache.set(i, s);
    }
    return s;
  }
  /** 화면 그림. 보기 탭에서 켠 표시(문단 부호·조판 부호·투명 선)가 함께 보인다 */
  #viewSvg(i) {
    if (this.marked !== marks.value) { this.#engineMarks(marks.value); this.viewCache.clear(); this.editState?.ops.layoutChanged(); }
    return this.#light(i, this.viewCache);
  }
  #light(i, cache) {
    let s = cache.get(i);
    if (!s) {
      s = this.pictures.fill(this.#draw(i, true), this.doc, (urls) => { for (const c of [this.viewCache, this.plainCache]) for (const [k, v] of c) if (urls.some((u) => v.includes(u))) c.delete(k); }, () => this.#onScreen());
      cache.set(i, s);
    }
    return s;
  }
  /** 화면의 쪽에 지금 얹혀 있는 그림들 */
  #onScreen() {
    for (const el of this.painted) if (el.isConnected === false || el.odOwner !== this.uid) this.painted.delete(el);
    return [...this.painted].map((el) => el.odSvg || '');
  }
  /** 쪽 목록에 쓸 그림. 부호는 빼고 사진은 줄여 품는다 */
  async thumbSvg(i) {
    let s = this.marked ? this.plainCache.get(i) : this.#light(i, this.viewCache);
    if (!s) { const on = this.marked; this.#engineMarks(''); try { s = this.#light(i, this.plainCache); } finally { this.#engineMarks(on); } }
    if (this.artWait) { await this.artWait; return this.thumbSvg(i); }
    return this.pictures.small(s);
  }
  /** light: 사진 자리에 열쇠만 적은 그림(picture-urls.js가 주소로 바꾼다) */
  #draw(i, light = false) {
    const draw = () => (light ? this.doc.renderPageSvgKeyed(i) : this.doc.renderPageSvg(i));
    let s = draw();
    const arts = fillOutlines(this.doc); // 글맵시의 윤곽은 글꼴로 앱이 만든다
    if (arts === true) s = draw();
    else if (arts && !this.artWait) this.artWait = arts.then(() => { this.artWait = null; this.#dropPictures(); HwpAdapter.onRedraw?.(this); });
    return legacySymbols(equationFallback(noSyntheticBold(s)));
  }
  #dropPictures() { this.svgCache.clear(); this.viewCache.clear(); this.plainCache.clear(); this.printCache.clear(); this.printCache2?.clear(); }
  /** 글맵시까지 다 그릴 수 있을 때까지 기다린다(인쇄·PDF·그림으로 내보내기) */
  async ready(i) { for (let n = 0; n < 4; n++) { this.#viewSvg(i); if (!this.artWait) return; await this.artWait; } }
  /** 조판 부호를 켜면 엔진이 글을 밀어 놓고 커서 자리도 거기에 맞춘다. 화면과 엔진은 늘 같은 상태여야 한다 */
  #engineMarks(v) {
    if (v === this.marked) return;
    this.marked = v;
    this.doc.setShowParagraphMarks(v.includes('p')); this.doc.setShowControlCodes(v.includes('c')); this.doc.setShowTransparentBorders(v.includes('l'));
  }

  /**
   * 인쇄·PDF용 SVG: 외곽선 굵게·흉내 굵게를 "두 번 겹쳐 그리기"로 바꾼다.
   * 크로미움 PDF가 외곽선 글자를 Type 3 그림 글꼴로 넣어 PDF가 커지고 굵어 보이는 것을 막는다.
   * 화면에서는 쓰지 않는다: 글자 위치를 화면 픽셀에 맞추면 겹친 글자가 글자마다 0칸 또는 1칸 어긋나 굵기가 들쭉날쭉해진다(0.1.5).
   */
  svg(i) {
    let s = this.printCache.get(i);
    if (!s) { s = fauxBoldToDoubleDraw(this.screenSvg(i)); this.printCache.set(i, s); }
    return s;
  }

  /** 인쇄·PDF용 SVG에 큰 PNG 그림을 JPEG로 줄여 넣는다(정품 한글도 PDF를 만들 때 그림을 JPEG로 다시 압축한다). */
  async printSvg(i) {
    let s = this.printCache2?.get(i);
    if (s) return s;
    await this.ready(i);
    s = await compressLargeImages(this.svg(i));
    (this.printCache2 ||= new Map()).set(i, s);
    return s;
  }

  /**
   * pxScale(화면 픽셀/문서 px)를 주면 화면용으로 선명하게 그린다:
   * - SVG를 정확히 그 배율 크기로 둔다(쪽 상자를 정수 px로 반올림하면서 생기던 0.999배 같은 미세 축소가 글자를 뭉개뜨림)
   * - (설정 '글자를 화면 픽셀에 맞추기'가 켜져 있으면) 글자 x·y 위치를 기기 픽셀에 맞춘다
   * pxScale이 없으면(인쇄) 인쇄용 SVG를 쪽 상자에 꽉 채운다.
   */
  async renderPage(i, el, pxScale) {
    let svgText = pxScale ? this.#viewSvg(i) : await this.printSvg(i);
    const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
    const snap = HwpAdapter.snapMode === 'on' || (HwpAdapter.snapMode === 'auto' && pxScale / dpr <= 1.001);
    if (pxScale && snap) svgText = snapTextBaselines(svgText, pxScale);
    if (pxScale) svgText = thickenThinLines(svgText, pxScale);
    // 고친 곳과 상관없는 쪽은 그림이 그대로다. 다시 넣지 않는다
    if (pxScale && el.odSvg === svgText && el.odScale === pxScale && el.querySelector('svg')) { this.#paintHighlights(i, el); this.afterPaint?.(i, el); HwpAdapter.onPaint?.(this, i, el); return; }
    const shown = pxScale && el.odSvg && el.odOwner === this.uid ? el.querySelector(':scope > svg.crisp') : null;
    el.odSvg = pxScale ? svgText : null; el.odScale = pxScale; el.odOwner = this.uid; if (pxScale) this.painted.add(el);
    const markup = scopeSvgIds(svgText, `od${this.uid}p${i}-`);
    if (shown) { const t = document.createElement('template'); t.innerHTML = markup; const now = t.content.querySelector('svg'); now.classList.add('crisp'); patch(shown, now); } else el.innerHTML = markup;
    const svg = shown || el.querySelector('svg');
    if (svg) {
      if (pxScale) {
        const { width, height } = this.sizes[i];
        const s = pxScale / dpr;
        svg.setAttribute('width', String(width * s));
        svg.setAttribute('height', String(height * s));
        svg.classList.add('crisp');
      } else { svg.setAttribute('width', '100%'); svg.setAttribute('height', '100%'); }
    }
    this.#paintHighlights(i, el);
    if (pxScale && this.afterPaint) this.afterPaint(i, el); // 편집 중이면 커서·선택을 다시 얹는다
    if (pxScale) HwpAdapter.onPaint?.(this, i, el); else await HwpAdapter.onPrint?.(this, i, el);
  }

  /** 고친 뒤: 그림·목차·찾기 강조를 버리고 쪽 크기를 다시 잰다. 쪽 수나 크기가 바뀌었으면 true. */
  contentChanged() {
    const before = this.sizes.map((s) => `${s.width}x${s.height}`).join();
    this.dirty = true;
    this.outlineCache = null;
    this.highlights.clear();
    this.#dropPictures();
    this.#measure();
    return before !== this.sizes.map((s) => `${s.width}x${s.height}`).join();
  }

  #paintHighlights(i, el) {
    el.querySelectorAll('mark.hit').forEach((m) => m.remove());
    const rects = this.highlights.get(i);
    if (!rects) return;
    const { width, height } = this.sizes[i];
    for (const r of rects) {
      const m = document.createElement('mark');
      m.className = 'hit' + (r.hit === this.currentHit ? ' current' : '');
      m.dataset.hit = r.hit;
      m.style.left = `${(r.x / width) * 100}%`;
      m.style.top = `${(r.y / height) * 100}%`;
      m.style.width = `${(r.width / width) * 100}%`;
      m.style.height = `${(r.height / height) * 100}%`;
      el.appendChild(m);
    }
  }


  /** 쪽의 본문 자리(문서 px). 눈금자와 쪽 윤곽이 쓴다 */
  layout(i) {
    try {
      const p = JSON.parse(this.doc.getPageInfo(i));
      return { width: p.width, height: p.height, left: p.bodyLeft, right: p.bodyRight, top: p.headerArea.y + p.headerArea.height, bottom: p.footerArea.y, columns: p.columns?.length ? p.columns : [{ x: p.bodyLeft, width: p.bodyRight - p.bodyLeft }] };
    } catch { return null; }
  }

  info() {
    try { return JSON.parse(this.doc.getDocumentInfo()); } catch { return {}; }
  }

  /** 문서가 쓰는 글꼴 이름들 */
  usedFonts() { return this.info().fontsUsed || []; }

  /** 폭 표에 없는 글꼴의 폭을 재어 엔진에 알리고, 새로 알린 것이 있으면 다시 배치한다 */
  measureFonts() { return registerWidths(HwpDocument, this.usedFonts()).length > 0 && (this.refreshAfterFonts(), true); }

  /** 문서에 적힌 그 이름으로는 못 찾는 글꼴(다른 이름으로는 있을 수 있다) */
  fontsNotByName() { return this.usedFonts().filter((f) => !fontInstalled(f)); }

  /** 문서가 쓰는 글꼴 중 이 PC에 없는 것 */
  missingFonts() {
    const used = this.info().fontsUsed || [];
    const aliases = this.#fontAliases();
    // 한글 이름(HY헤드라인M)으로는 못 찾아도 영문 이름(HYHeadLine M)으로 찾으면 있는 글꼴이다
    return used.filter((f) => !fontInstalled(f) && !(aliases.get(f) || []).some((a) => fontInstalled(a)));
  }

  /** 앞쪽 몇 쪽의 글꼴 목록(font-family)에서 "글꼴 → 다른 이름들"을 모은다. 여러 글꼴이 같이 쓰는 대체 글꼴은 뺀다. */
  #fontAliases() {
    const chains = [];
    for (let i = 0; i < Math.min(3, this.pageCount()); i++) {
      for (const m of this.#viewSvg(i).matchAll(/font-family="([^"]*)"/g)) {
        chains.push(m[1].replace(/&apos;|&quot;/g, "'").split(',').map((x) => x.trim().replace(/^'|'$/g, '')).filter(Boolean));
      }
    }
    const firsts = new Map(); // 이름 → 그 이름이 나온 체인들의 첫 글꼴
    for (const c of chains) for (const n of c.slice(1)) { if (!firsts.has(n)) firsts.set(n, new Set()); firsts.get(n).add(c[0]); }
    const map = new Map();
    for (const c of chains) {
      const own = c.slice(1).filter((n) => firsts.get(n).size === 1 && n !== c[0] && !COMMON_FALLBACK.test(n));
      if (own.length) map.set(c[0], [...new Set([...(map.get(c[0]) || []), ...own])]);
    }
    return map;
  }

  /** 글꼴을 새로 불러온 뒤: 줄 계산과 그림을 다시 한다. */
  refreshAfterFonts() {
    lastFont = '';
    if (this.opening) { this.opening.again = true; return; } // 여는 중이면 글꼴을 다 불러온 뒤 한 번만 다시 읽는다
    // 엔진은 문서를 열 때 잰 글자 폭으로 쪽을 나누고 그 결과를 들고 있다. 글꼴을 새로 불러온 뒤 그림만 다시 그리면
    // 앞 쪽들의 쪽 나눔이 옛 글자 폭(대신 쓰인 글꼴)으로 남아, 같은 문서도 글꼴을 언제 불러왔는지에 따라 다르게 나온다.
    // 고치지 않은 문서는 원본에서 다시 연다(고친 문서는 저장한 뒤라도 고친 내용을 잃지 않게 그대로 둔다).
    if (!this.edits && this.bytes) {
      try {
        const fresh = this.#open();
        try { this.doc.free?.(); } catch { /* 이미 풀림 */ }
        this.doc = fresh; this.marked = ''; this.pictures.renew();
        if (this.editState?.ops) this.editState.ops.doc = fresh; // 편집 화면이 붙어 있으면 새 문서를 보게
      } catch (e) { console.warn('글꼴 뒤 다시 열기', e); }
    }
    this.outlineCache = null;
    this.#dropPictures();
    this.#measure();
  }

  /** 목차 탐색용 제목 목록. 쪽이 많으면 조금씩 나눠 읽어 화면이 멈추지 않게 한다. */
  async outline(onProgress = () => {}) {
    if (this.outlineCache) return this.outlineCache;
    const { headingsFromRuns, outlineFromEngine } = await import('./toc.js');
    let list = [];
    try {
      list = outlineFromEngine(this.doc.getOutlineNavigation());
      for (const h of list) {
        if (h.sec != null && h.para != null) {
          try { const p = JSON.parse(this.doc.getPageOfPosition(h.sec, h.para)); h.page = typeof p === 'number' ? p : (p.page ?? p.pageIndex ?? h.page); } catch { /* 그대로 */ }
        }
      }
    } catch { list = []; }
    if (list.length < 2) {
      const pages = [];
      const n = this.pageCount();
      for (let i = 0; i < n; i++) {
        try { pages.push(JSON.parse(this.doc.getPageTextLayout(i)).runs || []); } catch { pages.push([]); }
        if (i % 8 === 7) { onProgress(i + 1, n); await new Promise((r) => setTimeout(r, 0)); }
      }
      list = headingsFromRuns(pages);
    }
    this.outlineCache = list;
    return list;
  }

  find(query, caseSensitive) {
    this.highlights.clear();
    this.currentHit = -1;
    if (!query) return [];
    const hits = JSON.parse(this.doc.searchAllText(query, caseSensitive, true));
    const out = [];
    const strOf = (t) => { try { const j = JSON.parse(t); return typeof j === 'string' ? j : (j.text ?? t); } catch { return t; } };
    for (const h of hits) {
      const c = h.cellContext; // 표 칸 안에서 찾은 곳: 칸 좌표로 앞뒤 글과 강조 위치를 구한다
      let page = 0;
      try {
        const p = JSON.parse(this.doc.getPageOfPosition(h.sec, c ? c.parentPara : h.para));
        page = typeof p === 'number' ? p : (p.page ?? p.pageIndex ?? p.globalPage ?? 0);
      } catch { /* 위치를 모르면 0쪽 */ }
      const start = Math.max(0, h.charOffset - 12);
      let context = '';
      try {
        if (c) {
          const len = this.doc.getCellParagraphLength(h.sec, c.parentPara, c.ctrlIdx, c.cellIdx, c.cellPara);
          context = strOf(this.doc.getTextInCell(h.sec, c.parentPara, c.ctrlIdx, c.cellIdx, c.cellPara, start, Math.min(len - start, h.length + 24)));
        } else {
          const len = this.doc.getParagraphLength(h.sec, h.para);
          context = strOf(this.doc.getTextRange(h.sec, h.para, start, Math.min(len - start, h.length + 24)));
        }
        if (start > 0) context = '…' + context;
      } catch { context = query; }
      let rect = null;
      try {
        const rects = JSON.parse(c
          ? this.doc.getSelectionRectsInCell(h.sec, c.parentPara, c.ctrlIdx, c.cellIdx, c.cellPara, h.charOffset, c.cellPara, h.charOffset + h.length)
          : this.doc.getSelectionRects(h.sec, h.para, h.charOffset, h.para, h.charOffset + h.length));
        for (const r of rects) {
          if (!this.highlights.has(r.pageIndex)) this.highlights.set(r.pageIndex, []);
          this.highlights.get(r.pageIndex).push({ ...r, hit: out.length });
          if (!rect) { rect = r; page = r.pageIndex; }
        }
      } catch { /* 강조 없이 쪽만 */ }
      out.push({ page, rect, context: (context || query).replace(/[\r\n]+/g, ' ').trim() });
    }
    return out;
  }

  /** 편집기가 찾은 곳들([{ p, len }])을 강조하고, 찾기 목록에 쓸 꼴로 바꾼다 */
  mark(ops, list) {
    this.highlights.clear();
    this.currentHit = -1;
    return list.map(({ p, len }, i) => {
      const from = Math.max(0, p.off - 12), text = ops.text(p, from, p.off - from + Math.min(len, 60) + 24).replace(/[\r\n\uFFFC]+/g, ' ').trim();
      let rect = null;
      try {
        for (const r of ops.selectionRects(p, { ...p, off: p.off + len }) || []) {
          if (!this.highlights.has(r.pageIndex)) this.highlights.set(r.pageIndex, []);
          this.highlights.get(r.pageIndex).push({ ...r, hit: i });
          rect ||= r;
        }
      } catch { /* 강조 없이 */ }
      return { page: rect?.pageIndex ?? 0, rect, context: (from > 0 ? '…' : '') + text, at: p, len };
    });
  }

  replaceAll(query, replacement, caseSensitive) {
    const r = JSON.parse(this.doc.replaceAll(query, replacement, caseSensitive));
    if (r.count) {
      this.dirty = true;
      this.highlights.clear();
      this.outlineCache = null;
      this.#dropPictures();
      this.#measure();
    }
    return r.count || 0;
  }

  saveFormats() {
    return [
      { ext: 'hwp', label: 'HWP로 저장' },
      { ext: 'hwpx', label: 'HWPX로 저장' },
      { ext: 'odt', label: 'ODT로 저장' },
    ];
  }

  defaultExt() { return this.odt ? 'odt' : this.format === 'hwpx' ? 'hwpx' : 'hwp'; }

  async export(ext) {
    if (this.password != null) { if (ext !== 'hwpx') throw new Error('암호는 HWPX로 저장할 때만 걸 수 있습니다.'); return lock(this.doc, this.password); }
    if (ext === 'odt') { const { toOdt } = await import('./convert/doc/odt.js'), r = await toOdt(this.finalHwpx(), { hancom: this.odt?.hancom ?? true }); this.odtLost = r.lost; return r.bytes; }
    if (this.writeLock && ext === 'hwpx') return putLock(this.doc.exportHwpx(), this.writeLock);
    return ext === 'hwpx' ? this.doc.exportHwpx() : this.doc.exportHwp();
  }

  /** 변경 기록을 모두 받아들인 글의 HWPX. 기록을 모르는 형식으로 바꿀 때 쓴다 */
  finalHwpx() {
    const bytes = this.doc.exportHwpx(), list = JSON.parse(HwpDocument.trackedChanges(bytes)); if (!list.length) return bytes;
    const d = HwpDocument.openTrackedChoice(bytes, undefined, JSON.stringify(list.map((c) => c.id)));
    try { return d.exportHwpx(); } finally { d.free(); }
  }

  /**
   * 저장 전에 파일 속 미리보기(탐색기 미리보기 글·첫 쪽 그림)를 지금 문서로 바꾼다(엔진 패치 0004).
   * 엔진은 연 파일의 미리보기를 그대로 다시 쓰므로, 고친 뒤 저장하면 지운 글이 미리보기에 남는다.
   */
  async refreshPreview() {
    if (typeof this.doc.refreshPreview !== 'function') return;
    let png = new Uint8Array(0);
    try {
      const url = URL.createObjectURL(new Blob([this.screenSvg(0)], { type: 'image/svg+xml' }));
      try {
        const img = new Image();
        await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = url; });
        const w = 724, h = Math.max(1, Math.round((img.naturalHeight / Math.max(1, img.naturalWidth)) * w));
        const c = document.createElement('canvas');
        c.width = w; c.height = Math.min(h, 2048);
        const g = c.getContext('2d');
        g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
        g.drawImage(img, 0, 0, w, h);
        const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
        if (blob) png = new Uint8Array(await blob.arrayBuffer());
      } finally { URL.revokeObjectURL(url); }
    } catch { /* 그림은 그대로 두고 글만 바꾼다 */ }
    this.doc.refreshPreview(png);
  }

  /** 저장할 바이트를 새로 열어 본다(쓰기 전 확인). 쪽 수와 글, 표·그림·각주 같은 것의 수가 그대로면 ok. */
  async verifyExport(bytes, ext) {
    let d = null;
    try {
      if (ext === 'odt') { if (this.odtLost?.length) return { ok: false, reason: `ODT로 옮기지 못한 내용이 있습니다(${this.odtLost.join(', ')})` }; bytes = (await (await import('./convert/doc/odt.js')).fromOdt(bytes)).bytes; }
      d = unlock(HwpDocument, new Uint8Array(bytes), this.password, true);
      const n = d.pageCount();
      const want = this.pageCount();
      if (!(n > 0)) return { ok: false, reason: '쪽이 하나도 없습니다' };
      if (n !== want) return { ok: false, reason: `쪽 수가 다릅니다(지금 ${want}쪽, 저장본 ${n}쪽)` };
      const now = contents(this.doc), out = contents(d), less = [...now.count].filter(([k, c]) => c > (out.count.get(k) || 0));
      if (less.length) return { ok: false, reason: `${less.map(([k, c]) => `${CONTROLS[k] || '그 밖의 개체'} ${c - (out.count.get(k) || 0)}개`).join(', ')}가 빠졌습니다` };
      if (now.text !== out.text) return { ok: false, reason: '글이 지금 문서와 다릅니다' };
      return { ok: true };
    } catch (e) {
      return { ok: false, reason: `열리지 않습니다(${String(e && e.message || e).slice(0, 80)})` };
    } finally { try { d?.free(); } catch { /* 무시 */ } }
  }

  dispose() { this.pictures.dispose(); this.painted.clear(); try { this.doc.free(); } catch { /* 이미 해제 */ } }
}
