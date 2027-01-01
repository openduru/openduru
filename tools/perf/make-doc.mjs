// 속도를 재는 문서를 만든다: node tools/perf/make-doc.mjs <나올 폴더> [사진 용량 MB, 처음 값 30]
//   photos.hwpx  무늬 사진 여러 장과 글(여러 줄 문단과 한 줄 문단). 치기와 되돌리기의 시간을 잰다
//   heavy.hwpx  쪽마다 표가 둘이고, 한 표의 칸마다 화소가 많은 사진이 든 문서(6쪽, 사진 24장). 실제 문서처럼 무겁다
//   looks.hwpx   자른 사진, 밝기와 효과를 준 사진, 돌린 사진, 비치는 PNG, 같은 사진 두 번. 그림이 같은지 견준다
// 사진은 셈으로 만든 무늬이고 글은 지어낸 것이다. 같은 값이면 늘 같은 문서가 나온다.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';

const chunk = (type, data) => {
  const out = Buffer.alloc(data.length + 12);
  out.writeUInt32BE(data.length, 0); out.write(type, 4, 'latin1'); data.copy(out, 8);
  out.writeUInt32BE(zlib.crc32(out.subarray(4, data.length + 8)), data.length + 8);
  return out;
};
/** 물결무늬에 잔 알갱이를 얹은 PNG. grain이 클수록, 알갱이가 있는 줄(rough, 0~1)이 많을수록 파일이 커진다 */
export function pattern(w, h, seed, { grain = 32, alpha = false, rough = 1 } = {}) {
  const n = alpha ? 4 : 3, raw = Buffer.alloc(h * (w * n + 1));
  let s = (seed * 2654435761) >>> 0 || 1;
  const rand = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s; };
  for (let y = 0, o = 0; y < h; y++) {
    const even = y >= h * rough, start = o; raw[o++] = even ? 1 : 0; // 고른 줄은 앞 화소와의 차이로 적어 잘 줄게 한다
    for (let x = 0; x < w; x++) {
      const r = even ? 0 : rand(), a = Math.sin((x + seed * 40) / 37) + Math.cos((y - seed * 25) / 29), b = Math.hypot(x - w / 2, y - h / 2) / 41;
      raw[o++] = 112 + 48 * a + (r & 255) * grain / 256;
      raw[o++] = 112 + 80 * Math.sin(b + seed) + ((r >>> 8) & 255) * grain / 256;
      raw[o++] = 96 + 32 * a + ((r >>> 16) & 255) * grain / 256 + seed * 6;
      if (alpha) raw[o++] = Math.max(0, Math.min(255, 330 - b * 30));
    }
    if (even) { for (let i = start + 1; i < o; i++) raw[i] &= 0xf8; for (let i = o - 1; i > start + n; i--) raw[i] -= raw[i - n]; }
  }
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = alpha ? 6 : 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw, { level: 1 })), chunk('IEND', Buffer.alloc(0))]);
}

const WORDS = ['새별이는 아침마다 텃밭에 물을 줍니다.', '도담이는 잎의 길이를 자로 재어 적습니다.', '비가 온 날에는 흙의 빛깔이 짙어집니다.', '둘은 적은 것을 모아 그래프로 그립니다.', '다음 주에는 해의 높이도 함께 재기로 했습니다.'];
const words = (from, n) => Array.from({ length: n }, (_, i) => WORDS[(from + i) % WORDS.length]).join(' ');

/** 글 문단(글)과 사진 문단([PNG, 너비, 높이, [가로, 세로 픽셀], 속성])을 차례로 놓는다 */
function build(d, items) {
  items.forEach((item, i) => { if (typeof item === 'string') d.insertText(0, i, 0, item); if (i < items.length - 1) d.splitParagraph(0, i, d.getParagraphLength(0, i)); });
  for (let i = items.length - 1; i >= 0; i--) { // 뒤에서부터 넣어 앞 문단의 번호가 그대로다
    if (typeof items[i] === 'string') continue;
    const [png, w, h, px, props] = items[i], r = JSON.parse(d.insertPicture(0, i, 0, '', png, w, h, ...px, 'png', ''));
    d.setPictureProperties(0, r.paraIdx, r.controlIdx, JSON.stringify({ treatAsChar: true, ...props }));
  }
  try { return d.exportHwpx(); } finally { d.free(); }
}

