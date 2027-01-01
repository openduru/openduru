// 파워포인트 문서를 읽고 고치는 일꾼. 남이 만든 파일은 여기서만 풀고, 멈추면 일꾼째 버린다.
import init, { Deck } from '../../vendor/openduru-slides/slides.js';
import wasmUrl from '../../vendor/openduru-slides/slides_bg.wasm?url';
import { serve } from './jobs.js';

let ready = null; const jobs = serve(Deck);
onmessage = async ({ data }) => {
  const { id, op, args } = data;
  try { await (ready ||= init({ module_or_path: wasmUrl })); const ok = jobs(op, args); postMessage({ id, ok }, ok instanceof Uint8Array ? [ok.buffer] : []); } catch (e) {
    postMessage({ id, error: e?.code ? { code: e.code, message: e.message } : { code: 'crash', message: String(e?.message || e) } });
  }
};
