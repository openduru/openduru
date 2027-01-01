// PDF 쪽 목록: "어느 파일의 몇 쪽을 몇 도 돌려서" 를 차례대로 든다. 원본은 그대로 두고 이 목록만 고친다.
// 고치기 전 목록을 쌓아 두어 저장하기 전이든 뒤든 되돌릴 수 있다.
const LIMIT = 100;

export class PageList {
  entries = []; // { src, page, rot, crop?, marks?, ocr?, edits? }  rot: 사용자가 더 돌린 각도, crop: 남길 자리, marks: 얹은 표시, ocr: 스캔에서 읽은 글, edits: 있는 글을 고친 것(retext.js). 안의 값은 고치지 말고 새것으로 바꾼다
  forms = {}; // { src번호: { 양식 칸 이름: 값 } }
  selected = new Set();
  /** edits는 고칠 때마다 늘어, 저장하는 동안 더 고쳤는지 알 수 있다 */
  edits = 0;
  #past = []; #future = []; #saved = '[[],{}]';

  #key() { return JSON.stringify([this.entries, this.forms]); }
  /** 저장하지 않은 고친 내용이 있는가. 되돌려서 저장한 때의 모습이 되면 없는 것으로 본다. false로 두면 지금 모습을 저장한 것으로 친다 */
  get dirty() { return this.#key() !== this.#saved; }
  set dirty(on) { if (on) this.#saved = ''; else this.#saved = this.#key(); }

  /** 되돌리기 한 번에 돌아올 고치기 */
  change(fn) { this.#change(fn); }
  /** 쪽마다 새 값을 넣는다. map: Map(쪽 번호 → { marks } 또는 { crop }) */
  patch(map) {
    this.#change(() => { for (const [i, v] of map) { const e = { ...this.entries[i], ...v }; for (const k of Object.keys(v)) if (v[k] == null || v[k].length === 0) delete e[k]; this.entries[i] = e; } });
  }
  #change(fn) {
    const before = { entries: this.entries.map((e) => ({ ...e })), forms: this.forms };
    if (!this.touched) { this.touched = true; this.onFirst?.(); }
    fn();
    this.#past.push(before);
    if (this.#past.length > LIMIT) this.#past.shift();
    this.#future = [];
    this.edits += 1;
  }
  get canUndo() { return this.#past.length > 0; }
  get canRedo() { return this.#future.length > 0; }
  #swap(from, to) {
    if (!from.length) return false;
    to.push({ entries: this.entries, forms: this.forms });
    ({ entries: this.entries, forms: this.forms } = from.pop());
    this.selected.clear();
    this.edits += 1;
    return true;
  }
  undo() { return this.#swap(this.#past, this.#future); }
  redo() { return this.#swap(this.#future, this.#past); }

  pageCount() { return this.entries.length; }
  picked() { return [...this.selected].sort((a, b) => a - b); }

  rotate(indices, delta) {
    this.#change(() => { for (const i of indices) this.entries[i].rot = (this.entries[i].rot + delta + 360) % 360; });
  }

  remove(indices) {
    const set = new Set(indices);
    this.#change(() => { this.entries = this.entries.filter((_, i) => !set.has(i)); });
    this.selected.clear();
  }

  move(from, to) {
    if (from === to) return;
    this.#change(() => { const [e] = this.entries.splice(from, 1); this.entries.splice(to, 0, e); });
    this.selected.clear();
  }

  /** 쪽들을 at번째 자리 앞에 넣는다(0: 맨 앞, 쪽 수: 맨 뒤) */
  insert(list, at = this.entries.length) {
    if (!list.length) return;
    this.#change(() => this.entries.splice(Math.min(Math.max(0, at), this.entries.length), 0, ...list));
    this.selected.clear();
  }
}
