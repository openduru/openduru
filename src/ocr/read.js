// 글자 읽기: 앱 안의 자료로 이 기기에서만 읽는다. 결과는 줄마다 낱말 [[글, x, y, 폭, 높이], …] (그림 px)
// 그래픽 가속(WebGPU)으로 읽고, 안 되거나 도중에 멈추면 CPU로 처음부터 다시 읽는다
import { inOrder } from './boxes.js';
import { isMobileApp } from '../platform.js';

let team = null, seq = 0, busy = 0, rest = 0, noGpu = false, queue = Promise.resolve();
const BAD = '글자를 읽지 못했습니다.', LONG = 60000;
function hire() {
  const waits = new Map(), w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }), fail = (e) => { for (const x of waits.values()) x.no(e); waits.clear(); };
  w.onmessage = ({ data }) => { const x = waits.get(data.id); if (!x) return; if (data.part != null) { x.tell(data.part); return; } waits.delete(data.id); if (data.error) x.no(new Error(data.error)); else x.ok(data.ok); };
  w.onerror = (e) => fail(new Error(e.message || BAD));
  return { ask: (op, args, tell = () => {}) => new Promise((ok, no) => { const id = ++seq; waits.set(id, { ok, no, tell }); w.postMessage({ id, op, args }); }), end: () => { w.terminate(); fail(new Error(BAD)); } };
}
function drop() { const t = team; team = null; t?.then((x) => x.all.forEach((w) => w.end()), () => {}); }
/** 일꾼을 켠다: 그래픽 가속이면 하나, CPU면 넷까지(휴대폰은 하나) */
async function start() {
  const base = new URL('./', document.baseURI).href;
  if (!noGpu) { const w = hire(); try { const got = await within(w.ask('open', { base, want: true, find: true })); if (got.gpu) return { gpu: true, all: [w] }; } catch (e) { console.warn('그래픽 가속', e); } w.end(); noGpu = true; }
  const n = isMobileApp() ? 1 : Math.max(1, Math.min(4, Math.floor((navigator.hardwareConcurrency || 2) / 2))), all = Array.from({ length: n }, hire);
  try { await Promise.all(all.map((w, i) => w.ask('open', { base, find: i === 0 }))); return { gpu: false, all }; } catch (e) { all.forEach((w) => w.end()); throw e; }
}
/** 그래픽 장치가 대답하지 않으면 기다리지 않는다 */
const within = (p) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error('오래 걸림')), LONG); })]).finally(() => clearTimeout(t)); };

async function once(src, side, onPart) {
  const { gpu, all } = await (team ||= start().catch((e) => { team = null; throw e; })), bmp = await createImageBitmap(src), wait = gpu ? within : (p) => p;
  try {
    const quads = await wait(all[0].ask('find', { bmp, side })), long = (q) => Math.max(320, 48 * Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]) / Math.max(1, Math.hypot(q[3][0] - q[0][0], q[3][1] - q[0][1])));
    const parts = all.map(() => ({ quads: [], long: 0, done: 0 })); for (const q of quads.sort((a, b) => long(b) - long(a))) { const p = parts.reduce((a, b) => (b.long < a.long ? b : a)); p.quads.push(q); p.long += long(q); } // 긴 줄부터 덜 바쁜 일꾼에게
    const got = await wait(Promise.all(parts.map((p, i) => (p.quads.length ? all[i].ask('lines', { bmp, quads: p.quads }, (n) => { p.done = n; onPart(parts.reduce((s, x) => s + x.done, 0) / quads.length); }) : [])))); return inOrder(got.flat()).map((l) => l.words);
  } catch (e) { drop(); if (!gpu) throw e; console.warn('그래픽 가속', e); noGpu = true; return once(src, side, onPart); } finally { bmp.close(); }
}
/** src: 캔버스나 ImageBitmap. side: 글줄을 찾을 때 볼 긴 변(px). 한 번에 한 장씩 읽는다 */
export function readText(src, { side = 1280, onPart = () => {} } = {}) {
  busy++; clearTimeout(rest);
  const job = queue.then(() => once(src, side, onPart)).catch((e) => { console.warn('글자 읽기', e); throw new Error(BAD); }).finally(() => { if (!--busy) rest = setTimeout(drop, LONG); }); // 안 쓰면 메모리를 돌려준다
  queue = job.catch(() => {}); return job;
}
/** 지금 무엇으로 읽는지(시험용): 'gpu' | 'cpu 4' */
export const how = async () => { const t = await team; return t ? (t.gpu ? 'gpu' : `cpu ${t.all.length}`) : null; };
