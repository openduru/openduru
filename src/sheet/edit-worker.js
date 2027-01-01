// 엑셀 파일을 고치고 셈하는 일꾼. 처음 고칠 때 띄운다. 멈추면 일꾼째 버린다.
import init, { EditBook } from '../../vendor/openduru-sheet-edit/edit.js';
import wasmUrl from '../../vendor/openduru-sheet-edit/edit_bg.wasm?url';
import { serve } from './edit-jobs.js';

let ready = null; const jobs = serve(EditBook);
onmessage = async ({ data }) => {
  const { id, op, args } = data;
  try { await (ready ||= init({ module_or_path: wasmUrl })); const ok = jobs(op, args); postMessage({ id, ok }, ok instanceof Uint8Array ? [ok.buffer] : []); } catch (e) {
    postMessage({ id, error: e?.code ? { code: e.code, message: e.message } : { code: 'crash', message: String(e?.message || e) } });
  }
};
