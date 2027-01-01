// 슬라이드 고치기의 속: 엔진에 시키고, 바뀐 슬라이드를 다시 그리게 하고, 되돌린다. 화면(DOM)을 모른다.
import { canClone, drawnAs, dress, hits, make, stories, strokeOf } from './clone.js';
import { cellsOf } from './metrics.js';
import { addTable } from './table.js';

const reason = (m) => (/merged table cells/i.test(m) ? '합친 칸이 있는 표에는 줄과 칸을 넣거나 지울 수 없습니다.'
  : /last slide|only slide/i.test(m) ? '마지막 슬라이드는 지울 수 없습니다.'
    : /cannot be stored/i.test(m) ? '파워포인트 문서에 넣을 수 없는 글자가 있습니다.'
      : /image|media|content type/i.test(m) ? '넣을 수 없는 그림입니다. PNG나 JPG로 바꾼 뒤 넣으십시오.'
        : '이 문서에서는 할 수 없는 작업입니다.');

export const BULLETS = { bullet: { type: 'character', value: '•' }, number: { type: 'autoNumber', scheme: 'arabicPeriod', startAt: 1 }, none: { type: 'none' } };
/** 글의 이름에서 도형의 이름: story:도형:0, story:도형:table:줄:칸 */
const shapeOf = (story) => story.replace(/^story:/, '').replace(/:(table:\d+:)?\d+$/, '');

