// 엑셀 고치기의 속: 엔진에 시키고, 바뀐 칸을 보고 있는 시트에 옮기고, 되돌리기를 센다. 화면(DOM)을 모른다.
import { EngineSession, workerEngine } from '../engine-session.js';
import { check, hasHead, moves, order, readCells, region, swap, swaps } from './sort.js';
import { filterArea, grown, plan, readFilter } from './filter.js';
import { koreanEntry } from './typed.js';
import { addPicture, changePicture, setNote } from './parts.js';

/** 보기 엔진이 다 읽지 못한 파일. 안 보이는 값을 덮어쓸 수 있어 고치지 않는다 */
export const PART = '칸이 너무 많아 일부만 표시하며, 고칠 수 없습니다.';
/** 한 번에 고치는 칸의 한도. 엔진의 한도와 같다 */
export const MOST = 50000;
const spawnWorker = () => workerEngine(() => new Worker(new URL('./edit-worker.js', import.meta.url), { type: 'module' }));
const WHY = {
  locked: '보호된 시트의 잠긴 칸은 고칠 수 없습니다.',
  many: '한 번에 5만 칸까지 할 수 있습니다.', damaged: '보기만 할 수 있는 파일입니다.',
};
const why = (e) => WHY[e.code] || (e.code === 'crash' ? e.message : reason(e.message || ''));
/** 엔진이 안 된다고 한 까닭을 우리말로 */
function reason(m) {
  if (/chart|drawing/i.test(m)) return '차트에서 쓰는 시트에는 줄이나 열을 넣거나 지울 수 없습니다.';
  if (/pivot/i.test(m)) return '피벗 표가 있는 곳은 바꿀 수 없습니다.';
  if (/array formula/i.test(m)) return '배열 수식의 일부만 바꿀 수 없습니다.';
  if (/merge/i.test(m)) return '합친 칸이 있는 곳은 바꿀 수 없습니다.';
  if (/table/i.test(m)) return '엑셀 표가 있는 곳은 바꿀 수 없습니다.';
  if (/already exists|duplicate/i.test(m)) return '같은 이름의 시트가 있습니다.';
  if (/sheet name/i.test(m)) return '쓸 수 없는 글자가 있거나 31자를 넘는 이름입니다.';
  if (/last (visible )?sheet|only sheet/i.test(m)) return '마지막 시트는 지울 수 없습니다.';
  return '이 파일에서는 할 수 없는 작업입니다.';
}
export const serialNow = (d = new Date()) => (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()) - Date.UTC(1899, 11, 30)) / 864e5;

/**
 * file: 연 파일의 내용, ext: 'xlsx' | 'xlsm', names: 보기 엔진이 준 시트 이름(차례가 같아야 고친다)
 * sheetOf(at): 지금 보고 있는 시트 모델 | null, reload(bytes): 파일을 통째로 다시 읽게 한다
 * fit(바뀐 칸들, 친 것인지): 줄 높이·칸 너비를 글에 맞추고, 파일에도 적을 일들을 돌려준다
 */
