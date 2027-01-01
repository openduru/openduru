// 사진 한 장에서 얼굴 자리를 찾는다. 큰 얼굴과 작은 얼굴을 모두 찾으려고 세 크기로 본다.
import { canvasOf, shrinkTo } from './draw.js';
let worker = null, seq = 0;
const waits = new Map();
function ask(msg, move) {
  worker ||= Object.assign(new Worker(new URL('./faces-worker.js', import.meta.url), { type: 'module' }), {
    onmessage: ({ data }) => { const w = waits.get(data.id); waits.delete(data.id); if (data.error) w?.[1](new Error(data.error)); else w?.[0](data.faces); },
    onerror: (e) => { for (const w of waits.values()) w[1](new Error(e.message || '얼굴 찾기를 켜지 못했습니다')); waits.clear(); worker = null; },
  });
  return new Promise((ok, no) => { const id = ++seq; waits.set(id, [ok, no]); worker.postMessage({ id, ...msg }, move); });
}
/** 겹친 것은 확실한 쪽 하나로 */
export function unique(all) {
  const keep = [];
  for (const f of all.sort((a, b) => b[4] - a[4])) {
    if (!keep.some((k) => { const w = Math.min(f[0] + f[2], k[0] + k[2]) - Math.max(f[0], k[0]), h = Math.min(f[1] + f[3], k[1] + k[3]) - Math.max(f[1], k[1]); return w > 0 && h > 0 && w * h > 0.4 * Math.min(f[2] * f[3], k[2] * k[3]); })) keep.push(f);
  }
  return keep;
}
/** src: 캔버스나 ImageBitmap → [[x, y, w, h, 확실한 정도]] (src의 px) */
export async function findFaces(src, least = 0.6) {
  const long = Math.max(src.width, src.height), sizes = [320, 832, 1920].filter((s, i) => !i || s < long * 1.5), all = [];
  for (const s of sizes) {
    const k = Math.min(s / long, 2), w = Math.max(1, Math.round(src.width * k)), h = Math.max(1, Math.round(src.height * k)), W = Math.ceil(w / 32) * 32, H = Math.ceil(h / 32) * 32;
    const small = shrinkTo(src, w, h), c = canvasOf(W, H), g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(small, 0, 0); const px = new Uint8Array(g.getImageData(0, 0, W, H).data.buffer); if (small !== src) small.width = 0; c.width = 0;
    for (const f of await ask({ w: W, h: H, px, least }, [px.buffer])) all.push([f[0] / k, f[1] / k, f[2] / k, f[3] / k, f[4]]);
  }
  return unique(all);
}
