// 얼굴 찾기 엔진을 화면과 따로 돌린다. 사진은 이 안에서만 쓰고 어디에도 남기지 않는다.
import url from '../../vendor/openduru-faces/faces.wasm?url';
let x = null;
self.onmessage = async ({ data: { id, w, h, px, least } }) => {
  try {
    if (!x) x = (await WebAssembly.instantiate(await (await fetch(url)).arrayBuffer(), {})).instance.exports;
    const most = 500, p = x.room(px.length), out = x.room(most * 20);
    new Uint8Array(x.memory.buffer).set(px, p);
    const n = x.faces(p, w, h, least, out, most), v = new Float32Array(x.memory.buffer.slice(out, out + n * 20));
    self.postMessage({ id, faces: Array.from({ length: n }, (_, i) => [...v.subarray(i * 5, i * 5 + 5)]) });
  } catch (e) { x = null; self.postMessage({ id, error: String(e?.message || e) }); }
};
