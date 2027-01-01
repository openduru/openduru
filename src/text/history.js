// 텍스트 편집의 되돌리기. 웹 화면의 되돌리기는 칸을 가리지 않고 이어져 다른 탭의 글까지 되돌리므로 쓰지 않는다. 화면(DOM)을 모른다.
const MOST = 2000, SOON = 1200;
/** 달라진 한 토막 { at, del, ins } */
export function diff(a, b) {
  let s = 0; const most = Math.min(a.length, b.length); while (s < most && a.charCodeAt(s) === b.charCodeAt(s)) s++;
  let e = 0; while (e < most - s && a.charCodeAt(a.length - 1 - e) === b.charCodeAt(b.length - 1 - e)) e++;
  return { at: s, del: a.slice(s, a.length - e), ins: b.slice(s, b.length - e) };
}
export class History {
  constructor(text) { this.reset(text); }
  reset(text) { Object.assign(this, { text, done: [], undone: [], mark: 0, last: 0 }); }
  /** 저장한 때와 글이 다른가 */
  get changed() { return this.mark !== this.done.length; }
  saved() { this.mark = this.done.length; this.last = 0; }
  /** 바뀐 글을 넣는다. was·now: 앞뒤의 고른 자리 [처음, 끝] → 바뀌었나 */
  push(text, was, now, time = Date.now()) {
    const d = diff(this.text, text); if (!d.del && !d.ins) return false;
    const p = this.done.at(-1), one = d.ins.length + d.del.length < 4 && !/\n/.test(d.ins + d.del);
    this.text = text;
    if (this.undone.length) { if (this.mark > this.done.length) this.mark = -1; this.undone = []; this.last = 0; }
    if (one && p && time - this.last < SOON && this.mark !== this.done.length) { // 이어서 친 글은 한 번에 되돌린다
      if (!d.del && p.at + p.ins.length === d.at && !(/\s$/.test(p.ins) && /^\S/.test(d.ins))) { p.ins += d.ins; p.now = now; this.last = time; return true; }
      if (!d.ins && !p.ins && d.at + d.del.length === p.at) { p.at = d.at; p.del = d.del + p.del; p.now = now; this.last = time; return true; }
    }
    this.done.push({ ...d, was, now }); this.last = one ? time : 0;
    if (this.done.length > MOST) { this.done.shift(); this.mark = this.mark > 0 ? this.mark - 1 : -1; }
    return true;
  }
  /** → 고칠 토막 { at, n(지울 글자 수), ins, sel } 또는 null */
  undo() { const s = this.done.pop(); if (!s) return null; this.undone.push(s); return this.put(s.at, s.ins.length, s.del, s.was); }
  redo() { const s = this.undone.pop(); if (!s) return null; this.done.push(s); return this.put(s.at, s.del.length, s.ins, s.now); }
  put(at, n, ins, sel) { this.last = 0; this.text = this.text.slice(0, at) + ins + this.text.slice(at + n); return { at, n, ins, sel }; }
}