/** 표가 많은 무거운 문서 */
function buildHeavy(d, mb) {
  const each = [1, 3, 4, 8, 4, 4], total = each.reduce((a, b) => a + b), px = [2400, 1600], TEXT = [6, 14];
  const size = (rough) => pattern(...px, 1, { rough }).length, low = size(0), rough = Math.max(0, Math.min(1, ((mb * 1048576) / total - low) / (size(0.5) - low) / 2));
  const lines = each.flatMap((_, i) => [words(i, 5), '', words(i + 2, 1), '', '']); // 글, 사진 표, 글, 글 표, 빈 줄
  lines.forEach((t, i) => { if (t) d.insertText(0, i, 0, t); if (i < lines.length - 1) d.splitParagraph(0, i, d.getParagraphLength(0, i)); });
  for (let p = each.length - 1; p >= 0; p--) {
    const at = p * 5, cell = (para, control, c, text) => d.insertTextInCell(0, para, control, c, 0, 0, text);
    const words2 = JSON.parse(d.createTable(0, at + 3, 0, TEXT[1], TEXT[0]));
    for (let c = 0; c < TEXT[0] * TEXT[1]; c++) cell(words2.paraIdx, words2.controlIdx, c, WORDS[(p + c) % WORDS.length].slice(0, 9 + (c % 4)));
    const cols = Math.min(4, each[p]), rows = Math.ceil(each[p] / cols), t = JSON.parse(d.createTable(0, at + 1, 0, rows, cols)), wide = Math.min(9600, Math.floor(41000 / cols));
    for (let c = 0; c < each[p]; c++) {
      const path = [{ controlIndex: t.controlIdx, cellIndex: c, cellParaIndex: 0 }], n = each.slice(0, p).reduce((a, b) => a + b, 0) + c;
      const r = JSON.parse(d.insertPictureInCell(0, t.paraIdx, 0, JSON.stringify(path), pattern(...px, n + 1, { rough }), wide, Math.round((wide * px[1]) / px[0]), ...px, 'png', '', 0, 0));
      d.setCellPicturePropertiesByPath(0, t.paraIdx, JSON.stringify(path), r.controlIdx, '{"treatAsChar":true}');
    }
    if (p) d.insertPageBreak(0, at, 0);
  }
  try { return d.exportHwpx(); } finally { d.free(); }
}

export function makeDocs(HwpDocument, blankBytes, mb = 30) {
  const blank = () => new HwpDocument(blankBytes(HwpDocument, 'hwpx'));
  const count = 12, size = [1500, 1000], one = pattern(...size, 1).length, scale = Math.sqrt((mb * 1048576) / count / one), px = size.map((v) => Math.round(v * scale));
  const photos = Array.from({ length: count }, (_, i) => [words(i, 5), [pattern(...px, i + 1), 39600, 26400, px], words(i + 2, 1)]).flat();
  const a = pattern(600, 400, 3), see = pattern(400, 400, 5, { alpha: true }), small = (props) => [a, 18000, 12000, [600, 400], props];
  const looks = [
    '그림이 앞과 같은지 견주는 문서입니다. 사진마다 놓는 방법이 다릅니다.', small(), small({ cropLeft: 9000, cropTop: 6000, cropRight: 6000, cropBottom: 3000 }), small({ brightness: 30, contrast: -20 }),
    small({ effect: 'GrayScale' }), small({ effect: 'BlackWhite' }), small({ rotationAngle: 30 }), small({ transparency: 50 }), [see, 14000, 14000, [400, 400]], [pattern(1800, 1200, 7), 30000, 20000, [1800, 1200]], words(0, 8),
  ];
  return { 'photos.hwpx': build(blank(), photos), ...(mb >= 10 ? { 'heavy.hwpx': buildHeavy(blank(), mb) } : {}), 'looks.hwpx': build(blank(), looks) };
}

export async function loadEngine(root) {
  const at = (p) => pathToFileURL(path.join(root, p)).href;
  const { default: init, HwpDocument } = await import(at('vendor/rhwp-core/rhwp.js'));
  await init({ module_or_path: fs.readFileSync(path.join(root, 'vendor/rhwp-core/rhwp_bg.wasm')) });
  return { HwpDocument, blankBytes: (await import(at('src/sample-content.js'))).blankBytes };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const [dir, mb = '30'] = process.argv.slice(2);
  if (!dir) { console.log('node tools/perf/make-doc.mjs <나올 폴더> [사진 용량 MB]'); process.exit(1); }
  const { HwpDocument, blankBytes } = await loadEngine(path.resolve(import.meta.dirname, '../..'));
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, bytes] of Object.entries(makeDocs(HwpDocument, blankBytes, Number(mb)))) { fs.writeFileSync(path.join(dir, name), bytes); console.log(`${name} ${(bytes.length / 1048576).toFixed(1)}MB`); }
}
