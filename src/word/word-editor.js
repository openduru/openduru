// 워드 문서 편집기: 커서·고르기·한글 입력. 고치는 일은 모두 워드 엔진에 차례대로 보내고, 답으로 온 자리와 쪽을 그린다.
// 한글 편집기(src/edit/editor.js)와 같은 이름의 함수(setChar·setPara·state…)를 두어 도구 모음을 함께 쓴다.
import { caretRect, lineAt, offAt, hitLine, hit, beside, rectsOf, same, cmp, cellsOfLine, blockOf, inBlock, edgeAt } from './layout.js';
import { toHtml, fromHtml } from './clip-html.js';
import { setTyping, onAltSpace } from '../platform.js';
import { lateIme, touchHangul } from '../ime-late.js';

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || '');
const PT = 72 / 96;
const LINE = '\u000b', PAGE = '\f', OBJECT = '\uFFFC';
const CELL_KEYS = { m: 'cell-merge', s: 'cell-split', b: 'cell-border', l: 'cell-border', c: 'cell-fill', f: 'cell-fill', w: 'same-width', h: 'same-height', p: 'cell-props' };
const count = (s) => [...s].length;
const isWord = (c) => /[\p{L}\p{N}_]/u.test(c);

export class WordEditor {
  constructor({ viewer, onChange = () => {}, onState = () => {}, notify = () => {}, onCommand = () => {}, onContextMenu = () => {} }) {
    Object.assign(this, { viewer, onChange, onState, notify, onCommand, onContextMenu });
    this.adapter = null; this.enabled = false;
    this.caret = null; this.anchor = null; this.eol = false; this.prefX = null;
    this.object = null; // 고른 그림 { page, para, at, x, y, w, h, wrap(띄운 그림만) }
    this.clip = null; // 마지막에 서식째 복사한 것 { id, bin, text, rows(칸을 골라 복사했으면) }
    this.back = null; // 머리말이나 각주로 들어오기 전의 본문 자리
    this.pending = null; // 고른 글 없이 누른 서식
    this.now = null; // 커서 자리의 모양(엔진이 준 것)
    this.comp = null; // 조합 중 { n: 문서에 들어간 글자 수 }
    this.chain = Promise.resolve(); this.buf = null; this.group = 0; this.waiting = 0;
    this.#input();
    this.#mouse();
  }

