// 고치던 PDF를 그대로 담는 복구 사본. 저장할 PDF를 만들지 않고 원본 바이트와 고친 목록(쪽, 표시, 양식)을 함께 적는다.
// 만드는 데 거의 시간이 들지 않고, 되살린 뒤에도 표시를 옮기거나 지울 수 있다. 가리지 않은 '가릴 곳'도 잃지 않는다.
const MARK = 'DURUPDF1';
/** a: { sources, entries, forms, images } → Uint8Array */
export function pack({ sources, entries, forms, images }) {
  const parts = [...sources.map((s) => s.bytes), ...[...images.values()].map((v) => v.bytes)];
  const head = new TextEncoder().encode(JSON.stringify({ entries, forms, sources: sources.map((s) => ({ name: s.name, took: s.took, size: s.bytes.length })), images: [...images].map(([id, v]) => ({ id, size: v.bytes.length })) }));
  const out = new Uint8Array(12 + head.length + parts.reduce((n, p) => n + p.length, 0));
  out.set(new TextEncoder().encode(MARK)); new DataView(out.buffer).setUint32(8, head.length, true); out.set(head, 12);
  let at = 12 + head.length; for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
/** pack한 것 → { entries, forms, sources: [{ name, took, bytes }], images: [{ id, bytes }] }. 모양이 다르거나 끝이 잘렸으면 던진다 */
export function unpack(b) {
  const bad = () => new Error('복구 사본을 읽지 못했습니다.'); if (b.length < 12 || new TextDecoder().decode(b.subarray(0, 8)) !== MARK) throw bad();
  let at = 12 + new DataView(b.buffer, b.byteOffset).getUint32(8, true), s; try { s = JSON.parse(new TextDecoder().decode(b.subarray(12, at))); } catch { throw bad(); }
  const take = (list) => list.map(({ size, ...x }) => { if (at + size > b.length) throw bad(); const bytes = b.slice(at, at + size); at += size; return { ...x, bytes }; });
  return { entries: s.entries, forms: s.forms, sources: take(s.sources), images: take(s.images) };
}
