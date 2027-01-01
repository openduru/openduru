// 이름을 붙여 등록한 내 용지. 이 PC에만 남는다(문서에는 크기만 적힌다)
const KEY = 'openduru.papers';
/** [{ name, w, h }] (HWPUNIT) */
export function myPapers() {
  try { return JSON.parse(localStorage.getItem(KEY) || '[]').filter((p) => p && p.name && p.w > 0 && p.h > 0); } catch { return []; }
}
const save = (list) => { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* 저장 못 함 */ } };
export const addPaper = (p) => save([...myPapers().filter((x) => x.name !== p.name), p]);
export const dropPaper = (name) => save(myPapers().filter((p) => p.name !== name));