  // ---------------- 문서 붙이기 ----------------
  attach(adapter) {
    if (this.adapter === adapter) return;
    if (this.adapter) { this.#endIme(); this.adapter.place0 = { caret: this.caret, anchor: this.anchor, pending: this.pending }; this.adapter.afterPaint = null; this.#clear(); }
    this.adapter = adapter; this.object = null; this.pending = null; this.now = null; this.prefX = null; this.buf = null;
    this.caret = adapter?.place0?.caret || adapter?.info.start || null; this.anchor = adapter?.place0?.anchor || null;
    this.enabled = !!adapter && !adapter.readOnlyReason && !!this.caret;
    document.body.classList.toggle('od-editing', this.enabled);
    if (!adapter) { this.ta.blur(); return; }
    adapter.afterPaint = (i, el) => this.#paintPage(i, el);
    if (this.enabled) { this.#refresh(); this.focus(); } else this.#emit();
  }
  focus() { if (this.enabled) this.ta.focus({ preventScroll: true }); }

  // ---------------- 엔진에 시키기 ----------------
  /** 앞의 일이 끝난 뒤 한다. 그 사이 다른 탭으로 갔으면 하지 않는다. keep: 고치는 일이라 옮긴 뒤에도 그 문서에 한다(fn이 받는 문서에) */
  later(fn, keep) {
    this.buf = null;
    return this.#queue(fn, keep);
  }
  #queue(fn, keep = false) {
    const a = this.adapter;
    if (!a || !this.enabled) return Promise.resolve(false);
    this.waiting++;
    if (keep) a.hold++;
    const job = this.chain.then(async () => {
      try { return this.adapter === a || (keep && !a.session.closed) ? (await fn(a)) ?? true : false; } catch (e) { if (!a.session.closed) this.#failed(e, a); return false; } finally { this.waiting--; if (keep) a.hold--; }
    });
    this.chain = job; if (keep) a.last = job;
    return job;
  }
  /** 기다리는 고치기가 모두 끝나면(저장·인쇄 앞) */
  async settle() { this.#endIme(); await this.chain; }
  #failed(e, a) {
    console.warn('워드 고치기', e);
    if (this.adapter === a) this.comp = null;
    const t = String(e?.message || '');
    this.notify(/[가-힣]/.test(t) ? t : '고칠 수 없는 자리입니다.');
    if (e?.revived && this.adapter === a) this.#send({ op: 'look' }).catch((x) => console.warn(x));
  }
  #shown() {
    const v = this.viewer, view = v.scrollEl.getBoundingClientRect(), out = [];
    for (const i of v.visible) { const r = v.pageEls[i]?.getBoundingClientRect(); if (r && r.bottom > view.top && r.top < view.bottom) out.push(i); }
    return out;
  }
  async #send(q, bin, a = this.adapter) {
    const at = this.adapter === a ? this : a.place0, r = await a.session.ask({ from: at.anchor || at.caret, to: at.caret, view: at === this ? this.#shown() : [], have: a.have(), ...q }, bin);
    const { count: resized, changed } = await a.take(r);
    if (this.adapter !== a) { // 보내는 사이 다른 탭으로 갔다. 고친 것으로 적어 두지 않으면 묻지 않고 닫힌다
      if (r.a.to) Object.assign(a.place0, { caret: r.a.to, anchor: same(r.a.from, r.a.to) ? null : r.a.from });
      if (q.op !== 'look') { a.dirty = true; a.edits += 1; a.hits = []; this.onChange({ away: a }); a.session.checkpoint(); }
      return;
    }
    if (r.a.to) { this.caret = r.a.to; this.anchor = same(r.a.from, r.a.to) ? null : r.a.from; this.now = r.a.state; this.page = r.a.page; }
    const edited = q.op !== 'look';
    if (r.a.word) this.notify(r.a.word);
    if (edited) { a.dirty = true; a.edits += 1; this.object = q.cmds?.some((c) => ['place', 'size', 'look'].includes(c.t)) ? this.#repick() : null; this.#clamp(); }
    if (resized) this.viewer.resync(changed); else if (changed.length) this.viewer.invalidate(changed);
    if (edited) { a.hits = []; this.onChange({ pagesChanged: resized }); a.session.checkpoint(); }
    this.paint(true);
  }
  #clamp() { if (this.now && this.caret[1] > this.now.len && !this.anchor) this.caret = [this.caret[0], this.now.len]; }

  /** 옮기거나 크기를 바꾼 그림을 그대로 골라 둔다 */
  #repick() {
    const p = this.anchor && cmp(this.anchor, this.caret) < 0 ? this.anchor : this.caret;
    for (const page of new Set([this.page, ...this.#shown()])) {
      const o = page != null && this.#objects(page).find((x) => x.para === p[0] && x.at === p[1]);
      if (o) { this.anchor = [o.para, o.at]; this.caret = [o.para, o.at + 1]; return o; }
    }
    return null;
  }
  /** 쪽에 놓인 그림들: 위에 있는 것부터 */
  #objects(i) {
    const own = (this.adapter.linesOf(i) || []).flatMap((l) => l.objects.map((b) => ({ ...b, para: l.para, page: i }))), free = this.adapter.floatsOf(i).map((b) => ({ ...b, page: i })).reverse();
    return [...free.filter((b) => b.wrap !== 'behind'), ...own, ...free.filter((b) => b.wrap === 'behind')];
  }
  /** 여러 칸을 골랐으면 그 네모. 두 끝이 놓인 쪽을 알 때만 */
  block() {
    if (!this.anchor || this.object) return null;
    const ends = [null, null], all = [];
    for (let i = 0; i < this.adapter.pageCount(); i++) {
      const lines = this.adapter.linesOf(i), cells = this.adapter.cellsOf(i);
      if (!lines || !cells.length) continue;
      all.push(...cells);
      [this.anchor, this.caret].forEach((p, k) => { const l = !ends[k] && lineAt(lines, p); if (l) ends[k] = cellsOfLine(cells, l); });
    }
    return ends[0]?.length && ends[1]?.length ? blockOf(ends[0], ends[1], all) : null;
  }
  /** 그림이 든 줄의 왼쪽 끝(띄울 때 지금 자리에 그대로 두려고) */
  lineLeft(o) { const l = (this.adapter.linesOf(o.page) || []).find((x) => x.para === o.para && x.from <= o.at && o.at <= x.to); return l ? Math.min(...l.xs) : o.x; }
  /** 커서가 든 칸과 그 표의 칸들(보이는 쪽) */
  cell() {
    const at = this.#where();
    const c = at && cellsOfLine(this.adapter.cellsOf(at.page), at.l)[0];
    return c ? { ...c, page: at.page } : null;
  }
  /** 화면에 그린 세로줄들의 자리(pt). 엔진이 칸 너비를 다시 잡을 때 쓴다 */
  edges(table, page) {
    const m = new Map();
    for (const c of this.adapter.cellsOf(page)) if (c.table === table) { m.set(c.col, c.x * PT); m.set(c.col + c.cs, (c.x + c.w) * PT); }
    return [...m];
  }

  /** 명령들을 되돌리기 한 번으로 돌아올 한 묶음으로 한다 */
  edit(cmds, { group = '', bin, keep = false } = {}) {
    return this.later(async (a) => {
      this.#warn(a);
      if (this.adapter === a) { this.eol = false; this.prefX = null; if (!keep) this.pending = null; }
      await this.#send({ op: 'edit', cmds: [cmds].flat(), group }, bin, a);
      if (!group) this.group++;
    }, true);
  }
  #warn(a = this.adapter) {
    const { info } = a;
    if (a.warned) return;
    a.warned = true;
    if (info.signed) this.notify('고쳐서 저장하면 문서의 전자 서명이 깨집니다.');
    else if (info.tracking) this.notify('고친 내용은 변경 기록에 남지 않습니다.');
  }

  /** 글을 치는 일은 모아서 보낸다: 엔진이 앞의 글자를 그리는 동안 친 글자는 한 번에 */
  #type(cmd) {
    if (!this.enabled) return;
    // 되돌리기 한 번은 이어서 친 한 줄까지. 쉬었다 치거나 서식을 바꿔 치면 새로 묶는다
    if (!cmd.comp || !cmd.comp.n) { const t = Date.now(); if (t - (this.typedAt || 0) > 2000 || this.pending) { this.group++; this.buf = null; } this.typedAt = t; }
    if (!this.buf) {
      const buf = this.buf = [], group = `type${this.group}`;
      this.#queue(async (a) => {
        if (this.buf === buf) this.buf = null;
        this.#warn(a);
        if (this.adapter === a) { this.eol = false; this.prefX = null; }
        const cmds = [];
        for (const c of buf) {
          if (c.comp) { // 조합 중인 글자: 앞서 넣은 것을 바꾼다
            const n = c.comp.n, text = c.text;
            if (n && c.comp.sent === text) continue;
            c.comp.sent = text;
            c.comp.n = count(text);
            if (!n && !text) continue;
            cmds.push({ t: 'insert', text, ...(n ? { n } : this.#props(a)) });
          } else cmds.push(c.t === 'insert' ? { ...c, ...this.#props(a) } : c);
        }
        if (cmds.length) await this.#send({ op: 'edit', cmds, group }, undefined, a);
      }, true);
    }
    const last = this.buf[this.buf.length - 1];
    if (cmd.comp && last?.comp === cmd.comp) last.text = cmd.text;
    else if (cmd.t === 'insert' && last?.t === 'insert' && !last.comp) last.text += cmd.text;
    else this.buf.push(cmd);
    if (cmd.t === 'split') { this.group++; this.buf = null; }
  }
  #props(a) { const at = this.adapter === a ? this : a.place0, p = at.pending; at.pending = null; return p ? { props: p } : {}; }
  typeText(text) { const t = String(text).replace(/\r\n?/g, '\n'); if (t) this.#type({ t: 'insert', text: t }); }

  // ---------------- 입력칸 ----------------
  #input() {
    const ta = document.createElement('textarea');
    ta.className = 'od-input';
    ta.setAttribute('aria-label', '워드 문서 편집');
    for (const k of ['autocomplete', 'autocorrect', 'autocapitalize']) ta.setAttribute(k, 'off');
    ta.spellcheck = false;
    document.body.appendChild(ta);
    this.ta = ta;
    ta.addEventListener('keydown', (e) => this.#plain(e), true);
    ta.addEventListener('keydown', (e) => this.#key(e));
    const begin = () => { this.comp = { n: 0, text: '' }; };
    ta.addEventListener('compositionstart', () => { if (!lateIme.waiting) begin(); });
    ta.addEventListener('compositionupdate', (e) => {
      if (!this.comp) { if (!e.data || lateIme.take(e.data, false)) return; lateIme.clear(); begin(); }
      this.comp.text = e.data || '';
      this.#type({ comp: this.comp, text: this.comp.text });
    });
    ta.addEventListener('compositionend', (e) => { if (!this.comp) lateIme.take(e.data || ''); if (this.comp) this.#type({ comp: this.comp, text: e.data || '' }); this.comp = null; ta.value = ''; this.#queue(() => this.paint(false)); });
    ta.addEventListener('beforeinput', (e) => { this.touchIns = !!globalThis.DuruApple && !!e.inputType?.startsWith('insert'); });
    ta.addEventListener('input', (e) => {
      this.touchIns = false;
      if (e.isComposing || (this.comp && !this.comp.touch)) return;
      // iOS 화면 자판: 조합하는 동안은 칸을 비우지 않는다. 칸의 글은 믿을 수 없어(빈칸이 들어 있다) 지우기·넣기 이벤트로 따라간다(touchHangul)
      if (globalThis.DuruApple && (this.comp || touchHangul(e.data || '').comp)) {
        const c = this.comp ||= { n: 0, text: '', touch: true, buf: '' };
        c.buf = e.inputType === 'deleteContentBackward' ? [...c.buf].slice(0, -1).join('') : c.buf + (e.data ?? '');
        const { comp, rest } = touchHangul(c.buf);
        if (comp && !rest) { c.text = comp; this.#type({ comp: c, text: comp }); return; }
        this.#endTouch(comp); if (rest) this.typeText(rest); return;
      }
      const t = ta.value;
      ta.value = '';
      if (t && !lateIme.take(t)) this.typeText(t);
    });
    ta.addEventListener('copy', (e) => { e.preventDefault(); this.clipboard('copy'); });
    ta.addEventListener('cut', (e) => { e.preventDefault(); this.clipboard('cut'); });
    ta.addEventListener('paste', (e) => {
      e.preventDefault();
      const dt = e.clipboardData, text = dt?.getData('text/plain') || '', html = dt?.getData('text/html') || '', pic = [...(dt?.files || [])].find((f) => f.type.startsWith('image/'));
      if (pic && !text && !html.includes('data-od-word')) pic.arrayBuffer().then((b) => this.insertPicture(new Uint8Array(b))); else this.pasteContent(text, html);
    });
    ta.addEventListener('focus', () => { document.body.classList.add('od-focus'); setTyping(true); });
    ta.addEventListener('blur', () => { document.body.classList.remove('od-focus'); setTyping(false); });
    onAltSpace(() => { if (this.enabled && document.activeElement === ta) this.typeText('\u2007'); });
  }
  /** iOS 화면 자판의 조합을 text로 끝낸다 */
  #endTouch(text = this.comp.text) { this.#type({ comp: this.comp, text }); this.comp = null; this.ta.value = ''; this.#queue(() => this.paint(false)); }
  #endIme() { if (this.comp) { const { text } = this.comp; this.ta.blur(); this.comp = null; this.ta.value = ''; lateIme.finished(text); } }
  /** 명령 글쇠가 한글 입력기를 거쳐 왔으면 자모가 새 창에 들어가지 않게 입력기를 비운 뒤 한다 */
  afterIme(e, fn) { if (e.key !== 'Process') { fn(); return; } this.ta.blur(); setTimeout(() => { this.ta.value = ''; this.focus(); fn(); }, 30); }

  /** 한글 입력 상태에서 누른 Ctrl·Alt 글쇠를 보통 글쇠로 바꿔 다시 보낸다(한글 편집기와 같음) */
  #plain(e) {
    if (!e.isTrusted) return;
    lateIme.key(e);
    if (this.sent && this.sent.code === e.code && e.timeStamp - this.sent.at < 80 && !e.repeat) { this.sent = null; e.preventDefault(); e.stopImmediatePropagation(); return; }
    this.sent = null;
    const letter = /^Key([A-Z])$/.exec(e.code || '')?.[1]?.toLowerCase(), digit = /^Digit(\d)$/.exec(e.code || '')?.[1], mod = e.ctrlKey || e.metaKey;
    if (!(mod || e.altKey) || !(letter || digit) || !(e.key === 'Process' || e.isComposing || this.comp)) return;
    if (mod && !e.altKey && 'cvx'.includes(letter || '-')) return;
    e.preventDefault(); e.stopImmediatePropagation();
    this.sent = { code: e.code, at: e.timeStamp }; // 앱이 바빠 늦게 받아도 눌린 때로 견준다
    this.#endIme(); this.focus();
    this.ta.dispatchEvent(new KeyboardEvent('keydown', { key: letter ? (e.shiftKey ? letter.toUpperCase() : letter) : digit, code: e.code, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, shiftKey: e.shiftKey, bubbles: true, cancelable: true }));
  }

  #key(e) {
    if (this.touchIns && e.key === 'Backspace') return; // iOS 화면 자판이 글을 넣는 사이에 보내는 지우기 글쇠. 지우지 않는다(Enter 뒤에 온다)
    if (this.comp?.touch && e.key !== 'Backspace' && e.key.length > 1 && !['Shift', 'Control', 'Alt', 'Meta', 'CapsLock'].includes(e.key)) this.#endTouch(); // 지우기는 입력칸이 조합 글자를 고친다
    const cellKey = !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && !this.comp && CELL_KEYS[/^Key([A-Z])$/.exec(e.code || '')?.[1]?.toLowerCase()];
    if (this.enabled && cellKey && !e.isComposing && this.block()) { e.preventDefault(); this.afterIme(e, () => this.onCommand(cellKey)); return; } // 여러 칸을 골랐을 때는 한 글쇠로(한글과 같음)
    if (!this.enabled || e.isComposing || this.comp || e.key === 'Process') return;
    const mod = isMac ? e.metaKey : e.ctrlKey, alt = e.altKey, shift = e.shiftKey, k = e.key;
    const code = /^Key([A-Z])$/.exec(e.code || '')?.[1]?.toLowerCase() || '';
    const run = (fn) => { e.preventDefault(); e.stopPropagation(); fn(); };
    const cmd = (c) => run(() => this.onCommand(c));
    if (['Control', 'Shift', 'Alt', 'Meta'].includes(k)) return;
    if (this.chord) { // Ctrl+N 다음 글쇠
      this.chord = false;
      const c = { t: 'table', i: 'picture', n: 'footnote', e: 'endnote', h: 'header', p: 'pagenum', g: 'pagesetup' }[code];
      run(() => (c ? this.onCommand(c) : this.notify('워드 문서에서는 지원하지 않습니다.')));
      return;
    }
    if (k === 'ContextMenu' || (k === 'F10' && shift)) { run(() => { const r = this.ta.getBoundingClientRect(); this.onContextMenu(r.left, r.bottom); }); return; }
    if (k === 'Escape' && this.adapter.place(this.caret[0]) !== 'body' && (shift || !(this.anchor || this.object))) { run(() => this.leave()); return; }
    if (k === 'Escape') { if (this.anchor || this.object) run(() => { this.anchor = null; this.object = null; this.paint(false); }); return; }
    if (k === 'ArrowLeft' || k === 'ArrowRight') { if (!alt) run(() => this.#horizontal(k === 'ArrowRight' ? 1 : -1, shift, mod)); return; }
    if (k === 'ArrowUp' || k === 'ArrowDown') { if (!alt) run(() => (mod ? this.#paragraph(k === 'ArrowDown' ? 1 : -1, shift) : this.#vertical(k === 'ArrowDown' ? 1 : -1, shift))); return; }
    if (k === 'Home' || k === 'End') { run(() => (mod ? this.#ends(k === 'End', shift) : this.#lineEnd(k === 'End', shift))); return; }
    if (k === 'PageUp' || k === 'PageDown') { run(() => (mod ? this.#ends(k === 'PageDown', shift) : this.#screen(k === 'PageDown' ? 1 : -1, shift))); return; }
    if ((k === 'Delete' && shift) || (k === 'Insert' && (mod || shift))) { run(() => this.clipboard(k === 'Delete' ? 'cut' : mod ? 'copy' : 'paste')); return; }
    if (k === 'Backspace' && mod && this.now?.table) { cmd('row-delete'); return; }
    if (k === 'Backspace' || k === 'Delete') { run(() => this.#type({ t: 'erase', dir: k === 'Delete' ? 1 : -1, word: mod })); return; }
    if (k === 'Enter') {
      run(() => (mod && this.now?.table ? this.onCommand('row-below') : this.#type(mod ? { t: 'insert', text: PAGE } : shift ? { t: 'insert', text: LINE } : { t: 'split' })));
      return;
    }
    if (k === 'Tab' && !alt && !mod) {
      run(() => {
        if (this.now?.table) this.edit({ t: 'cell', back: shift });
        else if (this.now?.para.list && (shift || !this.caret[1])) this.edit({ t: 'level', d: shift ? -1 : 1 });
        else if (!shift) this.typeText('\t');
      });
      return;
    }
    if (k === 'F6' && !mod && !alt) { cmd('style'); return; }
    if (k === 'F7' && !mod && !alt && !shift) { cmd('pagesetup'); return; }
    if (k === 'F8' && !mod && !alt && !shift) { cmd('spell'); return; }
    if (alt && !mod && !shift && { l: 1, t: 1 }[code]) { cmd(code === 'l' ? 'charshape' : 'parashape'); return; }
    if (alt && shift && !mod) {
      const act = { b: () => this.toggle('bold'), i: () => this.toggle('italic'), u: () => this.toggle('underline'), e: () => this.growFont(1), r: () => this.growFont(-1),
        p: () => this.setChar({ superscript: true }), s: () => this.setChar({ subscript: true }), c: () => this.setChar({ superscript: false, subscript: false }) }[code];
      if (act) run(act);
      return;
    }
    if (e.code === 'Space' && alt && !shift) { run(() => this.typeText(mod ? '\u00a0' : '\u2007')); return; }
    if (!mod || alt) return;
    if (shift) {
      const align = { l: 'left', c: 'center', r: 'right', m: 'justify', t: 'distribute' }[code];
      if (align) run(() => this.setPara({ alignment: align })); else if (code === 'z') run(() => this.redo());
      return;
    }
    if (code === 'n') { run(() => { this.chord = true; this.notify('Ctrl+N 다음 글쇠: T 표, I 그림, N 각주, E 미주, H 머리말, P 쪽 번호'); }); return; }
    if (k === ']' || k === '[') { run(() => this.growFont(k === ']' ? 1 : -1)); return; }
    const act = { z: () => this.undo(), y: () => this.redo(), a: () => this.selectAll(), b: () => this.toggle('bold'), i: () => this.toggle('italic'), u: () => this.toggle('underline'), j: () => this.typeText(PAGE), e: () => { if (this.anchor) this.edit({ t: 'delete' }); } }[code];
    if (act) run(act);
  }

  // ---------------- 커서 옮기기 ----------------
  /** 머리말이나 각주에서 본문으로 돌아간다 */
  leave() {
    this.later(async () => {
      let to = this.back;
      if (!to || this.adapter.place(to[0]) !== 'body') to = (this.adapter.linesOf(this.page ?? this.viewer.current) || []).find((l) => this.adapter.place(l.para) === 'body');
      if (to && !Array.isArray(to)) to = [to.para, to.from];
      this.back = null;
      if (to) { this.page = null; this.#go(to, false); }
    });
  }
  /** 머리말·각주처럼 다른 곳으로 가는 명령. 고른 글은 지우지 않고 그 끝에서 한다 */
  editAside(cmds) {
    this.later(() => { if (this.anchor) { this.caret = this.#order()[1]; this.anchor = null; } if (this.adapter.place(this.caret[0]) === 'body') this.back = this.caret; });
    return this.edit(cmds);
  }
  #go(p, shift, eol = false, scroll = true) {
    if (shift) this.anchor ||= this.caret; else this.anchor = null;
    // 본문과 머리말을 함께 고르지는 못한다
    if (this.anchor && Math.floor(this.anchor[0] / 1e6) !== Math.floor(p[0] / 1e6)) return;
    this.caret = p; this.eol = eol; this.object = null; this.pending = null; this.group++;
    if (same(this.anchor, p)) this.anchor = null;
    this.paint(scroll);
    this.#refresh();
  }
  /** 커서가 놓인 쪽과 줄 */
  #where(p = this.caret) {
    const a = this.adapter, n = a.pageCount(), start = Math.min(this.page ?? this.viewer.current, n - 1);
    for (let d = 0; d < n; d++) for (const i of d ? [start - d, start + d] : [start]) {
      const lines = i >= 0 && i < n && a.linesOf(i), l = lines && lineAt(lines, p, this.eol);
      if (l) return { page: i, lines, l };
    }
    return null;
  }
  #text(para) {
    const out = [];
    for (let i = 0; i < this.adapter.pageCount(); i++) for (const l of this.adapter.linesOf(i) || []) if (l.para === para) l.text.forEach((c, k) => { out[l.from + k] = c; });
    return out;
  }
  #horizontal(d, shift, word) {
    this.later(async () => {
      this.prefX = null;
      if (this.anchor && !shift) { this.#go(d < 0 ? this.#order()[0] : this.#order()[1], false); return; }
      const [para, off] = this.caret, text = this.#text(para), len = Math.max(this.now?.len ?? 0, text.length);
      if (d < 0 ? off <= 0 : off >= len) { this.#go((await this.adapter.session.ask({ op: 'walk', at: this.caret, back: d < 0 })).a, shift); return; }
      let to = off + d;
      if (word) {
        const kind = (k) => { const c = text[k]; return c == null || /\s/.test(c) ? 0 : isWord(c) ? 1 : 2; };
        if (d < 0) { to = off; while (to > 0 && !kind(to - 1)) to--; const k = kind(to - 1); while (to > 0 && k && kind(to - 1) === k) to--; } else { to = off; const k = kind(to); while (to < len && k && kind(to) === k) to++; while (to < len && !kind(to)) to++; }
      }
      this.#go([para, to], shift);
    });
  }
  #vertical(d, shift) {
    this.later(async () => {
      if (this.anchor && !shift) this.caret = this.#order()[d < 0 ? 0 : 1];
      let at = this.#where();
      if (!at) return;
      const keep = this.prefX ?? at.l.xs[this.caret[1] - at.l.from], part = this.adapter.place(this.caret[0]), mine = (ls) => ls.filter((l) => this.adapter.place(l.para) === part);
      let l = beside(mine(at.lines), at.l, keep, d);
      if (!l && part !== 'header') {
        const next = at.page + d;
        if (next < 0 || next >= this.adapter.pageCount()) return;
        await this.adapter.look([next], false);
        const list = mine(this.adapter.linesOf(next) || []);
        l = list.length ? hitLine(list, keep, d > 0 ? 0 : 1e6) : null;
        if (l) this.page = next;
      }
      if (!l) return;
      const off = offAt(l, keep);
      this.#go([l.para, off], shift, off === l.to && l.to > l.from);
      this.prefX = keep;
    });
  }
  #lineEnd(end, shift) { this.later(() => { const at = this.#where(); this.prefX = null; if (at) this.#go([at.l.para, end ? at.l.to - (at.l.text[at.l.to - at.l.from - 1] === LINE ? 1 : 0) : at.l.from], shift, end); }); }
  #paragraph(d, shift) {
    this.later(async () => {
      this.prefX = null;
      if (d < 0 && this.caret[1]) { this.#go([this.caret[0], 0], shift); return; }
      const { a } = await this.adapter.session.ask({ op: 'walk', at: this.caret, back: d < 0 });
      this.#go(d < 0 ? [a[0], 0] : a, shift);
    });
  }
  #ends(end, shift) { this.later(async () => { this.prefX = null; const { a } = await this.adapter.session.ask({ op: 'ends', at: this.caret }); this.page = end ? this.adapter.pageCount() - 1 : 0; this.#go(a[end ? 1 : 0], shift); if (!end) this.viewer.scrollEl.scrollTop = 0; }); }
  #screen(d, shift) {
    this.later(async () => {
      const v = this.viewer, at = this.#where();
      const r = at && caretRect(at.lines, this.caret, this.eol), x = this.prefX ?? r?.x ?? 0;
      v.scrollEl.scrollTop += d * (v.scrollEl.clientHeight - 40);
      const box = v.scrollEl.getBoundingClientRect(), s = this.#spot({ clientX: box.left + box.width / 2, clientY: box.top + box.height / 2, target: v.scrollEl });
      if (!s) return;
      await this.adapter.look([s.i], false);
      const lines = this.#open(s.i), h = lines.length && hit(lines, x, s.y);
      if (h) { this.page = s.i; this.#go(h.p, shift, h.eol); this.prefX = x; }
    });
  }
  selectAll() { this.later(async () => { const { a } = await this.adapter.session.ask({ op: 'ends', at: this.caret }); this.anchor = a[0]; this.caret = a[1]; this.object = null; this.paint(false); this.#refresh(false); }); }
  select(from, to, { focus = true } = {}) { this.later(() => { this.anchor = same(from, to) ? null : from; this.caret = to; this.object = null; this.paint(false); this.#refresh(false); if (focus) this.focus(); }); }
  #order() { return cmp(this.anchor, this.caret) < 0 ? [this.anchor, this.caret] : [this.caret, this.anchor]; }

  /** 파일을 끌고 있는 동안: 놓으면 들어갈 자리에 커서를 보인다 */
  dragTo(x, y) {
    const target = this.enabled && document.elementFromPoint(x, y), s = target?.closest?.('.page') && this.#spot({ clientX: x, clientY: y, target }), lines = s && this.#open(s.i), h = lines?.length && hit(lines, s.x, s.y);
    if (!h) return;
    this.dragged ??= { page: this.page, caret: this.caret, anchor: this.anchor, object: this.object, eol: this.eol };
    if (same(h.p, this.caret) && !this.anchor) return;
    Object.assign(this, { page: s.i, caret: h.p, anchor: null, object: null, eol: h.eol }); this.paint(false);
  }
  dragEnd(dropped) { const d = this.dragged; this.dragged = null; if (d && !dropped) { Object.assign(this, d); this.paint(false); } }

  // ---------------- 마우스 ----------------
  /** 화면 자리 → 쪽과 쪽 안 자리(문서 px) */
  #spot(e) {
    const els = this.viewer.pageEls;
    let i = -1, near = Infinity;
    for (let k = 0; k < els.length; k++) {
      const r = els[k].getBoundingClientRect(), d = Math.max(r.top - e.clientY, e.clientY - r.bottom, 0) * 2 + Math.max(r.left - e.clientX, e.clientX - r.right, 0);
      if (d < near) { near = d; i = k; }
    }
    if (i < 0) return null;
    const r = els[i].getBoundingClientRect(), size = this.adapter.pageSize(i), k = size.width / r.width;
    return { i, x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * k, k };
  }
  /** 지금 커서를 놓을 수 있는 줄: 머리말은 두 번 눌러야 들어간다 */
  #open(i, all = false) { return (this.adapter.linesOf(i) || []).filter((l) => all || this.adapter.place(l.para) !== 'header'); }
  #mouse() {
    const pages = this.viewer.pagesEl;
    let drag = null;
    pages.addEventListener('mousedown', (e) => {
      if (!this.enabled || (e.button !== 0 && e.button !== 2) || e.target.closest('button, input, a')) return;
      e.preventDefault();
      this.#endIme(); this.focus();
      const s = this.#spot(e), grip = e.target.closest('.od-wgrip');
      if (!s || !this.adapter.linesOf(s.i)) return;
      if (grip && this.object) { drag = { grip: { ...this.object }, x: e.clientX, y: e.clientY, k: s.k }; return; }
      const inHeader = this.adapter.place(this.caret[0]) === 'header', every = this.#open(s.i, true);
      const onText = every.some((l) => l.text.length && s.y >= l.top && s.y <= l.top + l.height && s.x >= l.xs[0] && s.x <= l.xs[l.xs.length - 1]);
      const o = this.#objects(s.i).find((b) => b.w > 4 && b.h > 4 && s.x >= b.x && s.x <= b.x + b.w && s.y >= b.y && s.y <= b.y + b.h && !(b.wrap === 'behind' && onText));
      const edge = !o && e.button === 0 && e.detail < 2 && !e.shiftKey && this.#edge(s);
      if (edge) { drag = { edge, page: s.i, x: e.clientX, y: e.clientY, k: s.k, d: 0 }; this.#mark(s.i, edge.axis, edge.at); return; }
      if (o && e.detail < 2 && e.button === 0) drag = { move: o, x: e.clientX, y: e.clientY, k: s.k };
      if (o && e.detail < 2) { this.later(() => { this.page = s.i; this.anchor = [o.para, o.at]; this.caret = [o.para, o.at + 1]; this.object = o; this.paint(false); this.#refresh(false); }); return; }
      const top = hitLine(every, s.x, s.y), onHeader = top && this.adapter.place(top.para) === 'header' && s.y >= top.top - 6 && s.y <= top.top + top.height + 6;
      const lines = this.#open(s.i, onHeader && (e.detail === 2 || inHeader)), h = hit(lines, s.x, s.y);
      if (!h) return;
      if (e.button === 2 && this.anchor && cmp(this.#order()[0], h.p) <= 0 && cmp(h.p, this.#order()[1]) <= 0) return; // 고른 글 위에서 메뉴
      const l = lineAt(lines, h.p, h.eol);
      this.later(() => {
        this.page = s.i; this.prefX = null;
        if (e.detail >= 3) { const n = this.#text(l.para).length; this.anchor = [l.para, 0]; this.#go([l.para, n], true, true, false); } else if (e.detail === 2 && !(onHeader && !inHeader)) {
          const t = this.#text(l.para), at = Math.min(h.p[1], t.length - 1), w = isWord(t[at] || ''); let a = at, b = at;
          while (a > 0 && isWord(t[a - 1] || '') === w && t[a - 1] !== ' ') a--;
          while (b < t.length && isWord(t[b] || '') === w && t[b] !== ' ') b++;
          this.anchor = [l.para, Math.max(0, a)]; this.#go([l.para, Math.max(a, b)], true, false, false);
        } else this.#go(h.p, e.shiftKey, h.eol, false);
      });
      if (e.button === 0 && e.detail < 2) drag = { text: true };
    });
    pages.addEventListener('mousemove', (e) => { // 표의 선 위에서는 끄는 커서
      if (drag || !this.enabled || e.buttons) return;
      const s = this.#spot(e), g = s && this.adapter.linesOf(s.i) && !e.target.closest('.od-wgrip') && !this.#objects(s.i).some((b) => s.x >= b.x && s.x <= b.x + b.w && s.y >= b.y && s.y <= b.y + b.h) ? this.#edge(s) : null;
      this.#cursor(g?.axis);
    });
    window.addEventListener('mousemove', (e) => {
      if (!drag || !this.enabled) return;
      if ((drag.edge || drag.move) && !(e.buttons & 1)) { this.#endDrag(); drag = null; this.paint(false); return; }
      if (drag.edge) {
        const g = drag.edge, c = g.cell; let d = (g.axis === 'x' ? e.clientX - drag.x : e.clientY - drag.y) * drag.k;
        if (g.axis === 'y') d = Math.max(d, 8 - c.h); // 줄은 글이 들어갈 만큼은 남긴다(그보다 낮추면 엔진이 글에 맞춘다)
        drag.d = d; this.#mark(drag.page, g.axis, g.at + d);
        return;
      }
      if (drag.move) {
        const o = drag.move, dx = (e.clientX - drag.x) * drag.k, dy = (e.clientY - drag.y) * drag.k;
        if (!drag.on && Math.hypot(dx, dy) < 4 * drag.k) return;
        drag.on = true; document.body.classList.add('od-moving');
        if (o.wrap) { this.object = { ...o, x: o.x + dx, y: o.y + dy }; drag.by = [dx, dy]; this.paint(false); return; }
        const s = this.#spot(e), lines = s && this.#open(s.i, this.adapter.place(o.para) === 'header').filter((l) => Math.floor(l.para / 1e6) === Math.floor(o.para / 1e6)), h = lines?.length && hit(lines, s.x, s.y);
        drag.to = h ? h.p : null;
        this.viewer.pagesEl.querySelectorAll('.od-drop').forEach((x) => x.remove());
        const r = h && caretRect(lines, h.p, h.eol), size = r && this.adapter.pageSize(s.i);
        if (r) { const m = document.createElement('div'); m.className = 'od-drop'; Object.assign(m.style, { left: `${(r.x / size.width) * 100}%`, top: `${(r.y / size.height) * 100}%`, height: `${(r.height / size.height) * 100}%` }); this.viewer.pageEls[s.i].append(m); }
        return;
      }
      if (drag.grip) { // 모서리를 끌면 비율을 지켜 크기를 바꾼다
        const g = drag.grip, w = Math.max(8, g.w + (e.clientX - drag.x) * drag.k), h = Math.max(8, g.h + (e.clientY - drag.y) * drag.k), r = Math.max(w / g.w, h / g.h);
        this.object = { ...g, w: g.w * r, h: g.h * r }; drag.moved = true; this.paint(false);
        return;
      }
      if (!(e.buttons & 1)) { drag = null; return; }
      const box = this.viewer.scrollEl.getBoundingClientRect(), over = Math.max(e.clientY - box.bottom + 12, 0) - Math.max(box.top + 12 - e.clientY, 0);
      if (over) this.viewer.scrollEl.scrollTop += over;
      const s = this.#spot(e), lines = s && this.#open(s.i, this.adapter.place(this.caret[0]) === 'header'), h = lines?.length && hit(lines, s.x, s.y);
      if (!h || same(h.p, this.caret)) return;
      this.page = s.i; this.#go(h.p, true, h.eol, false);
    });
    window.addEventListener('mouseup', () => {
      const was = drag, g = drag?.moved && this.object; drag = null;
      this.#endDrag();
      if (was?.edge) { if (Math.abs(was.d) >= 1) this.#pull(was); return; }
      if (was?.on) {
        const o = was.move, cmd = o.wrap ? { t: 'place', dx: was.by[0] * PT, dy: was.by[1] * PT, x: (o.x + was.by[0]) * PT, y: (o.y + was.by[1]) * PT } : was.to && { t: 'place', to: was.to };
        if (cmd) this.later(async () => { this.anchor = [o.para, o.at]; this.caret = [o.para, o.at + 1]; await this.#send({ op: 'edit', cmds: [cmd] }); this.group++; });
        return;
      }
      if (g) this.later(async () => { this.anchor = null; this.caret = [g.para, g.at]; await this.#send({ op: 'edit', cmds: [{ t: 'size', w: g.w * PT, h: g.h * PT }] }); this.group++; });
    });
    pages.addEventListener('contextmenu', (e) => { if (!this.enabled) return; e.preventDefault(); this.onContextMenu(e.clientX, e.clientY); });
  }

  /** 표의 선: 글을 고르기 쉽게 화면에서 3px 안에서만 잡는다 */
  #edge(s) {
    const list = this.adapter.cellsOf(s.i), head = this.adapter.place(this.caret[0]) === 'header';
    return list.length ? edgeAt(list.filter((c) => (this.adapter.place(c.para) === 'header') === head), s.x, s.y, 3 * s.k) : null;
  }
  #cursor(axis) { const c = this.viewer.pagesEl.classList; c.toggle('od-ew', axis === 'x'); c.toggle('od-ns', axis === 'y'); }
  #mark(i, axis, at) {
    this.viewer.pagesEl.querySelector('.od-guide')?.remove();
    const m = document.createElement('div'), size = this.adapter.pageSize(i);
    m.className = `od-guide ${axis}`;
    if (axis === 'x') m.style.left = `${(at / size.width) * 100}%`; else m.style.top = `${(at / size.height) * 100}%`;
    this.viewer.pageEls[i].append(m);
  }
  #endDrag() { this.viewer.pagesEl.querySelectorAll('.od-guide, .od-drop').forEach((x) => x.remove()); document.body.classList.remove('od-moving'); }
  /** 끈 만큼 칸 너비나 줄 높이를 바꾼다 */
  #pull({ edge: { axis, cell: c, line }, page, d }) {
    this.edit(axis === 'x' ? { t: 'colline', at: c.para, up: c.up, line, d: d * PT, edges: this.edges(c.table, page) } : { t: 'rowline', at: c.para, up: c.up, line, h: (c.h + d) * PT }, { keep: true });
  }

  // ---------------- 서식 ----------------
  setChar(v) {
    const p = charProps(v);
    if (this.anchor) { this.edit({ t: 'char', props: p }); return; }
    this.later(() => { this.pending = { ...this.pending, ...p }; this.#emit(); }); // 이제 치는 글에
  }
  toggle(name) { this.setChar({ [name]: !this.state().char?.[name] }); }
  setFont(name) { this.setChar({ fontName: name }); }
  setSize(pt) { this.setChar({ fontSize: Math.round(pt * 2) * 50 }); }
  growFont(d) { this.later(() => { const n = (this.state().char?.fontSize || 1000) / 100 + d; if (n >= 1) this.setSize(n); }); }
  setPara(v) { return this.edit({ t: 'para', props: paraProps(v) }); }
  setStyle(id) { this.edit({ t: 'para', props: { style: String(id) } }); }

  // ---------------- 복사·붙이기·되돌리기 ----------------
  /** 붙이기: 오픈두루 워드에서 복사한 것은 서식째, 다른 곳의 글은 웹 글로 받아 표와 글자 모양을 살린다 */
  async pasteContent(text, html) {
    const plain = (s) => String(s || '').replace(/\r\n?/g, '\n').replace(/\n$/, ''), mine = this.clip && (html ? html.includes(`data-od-word="${this.clip.id}"`) : plain(text) === plain(this.clip.text));
    await this.settle(); // 앞의 고치기가 끝나야 커서가 표 안인지 안다
    // 칸을 복사해 표 안에 붙이면 칸마다 채운다
    const rows = mine ? this.clip.rows : /<table[\s>]/i.test(html) && /\t|\n/.test(plain(text).trim()) ? plain(text).split('\n').map((l) => l.split('\t')) : null;
    if (rows?.length && this.now?.table) { await this.edit({ t: 'fill', rows }); return; }
    if (mine) { await this.edit({ t: 'paste' }, { bin: this.clip.bin }); return; }
    let got = null;
    if (html) try { got = await fromHtml(html); } catch (e) { console.warn('웹 글 붙이기', e); }
    if (got) {
      if (got.lost) this.notify(`그림 ${got.lost}개는 붙이지 못했습니다.`);
      if (await this.edit({ t: 'paste' }, { bin: got.bin }) || !text) return;
    }
    if (text) await this.paste(text);
  }
  /** 글만 붙인다 */
  paste(text) { return this.edit({ t: 'insert', text: String(text).replace(/\r\n?/g, '\n').replace(/\n$/, '') }); }
  async clipboard(action) {
    this.focus();
    if (action === 'paste') {
      try {
        let text = '', html = '', pic = null;
        for (const item of await navigator.clipboard.read()) {
          if (item.types.includes('text/html')) html = await (await item.getType('text/html')).text();
          if (item.types.includes('text/plain')) text = await (await item.getType('text/plain')).text();
          if (item.types.includes('image/png')) pic = await item.getType('image/png');
        }
        if (text || html) await this.pasteContent(text, html); else if (pic) await this.insertPicture(new Uint8Array(await pic.arrayBuffer()));
      } catch { if (this.clip) await this.pasteContent(this.clip.text, ''); else this.notify('클립보드를 읽지 못했습니다. Ctrl+V로 붙이십시오.'); }
      return;
    }
    await this.later(async () => {
      if (!this.anchor) { this.notify('글을 고르십시오.'); return; }
      const [from, to] = this.#order(), many = this.block(), r = await this.adapter.session.ask({ op: 'copy', from, to }), id = `${Date.now()}`;
      let html = '';
      try { html = toHtml(r.bin); } catch (e) { console.warn('복사할 웹 글', e); }
      const text = many ? rowsOf(html).map((x) => x.map((t) => t.replace(/\s+/g, ' ')).join('\t')).join('\n') : r.a.text;
      this.clip = { id, bin: r.bin.slice(), text, rows: many ? rowsOf(html) : null };
      html = `<div data-od-word="${id}">${html}</div>`;
      try { await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([text], { type: 'text/plain' }) })]); } catch { await navigator.clipboard.writeText(text); }
      if (action === 'cut') await this.#send({ op: 'edit', cmds: [{ t: 'delete' }] });
      this.group++;
    });
  }
  async insertPicture(bytes) {
    try {
      const img = await createImageBitmap(new Blob([bytes])), known = (bytes[0] === 0x89 && bytes[1] === 0x50) || (bytes[0] === 0xff && bytes[1] === 0xd8) || (bytes[0] === 0x47 && bytes[1] === 0x49);
      if (!known) { // BMP 등은 PNG로 바꿔 넣는다
        const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d').drawImage(img, 0, 0);
        bytes = new Uint8Array(await (await new Promise((r) => c.toBlob(r, 'image/png'))).arrayBuffer());
      }
      await this.edit({ t: 'image', w: img.width * PT, h: img.height * PT }, { bin: bytes });
    } catch (e) { console.warn(e); this.notify('그림을 읽지 못했습니다.'); }
  }
  undo() { this.#endIme(); this.later(async (a) => { await this.#send({ op: 'undo' }, undefined, a); this.group++; }, true); }
  redo() { this.later(async (a) => { await this.#send({ op: 'redo' }, undefined, a); this.group++; }, true); }

  /** 찾은 곳을 바꾼다 → 바꾼 곳 수 */
  async replace(hits, text) {
    const list = hits.filter((h) => !h.locked).map((h) => [...h.at, h.to[1]]);
    if (!list.length) return 0;
    return (await this.edit({ t: 'replace', list, text })) ? list.length : 0;
  }

  /** a~b를 text로 바꾸되 커서는 치던 자리에 둔다 */
  swap(a, b, text) {
    return this.later(async () => {
      this.#warn();
      const c = this.caret, more = count(text) - (b[1] - a[1]), move = !this.anchor && c[0] === a[0] && c[1] >= b[1];
      await this.#send({ op: 'edit', cmds: [{ t: 'replace', list: [[...a, b[1]]], text }], group: '' });
      this.group++;
      if (move) { this.caret = [c[0], c[1] + more]; this.#refresh(false); }
    });
  }
  /** 문단의 글자들(지금 자리를 아는 쪽에서만) */
  textOf(para) { return this.#text(para); }

  // ---------------- 그리기 ----------------
  #clear() { for (const el of this.viewer.pagesEl.querySelectorAll('.od-caret, .od-sel, .od-comp, .od-wobj, .od-cell')) el.remove(); }
  paint(scroll = true) {
    this.#clear();
    if (!this.enabled) return;
    for (const i of this.viewer.visible) this.#paintPage(i, this.viewer.pageEls[i]);
    if (scroll) this.#reveal();
    this.#emit();
  }
  #paintPage(i, el) {
    if (!this.enabled || !el) return;
    el.querySelectorAll('.od-caret, .od-sel, .od-comp, .od-wobj, .od-cell').forEach((x) => x.remove());
    const lines = this.adapter.linesOf(i), size = this.adapter.pageSize(i);
    if (!lines) return;
    const box = (cls, r) => { const d = document.createElement('div'); d.className = cls; Object.assign(d.style, { left: `${(r.x / size.width) * 100}%`, top: `${(r.y / size.height) * 100}%`, height: `${(r.height / size.height) * 100}%`, ...(r.width == null ? {} : { width: `${(r.width / size.width) * 100}%` }) }); el.append(d); return d; };
    this.spell?.paint(i, el, size);
    const o = this.object;
    if (o) { if (o.page === i) box('od-wobj', { x: o.x, y: o.y, width: o.w, height: o.h }).innerHTML = '<i class="od-wgrip" ></i>'; return; }
    const many = this.block();
    if (many) { for (const c of inBlock(this.adapter.cellsOf(i), many)) box('od-cell', { x: c.x, y: c.y, width: c.w, height: c.h }); return; }
    if (this.anchor) {
      const d = rectsOf(lines, ...this.#order()).map((r) => `M${r.x} ${r.y}h${r.width}v${r.height}h${-r.width}z`).join('');
      if (d) el.insertAdjacentHTML('beforeend', `<svg class="od-sel" viewBox="0 0 ${size.width} ${size.height}" preserveAspectRatio="none" aria-hidden="true"><path d="${d}"/></svg>`);
    }
    if (this.comp?.n) for (const r of rectsOf(lines, [this.caret[0], this.caret[1] - this.comp.n], this.caret)) box('od-comp', r);
    // 머리말은 쪽마다 있으니 지금 고치는 쪽에만 커서를 그린다
    const at = this.#where();
    if (at?.page === i) box('od-caret', caretRect(lines, this.caret, this.eol));
  }
  #reveal() {
    const at = this.#where(), v = this.viewer;
    if (!at) { // 커서 쪽을 아직 모른다
      if (this.page != null && !this.adapter.linesOf(this.page)) this.adapter.look([this.page], false).then(() => { if (this.#where()) this.paint(true); }, () => {});
      return;
    }
    const r = caretRect(at.lines, this.caret, this.eol), el = v.pageEls[at.page], s = v.scale, sc = v.scrollEl;
    if (!el) return;
    const y = el.offsetTop + r.y * s, h = r.height * s, x = el.offsetLeft + r.x * s;
    if (y < sc.scrollTop + 8) sc.scrollTop = Math.max(0, y - 40); else if (y + h > sc.scrollTop + sc.clientHeight - 8) sc.scrollTop = y + h - sc.clientHeight + 40;
    if (x < sc.scrollLeft + 8) sc.scrollLeft = Math.max(0, x - 40); else if (x > sc.scrollLeft + sc.clientWidth - 8) sc.scrollLeft = x - sc.clientWidth + 40;
    const b = el.getBoundingClientRect(); // 입력기 후보 창이 커서 옆에 뜨게
    Object.assign(this.ta.style, { left: `${Math.round(b.left + r.x * s)}px`, top: `${Math.round(b.top + r.y * s)}px`, height: `${Math.max(12, Math.round(h))}px`, fontSize: `${Math.max(10, Math.round(h * 0.8))}px` });
  }

  // ---------------- 도구 줄에 알릴 것 ----------------
  /** 커서를 옮긴 뒤 그 자리의 모양을 묻는다. 잇따라 옮기면 마지막 것만 */
  #refresh(scroll = true) {
    clearTimeout(this.askTimer);
    this.askTimer = setTimeout(() => {
      if (!this.adapter || !this.enabled) return;
      const known = !!this.#where();
      this.#queue(async () => { if (known) { this.now = (await this.adapter.session.ask({ op: 'state', from: this.anchor || this.caret, to: this.caret })).a; this.#emit(); } else if (scroll) await this.#send({ op: 'look' }); });
    }, this.now ? 90 : 0);
  }
  state() {
    if (!this.enabled) return { enabled: false };
    const s = this.now || { char: {}, para: {} }, c = { ...s.char, ...this.pending }, p = s.para;
    return {
      enabled: true, word: true,
      char: charLook(c),
      para: paraLook(p),
      style: p.style ? { id: p.style } : null,
      hasSel: !!this.anchor, inCell: !!s.table, place: this.adapter.place(this.caret[0]), object: this.object, many: !!s.table && !!this.block(), lock: s.lock, canUndo: !!s.undo, canRedo: !!s.redo,
    };
  }
  #emit() { clearTimeout(this.emitTimer); this.emitTimer = setTimeout(() => this.onState(this.state()), 0); }
}
/** 엔진의 모양 → 화면이 보일 값 */
export const charLook = (c) => ({ fontFamily: c.font, fontSize: (c.size || 10) * 100, bold: !!c.bold, italic: !!c.italic, underline: !!c.underline, strikethrough: !!c.strike, textColor: c.color ? `#${c.color.replace('#', '')}` : '#000000', shadeColor: c.highlight ? `#${c.highlight.replace('#', '')}` : '#ffffff', superscript: c.script === 'super', subscript: c.script === 'sub', spacing: c.spacing || 0, scale: c.scale || 100 });
export const paraLook = (p) => ({ alignment: p.align, lineSpacingType: p.line ? 'Percent' : 'Fixed', lineSpacing: p.line ? p.line * 100 : p.lineExact, list: p.list, before: p.before, after: p.after, left: p.left, right: p.right, first: p.first });
/** 화면의 글자 모양 → 엔진의 값 */
export function charProps(v) {
  const p = {};
  for (const [k, to] of [['bold', 'bold'], ['italic', 'italic'], ['underline', 'underline'], ['strikethrough', 'strike'], ['textColor', 'color'], ['fontName', 'font'], ['spacing', 'spacing'], ['scale', 'scale']]) if (k in v) p[to] = v[k];
  if ('fontSize' in v) p.size = v.fontSize / 100;
  if ('shadeColor' in v) p.highlight = v.shadeColor === '#ffffff' ? null : v.shadeColor;
  if ('superscript' in v || 'subscript' in v) p.script = v.superscript ? 'super' : v.subscript ? 'sub' : 'none';
  return p;
}
/** 화면의 문단 모양 → 엔진의 값 */
export function paraProps(v) {
  const p = {};
  if (v.alignment) p.align = v.alignment === 'split' ? 'distribute' : v.alignment;
  if (v.lineSpacing) p.line = v.lineSpacing / 100;
  for (const k of ['lineExact', 'before', 'after', 'left', 'right', 'first', 'breakBefore', 'keepNext']) if (k in v) p[k] = v[k];
  return p;
}
/** 복사한 표의 칸마다의 글 */
function rowsOf(html) {
  const t = new DOMParser().parseFromString(html, 'text/html').querySelector('table');
  return t ? [...t.rows].map((r) => [...r.cells].map((c) => [...c.children].map((p) => p.textContent).join('\n').trim())) : [];
}
export { OBJECT };
