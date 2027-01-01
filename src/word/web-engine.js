// 워드 엔진을 일꾼으로 띄운다. 윈도우 앱은 엔진을 프로세스로 띄우므로(src-tauri/src/docx.rs) 묶을 때 이 파일을 뺀다(vite.config.js).
import { workerEngine } from '../engine-session.js';

/** make: 시험에서 바꿔 끼울 일꾼 */
export async function webEngine(make = () => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })) {
  const w = workerEngine(make), ask = (op, args) => w.ask(op, args).catch((e) => { throw e.code === 'crash' ? new Error('DEAD') : e; });
  try { await ask('start', { fonts: new URL('fonts/subst/', document.baseURI).href, name: crypto.randomUUID?.() || String(Math.random()) }); } catch (e) { w.close(); throw e; }
  return { call: (bytes) => ask('call', { bytes }), close: () => w.close() };
}