export class SheetEditor {
  #spawn; #era; #done = []; #undone = []; #tried = new Set(); #fresh = 0; #turn = Promise.resolve(); #saved = null;
  dirty = false; edits = 0; closed = false; awake = false; part = null; // part: 다 읽지 못해 고칠 수 없는 까닭
  constructor({ file, ext, names, sheetOf, reload, fit = () => [], spawn = spawnWorker, onChange = () => {}, onBad = () => {} }) { Object.assign(this, { file, ext, names, sheetOf, reload, fit, onChange, onBad }); this.#spawn = spawn; this.#era = { bytes: file, ask: null, ready: null }; }

  get canUndo() { return this.#done.length > 0; }
  get canRedo() { return this.#undone.length > 0; }
  // 메모와 그림은 엔진이 모르는 부품이라, 파일을 바꿔 새 엔진에 연다. 그 앞의 엔진은 되돌리기를 위해 남겨 둔다(era: 엔진 하나가 맡은 동안)
  warm() { const era = this.#era; return era.ready ||= (era.ask = new EngineSession(this.#spawn)).open(era.bytes).then((s) => { if (JSON.stringify(s.sheets) !== JSON.stringify(this.names)) throw Object.assign(new Error('시트 차례가 다릅니다'), { code: 'damaged' }); this.awake = true; }); }
  async #call(name, args, edits = true) { try { await this.warm(); return await this.#era.ask.ask('call', { name, args }, edits); } catch (e) { throw Object.assign(new Error(why(e)), { code: e.code }); } }
  /** 겹쳐 누른 일은 차례로 한다 */
  #line(f) { const job = this.#turn.then(f); this.#turn = job.catch(() => {}); return job; }
  /** 시킨 고치기가 다 끝날 때까지 기다린다. 첫 고치기는 엔진이 뜨느라 몇 초 걸리는데, 그동안은 dirty가 아직 거짓이다(busy는 참) */
  async idle() { for (let t = null; t !== this.#turn;) { t = this.#turn; await t; } }
  get busy() { return this.#doing > 0; }
  #doing = 0;

  /** 하나의 고치기. look: 모양이 바뀌는 곳들, whole: 줄·칸·시트처럼 통째로 다시 읽을 일 → 바뀐 칸 [[시트, 줄, 칸]] */
  #do(at, name, args, { look = [], whole = false, sure = null } = {}) {
    if (this.part) return Promise.reject(new Error(this.part));
    this.#doing++;
    return this.#line(async () => {
      if (typeof args === 'function') args = await args(); // 앞의 고치기가 끝난 뒤의 칸으로 정한다
      const r = await this.#call(name, { ...args, now: serialNow() }); if (!r.steps) return [];
      const entry = { steps: r.steps, look, whole: whole || r.all, at, era: this.#era };
      this.#done.push(entry); this.#undone = []; this.#trim(); this.dirty = true; this.edits++; let cells;
      try { cells = await this.#show(r, entry.whole); } catch (e) { await this.#back(entry); throw e; }
      if (sure && !(await sure())) { await this.#back(entry); throw new Error('이 파일에서는 할 수 없는 작업입니다.'); }
      if (!this.#tried.has(at)) this.#line(() => this.#probe(at, entry));
      const more = cells ? this.fit(cells, name === 'edit') : [];
      if (more.length) try { entry.steps += (await this.#call('ops', { ops: more })).steps; entry.back = more.some((o) => o.type === 'setColWidth'); } catch (e) { console.warn('줄 높이', e); }
      return cells;
    }).finally(() => { this.#doing--; });
  }
  /** 저장까지 되는 시트인지 처음 한 번 뒤에서 해 본다. 안 되면 되돌리고 알린다(다 고친 뒤에 저장이 안 되는 일이 없게) */
  async #probe(at, entry) {
    if (this.#tried.has(at) || this.closed) return; this.#tried.add(at);
    try { await this.#bytes(); } catch (e) { if (e.code === 'crash' || this.closed) return; await this.#back(entry); this.onBad('고치면 사라지는 내용이 있어 고친 것을 되돌렸습니다. 이 파일은 보기만 할 수 있습니다.'); }
  }
  /** 그 고치기까지 되돌린다(그 뒤의 것도) */
  async #back(entry) {
    let again = false; while (this.#done.includes(entry)) { again ||= this.#done.at(-1).whole; await this.#step(this.#done, this.#undone, 'undo', true); }
    this.#undone = []; if (again) { await this.reload(await this.#bytes()); this.#readAt = this.edits; }
    if (!this.#done.length) this.dirty = false; this.onChange();
  }
  async #show(r, whole) {
    if (whole) { await this.reload(await this.#bytes()); this.#readAt = this.edits; this.onChange(); return null; }
    const out = [];
    for (const [s, [row, col, t, patch, kind, x]] of r.cells) { const m = this.sheetOf(s); if (m) { m.change(row, col, { t, patch, kind, ...x }); out.push([s, row, col]); } }
    this.onChange(); return out;
  }
  #readAt = 0;
  /** 아직 안 읽은 시트로 갈 때: 고친 것이 있으면 보기 엔진에 지금 내용을 다시 준다 */
  async sync() { if (this.edits === this.#readAt) return; await this.#line(async () => { await this.reload(await this.#bytes()); this.#readAt = this.edits; }); }
  async #bytes() { if (!this.#era.ready) return this.#era.bytes; if (!this.#saved || this.#fresh !== this.edits) { this.#saved = await this.#era.ask.ask('save').catch((e) => { throw Object.assign(new Error(e.code === 'crash' ? e.message : '고친 내용을 파일로 만들지 못했습니다.'), { code: e.code }); }); this.#fresh = this.edits; } return this.#saved.slice(); }

  /** 식으로 된 조건부 서식을 이 시트에서 셈해 온다. 못 하면 false */
  async conds(at) {
    const s = this.sheetOf(at); if (!s?.asks || this.closed) return true;
    try { const list = await this.#line(() => this.#call('conds', { sheet: at, r2: s.lastRow + 200, c2: s.lastCol + 30, now: serialNow() }, false)); this.sheetOf(at)?.hits(list); return true; } catch (e) { console.warn('조건부 서식', e); return false; }
  }
  /** cells: [[줄, 칸, 친 글], …] */
  type(at, cells) {
    if (cells.length > MOST) return Promise.reject(Object.assign(new Error(WHY.many), { code: 'many' })); // 앞의 것만 바꾸지 않는다
    const look = cells.length <= 500 ? cells.map(([r, c]) => [at, r, c, r, c]) : [cells.reduce((a, [r, c]) => [at, Math.min(a[1], r), Math.min(a[2], c), Math.max(a[3], r), Math.max(a[4], c)], [at, 1e9, 1e9, 0, 0])];
    return this.#do(at, 'edit', { sheet: at, cells: cells.map(([r, c, t]) => { const k = koreanEntry(t); return k ? [r, c, t, k] : [r, c, t]; }) }, { look });
  }
  /** 모양: patch는 { bold, italic, underline, strikethrough, fontFamily, fontSize, textColor, fillColor, border, horizontalAlignment, verticalAlignment, textWrapping, clear } */
  style(at, area, patch) { return this.#looks(at, area, { type: 'patchRangeStyle', patch }); }
  /** form: 'automatic' | 'number' | … | 표시 형식 글 */
  form(at, area, form) { return this.#looks(at, area, { type: 'setRangeNumberFormat', format: /^[a-z]+$/i.test(form) ? { type: form } : { type: 'custom', pattern: form } }); }
  /** area: 한 곳이나 여러 조각(걸러진 줄을 뺀 것) */
  #looks(at, area, op) { const list = [area].flat(), all = list.length > 300 || list.some(({ r1, c1, r2, c2 }) => r2 - r1 > 100000 || c2 - c1 > 5000); return this.#do(at, 'ops', { ops: list.map(({ r1, c1, r2, c2 }) => ({ ...op, sheet: at, range: range(r1, c1, r2, c2) })) }, { look: all ? [] : list.map(({ r1, c1, r2, c2 }) => [at, r1, c1, r2, c2]), whole: all }); }
  /** 줄·열 넣고 지우기, 합치기, 너비, 시트. 엔진의 말 그대로. clear: 먼저 글을 비울 곳, like: 넣은 줄·열이 모양을 따를 줄·열 */
  ops(at, list, { clear = [], like = null } = {}) { return this.#do(at, 'ops', { clear, like, ops: list.map((o) => ({ ...o, ...(o.range ? { range: range(o.range.r1, o.range.c1, o.range.r2, o.range.c2) } : {}) })) }, { whole: true }); }
  copy(from, to, more = {}) { return this.#do(to[0], 'copy', { from, to, ...more }, { look: [to, ...(more.cut ? [from] : [])] }); }
  /** 한 시트 안에서 옮기기. from: [시트, 줄1, 칸1, 줄2, 칸2] */
  move(from, row, col) { return this.#do(from[0], 'move', { from, row, col }, { whole: true }); } // 다른 칸의 식 글이 함께 바뀌므로 다시 읽는다
  /** 어디를 정렬할지: 칸 하나나 한 열만 골랐으면 이어진 표 전체, 엑셀 표 안이면 그 표 → { r1, c1, r2, c2, head: 제목 줄을 뺐는지 } */
  async sortArea(at, pick) {
    await this.idle(); const s = this.sheetOf(at), info = await readCells(await this.export(), this.names[at]), one = pick.c1 === pick.c2, a = one ? region(s, pick.r1, pick.c1) : { ...pick, r2: Math.min(pick.r2, s.lastRow), c2: Math.min(pick.c2, s.lastCol) };
    const t = info.tables.find((x) => pick.r1 >= x.all.r1 && pick.r1 <= x.all.r2 && pick.c1 >= x.all.c1 && pick.c1 <= x.all.c2); if (t && one) return { r1: t.r1, r2: t.r2, c1: t.all.c1, c2: t.all.c2, head: t.r1 > t.all.r1, fixed: true };
    const f = info.filter, head = f && f.r1 >= a.r1 && f.r1 < a.r2 && f.c1 <= a.c2 && f.c2 >= a.c1 ? (a.r1 = f.r1, true) : hasHead(s, a); return { ...a, r1: a.r1 + (head ? 1 : 0), head };
  }
  /** 줄을 정렬한다. keys: [{ c, down }]. 어긋날 곳이면 하지 않고 까닭을 던진다 */
  sort(at, area, keys) {
    if ((area.r2 - area.r1 + 1) * (area.c2 - area.c1 + 1) > MOST) return Promise.reject(new Error(WHY.many));
    let want = null; const box = [at, area.r1, area.c1, area.r2, area.c2], cells = async () => new Map((await this.#call('cells', { sheet: at, r1: area.r1, c1: area.c1, r2: area.r2, c2: area.c2 }, false)).map(([r, c, t, look, kind, x]) => [`${r},${c}`, JSON.stringify([x.f ? '식' : [t, kind, x.v ?? null], look])]));
    return this.#do(at, 'ops', async () => {
      const s = this.sheetOf(at), info = await readCells(await this.#bytes(), this.names[at]); check(s, area, info);
      for (const { c } of keys) for (let r = area.r1; r <= area.r2; r++) { const x = s.cell(r, c); if (x?.f && x.t === '' && x.v == null) { const [y] = await this.#call('cells', { sheet: at, r1: r, c1: c, r2: r, c2: c }, false); if (y[2] === '' && y[5].v == null) throw new Error('기준 열에 값이 없는 식이 있어 정렬할 수 없습니다.'); } }
      const rows = order(s, area, keys), old = await cells(); want = new Map(rows.flatMap((from, i) => Array.from({ length: area.c2 - area.c1 + 1 }, (_, k) => [`${area.r1 + i},${area.c1 + k}`, old.get(`${from},${area.c1 + k}`)])));
      return { ops: moves(s, area, rows, info, at), watch: [box] };
    }, { look: [box], sure: async () => { const now = await cells(); return [...want].every(([k, v]) => now.get(k) === v); } }); // 옮긴 칸의 값과 모양이 그대로인지 엔진에 다시 묻는다. 식의 값은 새로 셈되므로 모양만
  }
  /** 이 시트에 걸린 필터(filter.js의 readFilter). 한 번 읽어 시트에 붙여 둔다 */
  async filterOf(at) { await this.idle(); const s = this.sheetOf(at); if (!s) return null; return s.filter ||= await readFilter(await this.export(), this.names[at]); }
  #filter(at, make) {
    let got = null; return this.#do(at, 'filter', async () => { const f = await readFilter(await this.#bytes(), this.names[at]); got = make(this.sheetOf(at), f); return { sheet: at, range: got.range, columns: got.columns, rows: got.rows }; }, { whole: true }).then(() => got);
  }
  /** 필터를 건다. pick이 null이면 없애고 숨긴 줄을 모두 보인다 */
  setFilter(at, pick) {
    return this.#filter(at, (s, f) => {
      if (!pick) return plan(s, null, new Map(), f.at || [0, 0, 0, 0]); const a = filterArea(s, pick), in1 = (t) => a.r1 <= t.r2 && a.r2 >= t.r1 && a.c1 <= t.c2 && a.c2 >= t.c1;
      if (f.tables.some(in1)) throw new Error('엑셀의 표 기능으로 만든 표에는 필터를 걸 수 없습니다.'); return plan(s, [a.r1, a.c1, a.r2, a.c2], new Map());
    });
  }
  /** 한 열의 조건을 바꾼다. cond: { values, days, blank } | null(그 열의 조건 없음), col이 null이면 모든 열의 조건을 지운다 → { shown, of } */
  filterBy(at, col, cond = null) {
    return this.#filter(at, (s, f) => {
      if (!f.at) throw new Error('이 시트에는 필터가 없습니다.'); if (col != null && f.odd) throw new Error(ODD); const columns = new Map(col == null ? [] : f.columns); if (cond) columns.set(col, cond); else columns.delete(col);
      return plan(s, grown(s, f.at), columns);
    });
  }
  /** 찾아 바꾸기 → { done: 바꾼 칸 수, formulas: 건너뛴 식의 수 } */
  async replace(at, area, word, to, how) {
    await this.idle(); const { cells, formulas, others } = swaps(this.sheetOf(at), area, word, to, how); if (others.length > 2000) throw new Error('날짜나 형식이 있는 수가 너무 많습니다. 바꿀 곳을 골라서 하십시오.');
    for (const [r, c] of others) { const old = await this.input(at, r, c), t = swap(old, word, to, how); if (t != null && t !== old) cells.push([r, c, t]); }
    if (cells.length) await this.type(at, cells); return { done: cells.length, formulas };
  }
  // ---- 메모와 그림 ----
  /** 메모를 넣거나 바꾼다. text가 null이면 지운다 */
  note(at, r, c, text) { return this.#parts(at, (b, name) => setNote(b, name, r, c, text)); }
  /** spot: { r, c, x, y, w, h }(칸 안의 자리와 크기, px), image: { bytes, type } */
  addPicture(at, spot, image) { return this.#parts(at, (b, name) => addPicture(b, name, spot, image)); }
  /** draw: 시트의 raw.draws에 든 그림. spot이 null이면 지운다 */
  setPicture(at, draw, spot) {
    const same = this.sheetOf(at).raw.draws.filter((d) => d.kind === 'image' && String([d.from, d.fromOff]) === String([draw.from, draw.fromOff]));
    return this.#parts(at, (b, name) => changePicture(b, name, { from: draw.from, fromOff: draw.fromOff, nth: same.indexOf(draw) }, spot));
  }
  #parts(at, make) {
    if (this.part) return Promise.reject(new Error(this.part)); this.#doing++;
    return this.#line(async () => {
      const old = this.#era, before = await this.#bytes(), next = await make(before, this.names[at]); if (!next) return []; const era = { bytes: next, ask: null, ready: null };
      this.#era = era; try { await this.warm(); await this.reload(next); } catch (e) { console.warn('메모·그림', e); era.ask?.close(); this.#era = old; await this.reload(before); throw e.code === 'refused' ? e : new Error('이 파일에서는 할 수 없는 작업입니다.'); }
      old.bytes = before; this.#done.push({ steps: 0, look: [], whole: true, at, era: old, next: era }); this.#undone = []; this.#trim(); this.dirty = true; this.edits++; this.#saved = null; this.#readAt = this.edits; this.onChange(); return null;
    }).finally(() => { this.#doing--; });
  }
  async #jump(e, from, to, era, quiet) {
    const old = this.#era, bytes = await this.#bytes(); this.#era = era; this.#saved = null; if (!quiet) try { await this.reload(era.bytes); } catch (x) { this.#era = old; throw x; }
    old.bytes = bytes; from.pop(); to.push(e); this.#trim(); this.dirty = true; this.edits++; if (!quiet) { this.#readAt = this.edits; this.onChange(); } return { at: e.at, cells: null };
  }
  #eras() { return new Set([this.#era, ...[...this.#done, ...this.#undone].flatMap((e) => (e.next ? [e.era, e.next] : [e.era]))]); }
  /** 되돌리기에 쓰이지 않는 엔진을 끝낸다. 살려 두는 앞의 엔진은 셋까지이고, 넘으면 오래된 되돌리기를 버린다 */
  #trim() {
    const used = () => new Set([...this.#done, ...this.#undone].filter((e) => !e.next).map((e) => e.era).filter((x) => x !== this.#era)), had = this.#seen; let live = used();
    while (live.size > 3 && this.#done.length) { this.#done.shift(); live = used(); }
    const all = this.#eras(); for (const era of new Set([...had, ...all])) if (era !== this.#era && !live.has(era) && era.ask) { era.ask.close(); era.ask = era.ready = null; } this.#seen = all;
  }
  #seen = new Set();
  input(at, r, c) { return this.#call('input', { sheet: at, row: r, col: c }, false); }

  /** → { at: 그 일이 있던 시트, cells } | null */
  undo() { return this.#line(() => this.#step(this.#done, this.#undone, 'undo')); }
  redo() { return this.#line(() => this.#step(this.#undone, this.#done, 'redo')); }
  async #step(from, to, name, quiet = false) {
    const e = from.at(-1); if (!e) return null; if (e.next) return this.#jump(e, from, to, name === 'undo' ? e.era : e.next, quiet); const cells = new Map(); let all = e.whole || !!e.back;
    // 되돌린 칸은 엔진이 수식 칸만 알려 주기도 해서, 그 일이 손댔던 곳을 함께 묻는다
    for (let i = 0; i < e.steps; i++) { const r = await this.#call(name, { watch: e.look, now: serialNow() }); all ||= r.all; for (const [s, c] of r.cells) { const k = `${s},${c[0]},${c[1]}`, old = cells.get(k); if (old?.[3]) c[3] = { ...old[3], ...(c[3] || {}) }; cells.set(k, Object.assign(c, { s })); } }
    from.pop(); to.push(e); this.dirty = true; this.edits++;
    if (quiet && all) return null; const seen = await this.#show({ cells: [...cells.values()].map((c) => [c.s, c]) }, all); if (seen) this.fit(seen, false); return { at: e.at, cells: seen };
  }

  // 저장(main.js가 문서 탭과 같은 말로 부른다)
  defaultExt() { return this.ext; }
  saveFormats() { return [{ ext: this.ext, label: this.ext.toUpperCase() }]; }
  async export() { return this.#line(() => (this.#era.ready ? this.#bytes() : this.#era.bytes.slice())); }
  dispose() { this.closed = true; for (const era of this.#eras()) era.ask?.close(); }
}
export const ODD = '이 필터에는 여기서 바꿀 수 없는 조건(조건식, 상위 10, 색 등)이 있습니다. 조건을 모두 지운 뒤 다시 고르십시오.';
const range = (r1, c1, r2, c2) => ({ start: { row: r1, col: c1 }, end: { row: r2, col: c2 } });
