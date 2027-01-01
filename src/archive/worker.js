// 압축을 푸는 일꾼. 남이 만든 파일은 여기서만 풀고, 멈추면 일꾼째 버린다. 파일이나 폴더에는 손대지 않는다.
import init, { Archive, Packer } from '../../vendor/openduru-archive/archive.js';
import wasmUrl from '../../vendor/openduru-archive/archive_bg.wasm?url';

let ready = null, arc = null, packer = null;
const start = () => (ready ||= init({ module_or_path: wasmUrl }));
const jobs = {
  open({ parts, name, password, one, all, charset = '' }) {
    arc?.free(); arc = null;
    arc = new Archive(parts, name, password ?? undefined, one, all, charset);
    return { ok: { format: arc.format, cut: arc.cut, solid: arc.solid, entries: arc.list() } };
  },
  each({ want, password }, id) {
    arc.each(new Uint32Array(want), password ?? undefined, (i, bytes, e) => {
      postMessage({ id, one: i, bytes, error: e ? { code: e.code, message: e.message } : null }, bytes ? [bytes.buffer] : []);
      return true;
    });
    return { ok: true };
  },
  packStart({ kind, level, password, oldLock }) { packer?.free(); packer = new Packer(kind, level, password ?? undefined, oldLock); return { ok: true }; },
  packAdd({ name, bytes, when }) { packer.add(name, bytes ?? undefined, new Float64Array(when)); return { ok: true }; },
  packEnd() { const b = packer.finish(); packer.free(); packer = null; return { ok: b, move: [b.buffer] }; },
};
onmessage = async ({ data }) => {
  const { id, op, ...rest } = data;
  try {
    await start();
    const { ok, move = [] } = jobs[op](rest, id);
    postMessage({ id, ok }, move);
  } catch (e) {
    // 엔진이 스스로 멈춘 것(메모리 모자람 따위)은 이 일꾼을 더 쓸 수 없다
    const dead = e instanceof WebAssembly.RuntimeError || e instanceof RangeError;
    postMessage({ id, dead, error: { code: e?.code || (dead ? 'crash' : 'damaged'), message: String(e?.message || e) } });
  }
};
