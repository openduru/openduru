// 앱의 엔진 프로세스가 없는 곳(안드로이드와 웹)에서 워드 엔진(engines/word-web)을 돌리는 일꾼. 문서마다 하나씩 띄우고, 멈추면 일꾼째 버린다.
import init, { Word } from '../../vendor/openduru-word/word.js';
import wasmUrl from '../../vendor/openduru-word/word_bg.wasm?url';

// 엔진은 배치하다가 글꼴이 필요해지면 그 자리에서 읽는다. 일꾼 안이라 기다려도 화면은 멈추지 않는다
let fonts = '';
globalThis.duruFont = (name) => {
  if (!/^OpenDuru\w+-(Regular|Bold)$/.test(name)) return undefined;
  const r = new XMLHttpRequest(); r.open('GET', `${fonts}${name}.woff2`, false); r.responseType = 'arraybuffer';
  try { r.send(); } catch { return undefined; }
  return r.status === 200 || (r.status === 0 && r.response?.byteLength) ? new Uint8Array(r.response) : undefined;
};

let word = null;
onmessage = async ({ data: { id, op, args } }) => {
  try {
    if (!word) { fonts = args.fonts; await init({ module_or_path: wasmUrl }); word = new Word(args.name); }
    if (op === 'start') { postMessage({ id, ok: true }); return; }
    const ok = word.ask(args.bytes); postMessage({ id, ok }, [ok.buffer]);
  } catch (e) { postMessage({ id, error: { code: 'crash', message: String(e?.message || e) } }); }
};
