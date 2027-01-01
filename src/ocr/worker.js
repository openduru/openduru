// 사진과 스캔의 글자를 읽는 일꾼. PaddleOCR의 한국어 자료(PP-OCRv5)를 ONNX Runtime으로 돌린다. 그림은 이 안에서만 쓰고 남기지 않는다.
// 하는 일: open(켜기) → find(글줄 자리 찾기) → lines(글줄 읽기). 그래픽 가속이 되면 일꾼 하나, 안 되면 read.js가 여러 일꾼에게 글줄을 나눠 준다
import { canGpu, ort, wasm } from './runtime.js';
import { cropOf, decode, findBoxes, packs, toWords, unpack } from './boxes.js';

ort.env.wasm.wasmPaths = { wasm }; ort.env.wasm.numThreads = 1; ort.env.logLevel = 'error';
let det = null, rec = null, keys = null, gpu = false;
const pixels = (w, h, draw) => { const c = new OffscreenCanvas(w, h), g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; draw(g); const d = g.getImageData(0, 0, w, h).data; c.width = 0; return d; };
/** 색 셋을 B, G, R 차례의 세 겹으로 x의 base부터 적는다. wide: 한 줄의 폭(남는 곳은 0) */
const planes = (x, base, px, w, h, wide, mean, std) => { for (let c = 0; c < 3; c++) for (let r = 0; r < h; r++) for (let q = 0; q < w; q++) x[base + (c * h + r) * wide + q] = (px[(r * w + q) * 4 + 2 - c] / 255 - mean[c]) / std[c]; };
const run = async (s, x, dims) => { const t = new ort.Tensor('float32', x, dims), y = Object.values(await s.run({ [s.inputNames[0]]: t }))[0], data = await y.getData(); return { data, dims: y.dims }; };

/** 정해 둔 무늬를 넣어 CPU로 낸 값(public/ocr/check.json)과 같은지 본다. 그래픽 장치가 틀리게 셈하면 이름을 놓치고도 모른다 */
const wave = (n) => Float32Array.from({ length: n }, (_, i) => Math.sin(i * 0.013) * Math.cos(i * 0.00071));
/** 글줄처럼 보이는 획 무늬(찾기 자료는 물결에는 대답하지 않는다) */
const strokes = () => { const x = new Float32Array(3 * 320 * 320).fill(2); for (let c = 0; c < 3; c++) for (let r = 0; r < 320; r++) for (let q = 40; q < 280; q++) if (r % 80 > 29 && r % 80 < 52 && ((q * 7 + r * 3) % 23 < 8 || (q % 24 < 3)) && q % 24 < 19) x[(c * 320 + r) * 320 + q] = -2; return x; };
const some = (d) => Array.from({ length: 16 }, (_, i) => { const n = Math.floor(d.length / 16); let m = 0; for (let k = i * n; k < (i + 1) * n; k++) if (d[k] > m) m = d[k]; return m; });
async function sample() { return [...some((await run(det, strokes(), [1, 3, 320, 320])).data), ...some((await run(rec, wave(3 * 48 * 320), [1, 3, 48, 320])).data)]; }

const does = {
  /** want: 그래픽 가속을 써 볼까. find: 글줄도 찾는 일꾼인가 → { gpu } */
  async open({ base, want, find }) {
    const get = async (n) => { const r = await fetch(`${base}ocr/${n}`); if (!r.ok) throw new Error('글자 읽기 자료를 읽지 못했습니다.'); return r; };
    const open = async (n) => ort.InferenceSession.create(unpack(await (await get(n)).arrayBuffer()), { executionProviders: [gpu ? 'webgpu' : 'wasm'], graphOptimizationLevel: 'all', logSeverityLevel: 3 });
    if (want) { const a = canGpu && (await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' })); if (!a || a.info?.isFallbackAdapter || a.isFallbackAdapter) return { gpu: false }; gpu = true; ort.env.webgpu.powerPreference = 'high-performance'; }
    if (find) det = await open('det.bin'); rec = await open('rec.bin'); keys = (await (await get('keys.txt')).text()).split('\n').concat(' ');
    if (gpu) { const same = await (await get('check.json')).json(), got = await sample(); if (got.some((v, i) => !(Math.abs(v - same[i]) < 0.03))) throw new Error('그래픽 가속의 셈이 다릅니다.'); }
    return { gpu };
  },
  sample,
  async find({ bmp, side }) {
    const { width: W, height: H } = bmp, k = Math.min(1, side / Math.max(W, H)), [w, h] = [W, H].map((v) => Math.max(32, Math.round(v * k / 32) * 32)), x = new Float32Array(w * h * 3);
    planes(x, 0, pixels(w, h, (g) => g.drawImage(bmp, 0, 0, w, h)), w, h, w, [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]);
    return findBoxes((await run(det, x, [1, 3, h, w])).data, w, h).map((q) => q.map(([a, b]) => [a * W / w, b * H / h]));
  },
  async lines({ bmp, quads }, tell) {
    const lines = []; let done = 0;
    // 그래픽 가속은 크기가 새로 나올 때마다 준비가 필요해, 폭을 160씩 맞추고 같은 폭끼리 여덟 줄씩 묶는다
    for (const set of packs(quads.map((q) => cropOf(q)).filter(Boolean), gpu ? { step: 160, most: 8 } : {})) {
      const room = set[0].room, one = 3 * 48 * room, x = new Float32Array(set.length * one);
      set.forEach((j, i) => planes(x, i * one, pixels(j.wide, 48, (g) => { g.setTransform(...j.turn); g.drawImage(bmp, 0, 0); }), j.wide, 48, room, [0.5, 0.5, 0.5], [0.5, 0.5, 0.5]));
      const { data, dims: [, T, C] } = await run(rec, x, [set.length, 3, 48, room]);
      set.forEach((j, i) => { const words = toWords(decode(data.subarray(i * T * C, (i + 1) * T * C), T, C, keys, j.wide / room), j.quad); if (words.length) lines.push({ quad: j.quad, words }); });
      done += set.length; tell(done);
    }
    return lines;
  },
};
self.onmessage = async ({ data: { id, op, args } }) => {
  try { const ok = await does[op](args, (part) => postMessage({ id, part })); postMessage({ id, ok }); } catch (e) { console.warn('글자 읽기', e); postMessage({ id, error: String(e?.message || e) }); } finally { args?.bmp?.close?.(); }
};
