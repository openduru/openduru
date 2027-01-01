// 엑셀 파일을 읽는 일꾼. 남이 만든 파일은 여기서만 풀고, 멈추면 일꾼째 버린다.
import init, { Book } from '../../vendor/openduru-sheet/sheet.js';
import wasmUrl from '../../vendor/openduru-sheet/sheet_bg.wasm?url';
import { cutShort } from './model.js';

let ready = null, book = null;
const jobs = {
  open({ bytes, password }) { book?.free(); book = null; book = new Book(bytes, password ?? undefined); return JSON.parse(book.sheets()); },
  sheet({ at }) { return JSON.parse(book.sheet(at) || 'null'); },
  partial() { return cutShort(book); },
  image({ sheet, at }) { const r = book.image(sheet, at); return r ? { mime: r[0], bytes: r[1] } : null; },
};
onmessage = async ({ data }) => {
  const { id, op, ...rest } = data;
  try { await (ready ||= init({ module_or_path: wasmUrl })); postMessage({ id, ok: jobs[op](rest) }); } catch (e) {
    const dead = e instanceof WebAssembly.RuntimeError || e instanceof RangeError;
    postMessage({ id, dead, error: { code: e?.code || (dead ? 'crash' : 'damaged'), message: String(e?.message || e) } });
  }
};
