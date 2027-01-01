// 휴대폰에서 열어 둔 파일들. 보고 있는 것은 화면(main.js의 doc)에 있고, 나머지는 여기에 넣어 둔다. 화면(DOM)을 모른다.
export const MANY = 8, HEAVY = 160 * 1024 * 1024; // 파일 수와 크기의 한도. 넘으면 고치지 않은 것부터 닫는다

export class Shelf {
  constructor() { this.list = []; this.now = 0; this.last = 0; this.turn = 0; }
  /** 새로 연 것을 올린다. what: { name, uri, size } → 번호 */
  add(what) { const e = { ...what, id: ++this.last, seen: ++this.turn, put: null }; this.list.push(e); this.now = e.id; return e.id; }
  get(id) { return this.list.find((e) => e.id === id) || null; }
  /** 보던 것을 넣어 둔다. put: 화면이 다시 펼 때 쓸 것 { kind, adapter, … } */
  park(put) { const e = this.get(this.now); if (e) Object.assign(e, { put, seen: ++this.turn }); this.now = 0; }
  /** 넣어 둔 것을 꺼낸다 */
  take(id) { const e = this.get(id), { put } = e; Object.assign(e, { put: null, seen: ++this.turn }); this.now = id; return put; }
  drop(id) { this.list = this.list.filter((e) => e.id !== id); if (this.now === id) this.now = 0; }
  /** 마지막으로 보던 것 */
  recent() { return this.list.filter((e) => e.put).sort((a, b) => b.seen - a.seen)[0] || null; }
  unsaved() { return this.list.filter((e) => e.put?.adapter?.dirty); }
  /** 이미 연 파일. 주소를 모르면(다른 앱이 건넨 것) 이름과 크기로, 고치지 않은 것만 */
  same({ name, uri, size }, now = null) { return this.list.find((e) => (uri ? e.uri === uri : e.name === name && e.size === size && !(e.put || now)?.adapter?.dirty && !(e.put || now)?.fresh)) || null; }
  /** size만큼 더 열려면 닫을 것들. 고친 것은 닫지 않는다 → { drop, full: 그래도 자리가 없다 } */
  room(size = 0) {
    const free = this.list.filter((e) => e.put && !e.put.adapter?.dirty && !e.put.fresh).sort((a, b) => !!b.uri - !!a.uri || a.seen - b.seen), drop = []; let n = this.list.length, all = this.list.reduce((s, e) => s + (e.size || 0), 0) + size;
    while (free.length && (n >= MANY || all > HEAVY)) { const e = free.shift(); drop.push(e); n--; all -= e.size || 0; }
    return { drop, full: n >= MANY };
  }
}