export class DeckEditor {
  #turn = Promise.resolve(); #tried = false; #past = []; #next = []; // #past·#next: 파일에서 고치기 앞과 뒤의 엔진 { session, i }
  /** a: SlidesAdapter, onChange({ slides: 바뀐 슬라이드 번호 | null(모두), order: 차례나 수가 바뀜 }), onBad(글) */
  constructor(a, { onChange = () => {}, onBad = () => {} } = {}) { this.a = a; this.onChange = onChange; this.onBad = onBad; this.canUndo = this.canRedo = false; }
  /** 겹쳐 누른 일은 차례로 한다 */
  #line(f) { const job = this.#turn.then(f); this.#turn = job.catch(() => {}); return job; }
  settle() { return this.#turn; }
  slideId(i) { return this.a.slides[i]?.id; }

  /**
   * 고치기 여럿을 되돌리기 하나로. list: [[이름, { … }], …], i: 바뀌는 슬라이드 번호
   * join: 앞의 것에 이어서(글 치기), order: 슬라이드의 차례나 수가 바뀌는 일, light: 글만 바뀌어 도형 목록은 나중에 읽어도 되는 일
   * → 엔진이 돌려준 것들
   */
  do(i, list, { join = false, order = false, light = false } = {}) {
    return this.#line(async () => {
      const a = this.a, r = await a.session.call('edit', { list, join }); if (r.error) { if (join) this.#seen([i]); throw Object.assign(new Error(reason(r.error)), { code: r.code, why: r.error }); }
      this.canUndo = true; this.canRedo = false; a.dirty = true; a.edits++; this.#drop(this.#next);
      if (!light) await a.reread(); else a.stale = true;
      this.#seen(order ? null : [i], order); if (!this.#tried) { this.#tried = true; this.#line(() => this.#probe()); }
      return r.out;
    });
  }
  #drop(list, keep = 0) { for (const e of list.splice(0, Math.max(0, list.length - keep))) e.session.close(); }
  dispose() { this.#drop(this.#past); this.#drop(this.#next); }
  /** 새 표를 넣는다. 엔진에는 표를 만드는 일이 없어, 지금까지의 파일에 표를 적고 새 엔진에 연다. 되돌리기는 앞의 엔진으로 돌아간다(셋까지) */
  table(i, rows, cols, name) {
    return this.#line(async () => {
      const a = this.a, old = a.session; let made = null;
      try { made = await old.fork(await addTable(await old.save(), i, { rows, cols, name })); await a.swap(made.session); } catch (e) { made?.session.close(); throw e.code === 'refused' ? e : Object.assign(new Error('이 문서에서는 할 수 없는 작업입니다.'), { why: e.message }); }
      this.#tried = true; this.#past.push({ session: old, i }); this.#drop(this.#past, 3); this.#drop(this.#next); this.canUndo = true; this.canRedo = false; a.dirty = true; a.edits++; this.#seen(null); return a.slides[i].shapes.at(-1).id;
    });
  }
  async #jump(name) {
    const back = name === 'undo', from = back ? this.#past : this.#next, e = from.at(-1), a = this.a, old = a.session; if (!e) return null;
    await a.swap(e.session); from.pop(); (back ? this.#next : this.#past).push({ session: old, i: e.i }); await this.#can(); a.dirty = true; a.edits++; this.#seen(null, true); return e.i;
  }
  async #can() { const [u, r] = await this.a.session.call('canUndo'); this.canUndo = u || !!this.#past.length; this.canRedo = r || !!this.#next.length; }
  #seen(slides, order = false) { for (const i of slides || [null]) this.a.forget(i); this.onChange({ slides, order }); }
  /** 저장까지 되는 문서인지 처음 한 번 뒤에서 해 본다(다 고친 뒤에 저장이 안 되는 일이 없게) */
  async #probe() { try { await this.a.session.save(); } catch (e) { if (e.code === 'crash' || this.a.session.closed) return; while ((await this.a.session.call('undo')).applied); this.canUndo = this.canRedo = false; this.a.dirty = false; await this.a.reread(); this.#seen(null, true); this.onBad('고치면 사라지는 내용이 있어 고친 것을 되돌렸습니다. 이 문서는 보기만 할 수 있습니다.'); } }

  /** 글 갈아 넣기 → { at: 커서, style } */
  async type(i, story, from, to, text, more = {}, join = false) { await this.a.learn(text); return (await this.do(i, [['type', { story, from, to, text, ...more }]], { join, light: true }))[0]; }
  /** 글자 모양. places: [[글, from, to], …], style: { bold, italic, underline, color, fontFamily, fontSizePt } */
  async look(i, places, style) { if (style.fontFamily) await this.a.learn('', [style.fontFamily]); return this.do(i, places.map(([story, from, to]) => ['formatText', { story, from, to, style }])); }
  /** 글의 문단마다 { level: 단계, bullet: 글머리표 | null, hang } */
  lists(i, story) { return this.a.session.call('lists', { slide: this.slideId(i), shape: shapeOf(story), story }); }
  /** 고른 문단의 글머리표(bullet: BULLETS의 것, 없으면 그대로)와 단계(step만큼 안으로). places는 look과 같다 */
  list(i, places, bullet, step = 0) { return this.do(i, places.map(([story, from, to]) => ['list', { slide: this.slideId(i), shape: shapeOf(story), story, from, to, list: bullet, step }]), { light: true }); }
  /** 도형들을 다시 만들 수 있게 떠 둔다. 만들 수 없는 것이 섞여 있으면 null */
  async take(i, shapes) {
    const a = this.a, list = await a.session.draw(i), out = []; if (!shapes.length || !shapes.every(canClone)) return null;
    for (const s of shapes) { let media = null; if (s.kind === 'picture') { const type = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif' }[/\.(\w+)$/.exec(s.mediaPartPath)?.[1]?.toLowerCase()]; if (!type) return null; const b = await a.session.media(s.mediaPartPath); let t = ''; for (let n = 0; n < b.length; n += 0x8000) t += String.fromCharCode(...b.subarray(n, n + 0x8000)); media = { type, base64: btoa(t) }; } const shape = { ...structuredClone(s), drawnLine: strokeOf(list, s.id) }, t0 = shape.textStories?.[0]; if (t0) { const lists = await a.session.call('lists', { slide: this.slideId(i), shape: s.id, story: t0.id }); t0.paragraphs.forEach((p, k) => { p.list = lists[k]; }); }
      out.push({ shape, media, drawn: drawnAs(list, s.id) }); }
    return { items: out, size: a.size, from: a, slide: this.slideId(i) };
  }
  /** 떠 둔 도형을 붙인다. 본디 자리에 만들어 똑같이 그려지는지 본 뒤 옮긴다. 하나라도 다르면 모두 없던 일로 한다 → 새 도형의 이름들. shift: 옮길 거리(EMU) */
  async put(i, clip, shift) {
    const a = this.a, slide = this.slideId(i), made = []; let begun = false; for (const { shape } of clip.items) await a.learn(JSON.stringify(shape.textStories || ''), (shape.textStories || []).flatMap((t) => t.paragraphs.flatMap((p) => p.runs.map((r) => r.style?.fontFamily).filter(Boolean))));
    try {
      for (const it of clip.items) {
        const [{ shapeId }] = await this.do(i, [make(it.shape, slide, it.media)], { join: begun }); begun = true; const more = dress(it.shape, slide, shapeId); if (more.length) await this.do(i, more, { join: true });
        if (drawnAs(await a.session.draw(i), shapeId) !== it.drawn) throw new Error('이 도형은 똑같이 복사할 수 없습니다. 파워포인트에서 복사하십시오.'); made.push([shapeId, it.shape]);
      }
      if (shift) await this.do(i, made.map(([shape, s]) => ['rect', { slide, shape, rect: { x: s.x + shift, y: s.y + shift, width: s.width, height: s.height } }]), { join: true });
    } catch (e) { if (begun) { await this.undo(); this.canRedo = false; } throw e; }
    return made.map(([id]) => id);
  }
  /** 모든 슬라이드에서 찾아 바꾼다(발표자 메모와 바탕의 글은 빼고) → { done: 바꾼 곳, slides: 바꾼 슬라이드 수 } */
  async replace(word, to, exact = false) {
    await this.settle(); await this.a.reread(); const list = []; let slides = 0;
    for (const s of this.a.slides) { const was = list.length; for (const id of stories(s)) { const t = await this.a.session.call('story', { story: id }).catch(() => null); if (t) for (const [from, end] of hits(t.paragraphs, word, exact).reverse()) list.push(['type', { story: id, from, to: end, text: to }]); } if (list.length > was) slides++; }
    if (list.length) { await this.a.learn(to); await this.do(0, list, { order: true }); } return { done: list.length, slides };
  }
  undo() { return this.#step('undo'); }
  redo() { return this.#step('redo'); }
  /** → 바뀐 슬라이드 가운데 첫 번호 | null(할 것이 없음) */
  #step(name) {
    return this.#line(async () => {
      if (name === 'redo' && !this.canRedo) return null; // 붙이다 만 도형을 되살리지 않는다
      const a = this.a, before = a.slides.map((s) => s.id), r = await a.session.call(name); if (!r.applied && (name === 'undo' ? this.#past : this.#next).length) return this.#jump(name); if (!r.applied) { this[name === 'undo' ? 'canUndo' : 'canRedo'] = false; return null; }
      a.dirty = true; a.edits++; await a.reread(); await this.#can();
      const now = a.slides.map((s) => s.id), order = now.join() !== before.join(), hit = r.changedSlideIds.map((id) => now.indexOf(id)).filter((n) => n >= 0).sort((x, y) => x - y);
      this.#seen(order ? null : hit, order); return hit[0] ?? now.findIndex((id, k) => id !== before[k]);
    });
  }
}
/** 처음 보는 글자가 있는 칸이 생겼는지(그러면 폭을 더 재야 한다) */
export const newCells = (text, cells) => { const n = cells.size; cellsOf(text, cells); return cells.size > n; };
