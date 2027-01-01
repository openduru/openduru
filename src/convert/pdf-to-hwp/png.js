// RGBA 점 → PNG. 화면 없이도(시험에서도) 돌게 직접 쓴다.
import { crc32 } from '../../tools/zip.js';

async function zlib(data) {
  const s = new Blob([data]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
function chunk(type, data) {
  const out = new Uint8Array(12 + data.length), v = new DataView(out.buffer);
  v.setUint32(0, data.length); for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8); v.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}
export async function encodePng(rgba, w, h) {
  let alpha = false; for (let i = 3; i < w * h * 4; i += 4) if (rgba[i] !== 255) { alpha = true; break; }
  const n = alpha ? 4 : 3, row = w * n, raw = new Uint8Array((row + 1) * h);
  for (let y = 0; y < h; y++) {
    const o = y * (row + 1); raw[o] = 1; // 왼쪽 점과의 차이로 적으면 잘 눌린다
    for (let x = 0; x < w; x++) for (let k = 0; k < n; k++) { const a = rgba[(y * w + x) * 4 + k], b = x ? rgba[(y * w + x - 1) * 4 + k] : 0; raw[o + 1 + x * n + k] = a - b; }
  }
  const head = new Uint8Array(13), v = new DataView(head.buffer); v.setUint32(0, w); v.setUint32(4, h); head[8] = 8; head[9] = alpha ? 6 : 2;
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', await zlib(raw)), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
