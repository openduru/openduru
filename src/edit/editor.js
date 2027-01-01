// 한글 문서 편집: 쪽 위의 커서·선택, 글자 치기(한글 입력기 포함), 지우기, 서식, 되돌리기.
// 쪽은 엔진이 그린 SVG 그대로 두고, 커서·선택만 쪽 위에 얹는다. 고칠 때마다 엔진이 다시 조판하고 보이는 쪽만 다시 그린다.
// 엔진 쪽 일은 doc-ops.js가 한다(여기는 화면과 글쇠).
import { TrackOps } from './track-ops.js';
import { DocOps, History, sameBox, cmp, samePos, at, mergeChar, overlayChar } from './doc-ops.js';
import { TableSelect } from './table-select.js';
import { ObjectSelect } from './object-select.js';
import { TableLines } from './table-lines.js';
import { columnBreak } from './page-ops.js';
import { LINES, PATHS, SHAPE_NAMES, outline, quarterOf, boundsOf, pathOf, straight } from './draw-path.js';
import { LINKS } from './object-points.js';
import { sortParagraphs, sortRows, changeText, eraseCodes } from './text-tools.js';
import { takeFormat, giveBody } from './format-copy.js';
import { isNote } from './side-ops.js';
import { referenceAt } from './long-ops.js';
import { artOf } from './text-art-ui.js';
import { videoOf } from './video-ui.js';
import { fieldAt, holdField, linkAt, objectLink } from './insert-ops.js';
import { SideBar } from './side-bar.js';
import { setTyping, onAltSpace } from '../platform.js';
import { lateIme, touchHangul } from '../ime-late.js';
import { guarded } from '../engine-guard.js';

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || '');
const WORD = /[\p{L}\p{N}_]/u;

/** 사용자에게 보일 까닭. 앱이 적은 쉬운 말만 보이고 엔진의 말은 기록에만 남긴다 */
const reason = (err) => { const t = err instanceof Error ? err.message : ''; return /[가-힣]/.test(t) && !/오류|유효하지|자원 상한|찾을 수 없습니다/.test(t) ? ` (${t.slice(0, 80)})` : ''; };

export class HwpEditor {
  /**
   * viewer: PageViewer, onChange({ pagesChanged }): 문서가 바뀜, onState(state): 커서 자리 서식이 바뀜,
   * notify(msg): 알림
   */
  constructor({ viewer, onChange = () => {}, onState = () => {}, notify = () => {}, onCommand = () => {}, onContextMenu = () => {} }) {
    this.onContextMenu = onContextMenu; // (화면 x, y)
    this.onCommand = onCommand; // 표 탭·메뉴와 같은 명령 이름
    this.cells = new TableSelect(this, { onCommand });
    this.objects = new ObjectSelect(this);
    this.tableLines = new TableLines(this);
    this.sideBar = new SideBar(this);
    this.memoMarks = null; // 메모 표시(편집 화면을 꾸릴 때 붙인다)
    this.onLink = () => false; // Ctrl+누르기: 링크면 열고 true
    this.viewer = viewer;
    this.onChange = onChange;
    this.onState = onState;
    this.notify = notify;
    this.adapter = null;
    this.ops = null;
    this.history = null;
    this.enabled = false;
    this.caret = null;
    this.anchor = null; // 선택 시작(없으면 선택 없음)
    this.prefX = -1; // 위·아래로 옮길 때 지킬 가로 자리
    this.pending = null; // 고른 글 없이 누른 서식(다음에 치는 글에 입힌다)
    this.composing = false;
    this.lastCopy = null; // 오픈두루에서 복사한 글(붙일 때 엔진 클립보드를 쓸지 판단)
    this.grid = null; // (자리, 'x'|'y', 쪽) → 격자에 맞춘 자리(ui/view-tools.js)
    this.moving = null; // 옮기는 동안의 안내선 { move, size, end }
    this.drawing = null; // 그리려고 고른 도형 { type, from, box, flip }
    this.author = () => ''; // 변경 기록에 남길 이름(track-ui.js)
    this.format = null; // 모양 복사(Alt+C)로 담아 둔 모양
    this.#makeInput();
    this.#bindMouse();
  }

  // ---------------- 문서 붙이기·켜고 끄기 ----------------
  attach(adapter) {
    if (this.adapter === adapter) return;
    this.detach();
    this.adapter = adapter;
    if (!adapter) return;
    if (!adapter.editState) {
      const ops = new TrackOps(adapter.doc, () => this.author());
      adapter.editState = { ops, history: new History(ops), caret: null, anchor: null };
    }
    this.ops = adapter.editState.ops;
    this.cells.attach(this.ops); this.tableLines.reset(); this.objects.attach(this.ops);
    this.history = adapter.editState.history;
    this.caret = adapter.editState.caret;
    this.anchor = adapter.editState.anchor;
    adapter.afterPaint = (i, el) => this.#paintPage(i, el);
  }

  detach() {
    this.#finishComposition();
    if (this.adapter) {
      Object.assign(this.adapter.editState || {}, { caret: this.caret, anchor: this.anchor });
      if (this.adapter.afterPaint) this.adapter.afterPaint = null;
    }
    this.only = null;
    this.#clearOverlays();
    this.cells.attach(null); this.tableLines.reset(); this.objects.attach(null);
    clearTimeout(this.settleTimer);
    this.adapter = null; this.ops = null; this.history = null; this.caret = null; this.anchor = null;
    this.pending = null;
  }

  /** 화면의 이 자리에 커서를 둔다(파일을 놓은 자리). 문서 밖이면 커서를 그대로 둔다 */
  caretAt(x, y) {
    const p = this.pointAt?.(x, y); if (!p) return false;
    this.objects.leave(false); this.cells.leave(false); this.#moveTo(p, false); return true;
  }

  /** 파일을 끌고 있는 동안: 놓으면 들어갈 자리에 커서를 보인다(정품과 같다) */
  dragTo(x, y) {
    const p = this.enabled && !this.comp && this.pointAt?.(x, y); if (!p) return;
    this.dragged ??= { caret: this.caret, anchor: this.anchor };
    if (samePos(p, this.caret) && !this.anchor) return;
    this.anchor = null; this.caret = p; this.paint(false);
  }
  /** 끌기가 끝났다. 놓지 않고 나갔으면 커서와 블록을 되돌린다 */
  dragEnd(dropped) {
    const d = this.dragged; this.dragged = null;
    if (d && !dropped) { this.caret = d.caret; this.anchor = d.anchor; this.paint(false); }
  }

  /** 편집 탭을 열면 켠다. 고칠 수 없는 문서면 까닭을 돌려준다. */
  enable(on) {
    on = !!on && !!this.adapter;
    if (on && this.adapter.readOnlyReason) { this.notify(this.adapter.readOnlyReason); on = false; }
    if (!on) this.#finishComposition();
    this.enabled = on;
    document.body.classList.toggle('od-editing', on);
    if (on) {
      if (!this.caret) this.caret = this.#firstCaret();
      this.paint(true);
      this.focus();
    } else {
      this.#clearOverlays();
      this.ta.blur();
    }
    this.#emitState();
    return on;
  }

  focus() { if (this.enabled) this.ta.focus({ preventScroll: true }); }

  /** 명령 글쇠가 한글 입력기를 거쳐 왔으면(Process) 자모가 새 창의 칸에 들어가지 않게 입력기를 비운 뒤 실행한다 */
  afterIme(e, fn) { if (e.key === 'Process') this.cancelIme(true, fn); else fn(); }

  /** 이어 누르는 글쇠가 한글 입력기의 Process 글쇠를 삼킨 직후, 뒤따르는 자모 입력을 비운다 */
  cancelIme(refocus = true, then = null) {
    this.dropIme = true;
    this.composing = false;
    this.comp = null;
    this.ta.blur();
    this.ta.value = '';
    clearTimeout(this.dropImeTimer);
    this.dropImeTimer = setTimeout(() => {
      this.dropIme = false;
      this.ta.value = '';
      if (refocus && !document.querySelector('.odc-backdrop')) this.focus();
      then?.();
    }, 30);
  }

  /** 조합 중인 글자를 현재 자리에서 확정하고 입력기 상태를 비운다(다른 곳 클릭·편집 종료 전) */
  #finishComposition() {
    if (!this.composing && !this.comp) return;
    const text = this.compText;
    this.ta?.blur();
    this.comp = null;
    lateIme.finished(text);
    if (text) this.onType?.(text);
    this.composing = false;
    if (this.ta) this.ta.value = '';
  }

  #firstCaret() {
    // 지금 보이는 쪽의 첫 글 자리
    const page = this.viewer.current || 0;
    const info = this.adapter.pageSize(page);
    const p = this.ops.hit(page, 1, 1) || this.ops.hit(page, (info?.width || 100) / 2, 100);
    return p || { sec: 0, para: 0, off: 0, cell: null };
  }

  // ---------------- 입력칸(보이지 않는 textarea: 글쇠와 한글 입력기를 받는다) ----------------
  #makeInput() {
    const ta = document.createElement('textarea');
    ta.className = 'od-input';
    ta.setAttribute('aria-label', '문서 편집');
    ta.setAttribute('autocomplete', 'off');
    ta.setAttribute('autocorrect', 'off');
    ta.setAttribute('autocapitalize', 'off');
    ta.spellcheck = false;
    document.body.appendChild(ta);
    this.ta = ta;
    ta.addEventListener('keydown', (e) => this.#plainShortcut(e), true); // 다른 글쇠 받는 곳보다 먼저
    ta.addEventListener('keydown', (e) => this.#onKey(e));
    // 조합 중인 글자도 문서에 바로 넣어 문서 글꼴로 제자리에 그린다(한글처럼).
    // 조합이 바뀔 때마다 앞서 넣은 조합 글자를 바꿔 넣고, 끝나면 그대로 둔다.
    const begin = () => { this.composing = true; this.comp = null; this.compText = ''; };
    ta.addEventListener('compositionstart', () => { if (!this.dropIme && !lateIme.waiting) begin(); });
    ta.addEventListener('compositionupdate', (e) => {
      if (this.dropIme) { ta.value = ''; return; }
      if (!this.composing) { if (!e.data || lateIme.take(e.data, false)) return; lateIme.clear(); begin(); }
      this.#compose(e.data || '');
    });
    ta.addEventListener('compositionend', (e) => {
      if (this.dropIme || !this.composing) { if (!this.dropIme) lateIme.take(e.data || ''); ta.value = ''; return; }
      this.#compose(e.data || '', true);
      if (e.data) this.onType?.(e.data);
      this.composing = false;
      ta.value = '';
    });
    ta.addEventListener('beforeinput', (e) => { this.touchIns = !!globalThis.DuruApple && !!e.inputType?.startsWith('insert'); });
    ta.addEventListener('input', (e) => {
      this.touchIns = false;
      if (this.dropIme) { ta.value = ''; return; }
      if (e.isComposing || this.composing) return;
      // iOS 화면 자판: 조합하는 동안은 칸을 비우지 않는다. 칸의 글은 믿을 수 없어(빈칸이 들어 있다) 지우기·넣기 이벤트로 따라간다(touchHangul)
      if (globalThis.DuruApple && (this.comp || touchHangul(e.data || '').comp)) {
        const buf = this.touchBuf = e.inputType === 'deleteContentBackward' ? [...(this.comp ? this.touchBuf : '')].slice(0, -1).join('') : (this.comp ? this.touchBuf : '') + (e.data ?? ''); // 조합이 끝났으면(다른 곳을 눌렀거나 명령 글쇠) 새로 시작한다
        const { comp, rest } = touchHangul(buf);
        if (comp && !rest) { this.#compose(comp); return; }
        ta.value = '';
        if (this.comp) this.#compose(comp, true);
        if (comp) this.onType?.(comp);
        if (rest) { this.typeText(rest); this.onType?.(rest); }
        return;
      }
      const text = ta.value;
      ta.value = '';
      if (text && !lateIme.take(text)) { this.typeText(text); this.onType?.(text); }
    });
    ta.addEventListener('copy', (e) => { if (this.#copyTo(e.clipboardData)) { e.preventDefault(); this.#copied(e.clipboardData); } });
    ta.addEventListener('cut', (e) => { if (this.#copyTo(e.clipboardData)) { e.preventDefault(); this.#copied(e.clipboardData); this.#removeCopied(); } });
    ta.addEventListener('paste', (e) => { e.preventDefault(); this.#pasteFrom(e.clipboardData); });
    ta.addEventListener('focus', () => { document.body.classList.add('od-focus'); setTyping(true); });
    ta.addEventListener('blur', () => { document.body.classList.remove('od-focus'); setTyping(false); });
    onAltSpace(() => { if (this.enabled && document.activeElement === ta) this.typeText('\u2007'); });
  }

  /**
   * 한글 입력 상태에서 Ctrl·Alt 글쇠가 'Process'로 오거나 글자를 조합하는 중에 오면, 조합을 끝내고 보통 글쇠로 바꿔 다시 보낸다.
   * 붙이기·복사·오려 두기는 브라우저가 스스로 하는 일이라 그대로 둔다.
   */
  #plainShortcut(e) {
    if (!e.isTrusted) return;
    lateIme.key(e);
    const letter = /^Key([A-Z])$/.exec(e.code || '')?.[1]?.toLowerCase();
    const digit = /^Digit(\d)$/.exec(e.code || '')?.[1];
    if (this.sent && this.sent.code === e.code && e.timeStamp - this.sent.at < 80 && !e.repeat) { this.sent = null; e.preventDefault(); e.stopImmediatePropagation(); return; } // 입력기가 같은 글쇠를 한 번 더 보냄
    this.sent = null;
    const mod = e.ctrlKey || e.metaKey;
    if (!(mod || e.altKey) || !(letter || digit) || !(e.key === 'Process' || e.isComposing || this.composing)) return;
    if (mod && !e.altKey && 'cvx'.includes(letter || '-')) return;
    e.preventDefault(); e.stopImmediatePropagation();
    this.sent = { code: e.code, at: e.timeStamp }; // 앱이 바빠 늦게 받아도 눌린 때로 견준다
    this.#finishComposition();
    this.focus();
    this.ta.dispatchEvent(new KeyboardEvent('keydown', { key: letter ? (e.shiftKey ? letter.toUpperCase() : letter) : digit, code: e.code, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, shiftKey: e.shiftKey, bubbles: true, cancelable: true }));
  }

  // ---------------- 마우스 ----------------
  #bindMouse() {
    const pages = this.viewer.pagesEl;
    let dragging = false;
    let dragFrom = null; // 끌기 시작한 자리
    let edge = null; // 끄는 중인 표 경계
    let grip = null; // 끄는 중인 개체 모서리
    let pressed = null; // 누른 개체 { o, x, y, s }. 끌면 옮기기가 되고 move가 놓을 자리다
    let scroller = 0; // 끌면서 화면 끝에 닿았을 때 굴리기
    const spot = (e) => { // 쪽 번호와 쪽 안 자리(문서 px)
      const els = this.viewer.pageEls;
      let i = -1, near = Infinity;
      const t = e.target.closest?.('.page');
      if (t && pages.contains(t)) i = Number(t.dataset.index);
      else {
        for (let k = 0; k < els.length; k++) { const r = els[k].getBoundingClientRect(); if (e.clientY >= r.top && e.clientY <= r.bottom) { const d = Math.max(r.left - e.clientX, e.clientX - r.right, 0); if (d < near) { near = d; i = k; } } else if (r.top > e.clientY) break; } // 나란히 놓인 쪽은 가로로 가까운 쪽
      }
      if (i < 0) return null;
      const r = els[i].getBoundingClientRect();
      const size = this.adapter.pageSize(i);
      const x = ((e.clientX - r.left) / r.width) * size.width;
      const y = ((e.clientY - r.top) / r.height) * size.height;
      return { i, x: Math.max(0, Math.min(size.width, x)), y: Math.max(0, Math.min(size.height, y)), k: r.width / size.width };
    };
    const posAt = (e, detail = 0) => {
      const s = spot(e);
      if (!s) return null;
      if (!detail && dragFrom?.box) return this.ops.side.hit(dragFrom, s.x, s.y, this.ops.version); // 머리말·각주 안에서 끄는 중
      const p = this.#sideAt(s, detail) || this.ops.hit(s.i, s.x, s.y), note = !detail && dragFrom && this.ops.noteOf(p), from = note && this.ops.noteOf(dragFrom);
      return note && (from?.sec !== note.sec || from.host !== note.host || from.ctrl !== note.ctrl) ? null : p; // 본문에서 끌어 각주 안의 표로 들어가지 않는다
    };
    this.pointAt = (x, y) => { const target = document.elementFromPoint(x, y); return target?.closest('.page') && pages.contains(target) ? posAt({ clientX: x, clientY: y, target }, 1) : null; };
    const edgeAt = (e) => {
      if (this.finger) return null; // 손가락으로는 칸을 누르다 표의 선을 자주 건드린다. 선 옮기기는 펜이나 마우스로
      const s = e.target.closest?.('.page') && spot(e), g = s ? this.cells.edgeAt(s.i, s.x, s.y, s.k) : null;
      return g?.axis && !g.outer && this.cells.block?.object && this.cells.contains(g.p) ? null : g; // 통째로 고른 표의 안쪽 선은 크기 바꾸기가 아니라 옮기기
    };
    const objectAt = (e) => { const s = e.target.closest?.('.page') && spot(e); return s ? this.objects.at(s.i, s.x, s.y, s.k, this.ops.hit(s.i, s.x, s.y)) : null; };
    const gripAt = (e) => { const s = e.target.closest?.('.page') && spot(e); return s ? this.objects.handleAt(s.i, s.x, s.y, s.k, e.shiftKey) : null; };
    const snap = (v, axis, page) => (this.grid ? this.grid(v, axis, page) : v);
    const setEdgeCursor = (g) => { pages.classList.toggle('od-ew', g?.axis === 'x'); pages.classList.toggle('od-ns', g?.axis === 'y'); pages.classList.toggle('od-tbl', !!g && !g.axis); };
    // 개체를 고를 수 있는 자리에서는 화살표에 점선 네모가 붙은 모양
    const hover = (e) => {
      if (this.drawing) return;
      const h = gripAt(e), g = h ? null : edgeAt(e);
      setEdgeCursor(g);
      const box = h && h.cx !== undefined;
      pages.classList.toggle('od-nwse', !!box && h.cx === h.cy);
      pages.classList.toggle('od-nesw', !!box && h.cx !== h.cy);
      pages.classList.toggle('od-grab', !!h && !box);
      if (!h && !g && (objectAt(e) || ((e.altKey || this.cells.block?.object) && ((p) => p?.cell && (e.altKey || this.cells.contains(p)))(posAt(e))))) pages.classList.add('od-tbl');
    };
    const guide = (g, at0) => {
      pages.querySelector('.od-guide')?.remove();
      const el = g && this.viewer.pageEls[g.page];
      if (!el) return;
      const size = this.adapter.pageSize(g.page), m = document.createElement('div');
      m.className = `od-guide ${g.axis}`;
      m.style[g.axis === 'x' ? 'left' : 'top'] = `${(at0 / (g.axis === 'x' ? size.width : size.height)) * 100}%`;
      el.appendChild(m);
    };
    // 도형을 그리는 중: 누른 자리부터 끈 자리까지. Shift는 정사각형·원, 선은 가로·세로로 곧게
    const sketch = (e) => {
      const d = this.drawing, s = spot(e);
      if (s?.i !== d.from.i) return;
      if (d.type === 'free') { // 자유선: 끈 자취 그대로
        d.pts ||= [{ x: d.from.x, y: d.from.y }];
        if (Math.hypot(s.x - d.pts.at(-1).x, s.y - d.pts.at(-1).y) < 1) return;
        d.pts.push({ x: s.x, y: s.y });
        const z = this.adapter.pageSize(s.i);
        this.#ghost({ o: { page: s.i }, size: { x: 0, y: 0, w: z.width, h: z.height } });
        this.#ghostPath(s.i, `0 0 ${z.width} ${z.height}`, pathOf(d.pts, false));
        return;
      }
      let dx = snap(s.x, 'x', s.i) - d.from.x, dy = snap(s.y, 'y', s.i) - d.from.y;
      if (e.shiftKey) {
        if (LINES.has(d.type)) { if (Math.abs(dx) >= Math.abs(dy)) dy = 0; else dx = 0; } else { const m = Math.max(Math.abs(dx), Math.abs(dy)); dx = dx < 0 ? -m : m; dy = dy < 0 ? -m : m; }
      }
      if (d.type in LINKS) { // 연결선은 가까운 개체의 변 가운데에 붙는다
        d.to = { x: d.from.x + dx, y: d.from.y + dy }; d.to.site = this.objects.siteAt(s.i, d.to.x, d.to.y, s.k);
        if (d.to.site) { dx = d.to.site.x - d.from.x; dy = d.to.site.y - d.from.y; }
      }
      d.box = Math.hypot(dx, dy) < 4 ? null : { x: Math.min(d.from.x, d.from.x + dx), y: Math.min(d.from.y, d.from.y + dy), w: Math.abs(dx), h: Math.abs(dy) };
      d.flip = dx * dy < 0; this.moving?.size(e, d.box);
      d.quarter = quarterOf(dx, dy);
      this.#ghost({ o: { page: s.i }, size: d.box || { x: d.from.x, y: d.from.y, w: 0, h: 0 } });
      const line = d.box && outline(d.type, d.flip, d.quarter);
      if (line) this.#ghostPath(s.i, '0 0 1 1', line); // 네모 대신 도형의 윤곽을 보인다
    };
    // 다각형·곡선: 누를 때마다 점이 하나씩. 첫 점을 다시 누르면 닫고, 두 번 누르거나 Enter로 마친다
    const point = (e, times) => {
      const d = this.drawing, s = spot(e);
      if (!s || (d.pts && s.i !== d.page)) return;
      if (!d.pts) { d.pts = [{ x: snap(s.x, 'x', s.i), y: snap(s.y, 'y', s.i) }]; d.page = s.i; this.#drawPath(); return; }
      if (times > 1) { this.endPath(); return; }
      const near = this.viewer.pageEls[s.i].getBoundingClientRect().width / this.adapter.pageSize(s.i).width;
      if (d.pts.length > 2 && Math.hypot(s.x - d.pts[0].x, s.y - d.pts[0].y) * near < 9) { d.pts.push({ ...d.pts[0] }); this.endPath(); return; }
      d.pts.push(aim(e, s)); this.#drawPath();
    };
    const aim = (e, s) => (e.shiftKey ? straight(this.drawing.pts.at(-1), s.x, s.y) : { x: snap(s.x, 'x', s.i), y: snap(s.y, 'y', s.i) });
    // 고른 개체를 끄는 중: 놓일 자리에 윤곽을 보인다. Shift는 가로나 세로로만
    const carry = (e) => {
      const m = pressed, s = spot(e);
      if (!s) return;
      if (!m.move) { m.props = this.objects.propsOf(m.o); m.inline = !!m.props.treatAsChar; pages.classList.add('od-moving'); }
      let x = m.o.x + s.x - m.s.x, y = m.o.y + s.y - m.s.y, page = s.i;
      if (e.shiftKey) { if (Math.abs(e.clientX - m.x) >= Math.abs(e.clientY - m.y)) { y = m.o.y; page = m.o.page; } else x = m.o.x; }
      if (!m.inline) { x = snap(x, 'x', page); y = snap(y, 'y', page); const was = { x, y }; if (this.moving) ({ x, y } = this.moving.move(e, m.o, page, x, y, this.objects.more)); if (e.shiftKey) { if (Math.abs(e.clientX - m.x) >= Math.abs(e.clientY - m.y)) y = was.y; else x = was.x; } }
      // 종이 밖으로 다 나가면 다시 잡을 수 없다
      const size = this.adapter.pageSize(page), keep = 12;
      x = Math.max(keep - m.o.w, Math.min(size.width - keep, x)); y = Math.max(0, Math.min(size.height - keep, y));
      if (!m.inline) ({ x, y } = this.objects.limit(m.o, page, x, y, m.props));
      const p = m.inline ? this.ops.hit(s.i, s.x, s.y) : null, no = m.inline && (!p || this.objects.holds(m.o, p)); // 제 안에는 못 들어간다
      m.move = { page, x, y, p: no ? null : p };
      pages.classList.toggle('od-nodrop', no); pages.classList.toggle('od-inline', m.inline);
      for (const el of pages.querySelectorAll('.od-ghost, .od-drop')) el.remove();
      this.#ghost({ o: { page }, size: { x, y, w: m.o.w, h: m.o.h } });
      for (const o of this.objects.more) this.#ghost({ o: { page }, size: { x: o.x - m.o.x + x, y: o.y - m.o.y + y, w: o.w, h: o.h } }, true);
      const r = m.move.p && this.ops.rect(m.move.p), el = r && this.viewer.pageEls[r.pageIndex];
      if (el) { // 글자처럼 취급한 개체가 들어갈 글 자리
        const z = this.adapter.pageSize(r.pageIndex), d = document.createElement('div');
        d.className = 'od-drop';
        Object.assign(d.style, { left: `${(r.x / z.width) * 100}%`, top: `${(r.y / z.height) * 100}%`, height: `${(r.height / z.height) * 100}%` });
        el.appendChild(d);
      }
      const box = this.viewer.scrollEl, b = box.getBoundingClientRect();
      const pull = e.clientY < b.top + 28 ? -1 : e.clientY > b.bottom - 28 ? 1 : 0;
      cancelAnimationFrame(scroller); scroller = 0;
      if (pull) scroller = requestAnimationFrame(() => { if (pressed !== m) return; const was = box.scrollTop; box.scrollTop += pull * 14; if (box.scrollTop !== was) carry(e); });
    };
    // 몇 번째 이어 누른 것인가. pointerdown은 누른 횟수(detail)를 알려 주지 않는다
    let last = { n: 0, t: -1e9, x: 0, y: 0 };
    const clicks = (e) => {
      const near = !e.shiftKey && !e.ctrlKey && !e.metaKey && e.timeStamp - last.t < 500 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 6;
      last = { n: near ? last.n + 1 : 1, t: e.timeStamp, x: e.clientX, y: e.clientY };
      return last.n;
    };
    pages.addEventListener('pointerdown', (e) => {
      if (!this.enabled || e.button !== 0 || !e.target.closest('.page')) return;
      const detail = clicks(e);
      this.#finishComposition();
      this.flushSteps(); this.cells.flush();
      const hold = () => { e.preventDefault(); try { pages.setPointerCapture(e.pointerId); } catch { /* 무시 */ } };
      const grab = () => { hold(); const o = this.objects.current(); if (o) { pressed = { o, x: e.clientX, y: e.clientY, s: spot(e) }; this.cancelDrag = (esc) => stop({ type: 'pointercancel', pointerId: e.pointerId, esc }); } };
      if (this.drawing) {
        const s = spot(e);
        if (!s) return;
        if (PATHS.has(this.drawing.type)) { e.preventDefault(); point(e, detail); this.focus(); return; }
        hold();
        this.drawing.from = { i: s.i, x: snap(s.x, 'x', s.i), y: snap(s.y, 'y', s.i) };
        if (this.drawing.type in LINKS) { const f = this.drawing.from, on = this.objects.siteAt(s.i, s.x, s.y, s.k); if (on) Object.assign(f, { x: on.x, y: on.y, site: on }); }
        this.cancelDrag = () => stop({ type: 'pointercancel', pointerId: e.pointerId });
        return;
      }
      if (e.ctrlKey && this.objects.points) { const s = spot(e); if (s && this.objects.pointClick(s.i, s.x, s.y, s.k)) { e.preventDefault(); this.focus(); return; } }
      grip = gripAt(e);
      if (grip) { hold(); this.cancelDrag = () => stop({ type: 'pointercancel', pointerId: e.pointerId }); return; }
      if (e.altKey && !e.shiftKey && !e.ctrlKey) { // Alt+누르기: 표(또는 개체)를 통째로
        const o = objectAt(e), q = posAt(e);
        if (o || q?.cell) { e.preventDefault(); if (o) this.objects.select(o); else { this.objects.leave(false); this.cells.selectObject(q); } grab(e); this.focus(); return; }
      }
      edge = (detail < 2 || this.cells.block?.object) && !e.shiftKey ? edgeAt(e) : null; // 고른 표는 누르자마자 다시 잡아 끌 수 있다
      if (edge && !edge.axis) { this.cells.selectObject(edge.p); edge = null; grab(e); this.focus(); return; } // 표의 왼쪽·위 테두리: 표 고르기와 옮기기
      if (edge) {
        e.preventDefault();
        try { pages.setPointerCapture(e.pointerId); } catch { /* 무시 */ }
        edge.to = edge.at;
        this.cancelDrag = () => stop({ type: 'pointercancel', pointerId: e.pointerId });
        guide(edge, edge.at);
        return;
      }
      if (this.onForm && detail < 2 && !e.shiftKey && !e.ctrlKey && !e.altKey) { const s = spot(e); if (s && this.onForm(s.i, s.x, s.y, e)) { e.preventDefault(); this.focus(); return; } } // 양식 개체는 누르면 바로 바뀐다
      const p = posAt(e, detail), entered = p?.box && !sameBox(p, this.caret);
      if (!p) return;
      const o = !p.box && !e.ctrlKey && !e.metaKey && (!e.shiftKey || this.objects.sel) && objectAt(e);
      if (o && e.shiftKey) { e.preventDefault(); this.objects.toggle(o); this.focus(); return; }
      if (o) {
        if (!this.objects.hold(o)) this.objects.select(o);
        if (detail === 2 && o.kind === 'ole') { e.preventDefault(); this.focus(); this.onCommand('chart-values'); return; }
        if (detail === 2 && !o.path && artOf(this.ops, o)) { e.preventDefault(); this.focus(); this.onCommand('text-art'); return; }
        if (detail === 2 && videoOf(this.ops, o)) { e.preventDefault(); this.focus(); this.onCommand('video-play'); return; }
        grab(e); this.focus(); return;
      }
      if (this.cells.block?.object && !e.shiftKey && !e.ctrlKey && !e.metaKey && this.cells.contains(p)) { grab(e); if (pressed) { pressed.at = p; pressed.word = detail === 2; this.focus(); return; } } // 고른 표는 가운데를 끌어도 옮긴다
      this.objects.leave(false);
      if (e.shiftKey && this.caret && this.cells.shiftClick(p)) { e.preventDefault(); this.focus(); return; }
      if ((isMac ? e.metaKey : e.ctrlKey) && detail < 2 && !e.shiftKey && !p.box) { const t = objectAt(e); let to = null; try { to = t && objectLink(this.objects.props(t)); } catch { /* 속성을 물을 수 없는 개체 */ } if (to) { e.preventDefault(); this.cells.leave(false); this.onLink({ link: to }); return; } }
      if ((isMac ? e.metaKey : e.ctrlKey) && detail < 2 && (linkAt(this.ops, p) || referenceAt(this.ops, p))) { e.preventDefault(); this.cells.leave(false); this.caret = p; this.anchor = null; this.paint(false); this.onLink(p); return; }
      if ((isMac ? e.metaKey : e.ctrlKey) && detail < 2 && this.cells.toggleClick(p)) { e.preventDefault(); this.focus(); return; }
      this.cells.leave(false);
      dragFrom = p;
      this.blockMode = 0; this.chord = null; this.column = false;
      e.preventDefault();
      if (e.shiftKey && this.caret && sameBox(this.caret, p)) { if (!this.anchor) this.anchor = this.caret; this.caret = p; }
      else { this.caret = p; this.anchor = null; }
      if (detail === 2 && !entered && this.equationAt(e, spot(e), p)) return;
      if (detail === 2 && !entered) this.#selectWord();
      else if (detail >= 3) this.#selectPara();
      this.prefX = -1;
      this.history.seal();
      dragging = detail < 2;
      try { pages.setPointerCapture(e.pointerId); } catch { /* 무시 */ }
      this.paint();
      this.focus();
    });
    pages.addEventListener('pointermove', (e) => {
      if (!this.enabled) return;
      if (this.drawing) {
        if (this.drawing.from) sketch(e);
        else if (this.drawing.pts) { const s = spot(e); if (s?.i === this.drawing.page) this.#drawPath(aim(e, s)); }
        return;
      }
      if (grip) {
        const s = spot(e);
        if (s?.i === grip.o.page) {
          const free = grip.how === 'turn' || grip.how === 'crop';
          grip.to = this.objects.drag(grip, free ? s.x : snap(s.x, 'x', s.i), free ? s.y : snap(s.y, 'y', s.i), { shift: e.shiftKey, scale: s.k });
          const to = grip.to, z = this.adapter.pageSize(s.i);
          if (to?.size) { this.#ghost({ o: grip.o, size: to.size }); const turn = to.angle ?? to.tilt; if (turn !== undefined) { const g = this.viewer.pageEls[s.i].querySelector('.od-ghost'); g.style.transform = `rotate(${turn}deg)`; if (to.angle !== undefined) { g.dataset.tip = `${turn}°`; g.style.setProperty('--turn', `${-turn}deg`); } } }
          if (to?.line) { this.#ghost({ o: grip.o, size: { x: 0, y: 0, w: z.width, h: z.height } }); this.#ghostPath(s.i, `0 0 ${z.width} ${z.height}`, pathOf(to.line, false)); }
        }
        return;
      }
      if (pressed) { if (pressed.move || Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) >= 5) carry(e); return; }
      if (edge) { // 안내선은 바로 따라오고, 표는 화면마다 한 번씩 뒤따라 바뀐다
        const s = spot(e);
        if (s && s.i === edge.page) {
          edge.to = edge.axis === 'x' ? s.x : s.y;
          guide(edge, edge.to);
          edge.frame ||= requestAnimationFrame(() => { if (!edge) return; edge.frame = 0; this.cells.dragEdge(edge); guide(edge, edge.to); });
        }
        return;
      }
      if (!dragging) { if (!e.buttons && !this.hoverFrame) this.hoverFrame = requestAnimationFrame(() => { this.hoverFrame = 0; if (this.enabled && this.adapter) hover(e); }); return; }
      const hit = posAt(e);
      if (this.cells.drag(dragFrom, hit)) return; // 칸을 넘으면 칸 블록
      const p = hit && this.#lift(this.anchor || this.caret, hit);
      if (!p || !sameBox(p, this.caret)) return;
      if (!this.anchor) { this.anchor = this.caret; this.column = e.altKey; }
      if (samePos(p, this.caret)) return;
      this.caret = p;
      this.paint();
    });
    const stop = (e) => {
      this.cancelDrag = null; this.moving?.end();
      if (this.drawing?.from) {
        const d = this.drawing, s = d.from;
        this.draw(null);
        try { pages.releasePointerCapture(e.pointerId); } catch { /* 무시 */ }
        if (e.type === 'pointerup') { // 끌지 않고 누르기만 하면 알맞은 크기로
          if (d.type === 'free') { if (d.pts?.length > 2) { const box = boundsOf(d.pts); this.objects.add('free', s.i, box, false, { points: d.pts.map((p) => ({ x: p.x - box.x, y: p.y - box.y })) }); } else this.notify('끌어서 그리십시오.'); this.focus(); return; }
          if (d.type in LINKS) { if (d.box) this.objects.add(d.type, s.i, d.box, d.flip, { from: d.from, to: d.to }); else this.notify('개체에서 다른 개체까지 끄십시오.'); this.focus(); return; }
          const size = this.adapter.pageSize(s.i), w = d.type === 'textbox' ? 189 : 113, h = d.type === 'line' ? 0 : d.type === 'textbox' ? 76 : 113;
          this.objects.add(d.type, s.i, d.box || { x: Math.max(0, Math.min(s.x, size.width - w)), y: Math.max(0, Math.min(s.y, size.height - h)), w, h }, d.flip, { quarter: d.quarter || 0 });
        }
        this.focus();
        return;
      }
      if (grip || pressed) {
        const g = grip, m = pressed; grip = null; pressed = null;
        cancelAnimationFrame(scroller); scroller = 0;
        try { pages.releasePointerCapture(e.pointerId); } catch { /* 무시 */ }
        pages.classList.remove('od-moving', 'od-nodrop', 'od-inline');
        for (const el of pages.querySelectorAll('.od-ghost, .od-drop')) el.remove();
        if (m?.move && e.type === 'pointerup') this.objects.moveTo(m.o, m.move.page, m.move.x, m.move.y, m.move.p);
        else if (m?.at && e.type === 'pointerup') { this.objects.leave(false); this.cells.leave(false); this.#moveTo(m.at, false); if (m.word) { this.#selectWord(); this.paint(); } } // 고른 표를 끌지 않고 누르기만 했으면 그 칸에 커서
        if (g?.to && e.type === 'pointerup') this.objects.drop(g, g.to);
        if (e.type !== 'pointerup') pages.classList.remove('od-tbl', 'od-grab', 'od-nwse', 'od-nesw'); // 그만두면 잡는 모양도 거둔다
        if (e.esc && this.cells.block?.object) this.cells.leave(); // 고른 채로 두면 표 위에서 잡는 모양이 이어진다
        this.focus();
        return;
      }
      if (edge) {
        const g = edge; edge = null;
        cancelAnimationFrame(g.frame);
        guide(null); setEdgeCursor(null);
        try { pages.releasePointerCapture(e.pointerId); } catch { /* 무시 */ }
        if (e.type === 'pointerup') { if (g.outer && !g.done && Math.abs(g.to - g.at) < 0.5) this.cells.selectObject(g.p); else this.cells.dragEdge(g); }
        else if (g.done) this.undo(); // Esc나 창 전환으로 그만두면 처음으로
        if (g.done) this.history.seal();
        this.focus();
        return;
      }
      if (!dragging) { dragFrom = null; return; }
      dragging = false; dragFrom = null;
      try { pages.releasePointerCapture(e.pointerId); } catch { /* 무시 */ }
      if (this.anchor && samePos(this.anchor, this.caret)) this.anchor = null;
      this.#emitState();
    };
    pages.addEventListener('pointerup', stop);
    pages.addEventListener('pointercancel', stop);
    pages.addEventListener('contextmenu', (e) => {
      if (!this.enabled || !e.target.closest('.page')) return;
      e.preventDefault();
      const p = posAt(e);
      if (!p) return;
      const o = objectAt(e);
      if (o) { if (!this.objects.all.length || !this.objects.hold(o)) this.objects.select(o); this.onContextMenu(e.clientX, e.clientY); return; }
      this.objects.leave(false);
      const [a, b] = this.#hasSel() ? this.#ordered() : [];
      const inside = this.cells.block ? this.cells.contains(p) : a && sameBox(a, p) && cmp(a, p) <= 0 && cmp(p, b) <= 0;
      if (!inside) { this.cells.leave(false); this.#moveTo(p, false); }
      this.onContextMenu(e.clientX, e.clientY);
    });
    // 문서 밖을 눌러도 입력칸을 다시 잡는다(편집 중)
    this.viewer.scrollEl.addEventListener('pointerup', () => { if (this.enabled) this.focus(); });
  }

  // ---------------- 글쇠 ----------------
  /** 누르고 있기 쉬운 글쇠(자간·장평·줄 간격·여백·글자 크기)를 화면 한 번 그릴 동안 모았다가 한꺼번에 고친다 */
  #later(name, d, run) {
    if (this.steps && this.steps.name !== name) this.flushSteps();
    this.steps ||= { name, d: 0, frame: requestAnimationFrame(() => this.flushSteps()) };
    this.steps.d += d; this.steps.run = run;
  }
  /** 모아 둔 것을 문서에 넣는다. 다른 일을 하기 전에 부른다 */
  flushSteps() {
    const s = this.steps;
    if (!s) return;
    this.steps = null;
    cancelAnimationFrame(s.frame);
    if (s.d && this.enabled) s.run(s.d);
  }

  #onKey(e) {
    const sign = [e.code, e.ctrlKey, e.metaKey, e.altKey, e.shiftKey].join();
    if (sign !== this.lastSign) this.flushSteps();
    this.lastSign = sign;
    if (!this.enabled || e.isComposing || this.composing) return;
    if (this.touchIns && e.key === 'Backspace') return; // iOS 화면 자판이 글을 넣는 사이에 보내는 지우기 글쇠. 지우지 않는다(Enter 뒤에 온다)
    if (this.comp && globalThis.DuruApple) { // iOS 화면 자판의 조합 중: 지우기는 입력칸이 조합 글자를 고치고, 다른 글쇠는 조합을 끝낸 뒤에 한다
      if (e.key === 'Backspace') return;
      if (e.key.length > 1 && !['Shift', 'Control', 'Alt', 'Meta', 'CapsLock'].includes(e.key)) { const t = this.compText; this.ta.value = ''; this.#compose(t, true); if (t) this.onType?.(t); }
    }
    // 한글 입력 상태의 글쇠는 'Process'로 온다. 셀·개체를 골랐거나 이어 누르는 중이면 글이 아니라 명령이다
    if (e.key === 'Process' && !this.chord && !this.cells.block && !this.objects.sel) return;
    const mod = isMac ? e.metaKey : e.ctrlKey;
    const code = /^Key([A-Z])$/.exec(e.code || '')?.[1]?.toLowerCase() || (e.key.length === 1 ? e.key.toLowerCase() : '');
    const shift = e.shiftKey;
    const done = () => { e.preventDefault(); e.stopPropagation(); };
    if (e.key === 'Escape' && (this.cancelDrag || this.drawing)) { done(); if (this.cancelDrag) this.cancelDrag(true); else this.draw(null); return; } // 끌기·그리기 그만두기
    if (this.drawing?.pts && !this.chord) { // 다각형·곡선을 그리는 중
      if (e.key === 'Enter') { done(); this.endPath(); return; }
      if (e.key === 'Backspace' || (mod && code === 'z')) { done(); this.drawing.pts.pop(); if (!this.drawing.pts.length) this.drawing.pts = null; this.#drawPath(); return; }
    }
    if (!this.chord && (this.objects.key(e, mod, code, done) || this.cells.key(e, mod, code, done))) return;
    if (e.key === 'Process' && !this.chord) return;
    if ((e.key === 'F10' && shift && !mod && !e.altKey) || e.key === 'ContextMenu') {
      done();
      const r = this.ta.getBoundingClientRect();
      this.onContextMenu(r.left, r.bottom);
      return;
    }
    if (this.#hangulKey(e, mod, code, shift, done)) return;
    if (this.blockMode && !['Shift', 'Control', 'Alt', 'Meta'].includes(e.key) && !e.key.startsWith('Arrow') && !['Home', 'End', 'PageUp', 'PageDown', 'F3'].includes(e.key)) this.blockMode = 0;
    switch (e.key) {
      case 'ArrowLeft': case 'ArrowRight': case 'ArrowUp': case 'ArrowDown': {
        done();
        const sel = shift || !!this.blockMode, side = e.key === 'ArrowLeft' || e.key === 'ArrowRight', on = e.key === 'ArrowRight' || e.key === 'ArrowDown';
        // 세로쓰기는 글이 아래로 가고 다음 줄이 왼쪽이다
        if (this.caretRect?.lying) { if (side) this.#moveV(on ? -1 : 1, sel); else this.#moveH(on ? 1 : -1, sel, mod); } else if (side) this.#moveH(on ? 1 : -1, sel, mod); else this.#moveV(on ? 1 : -1, sel);
        return;
      }
      case 'Home': case 'End': done(); this.#moveLine(e.key === 'End', shift || !!this.blockMode, mod); return;
      case 'Backspace': done(); this.#backspace(mod); return;
      case 'Delete': done(); this.#delete(mod); return;
      case 'Enter':
        done();
        if (mod && this.caret?.cell) this.tableRow('add');
        else if (mod) this.pageBreak();
        else if (!this.#hasSel() && this.caret && !this.ops.len(this.caret) && ['Bullet', 'Number'].includes(this.ops.paraProps(this.caret)?.headType)) this.setPara({ headType: 'None', numberingId: 0, paraLevel: 0 }); // 번호만 있는 빈 문단: 번호를 뗀다(한글과 같음)
        else this.#run((c) => this.ops.split(this.#deleteSel() || c));
        return;
      case 'Tab':
        if (this.caret?.cell && !e.altKey && !(mod && !this.cellTab)) { done(); if (mod) { if (shift) this.#hangHere(); else this.typeText('\t'); } else this.moveCell(shift ? -1 : 1); return; }
        if (!mod && !e.altKey) { done(); if (shift) this.#hangHere(); else this.typeText('\t'); }
        return;
      case 'Escape': if (shift && this.caret?.cell && !this.caret.box) { done(); this.leaveTable(); return; } if (this.caret?.box && (shift || !(this.anchor || this.blockMode))) { done(); this.leaveSide(); return; } if (this.anchor || this.blockMode) { done(); this.anchor = null; this.blockMode = 0; this.paint(); } return;
      case 'PageDown': case 'PageUp': done(); this.#moveScreen(e.key === 'PageDown' ? 1 : -1, shift || !!this.blockMode, e.altKey); return;
      default: break;
    }
    if (mod && !e.altKey) {
      if (code === 'z' && !shift) { done(); this.undo(); return; }
      if (code === 'z' && shift) { done(); this.redo(); return; }
      if (code === 'a' && !shift) { done(); this.selectAll(); return; }
      if (!shift && code === 'b') { done(); this.toggle('bold'); return; }
      if (!shift && code === 'i') { done(); this.toggle('italic'); return; }
      if (!shift && code === 'u') { done(); this.toggle('underline'); return; }
      if (e.key === ']' || e.key === '[') { done(); this.#later('size', e.key === ']' ? 1 : -1, (d) => this.growFont(d)); return; }
      // 한글 정렬 글쇠: Ctrl+Shift+L 왼쪽, C 가운데, R 오른쪽, M 양쪽, T 배분, N 나눔
      const align = shift && { l: 'left', c: 'center', r: 'right', m: 'justify', t: 'distribute', n: 'split' }[code];
      if (align) { done(); this.setPara({ alignment: align }); return; }
    }
    // 한글: Alt+Shift+E 글자 크게, Alt+Shift+R 글자 작게
    if (e.altKey && shift && !mod && (code === 'e' || code === 'r')) { done(); this.growFont(code === 'e' ? 1 : -1); }
  }

  // ---------------- 커서 옮기기 ----------------
  /** 끌어 놓을 개체 크기를 점선 네모로 */
  /** 도형 그리기를 시작한다. 이어서 쪽에서 끌면 그 크기로 들어간다. type이 null이면 그만둔다 */
  draw(type) {
    if (type && !this.onlyBody('도형을 그릴')) return;
    this.drawing = type ? { type, from: null, box: null, flip: false } : null;
    this.viewer.pagesEl.classList.toggle('od-draw', !!type);
    for (const el of this.viewer.pagesEl.querySelectorAll('.od-ghost')) el.remove();
    if (!type) return;
    this.focus();
    this.notify(PATHS.has(type) ? '점을 차례로 누르십시오. (끝내기: Enter, 한 점 뒤로: Backspace, 취소: Esc)' : '넣을 자리에서 끌거나 누르십시오. (취소: Esc)');
  }
  /** 찍은 점을 이은 모습. next: 아직 누르지 않은 마우스 자리 */
  #drawPath(next = null) {
    const d = this.drawing;
    for (const el of this.viewer.pagesEl.querySelectorAll('.od-ghost')) el.remove();
    if (!d.pts) return;
    const size = this.adapter.pageSize(d.page), pts = next ? [...d.pts, next] : d.pts, [a] = d.pts;
    this.#ghost({ o: { page: d.page }, size: { x: 0, y: 0, w: size.width, h: size.height } });
    this.#ghostPath(d.page, `0 0 ${size.width} ${size.height}`, pathOf(pts, d.type === 'curve') + d.pts.map((p) => `M${p.x - 2} ${p.y}h4M${p.x} ${p.y - 2}v4`).join('') + (d.pts.length > 2 ? `M${a.x - 5} ${a.y}a5 5 0 1 0 10 0a5 5 0 1 0 -10 0` : ''));
  }
  /** 찍은 점으로 다각형·곡선을 넣는다 */
  endPath() {
    const { type, pts, page } = this.drawing;
    this.draw(null);
    const list = (pts || []).filter((p, i) => !i || Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y) > 1);
    const box = list.length > 1 && boundsOf(list);
    if (!box || Math.max(box.w, box.h) < 4) { this.notify('점을 둘 이상 찍으십시오.'); return; }
    this.objects.add(type, page, box, false, { points: list.map((p) => ({ x: p.x - box.x, y: p.y - box.y })) });
    this.focus();
  }
  #ghostPath(page, view, d) {
    const g = this.viewer.pageEls[page].querySelector('.od-ghost');
    g.classList.add('line');
    g.innerHTML = `<svg viewBox="${view}" preserveAspectRatio="none" aria-hidden="true"><path d="${d}" vector-effect="non-scaling-stroke"/></svg>`;
  }

  #ghost(g, keep = false) {
    const el = this.viewer.pageEls[g.o.page], size = this.adapter.pageSize(g.o.page);
    if (!keep) el.querySelector('.od-ghost')?.remove();
    const m = document.createElement('div');
    m.className = 'od-ghost';
    Object.assign(m.style, { left: `${(g.size.x / size.width) * 100}%`, top: `${(g.size.y / size.height) * 100}%`, width: `${(g.size.w / size.width) * 100}%`, height: `${(g.size.h / size.height) * 100}%` });
    el.appendChild(m);
  }

  /**
   * 고르기를 늘리는 중에 표·글상자 안으로 들어가면, 그 개체를 통째로 넣는 바깥 자리로 바꾼다.
   * 고르기 시작한 그릇(본문·칸) 안에 든 개체가 아니면 null.
   */
  #lift(from, p) {
    if (sameBox(from, p)) return p;
    const n = from.cell?.path.length || 0;
    if (!p.cell || p.sec !== from.sec || p.cell.path.length <= n) return null;
    const outer = n ? { sec: p.sec, para: p.cell.path[n - 1].cellParaIndex, off: 0, cell: { ppi: p.cell.ppi, path: p.cell.path.slice(0, n).map((s) => ({ ...s })) } }
      : { sec: p.sec, para: p.cell.ppi, off: 0, cell: null };
    if (!sameBox(from, outer)) return null;
    if (outer.para < from.para) return outer; // 위로: 그 문단 처음부터
    const end = at(outer, outer.para, this.ops.len(outer));
    // 떠 있는 표만 든 빈 문단은 다음 문단까지 가야 표가 든다
    return end.off || outer.para + 1 >= this.ops.paraCount(outer) ? end : at(outer, outer.para + 1, 0);
  }

  #moveTo(p, shift) {
    if (!p) return;
    p = this.ops.settled(p);
    if (p.box) { const m = this.ops.side.min(p); if (p.off < m) p = at(p, p.para, m); }
    this.cells.leave(false); this.objects.leave(false);
    if (this.blockMode) shift = true; // F3 블록 잡기: 화살표가 블록을 늘린다
    if (shift) { if (!this.anchor) this.anchor = this.caret; if (!sameBox(this.anchor, p)) return; } else { this.anchor = null; this.column = false; }
    this.caret = p;
    if (this.anchor && samePos(this.anchor, this.caret)) this.anchor = null;
    this.history.seal();
    this.pending = null;
    this.paint();
  }

  /** 아직 없는 기능의 한글 단축키: 알리기만 한다 */
  #next(name) { this.notify(`${name}은(는) 아직 지원하지 않습니다.`); }

  /**
   * 한글(한컴오피스) 단축키. 처리했으면 true. 글쇠 표는 한글 도움말 '단축키 일람'을 보고 오픈두루에 있는 기능에 맞췄고,
   * 아직 없는 기능은 '다음 버전' 알림만 띄운다(브라우저가 그 글쇠로 새로 고침 등을 하지 않게 막는다).
   */
  #hangulKey(e, mod, code, shift, done) {
    const alt = e.altKey, k = e.key;
    const c = this.caret;
    // 이어 누르는 글쇠(Ctrl+M 글자색, Ctrl+K·Ctrl+N 넣기 등)
    if (this.chord) {
      if (['Control', 'Shift', 'Alt', 'Meta'].includes(k)) return true;
      const ch = this.chord; this.chord = null; done();
      const letter = code || '';
      if (ch === 'm') {
        const color = { k: '#000000', r: '#ff0000', b: '#0000ff', d: '#800080', g: '#008000', y: '#ffff00', c: '#00ffff', w: '#ffffff' }[letter];
        if (color) this.setChar({ textColor: color });
        if (k === 'Process') this.cancelIme();
        return true;
      }
      if (ch === 'k') {
        if (k === 'Process') this.cancelIme();
        const spot = /^(?:Digit|Numpad)(\d)$/.exec(e.code || '')?.[1];
        if (spot) { this.markPlace(spot); return true; }
        const cmd = { b: 'bookmark', h: 'link', d: 'date-now', f: 'date', e: 'clickhere', n: 'numbers', r: 'crossref', o: 'outlinenum', i: 'indexmark' }[letter];
        if (cmd) this.onCommand(cmd);
        else if (letter) this.#next(`${{ c: '날짜/시간 코드', t: '제목 차례 표시' }[letter] || '이 글쇠'}(Ctrl+K ${letter.toUpperCase()})`);
        return true;
      }
      if (k === 'Process') this.cancelIme();
      return true;
    }
    if (mod && !alt && !shift && (code === 'm' || code === 'k')) { done(); this.chord = code; this.notify(code === 'm' ? 'Ctrl+M 다음 글쇠: K 검정 R 빨강 B 파랑 D 보라 G 초록 Y 노랑 C 청록 W 흰색' : 'Ctrl+K 다음 글쇠'); return true; }
    if (k === 'F4' && !mod && !alt && !shift && c) { done(); this.onCommand('cellselect'); return true; }
    if (mod && alt && !shift && code === 'v') { done(); this.onCommand('paste-special'); return true; }
    if (mod && !alt && !shift && (e.code === 'NumpadSubtract' || e.code === 'NumpadAdd') && ['Bullet', 'Number'].includes(this.state().para?.headType)) { done(); this.onCommand(e.code === 'NumpadAdd' ? 'level-up' : 'level-down'); return true; } // 머리가 없는 문단에서는 확대·축소
    // F3 블록: 한 번 = 블록 잡기 시작, 두 번 = 낱말, 세 번 = 문단, 네 번 = 문서 전체
    if (k === 'F3' && !mod && !alt && !shift) {
      done();
      this.blockMode = (this.blockMode || 0) + 1;
      if (this.blockMode === 1) { this.anchor = c; this.notify('블록 잡기 (늘리기: 화살표, 끝내기: Esc)'); }
      else if (this.blockMode === 2) this.#selectWord();
      else if (this.blockMode === 3) this.#selectPara();
      else { this.selectAll(); this.blockMode = 0; }
      this.paint();
      return true;
    }
    if (k === 'F5' && !mod) { done(); this.notify('표 안에서만 쓸 수 있습니다.'); return true; }
    // 지우기
    if (mod && !alt && !shift && code === 'y') { done(); this.#deleteLine(false); return true; }
    if (alt && !mod && !shift && code === 'y') { done(); this.#deleteLine(true); return true; }
    if (mod && !alt && !shift && code === 'e') { done(); if (this.#hasSel()) this.#run(() => this.#deleteSel()); return true; }
    if (k === 'Backspace' && mod && c?.cell) { done(); this.tableRow('delete'); return true; }
    // 오려 두기·복사·붙이기(옛 글쇠)
    if (k === 'Delete' && shift && !mod && !alt) { done(); this.clipboard('cut'); return true; }
    if (k === 'Insert' && mod && !shift && !alt) { done(); this.clipboard('copy'); return true; }
    if (k === 'Insert' && shift && !mod && !alt) { done(); this.clipboard('paste'); return true; }
    if (k === 'Insert' && !shift && !mod && !alt) { done(); if (!this.insertOnly && !e.repeat) this.setOverwrite(!this.overwrite); return true; }
    // 커서
    if (mod && !alt && (k === 'ArrowUp' || k === 'ArrowDown') && c) { // 문단 위·아래
      done();
      const n = this.ops.paraCount(c);
      const para = k === 'ArrowUp' ? (c.off > 0 ? c.para : Math.max(0, c.para - 1)) : Math.min(n - 1, c.para + 1);
      this.prefX = -1; this.#moveTo(k === 'ArrowDown' && para === c.para ? at(c, para, this.ops.len(c)) : at(c, para, 0), shift);
      return true;
    }
    if (alt && !mod && (k === 'Home' || k === 'End') && c) { done(); this.prefX = -1; this.#moveTo(at(c, c.para, k === 'End' ? this.ops.len(c) : 0), shift); return true; }
    if (mod && !alt && (k === 'PageUp' || k === 'PageDown')) { done(); this.#moveLine(k === 'PageDown', shift, true); return true; }
    if (alt && shift && !mod && (k === 'ArrowLeft' || k === 'ArrowRight')) { done(); this.#moveH(k === 'ArrowRight' ? 1 : -1, false, true); return true; }
    if (alt && !mod && !shift && k.startsWith('Arrow') && c?.cell) { done(); this.moveCell(k === 'ArrowLeft' ? -1 : k === 'ArrowRight' ? 1 : k === 'ArrowUp' ? 'up' : 'down'); return true; }
    if (alt && !mod && !shift && (k === 'Insert' || k === 'Delete') && c?.cell) { done(); this.onCommand(k === 'Insert' ? 'insert-lines' : 'delete-lines'); return true; }
    // 글자 모양 (Alt+Shift 글쇠)
    if (alt && shift && !mod && k === 'F9') { done(); this.onCommand('letters-china'); return true; }
    if (alt && shift && !mod && (code === 'c' || code === 'v') && (this.objects.sel || code === 'v')) { done(); this.onCommand(code === 'c' ? 'object-copyshape' : 'object-pasteshape'); return true; }
    if (alt && shift && !mod) {
      const act = { b: () => this.toggle('bold'), i: () => this.toggle('italic'), u: () => this.toggle('underline'),
        p: () => this.setChar({ superscript: true, subscript: false }), s: () => this.setChar({ subscript: true, superscript: false }),
        c: () => this.setChar({ superscript: false, subscript: false }),
        z: () => this.#stepLineSpacing(10), a: () => this.#stepLineSpacing(-10),
        w: () => this.#later('spacings', 1, (d) => this.stepChar('spacings', d)), n: () => this.#later('spacings', -1, (d) => this.stepChar('spacings', d)),
        k: () => this.#later('ratios', 1, (d) => this.stepChar('ratios', d)), j: () => this.#later('ratios', -1, (d) => this.stepChar('ratios', d)),
        f: () => this.onCommand('font-next'), g: () => this.onCommand('font-prev') }[code];
      if (act) { done(); act(); return true; }
      if (k === 'Enter') { done(); this.onCommand('section'); return true; }
      if (k === 'ArrowUp' || k === 'ArrowDown') { done(); this.onCommand(k === 'ArrowUp' ? 'para-up' : 'para-down'); return true; }
      if (k === 'Insert') { done(); this.onCommand('number-restart'); return true; }
    }
    if (mod && alt && !shift && code === 'a') { // 위 첨자 → 아래 첨자 → 보통
      done();
      const ch = this.state().char || {};
      this.setChar(ch.superscript ? { superscript: false, subscript: true } : ch.subscript ? { superscript: false, subscript: false } : { superscript: true, subscript: false });
      return true;
    }
    // 문단 모양 (Ctrl+Shift 글쇠·Ctrl+F5~F8)
    if (mod && shift && !alt) {
      const act = { w: () => this.#stepLineSpacing(10), q: () => this.#stepLineSpacing(-10),
        e: () => this.#stepMargin('marginLeft', -1), g: () => this.#stepMargin('marginLeft', 1),
        d: () => this.#stepMargin('marginRight', 1), f: () => this.#stepMargin('marginRight', -1),
        o: () => this.#stepIndent(-1), i: () => this.#stepIndent(1),
        h: () => this.notify('표 안에서만 쓸 수 있습니다.'), v: () => this.notify('표 안에서만 쓸 수 있습니다.'), j: () => this.notify('표 안에서만 쓸 수 있습니다.'),
        b: () => this.notify('표 안에서만 쓸 수 있습니다.'), k: () => this.notify('표 안에서만 쓸 수 있습니다.') }[code];
      if (act) { done(); act(); return true; }
      if (k === 'Enter') { done(); this.columnBreak(); return true; }
      if (k === 'Insert') { done(); this.onCommand('numbering'); return true; }
      if (k === 'Delete') { done(); this.onCommand('bullet'); return true; }
    }
    if (mod && !shift && ['F5', 'F6', 'F7', 'F8'].includes(k)) {
      done();
      if (alt) ({ F5: () => this.#stepMargin('marginLeft', -1), F6: () => this.#stepMargin('marginLeft', 1), F7: () => this.#stepMargin('marginRight', 1), F8: () => this.#stepMargin('marginRight', -1) })[k]();
      else ({ F5: () => this.#stepIndent(-1), F6: () => this.#stepIndent(1), F7: () => this.#stepSides(-1), F8: () => this.#stepSides(1) })[k]();
      return true;
    }
    // 스타일: Ctrl+1~0 (Ctrl+Alt+1~0)
    if (mod && !shift && /^Digit[0-9]$/.test(e.code || '')) {
      done();
      const n = Number(e.code.slice(5)) || 10;
      const list = this.ops.styles();
      if (list[n - 1]) this.setStyle(list[n - 1].id ?? n - 1);
      return true;
    }
    if (k === 'F11' && !mod && !alt && !shift) { done(); this.objects.step(1); return true; } // 표 밖: 가까운 개체 고르기
    // 고정폭 빈칸·묶음 빈칸
    if (e.code === 'Space' && alt && !shift) { done(); this.typeText(mod ? '\u00a0' : '\u2007'); return true; }
    // 쪽 나누기 Ctrl+J, 강제 줄 나누기 Shift+Enter
    if (mod && !alt && !shift && code === 'j') { done(); this.pageBreak(); return true; }
    if (k === 'Enter' && shift && !mod && !alt) { done(); this.#run((p) => this.ops.lineBreak(this.#deleteSel() || p)); return true; }
    if (k === 'Enter' && mod && alt) { done(); this.onCommand('multicol'); return true; }
    if (k === 'F7' && !mod && !alt && !shift) { done(); this.onCommand('pagesetup'); return true; }
    if (k === 'F8' && !mod && !alt && !shift) { done(); this.onCommand('spell'); return true; }
    const han = k === 'F9' && (!mod && !shift ? (alt ? 'to-hangul' : 'hanja') : mod && shift && !alt ? 'hanja-mean' : null);
    if (han) { done(); this.onCommand(han); return true; }
    if (k === 'F10' && mod && !alt && !shift) { done(); this.onCommand('symbol'); return true; }
    return false;
  }

  /** Ctrl+K 다음 숫자: 지금 자리를 기억한다. 문서에는 남기지 않고 이 PC에만 둔다(placeStore) */
  markPlace(n) {
    const c = this.caret;
    if (!c) return;
    if (c.box) { this.notify('본문에서만 쓸 수 있습니다.'); return; }
    (this.ops.places ||= this.placeStore?.load() || {})[n] = c; this.placeStore?.save(this.ops.places);
    this.notify(`${n}번 자리로 기억했습니다. (돌아가기: Ctrl+Q 다음 ${n})`);
  }
  /** Ctrl+Q 다음 숫자: 기억해 둔 자리로 */
  goPlace(n) {
    if (!this.enabled) return;
    const p = (this.ops.places ||= this.placeStore?.load() || {})[n];
    if (!p) { this.notify(`${n}번에 기억해 둔 자리가 없습니다.`); return; }
    let to = null;
    try { const q = p.para < this.ops.paraCount(p) ? at(p, p.para, Math.min(p.off, this.ops.len(p))) : null; if (q && this.ops.rect(q)) to = q; } catch { /* 지운 표 안 */ }
    if (!to) { this.notify('기억해 둔 자리가 지워졌습니다.'); return; }
    this.focus(); this.prefX = -1; this.#moveTo(to, false);
  }
  /** 개체 안의 글로 들어간다 */
  goInto(p) { this.cells.leave(false); this.objects.leave(false); this.prefX = -1; this.#moveTo(p, false); this.focus(); }
  /** 표에서 빠져나가 표가 놓인 자리 바로 뒤로 */
  /** before: 표의 뒤가 아니라 앞으로 */
  leaveTable(before = false) {
    const c = this.caret, path = c?.cell?.path;
    if (!path) return;
    const last = path[path.length - 1], n = path.length - 1;
    let p = n ? { sec: c.sec, para: path[n - 1].cellParaIndex, off: 0, cell: { ppi: c.cell.ppi, path: path.slice(0, n).map((s) => ({ ...s })) } } : { sec: c.sec, para: c.cell.ppi, off: 0, cell: null };
    if (!n) try { p = at(p, p.para, Math.min(this.ops.len(p), this.ops.objectOffset(c.sec, c.cell.ppi, last.controlIndex) + (before ? 0 : 1))); } catch { /* 문단 처음 */ }
    this.goInto(p);
  }

  /** PageUp·PageDown: 커서를 한 화면만큼. whole이면 앞·뒤 쪽의 첫 줄로 */
  #moveScreen(dir, shift, whole) {
    const c = this.caret, els = this.viewer.pageEls, r = c && !c.box && this.ops.rect(c), el = r && els[r.pageIndex];
    if (!el) { this.viewer.goTo(this.viewer.current + dir); return; }
    const put = (i, x, y) => {
      const size = this.adapter.pageSize(i), hit = this.ops.hit(i, Math.max(1, Math.min(size.width - 1, x)), Math.max(1, Math.min(size.height - 1, y)));
      const p = hit && (shift ? this.#lift(this.anchor || c, hit) : hit);
      if (p) this.#moveTo(p, shift);
    };
    if (whole) {
      const i = r.pageIndex + dir;
      if (i < 0 || i >= els.length) { this.#moveLine(dir > 0, shift, true); return; }
      this.prefX = -1; put(i, 1, 1); this.viewer.goTo(i, false);
      return;
    }
    const box = this.viewer.scrollEl, was = box.scrollTop, b = el.getBoundingClientRect(), k = b.height / this.adapter.pageSize(r.pageIndex).height, far = Math.max(40, box.clientHeight - r.height * k * 2);
    const x = this.prefX >= 0 && !r.lying ? this.prefX : r.x, y = b.top + (r.y + r.height / 2) * k + dir * far; // 굴리기 전 화면에서 갈 자리
    let i = r.pageIndex;
    while (els[i + dir] && (dir > 0 ? y > els[i].getBoundingClientRect().bottom : y < els[i].getBoundingClientRect().top)) i += dir;
    const e = els[i].getBoundingClientRect(), end = dir > 0 ? y > e.bottom : y < e.top;
    if (end) { this.#moveLine(dir > 0, shift, true); return; }
    put(i, x, (y - e.top) / k);
    this.prefX = r.lying ? -1 : x;
    box.scrollTop = was + dir * far;
  }

  /** Ctrl+Y 줄 지우기(한 줄), Alt+Y 커서부터 줄 끝까지 */
  #deleteLine(toEnd) {
    const c = this.caret;
    if (!c) return;
    const li = this.ops.lineInfo(c);
    let s = toEnd ? c.off : li.charStart, e = li.charEnd;
    if (e <= s) { if (!toEnd && this.ops.len(c) === 0 && c.para + 1 < this.ops.paraCount(c)) this.#run(() => this.ops.mergeForward(c)); return; }
    this.#run(() => this.ops.deleteRange(at(c, c.para, s), at(c, c.para, e)), { group: 'del' });
  }

  #stepLineSpacing(d) { this.#later('line', d, (n) => this.#lineSpacing(n)); }
  #lineSpacing(d) {
    const p = this.state().para || {};
    if (p.lineSpacingType && p.lineSpacingType !== 'Percent') { this.notify('줄 간격이 고정 값인 문단입니다. 문단 모양(Alt+T)에서 고치십시오.'); return; }
    const v = Math.max(50, Math.min(500, Math.round((p.lineSpacing || 160) + d)));
    this.setPara({ lineSpacing: v, lineSpacingType: 'Percent' }, 'para-line');
    this.notify(`줄 간격 ${v}%`);
  }

  /** 여백 한 칸 = 1글자쯤(10pt) */
  #stepMargin(key, dir) { this.#later(key, dir, (d) => { const p = this.state().para || {}; this.setPara({ [key]: Math.max(0, Math.round((p[key] || 0) + d * 1000)) }, `para-${key}`); }); }
  #stepSides(dir) { this.#later('sides', dir, (d) => { const p = this.state().para || {}, v = (k) => Math.max(0, Math.round((p[k] || 0) + d * 1000)); this.setPara({ marginLeft: v('marginLeft'), marginRight: v('marginRight') }, 'para-sides'); }); }

  /** Shift+Tab: 둘째 줄부터 커서 자리에 맞춰 내어쓴다 */
  /** 칸 안에 탭 넣기, 커서 자리에 맞춰 내어쓰기(오른쪽 단추 메뉴) */
  insertTab() { if (this.caret) this.typeText('\t'); this.focus(); }
  hangHere() { if (this.caret) this.#hangHere(); this.focus(); }
  #hangHere() {
    const c = this.caret, info = this.ops.lineInfo(c), left = this.ops.rect(at(c, c.para, 0)), now = this.ops.rect(c), p = this.state().para || {};
    if (!left || !now) return;
    if (info.lineIndex > 0) { this.notify('문단의 첫 줄에 커서를 두십시오.'); return; }
    const x = Math.round((now.x - left.x) * 75) + Math.max(0, p.indent || 0); // 이미 들여 쓴 만큼 더한다
    this.setPara({ indent: x > 0 ? -x : 0 });
  }

  #stepIndent(dir) { this.#later('indent', dir, (d) => { const p = this.state().para || {}; this.setPara({ indent: Math.round((p.indent || 0) + d * 1000) }, 'para-indent'); }); }

  /** 표 안에서 칸 옮기기: -1·1 이전·다음 칸, 'up'·'down' 위·아래 칸 */
  moveCell(dir) {
    const c = this.caret;
    if (!c?.cell) return;
    const dims = this.ops.tableDims(c);
    const idx = c.cell.path[c.cell.path.length - 1].cellIndex;
    if (!dims) return;
    let next = -1;
    if (dir === 'up' || dir === 'down') {
      const me = this.ops.cellInfo(c);
      const row = dir === 'up' ? me.row - 1 : me.row + (me.rowSpan || 1);
      for (let i = 0; i < dims.cellCount; i++) {
        const ci = this.ops.cellInfo(this.ops.cellStart(c, i));
        if (ci && ci.row <= row && row < ci.row + (ci.rowSpan || 1) && ci.col <= me.col && me.col < ci.col + (ci.colSpan || 1)) { next = i; break; }
      }
    } else next = idx + dir;
    if (next < 0 || next >= dims.cellCount) {
      if (dir === 1) { this.tableRow('add', true); return; } // 마지막 칸에서 Tab: 한글처럼 행을 하나 더
      return;
    }
    this.prefX = -1;
    // 앞이나 위 칸으로 가면 한글처럼 글 끝에, 뒤나 아래 칸으로 가면 글 처음에
    const p = this.ops.cellStart(c, next);
    this.#moveTo(dir === -1 || dir === 'up' ? this.cells.ops.content(p, next)[1] : p, false);
  }

  /** 표 행 넣기('add', 아래로)·지우기('delete') */
  tableRow(action, moveToNew = false) {
    const c = this.caret;
    if (!c?.cell) return;
    if (action === 'add') {
      const dims0 = this.ops.tableDims(c);
      this.#run(() => { this.ops.insertRow(c, true); return c; }, { table: true });
      if (moveToNew && dims0) { const dims = this.ops.tableDims(c); if (dims && dims.cellCount > dims0.cellCount) this.#moveTo(this.ops.cellStart(c, dims0.cellCount), false); }
    } else {
      let ok = true;
      this.#run(() => { ok = this.ops.deleteRow(c); return this.ops.cellStart(c, 0); }, { table: true });
      if (!ok) this.notify('한 줄뿐인 표는 행을 지울 수 없습니다.');
    }
  }

  #moveH(dir, shift, word) {
    let c = this.caret;
    if (!shift && this.anchor) { // 선택이 있으면 그 끝으로
      const [a, b] = this.#ordered();
      this.prefX = -1; this.#moveTo(dir > 0 ? b : a, false); return;
    }
    if (dir > 0 && !shift && this.field && c.off === this.field.end) { this.outside = c; this.paint(); return; } // 누름틀에서 나온다
    const len = this.ops.len(c);
    if (word) {
      const t = this.ops.text(c);
      let o = c.off;
      if (dir > 0) { while (o < len && !WORD.test(t[o])) o++; while (o < len && WORD.test(t[o])) o++; } else { while (o > 0 && !WORD.test(t[o - 1])) o--; while (o > 0 && WORD.test(t[o - 1])) o--; }
      if (o !== c.off) { this.prefX = -1; this.#moveTo(at(c, c.para, o), shift); return; }
    }
    if (dir > 0) c = c.off < len ? at(c, c.para, c.off + 1) : (c.para + 1 < this.ops.paraCount(c) ? at(c, c.para + 1, 0) : c);
    else c = c.off > 0 ? at(c, c.para, c.off - 1) : (c.para > 0 ? at(c, c.para - 1, this.ops.len(at(c, c.para - 1, 0))) : c);
    if (c === this.caret && c.cell && !c.box && !shift) { // 칸의 끝: 한글처럼 옆 칸으로, 표의 끝이면 표 밖으로
      const n = this.ops.tableDims(c)?.cellCount, to = c.cell.path.at(-1).cellIndex + dir;
      if (n) { if (to >= 0 && to < n) this.moveCell(dir); else this.leaveTable(dir < 0); return; }
    }
    this.prefX = -1;
    this.#moveTo(c, shift);
  }

  /** p가 든 개체가 놓인 문단 번호(from과 같은 그릇에서). 아니면 null */
  #outer(from, p) { const q = this.#lift(at(from, 0, 0), at(p, p.para, p.off)); if (!q) return null; const n = from.cell?.path.length || 0; return n ? p.cell.path[n - 1].cellParaIndex : p.cell.ppi; }

  #moveV(dir, shift) {
    let r = this.ops.vertical(this.caret, dir, this.prefX);
    if (!r) return;
    const from = this.anchor || this.caret;
    if ((shift || this.blockMode) && !sameBox(from, r.pos)) { // 표를 만나면 안으로 들어가지 않고 통째로 고른다
      const c = this.caret, lifted = r.pos.cell && this.#outer(from, r.pos);
      if (lifted == null) return;
      const len = this.ops.len(at(c, lifted, 0));
      let pos = dir < 0 ? at(c, lifted, 0) : len ? at(c, lifted, len) : at(c, Math.min(lifted + 1, this.ops.paraCount(c) - 1), 0);
      if (dir < 0 ? cmp(pos, c) >= 0 : cmp(pos, c) <= 0) { // 이미 표를 골랐으면 그다음 문단으로
        const next = c.para + dir;
        if (next < 0 || next >= this.ops.paraCount(c)) return;
        pos = at(c, next, dir < 0 ? this.ops.len(at(c, next, 0)) : 0);
      }
      r = { pos, preferredX: r.preferredX };
    }
    this.#moveTo(r.pos, shift);
    this.prefX = r.preferredX;
  }

  #moveLine(end, shift, whole) {
    const c = this.caret;
    if (whole) { // Ctrl+Home·End: 그릇의 처음·끝
      const last = this.ops.paraCount(c) - 1;
      this.prefX = -1;
      this.#moveTo(end ? at(c, last, this.ops.len(at(c, last, 0))) : at(c, 0, 0), shift);
      return;
    }
    const li = this.ops.lineInfo(c);
    let off = end ? li.charEnd : li.charStart;
    // 줄 끝 자리가 다음 줄 첫 글자와 같으면(줄바꿈 자리) 한 칸 앞
    if (end && off > li.charStart && li.lineIndex + 1 < li.lineCount) off -= 1;
    this.prefX = -1;
    this.#moveTo(at(c, c.para, Math.max(0, Math.min(this.ops.len(c), off))), shift);
  }

  selectAll() {
    if (!this.caret) return;
    this.cells.leave(false); this.column = false;
    const c = this.caret;
    const last = this.ops.paraCount(c) - 1;
    this.anchor = at(c, 0, 0);
    this.caret = at(c, last, this.ops.len(at(c, last, 0)));
    this.paint();
  }

  #selectWord() {
    const c = this.caret;
    const t = this.ops.text(c);
    let s = c.off, e = c.off;
    while (s > 0 && WORD.test(t[s - 1])) s--;
    while (e < t.length && WORD.test(t[e])) e++;
    if (e > s) { this.anchor = at(c, c.para, s); this.caret = at(c, c.para, e); }
  }

  #selectPara() {
    const c = this.caret;
    this.anchor = at(c, c.para, 0);
    this.caret = at(c, c.para, this.ops.len(c));
  }

  // ---------------- 고치기 ----------------
  #hasSel() { return !!this.anchor && !samePos(this.anchor, this.caret); }
  /** F4나 Alt+끌기로 칸 단위 블록을 잡았으면 문단마다 고른 구간 [[a, b]…], 아니면 null. 한 줄짜리 문단들에 쓴다 */
  columnSpans() {
    if (!this.column || !this.#hasSel()) return null;
    const [a, b] = this.#ordered(), xa = this.ops.rect(a)?.x ?? 0, xb = this.prefX >= 0 && this.caret === b ? Math.max(this.prefX, this.ops.rect(b)?.x ?? 0) : this.ops.rect(b)?.x ?? 0;
    const x0 = Math.min(xa, xb), x1 = Math.max(xa, xb), out = [];
    const near = (q, end, x) => { // 줄 안에서 x에 가장 가까운 자리
      let lo = 0, hi = end;
      while (lo < hi) { const m = (lo + hi) >> 1; if ((this.ops.rect(at(q, q.para, m))?.x ?? 0) < x - 0.5) lo = m + 1; else hi = m; }
      if (lo > 0 && x - (this.ops.rect(at(q, q.para, lo - 1))?.x ?? 0) < (this.ops.rect(at(q, q.para, lo))?.x ?? 0) - x) lo--;
      return lo;
    };
    for (let k = a.para; k <= b.para; k++) {
      const q = at(a, k, 0), len = this.ops.len(q), info = len ? this.ops.lineInfo(q) : null, end = !info ? 0 : info.lineCount > 1 ? info.charEnd - 1 : len;
      const s = near(q, end, x0), e = near(q, end, x1);
      if (e > s) out.push([at(q, k, s), at(q, k, e)]);
    }
    return out;
  }
  startColumn() { this.anchor = this.caret; this.blockMode = 1; this.column = true; this.notify('칸 단위 블록 (늘리기: 화살표, 끝내기: Esc)'); }
  /** 모양을 입힐 자리들 [[a, b]…]: 고른 셀마다, 칸 단위 블록이면 줄마다, 고른 글, 없으면 커서 */
  spans() {
    const g = this.cells.block && this.cells.region();
    if (g) return g.cells.map((c) => this.cells.ops.content(this.cells.pos, c.cellIdx));
    return this.columnSpans() || [this.#hasSel() ? this.#ordered() : [this.caret, this.caret]];
  }
  /** a~b를 고른다. focus가 false면 입력칸을 뺏지 않는다(찾기 창에서) */
  select(a, b, { focus = true, scroll = true } = {}) { this.blockMode = 0; this.column = false; this.cells.leave(false); this.objects.leave(false); this.prefX = -1; this.anchor = a; this.caret = b; this.pending = null; this.history?.seal(); this.paint(scroll); if (focus) this.focus(); }
  #ordered() { return cmp(this.anchor, this.caret) <= 0 ? [this.anchor, this.caret] : [this.caret, this.anchor]; }

  /** 고른 글을 지우고 새 커서를 돌려준다(없으면 null) */
  #deleteSel() {
    if (!this.#hasSel()) { this.anchor = null; return null; }
    const [a, b] = this.#ordered(), cols = this.columnSpans();
    let p = a;
    if (cols) { for (const [s, e] of cols.reverse()) p = this.ops.deleteRange(s, e); } else p = this.ops.deleteRange(a, b);
    this.anchor = null; this.column = false;
    this.caret = p;
    return p;
  }

  /** 고치기 한 덩어리: 되돌리기 자리 만들기 → fn(커서) → 다시 그리기 */
  edit(fn, opts) { return this.#run(fn, opts); }
  /** table: 표 모양(줄·칸·크기·여백)을 고치는 일인가. 칸 안 글을 고치는 일이면 false */
  /** on: 높이를 맞출 표 안의 자리(커서가 그 표 밖에 있을 때). grow: 표 높이가 내용이 는 만큼만 늘고 준다(크기 바꾸기) */
  /** fit: 고친 뒤 커서가 든 표의 높이를 글에 맞출까. 표를 통째로 옮길 때는 맞추지 않는다 */
  /** batch: 고치는 동안 엔진이 쪽을 나누지 않고 끝에서 한 번만 나눈다. fn이 고친 뒤의 칸 자리를 다시 재지 않을 때만 쓴다 */
  /** quiet: 끌어 옮기기. 엔진이 거절하면 까닭 대신 할 일을 알린다 */
  #run(fn, { group = null, keepSel = false, keepBlock = false, keepObject = false, table = false, grow = false, batch = false, on = null, fit: fits = true, quiet = false } = {}) {
    if (!this.enabled || !this.caret) return false;
    if (this.adapter.readOnlyReason) { this.notify(this.adapter.readOnlyReason); return false; }
    this.flushSteps(); this.cells.flush();
    this.#warnOnce();
    const kept = guarded(this.ops.doc), mark = kept?.mark(), start = this.caret;
    const entry = this.history.begin(this.caret, group);
    const fit = fits && this.cells.ops.beginFit(on || this.cells.pos);
    this.ops.steady = false; this.ops.traced = false;
    this.ops.hold = ['type', 'del', 'fdel'].includes(group);
    let next;
    try {
      if (batch) this.ops.doc.beginBatch();
      // 줄이 접히는 곳까지 정해진 뒤에 높이를 맞춘다. 크기 바꾸기는 누르고 있는 동안 이어지므로 쪽 나누기를 한 번으로 줄인다
      try { next = fn(this.caret); if (batch && grow) this.cells.ops.endFit(fit, table, grow); }
      finally { if (batch) this.ops.doc.endBatch(); }
      if (!(batch && grow)) this.cells.ops.endFit(fit, table, grow, this.ops.steady);
      this.ops.settleFlow();
      if (next === false) { this.#rollback(); this.paint(false); return false; } // 바뀐 것이 없음
    } catch (err) {
      console.error('편집', err);
      this.ops.hold = this.ops.owed = false;
      // 엔진이 거절한 고치기는 고치기 전으로 되돌린다. 엔진이 멈췄으면 이번 고치기만 빼고 되살린다(이어 친 글은 남는다)
      if (err.engineStopped && kept?.back(mark)) { this.history.prune((id) => kept.knows(id)); this.caret = start; this.ops.layoutChanged(); } else this.#rollback();
      if (quiet) { this.notify('옮길 수 없는 자리입니다.'); this.#changed(); return false; }
      this.notify(err.engineStopped ? err.message : `고칠 수 없는 자리입니다.${reason(err)}`);
      this.#changed();
      return false;
    }
    if (this.ops.recording && !this.ops.traced && !this.adapter.untraced) { this.adapter.untraced = true; this.notify('표의 줄·칸과 모양을 바꾼 것은 변경 기록에 남지 않습니다.'); }
    if (next && next.sec != null) this.caret = this.ops.settled(next);
    if (!keepSel) this.anchor = null;
    if (!keepBlock) this.cells.block = null;
    if (!keepObject) this.objects.sel = null;
    this.history.end(entry, this.caret);
    if (!['type', 'del', 'fdel'].includes(group)) this.tableLines.reset();
    this.prefX = -1;
    this.#changed(['type', 'del', 'fdel'].includes(group));
    return true;
  }

  /** 방금 begin한 고치기를 없던 일로 */
  #rollback() {
    const back = this.history.undo(this.caret);
    if (back) { const r = this.history.redoStack.pop(); if (r) this.ops.discard(r.snap); this.caret = back; }
    this.ops.layoutChanged();
  }

  #warnOnce() {
    const a = this.adapter;
    if (a.editWarning && !a.editWarned) { a.editWarned = true; this.notify(a.editWarning); }
  }

  /** 글자 치기(입력기에서 온 글 포함) */
  typeText(text) {
    const pending = this.pending;
    this.#run((c) => {
      const sel = this.#deleteSel();
      const start = sel || c;
      const end = !sel && !/[\r\n]/.test(text) ? this.ops.replaceShort(start, this.#covered(start, [...text].length), text) : this.ops.insert(start, text);
      if (pending && sameBox(start, end)) { this.ops.applyChar(start, end, pending); this.ops.steady = false; }
      return end;
    }, { group: 'type' });
    this.pending = pending; // 이어 치는 글에도 입힌다
  }

  /** 수정 상태에서 덮을 글자 수. 문단 끝과 표·그림 자리는 덮지 않는다 */
  #covered(p, n) {
    if (!this.overwrite) return 0;
    const m = /^[^\uFFFC\t\n]*/.exec(this.ops.text(p).slice(p.off))[0];
    return Math.min(m.length, [...m].slice(0, n).join('').length);
  }
  /** 삽입 ↔ 수정 */
  setOverwrite(on) { this.overwrite = !!on; this.paint(false); this.#emitState(); }

  /** 조합 중인 글자를 문서 안 제자리에 넣거나 바꾼다. final이면 조합을 끝낸다. */
  #compose(text, final = false) {
    const prev = this.comp;
    this.compText = text;
    this.comp = null; // 고치는 동안 그리는 밑줄 상자는 옛 자리를 쓰지 않는다
    if (!prev && !text) { if (final) this.paint(false); return; }
    const pending = this.pending;
    let next = null;
    const ok = this.#run((c) => {
      // 앞 조합 글자를 새 글자로 한 번에 바꾼다(같은 문단 안). 지우고 넣으면 입력마다 쪽 나눔을 두 번 했다.
      const samePara = prev && prev.start.para === prev.end.para && sameBox(prev.start, prev.end);
      const sel = prev ? null : this.#deleteSel();
      const start = prev ? (samePara ? prev.start : this.ops.deleteRange(prev.start, prev.end)) : (sel || c);
      const count = samePara ? prev.end.off - prev.start.off : !prev && !sel && text ? this.#covered(start, 1) : 0;
      const fast = samePara || (!prev && !sel);
      if (!text) return fast && count ? this.ops.replaceShort(start, count, '') : start;
      const end = fast ? this.ops.replaceShort(start, count, text) : this.ops.insert(start, text);
      if (pending && sameBox(start, end)) { this.ops.applyChar(start, end, pending); this.ops.steady = false; }
      if (!final) next = { start, end };
      return end;
    }, { group: 'type' });
    this.comp = ok ? next : null;
    this.pending = pending;
    if (this.comp) this.paint(false);
  }

  #backspace(word) {
    if (this.#hasSel()) { this.#run(() => this.#deleteSel()); return; }
    const c = this.caret;
    if (c.off > (c.box ? this.ops.side.min(c) : 0)) {
      let s = c.off - 1;
      if (word) { const t = this.ops.text(c); s = c.off; while (s > 0 && !WORD.test(t[s - 1])) s--; while (s > 0 && WORD.test(t[s - 1])) s--; }
      this.#run(() => this.ops.replaceShort(at(c, c.para, s), c.off - s, ''), { group: 'del' });
    } else if (c.para > 0) this.#run(() => this.ops.mergeBack(c));
  }

  #delete(word) {
    if (this.#hasSel()) { this.#run(() => this.#deleteSel()); return; }
    const c = this.caret;
    const len = this.ops.len(c);
    if (c.off < len) {
      let e = c.off + 1;
      if (word) { const t = this.ops.text(c); e = c.off; while (e < len && WORD.test(t[e])) e++; while (e < len && !WORD.test(t[e])) e++; }
      this.#run(() => this.ops.deleteForward(c, e - c.off), { group: 'fdel' });
    } else if (c.para + 1 < this.ops.paraCount(c)) this.#run(() => this.ops.mergeForward(c));
  }

  // ---------------- 서식 ----------------
  /** 고른 글(없으면 다음에 칠 글)에 글자 서식 */
  /** 고른 곳에서 값이 서로 다른 항목(창에서 그 칸을 비워 둔다) */
  mixed(kind) { try { return this.selection() || this.cells.block ? this.ops.mixed(this.spans(), kind) : new Set(); } catch { return new Set(); } }

  setChar(props, group = null) {
    if (!this.caret) return;
    if (this.cells.block) { this.#onCells((a, b) => this.ops.applyChar(a, b, props), group); return; }
    if (!this.#hasSel()) {
      this.pending = mergeChar(this.pending || {}, props);
      this.#emitState();
      this.focus();
      return;
    }
    const spans = this.spans();
    this.#run(() => { for (const [a, b] of spans) this.ops.applyChar(a, b, props); return this.caret; }, { group, keepSel: true, batch: true });
    this.focus();
  }

  toggle(name) {
    const s = this.state();
    const now = !!(s.char && s.char[name]);
    const props = { [name]: !now };
    if (name === 'underline') props.underlineType = now ? 'None' : 'Bottom';
    this.setChar(props);
  }

  /** lang: 0 한글 … 6 사용자. 비우면 모든 글자('대표') */
  setFont(name, lang = -1) {
    if (!name || !this.caret) return;
    if (lang >= 0) { this.setChar({ langs: { fontNames: Array.from({ length: 7 }, (_, i) => (i === lang ? name : null)) } }); return; }
    // 글꼴 이름으로 넘기면 엔진이 한글·영문·한자 등 일곱 언어 칸에 각각 맞는 번호를 찾아(없으면 등록)
    // 모두 같은 글꼴로 맞춘다 — 정품 한글의 '대표' 글꼴과 같다. 번호 하나로 넘기면 언어마다
    // 목록 순서가 달라 영문·한자 칸이 다른 글꼴(또는 없는 번호)을 가리키게 된다.
    this.setChar({ fontName: name });
  }

  setSize(pt, group = null) {
    const v = Math.round(Number(pt) * 100);
    if (!(v >= 100 && v <= 409600)) { this.notify('글자 크기는 1pt부터 4096pt까지 넣을 수 있습니다.'); return; }
    this.setChar({ fontSize: v }, group);
  }

  growFont(dir) {
    if (!this.caret) return;
    const g = this.cells.block;
    // 고른 글은 크기가 서로 달라도 저마다 한 단계씩
    if (g || this.#hasSel()) {
      const spans = this.spans();
      this.#run(() => { for (const [a, b] of spans) this.ops.stepChar(a, b, 'fontSize', dir * 100, 100, 409600); return this.caret; }, { group: 'char-size', keepSel: true, keepBlock: true, batch: true });
      this.focus();
      return;
    }
    const cur = (this.state().char?.fontSize || 1000) / 100;
    this.setSize(Math.max(1, cur + dir), 'char-size');
  }

  /** 고른 칸마다 그 안의 글 전체에 */
  #onCells(fn, group = null) {
    const t = this.cells;
    this.#run(() => { for (const c of t.region().cells) fn(...t.ops.content(t.pos, c.cellIdx)); return this.caret; }, { group, keepBlock: true, batch: true });
    this.focus();
  }

  setPara(props, group = null) {
    if (!this.caret) return;
    if (this.cells.block) { this.#onCells((a, b) => this.ops.applyPara(a, b, props), group); return; }
    const [a, b] = this.#hasSel() ? this.#ordered() : [this.caret, this.caret];
    this.#run(() => { this.ops.applyPara(a, b, props); return this.caret; }, { group, keepSel: true, batch: true });
    this.focus();
  }

  setStyle(id) {
    if (!this.caret) return;
    if (this.cells.block) {
      let done = true;
      this.#onCells((a, b) => { done = this.ops.applyStyle(a, b, id) && done; });
      if (!done) this.notify('겹친 표 안에서는 스타일을 바꿀 수 없습니다.');
      return;
    }
    const [a, b] = this.#hasSel() ? this.#ordered() : [this.caret, this.caret];
    let ok = true;
    this.#run(() => { ok = this.ops.applyStyle(a, b, id); return this.caret; }, { keepSel: true, batch: true });
    if (!ok) this.notify(a.box ? '머리말·꼬리말·각주 안에서는 스타일을 바꿀 수 없습니다.' : '겹친 표 안에서는 스타일을 바꿀 수 없습니다.');
    this.focus();
  }

  /** 모양 복사(Alt+C): 고른 글·셀이 있으면 담아 둔 모양을 입히고, 없으면 ask로 무엇을 담을지 묻는다 */
  async formatCopy(ask) {
    if (!this.caret) return;
    const g = this.cells.block && !this.cells.block.object ? this.cells.region() : null;
    if (g || this.#hasSel()) {
      if (!this.format) { this.notify('복사한 모양이 없습니다. 모양을 가져올 글에 커서를 두고 Alt+C를 누르십시오.'); return; }
      this.#giveFormat(g);
      return;
    }
    const want = await ask(!!this.caret.cell);
    if (!want || !this.caret) return;
    this.format = takeFormat({ ops: this.ops, table: this.cells.ops, caret: this.caret, cellPos: this.caret.cell && this.caret, char: this.state().char || {} }, want);
    this.notify('모양을 복사했습니다. (입히기: 고른 뒤 Alt+C)');
  }

  #giveFormat(g) {
    const f = this.format, t = this.cells;
    const body = !g || !(f.cell && f.want.target === 'cell');
    if (g && !body && !f.cell) return;
    if (!g && !f.char && !f.para && f.style == null) { this.notify('셀에만 입힐 수 있는 모양입니다.'); return; }
    const [a, b] = g ? [] : this.#ordered();
    this.#run(() => {
      if (!g) giveBody(f, this.ops, a, b);
      else {
        if (body) for (const c of g.cells) giveBody(f, this.ops, ...t.ops.content(t.pos, c.cellIdx));
        if (f.cell) t.ops.setProps(t.pos, g, f.cell);
      }
      return this.caret;
    }, { keepSel: true, keepBlock: true, table: !!(g && f.cell), batch: true });
    this.focus();
  }

  /** 자간·장평을 1%씩(Alt+Shift+W·N, K·J). 글자마다 값이 다르면 저마다 바뀐다 */
  stepChar(key, d) {
    if (!this.caret) return;
    const [lo, hi, label] = key === 'spacings' ? [-50, 50, '자간'] : [50, 200, '장평'];
    const each = (a, b) => this.ops.stepChar(a, b, key, d, lo, hi);
    let v = null;
    const t = this.cells, g = t.block && t.region();
    if (g || this.#hasSel()) {
      const spans = g ? g.cells.map((c) => t.ops.content(t.pos, c.cellIdx)) : [this.#ordered()];
      this.#run(() => { for (const [a, b] of spans) { const n = each(a, b); v ??= n; } return this.caret; }, { group: `char-${key}`, keepSel: true, keepBlock: true, batch: true });
      this.focus();
    } else {
      const now = this.state().char?.[key] || Array(7).fill(key === 'spacings' ? 0 : 100);
      const next = now.map((n) => Math.max(lo, Math.min(hi, n + d)));
      v = next[0];
      this.setChar({ [key]: next });
    }
    if (v != null) this.notify(`${label} ${v}%`);
  }

  // ---------------- 넣기 ----------------
  /** 본문에서만 되는 일인가 확인한다. 머리말·각주 안이면 알리고 false */
  onlyBody(what, cell = true) {
    const c = this.caret;
    if (c?.box) { this.notify(`${c.box.master != null ? '바탕쪽' : { header: '머리말', footer: '꼬리말', footnote: '각주', endnote: '미주' }[c.box.kind]} 안에서는 ${what} 수 없습니다.`); return false; }
    if (this.ops.noteOf(c)) { this.notify(`각주 안에서는 ${what} 수 없습니다.`); return false; }
    if (!cell && c?.cell) { this.notify(`표나 글상자 안에서는 ${what} 수 없습니다.`); return false; }
    return !!c;
  }

  /** 두 번 누른 점이 수식 위면 수식 창을 연다 */
  equationAt(e, s, p) {
    if (!s || p.box) return false;
    let o = null;
    try { o = (JSON.parse(this.adapter.doc.getPageControlLayout(s.i)).controls || []).find((c) => c.type === 'equation' && s.x >= c.x && s.x <= c.x + c.w && s.y >= c.y && s.y <= c.y + c.h); } catch { /* 없는 쪽 */ }
    return !!o && !!this.onEquation?.(p, s.x < o.x + o.w / 2 ? 1 : -1);
  }

  /** 고른 글의 두 끝 [a, b](차례대로), 없으면 null */
  selection() { return this.#hasSel() ? this.#ordered() : null; }
  /** 커서로 이 자리에 간다 */
  go(p) { if (!p) return; this.blockMode = 0; this.cells.leave(false); this.objects.leave(false); this.prefX = -1; this.#moveTo(p, false); this.focus(); }
  /** 이 자리에 걸친 낱말 [a, b], 없으면 null */
  wordAt(p) {
    const t = this.ops.text(p); let s = p.off, e = p.off;
    while (s > 0 && WORD.test(t[s - 1])) s--;
    while (e < t.length && WORD.test(t[e])) e++;
    return e > s ? [at(p, p.para, s), at(p, p.para, e)] : null;
  }

  // ---------------- 머리말·꼬리말·각주·미주 ----------------
  /** 누른 점이 머리말·각주 안이면 그 자리. 본문에서 머리말로는 두 번 눌러 들어간다 */
  #sideAt(s, detail) {
    const side = this.ops.side, b = this.caret?.box, v = this.ops.version, h = side.headerAt(s.i, s.x, s.y);
    if (h && ((b && !isNote(b)) || detail === 2) && side.headerExists(s.i, h.header)) return side.hit(side.openHeader(s.i, h.header, h.apply), s.x, s.y, v);
    if (h) return null;
    if (b?.master != null) return side.hit({ ...this.caret, box: { ...b, page: s.i } }, s.x, s.y, v); // 바탕쪽을 고치는 동안에는 본문을 눌러도 바탕쪽에 머문다
    const cell = this.ops.hit(s.i, s.x, s.y);
    if (this.ops.noteOf(cell)) return cell; // 각주 안의 표
    const n = side.noteAt(s.i, s.x, s.y, v);
    if (n) return n;
    const m = detail === 2 && side.markerAt(s.i, s.x, s.y);
    return m ? side.openNote(m.sec, m.para, m.ctrl, true) : null;
  }
  /** 이 쪽의 머리말(꼬리말)로. 없으면 만든다. apply: 0 양쪽, 1 짝수 쪽, 2 홀수 쪽 */
  openHeader(header, apply = null) {
    if (!this.caret) return;
    const page = this.caretRect?.pageIndex ?? this.viewer.current ?? 0, side = this.ops.side, had = apply == null && side.headerExists(page, header);
    if (had) this.#moveTo(side.openHeader(page, header), false);
    else this.#run(() => { this.ops.traced = true; return side.openHeader(page, header, apply); }); // 안에 치는 글을 기록하므로 알리지 않는다
    this.focus();
  }
  insertNote(kind) {
    if (!this.onlyBody('다른 주석을 넣을', false)) return;
    this.#run((c) => { const p = this.#deleteSel() || c; return this.ops.side.insertNote(p, kind, this.ops.plain(p)); });
    this.focus();
  }
  /** 본문으로. 각주면 번호 바로 뒤로 간다 */
  leaveSide() {
    const c = this.caret, b = c?.box;
    if (!b) return;
    let p = { sec: c.sec, para: 0, off: 0, cell: null };
    if (isNote(b)) p = { ...p, para: b.host, off: this.ops.objectOffset(c.sec, b.host, b.ctrl) + 1 };
    else { try { const q = JSON.parse(this.ops.doc.getPositionOfPage(b.page ?? 0)), para = q.paragraphIndex ?? q.paraIndex ?? q.para; if (para != null) p = { ...p, sec: q.sectionIndex ?? q.sec ?? c.sec, para, off: q.charOffset ?? 0 }; } catch { /* 문서 처음으로 */ } }
    this.#moveTo(p, false);
    this.focus();
  }
  /** 고치던 머리말·각주를 통째로 지운다 */
  removeSide() {
    const c = this.caret;
    if (!c?.box) return;
    const back = isNote(c.box) ? { sec: c.sec, para: c.box.host, off: this.ops.objectOffset(c.sec, c.box.host, c.box.ctrl), cell: null } : { sec: c.sec, para: 0, off: 0, cell: null };
    this.#run(() => { this.ops.side.remove(c); return back; });
    this.focus();
  }
  /** 머리말·꼬리말에 1 쪽 번호, 2 전체 쪽수, 3 파일 이름 */
  sideField(type) { if (this.caret?.box && !isNote(this.caret.box)) this.#run((c) => this.ops.side.field(this.#deleteSel() || c, type)); this.focus(); }

  pageBreak() {
    if (!this.onlyBody('쪽을 나눌')) return;
    if (this.caret?.cell) { this.notify('표 안에서는 쪽을 나눌 수 없습니다.'); return; }
    this.#run((c) => this.ops.pageBreak(this.#deleteSel() || c));
  }

  columnBreak() {
    if (!this.onlyBody('단을 나눌')) return;
    if (this.caret?.cell) { this.notify('표 안에서는 단을 나눌 수 없습니다.'); return; }
    this.#run((c) => columnBreak(this.ops, this.#deleteSel() || c));
  }

  /** 정렬할 것: 'cells'(표에서 고른 줄) | 'paras'(고른 문단) | null */
  sortable() {
    const g = this.cells.block && !this.cells.block.object && this.cells.region();
    if (g) return g.r1 > g.r0 ? 'cells' : null;
    return this.#hasSel() && this.anchor.para !== this.caret.para ? 'paras' : null;
  }
  sort(opts) {
    if (!this.onlyBody('정렬할')) return;
    const t = this.cells;
    const ok = this.sortable() === 'cells'
      ? this.#run((c) => sortRows(t.ops, t.pos, t.region(), opts.col, opts) && c, { keepBlock: true, table: true })
      : this.#run((c) => { const [a] = this.#ordered(); return sortParagraphs(this.ops, ...this.#ordered(), opts) && at(a, a.para, 0); });
    if (!ok) this.notify('이미 그 차례로 놓여 있습니다.');
    this.focus();
  }
  /** 고른 글의 글자를 바꾼다. how: text-tools의 CHANGES 이름 */
  changeText(how) {
    let n = 0;
    if (this.cells.block) this.#onCells((a, b) => { n += changeText(this.ops, a, b, how); });
    else this.#run((c) => { const [a, b] = this.#ordered(); n = changeText(this.ops, a, b, how); return n ? c : false; }, { keepSel: true, batch: true });
    if (!n) this.notify('바꿀 글자가 없습니다.');
    this.focus();
  }
  /** 고른 문단(셀 묶음이면 셀)들의 글 */
  pickedTexts() {
    const out = [];
    for (const [a, b] of this.spans()) for (let k = a.para; k <= b.para; k++) { const t = this.ops.text(at(a, k, 0)); out.push(t.slice(k === a.para ? a.off : 0, k === b.para ? b.off : t.length)); }
    return out;
  }
  hasText() { return this.#hasSel() || (!!this.cells.block && !this.cells.block.object); }
  /** 문서 전체에서 고른 조판 부호를 지운다 */
  eraseCodes(kinds) {
    let n = 0;
    this.#run((c) => { n = eraseCodes(this.ops, kinds); return n ? { sec: c.sec, para: c.cell ? c.cell.ppi : c.para, off: 0, cell: null } : false; }, { batch: true });
    if (n) this.notify(`${n}개를 지웠습니다.`);
  }

  /** size: { width, height }(HWPUNIT, 없으면 단에 맞춤·자동), treatAsChar */
  insertTable(rows, cols, { width = null, height = null, treatAsChar = false } = {}) {
    if (!this.onlyBody('표를 넣을')) return;
    this.#run((c) => {
      const p = this.ops.table(this.#deleteSel() || c, rows, cols);
      if (!p) return c;
      const t = this.cells.ops;
      if (width || height) t.setTableSize(p, width, height);
      if (treatAsChar && !t.tableProps(p).treatAsChar) t.setTableProps(p, { treatAsChar });
      return p;
    });
  }

  /** 그림 파일(바이트)을 글자처럼 넣는다. 본문(칸 안이면 칸) 폭보다 크면 폭에 맞춰 줄인다. */
  async insertPicture(bytes, name, then = null) {
    if (!this.onlyBody('그림을 넣을')) return;
    const ext = (name.split('.').pop() || 'png').toLowerCase();
    const mime = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp' }[ext] || 'image/png';
    let nw = 0, nh = 0;
    try {
      const bmp = await createImageBitmap(new Blob([bytes], { type: mime }));
      nw = bmp.width; nh = bmp.height; bmp.close?.();
    } catch { this.notify('그림 파일을 읽지 못했습니다.'); return; }
    // 96dpi 기준 크기(1px = 75 HWPUNIT). 본문 폭을 넘으면 줄인다.
    const page = this.ops.rect(this.caret)?.pageIndex ?? 0;
    let info = null;
    try { info = JSON.parse(this.adapter.doc.getPageInfo(page)); } catch { /* 모름 */ }
    let maxPx = info ? (info.bodyRight - info.bodyLeft) : 600;
    if (this.caret?.cell) {
      const { path } = this.caret.cell, { cellIndex } = path[path.length - 1];
      const box = this.cells.ops.boxes(this.caret).find((b) => b.cellIdx === cellIndex);
      if (box) maxPx = Math.max(20, box.w - 14); // 칸 안쪽 여백(왼쪽·오른쪽 1.8mm)
    }
    const k = Math.min(1, maxPx / nw);
    const w = Math.round(nw * k * 75), h = Math.round(nh * k * 75);
    let after = null;
    this.#run((c) => { after = this.ops.picture(this.#deleteSel() || c, bytes, w, h, nw, nh, ext); if (after) then?.(this.ops.doc, after, this.ops.lastPicture); return after || c; });
    if (!after) this.notify('그림을 넣지 못했습니다.');
  }

  // ---------------- 클립보드 ----------------
  #copyTo(dt) {
    let o = null; try { o = this.objects.copy(); } catch (e) { console.warn('개체 복사', e); this.notify('함께 복사할 수 없는 개체입니다.'); return false; }
    if (o) { // 개체: 같은 창에서는 엔진 클립보드로 그대로 붙는다. 표식으로 알아본다
      this.lastCells = null; this.lastCopy = null; this.lastObject = `openduru-object-${Date.now()}`;
      try { dt.setData('text/html', `<div data-od="${this.lastObject}">${o.html}</div>`); if (o.text) dt.setData('text/plain', o.text); } catch { /* 안에서만 */ }
      return true;
    }
    this.lastObject = null;
    if (this.cells.block) {
      const r = this.cells.ops.copy(this.cells.pos, this.cells.region());
      this.lastCopy = r.text; this.lastCells = r.rows; this.lastLooks = { rows: r.rows, list: this.cells.ops.looks(this.cells.pos, this.cells.region()) };
      try { dt.setData('text/plain', r.text); dt.setData('text/html', r.html); } catch { /* 웹 틀 안에서는 못 쓸 수 있다 */ }
      return true;
    }
    this.lastCells = null;
    if (!this.#hasSel()) return false;
    const cols = this.columnSpans();
    if (cols) { const t = cols.map(([s, e]) => this.ops.text(s, s.off, e.off - s.off).replace(/\uFFFC/g, '')).join('\n'); this.lastCopy = null; this.lastCells = null; this.lastObject = null; try { dt.setData('text/plain', t); } catch { return false; } return true; }
    const [a, b] = this.#ordered();
    const text = this.ops.copy(a, b); // 엔진 클립보드에도 서식째 담긴다
    const html = this.ops.html(a, b);
    this.lastCopy = text;
    try {
      dt.setData('text/plain', text);
      if (html) dt.setData('text/html', html);
    } catch { /* 웹 틀 안에서는 못 쓸 수 있다 */ }
    return true;
  }

  /** 복사한 것을 클립보드 작업 창에 알린다 */
  #copied(dt) { try { this.onCopied?.({ text: dt.getData('text/plain'), html: dt.getData('text/html') }); } catch { /* 안에서만 */ } }
  /** 클립보드 작업 창에서 고른 것 붙이기 */
  pasteItem(it) { this.focus(); if (this.caret) this.#pasteContent(it.text, it.html); }

  #pasteFrom(dt) {
    const text = dt?.getData('text/plain') || '';
    const html = dt?.getData('text/html') || '';
    this.#pasteContent(text, html);
  }

  /** 오려 두기: 복사한 것을 지운다 */
  #removeCopied() {
    if (this.objects.sel) this.objects.remove();
    else if (this.cells.block) this.onCommand(this.cells.block.object ? 'table-delete' : 'cell-clear');
    else this.#run(() => this.#deleteSel());
  }

  #pasteContent(text, html) {
    if (this.lastObject && html.includes(this.lastObject)) {
      const { parts } = this.objects; let got = [];
      if (this.#run((c) => { const q = this.ops.pasteInternal(this.#deleteSel() || c); if (q && parts) got = this.objects.unpack(q, parts); return q || c; }) && got.length) this.objects.pick(got);
      return;
    }
    const norm = (s) => String(s || '').replace(/\r\n?/g, '\n');
    const internal = this.lastCopy != null && norm(text) === norm(this.lastCopy);
    // 표에서 복사한 칸(오픈두루·엑셀 등)을 표 안에 붙이면 커서 칸부터 칸마다 채운다
    const rows = this.#cellRows(text, html);
    if (rows && this.caret.cell) {
      const g = this.cells.region(), p = this.cells.pos;
      let out = 0;
      if (g && this.#run((c) => { out = this.cells.ops.fill(p, g.r0, g.c0, rows); return this.ops.cellStart(c, g.cells[0].cellIdx); }, { batch: true }) && out) this.notify(`표 밖으로 나가는 ${out}칸은 붙이지 않았습니다.`);
      return;
    }
    this.#run((c) => {
      const p = this.#deleteSel() || c;
      if (internal && !this.lastCells) { const r = this.ops.pasteInternal(p); if (r) return r; }
      if (html && (!internal || this.lastCells)) { try { const r = this.ops.pasteHtml(p, html); if (r) return r; } catch { /* 글만 */ } }
      return this.ops.insert(p, text);
    }, { batch: true });
  }

  /** 표 안에서 붙일 칸들. 없으면 null */
  #cellRows(text, html) {
    const norm = (s) => String(s || '').replace(/\r\n?/g, '\n');
    if (this.lastCopy != null && norm(text) === norm(this.lastCopy)) return this.lastCells || null;
    return /<table[\s>]/i.test(html) && /\t|\n/.test(norm(text).trim()) ? norm(text).replace(/\n$/, '').split('\n').map((l) => l.split('\t')) : null;
  }
  /** 지금 자리에 셀로 붙일 수 있는가 */
  cellsToPaste(got) { return this.caret?.cell ? this.#cellRows(got.text, got.html) : null; }
  /** 이 셀들을 복사할 때 담아 둔 셀 모양. 없으면 null */
  looksOf(rows) { return this.lastLooks?.rows === rows ? this.lastLooks.list : null; }
  /** 셀 붙이기. look: 셀 모양까지. where: up·down 줄, left·right 칸을 새로 끼우고 채운다. over는 내용만 덮어쓴다 */
  pasteCells(rows, where, look = false) {
    const t = this.cells.ops, p = this.cells.pos, g = this.cells.region();
    if (!g) return;
    const wide = Math.max(...rows.map((r) => r.length)), d = this.ops.tableDims(p), row = where === 'up' || where === 'down';
    if (where !== 'over' && (row ? wide > d.colCount : rows.length > d.rowCount)) { this.notify(row ? '복사한 셀의 칸 수가 표보다 많습니다.' : '복사한 셀의 줄 수가 표보다 많습니다.'); return; }
    let out = 0;
    this.#run((c) => {
      let r = g.r0, k = g.c0;
      if (row) { t.insertRows(p, g, where === 'down', rows.length); r = where === 'down' ? g.r1 + 1 : g.r0; if (k + wide > d.colCount) k = 0; }
      else if (where !== 'over') { t.insertCols(p, g, where === 'right', wide); k = where === 'right' ? g.c1 + 1 : g.c0; if (r + rows.length > d.rowCount) r = 0; }
      out = t.fill(p, r, k, rows);
      if (look) t.giveLooks(p, r, k, this.looksOf(rows) || []);
      return t.posAt(p, r, k) || c;
    }, { batch: true, table: true });
    if (out) this.notify(`합친 셀이나 표 밖이라 ${out}칸은 붙이지 않았습니다.`);
  }

  /** 도구 단추용(글쇠 Ctrl+C·X·V는 입력칸의 copy·cut·paste 사건으로 처리) */
  async clipboard(action) {
    if (!this.caret) return;
    this.focus();
    if (action === 'copy' || action === 'cut') {
      if (!this.#hasSel() && !this.cells.block && !this.objects.sel) { this.notify('글을 고르십시오.'); return; }
      let ok = false;
      try { ok = document.execCommand(action); } catch { ok = false; }
      if (!ok && (this.objects.sel || this.cells.block?.object)) { this.objects.copy(); this.lastObject = 'openduru-object'; if (action === 'cut') this.#removeCopied(); } else if (!ok && this.cells.block) {
        const r = this.cells.ops.copy(this.cells.pos, this.cells.region());
        this.lastCopy = r.text; this.lastCells = r.rows; this.lastLooks = { rows: r.rows, list: this.cells.ops.looks(this.cells.pos, this.cells.region()) };
        try { await navigator.clipboard.writeText(r.text); } catch { /* 안에서만 */ }
        if (action === 'cut') this.onCommand('cell-clear');
      } else if (!ok) { // 사건이 안 오면 직접
        this.lastCells = null;
        const [a, b] = this.#ordered();
        const text = this.ops.copy(a, b);
        this.lastCopy = text;
        try { await navigator.clipboard.writeText(text); } catch { /* 엔진 클립보드만 */ }
        if (action === 'cut') this.#run(() => this.#deleteSel());
      }
      return;
    }
    // 붙이기
    let text = null, html = '';
    try {
      if (navigator.clipboard?.read) {
        for (const item of await navigator.clipboard.read()) {
          if (item.types.includes('text/html')) html = await (await item.getType('text/html')).text();
          if (item.types.includes('text/plain')) text = await (await item.getType('text/plain')).text();
        }
      } else if (navigator.clipboard?.readText) text = await navigator.clipboard.readText();
    } catch { text = null; }
    if (text == null && !html && this.lastObject) html = this.lastObject;
    if (text == null && this.lastCopy != null) text = this.lastCopy; // 시스템 클립보드를 못 읽으면 오픈두루에서 복사한 것
    if (text == null && !html) { this.notify('클립보드를 읽지 못했습니다. Ctrl+V로 붙이십시오.'); return; }
    this.#pasteContent(text || '', html);
  }

  /** 클립보드에 든 것 { text, html, image, internal } */
  async readClipboard() {
    const got = { text: '', html: '', image: null, internal: false };
    try {
      for (const item of await navigator.clipboard.read()) {
        if (item.types.includes('text/html')) got.html = await (await item.getType('text/html')).text();
        if (item.types.includes('text/plain')) got.text = await (await item.getType('text/plain')).text();
        if (item.types.includes('image/png')) got.image = new Uint8Array(await (await item.getType('image/png')).arrayBuffer());
      }
    } catch { if (this.lastCopy != null) got.text = this.lastCopy; }
    const norm = (s) => String(s || '').replace(/\r\n?/g, '\n');
    got.internal = (this.lastCopy != null && !!got.text && norm(got.text) === norm(this.lastCopy)) || (!!this.lastObject && got.html.includes(this.lastObject));
    return got;
  }
  /** kind: 'same' 오픈두루에서 복사한 그대로 | 'html' | 'text' | 'image' */
  /** want: HTML에서 가져올 서식(html-pick.js의 PARTS). 모두 켰으면 원래대로 */
  async pasteAs(kind, got, want = null) {
    if (kind === 'html' && want && Object.values(want).includes(false)) { const { pickHtml } = await import('./html-pick.js'); got = { ...got, html: pickHtml(got.html, want) }; }
    if (kind === 'image') { await this.insertPicture(got.image, 'clipboard.png'); return; }
    if (kind === 'same') { this.#pasteContent(got.text, got.html); return; }
    this.#run((c) => { const p = this.#deleteSel() || c; return (kind === 'html' && this.ops.pasteHtml(p, got.html)) || this.ops.insert(p, got.text.replace(/\r\n?/g, '\n')); }, { batch: true });
  }

  // ---------------- 되돌리기 ----------------
  undo() {
    this.flushSteps(); this.cells.flush();
    if (!this.history?.canUndo) return;
    const c = this.history.undo(this.caret);
    this.tableLines.reset();
    if (c) this.caret = c;
    this.anchor = null; this.pending = null; this.cells.block = null; this.objects.sel = null;
    this.#changed(true);
  }

  redo() {
    this.flushSteps(); this.cells.flush();
    if (!this.history?.canRedo) return;
    const c = this.history.redo(this.caret);
    this.tableLines.reset();
    if (c) this.caret = c;
    this.anchor = null; this.pending = null; this.cells.block = null; this.objects.sel = null;
    this.#changed(true);
  }

  // ---------------- 다시 그리기 ----------------
  /** near: 커서 둘레가 바뀌는 일(치기·지우기·되돌리기). 커서가 있는 쪽부터 그리고 다른 쪽은 손을 멈춘 뒤에 그린다 */
  #changed(near = false) {
    const pagesChanged = this.adapter.contentChanged();
    const steady = this.ops.steady && !pagesChanged;
    this.ops.layoutChanged();
    clearTimeout(this.settleTimer);
    // 쪽 나누기가 오래 걸리는 긴 문서에서는 글을 잇는 짧은 쉼마다 멈추지 않게 더 기다린다
    this.settleTimer = setTimeout(() => { this.ops?.settle(); this.#drawRest(); }, 700 + Math.min(2300, (this.ops?.settleCost || 0) * 4));
    this.#clampCaret();
    const v = this.viewer;
    // 줄 배치가 그대로인 치기는 그 문단이 놓인 쪽만 바로 그린다. 나란히 놓인 다른 쪽은 손을 멈춘 뒤에 그린다
    const only = steady && this.caret && !this.anchor ? this.ops.pagesFrom(this.caret) : null;
    const page = near && !only && this.caret ? this.ops.rect(this.caret)?.pageIndex : null, first = page == null ? null : [page, this.caretRect?.pageIndex ?? page]; // 줄이 넘어가면 커서가 있던 쪽도
    this.only = (only || first) && new Set(only || first);
    this.rest = !!only; // 줄 배치가 그대로라 다른 쪽을 아예 다시 그리지 않은 것
    if (pagesChanged) v.resync(null, first); else v.invalidate(only, first);
    this.onChange({ pagesChanged });
    this.paint(true);
  }

  /** 엔진이 멈춰 문서를 되살린 뒤. 커서가 가리키던 곳이 없어졌을 수 있다 */
  revived() {
    if (!this.adapter || !this.ops) return;
    this.cells.block = null; this.objects.sel = null; this.anchor = null; this.pending = null; this.tableLines.reset();
    if (this.enabled && this.caret) this.#changed(); else this.viewer.resync();
  }

  /** 치는 동안 미뤄 둔 다른 쪽을 그린다 */
  #drawRest() {
    if (!this.only) return;
    this.only = null;
    if (this.enabled && this.adapter && this.ops) { if (this.rest) this.viewer.invalidate(); this.paint(false); }
  }

  /** 되돌리기 등으로 문단이 줄어 커서가 문서 밖이면 안으로 */
  #clampCaret() {
    if (this.cells.block && !this.cells.region()) this.cells.block = null;
    const c = this.caret;
    if (!c) return;
    try {
      const n = this.ops.paraCount(c);
      const para = Math.max(0, Math.min(n - 1, c.para));
      const p = at(c, para, 0);
      this.caret = at(c, para, Math.max(0, Math.min(this.ops.len(p), c.off)));
    } catch { this.caret = { sec: 0, para: 0, off: 0, cell: null }; }
    if (this.anchor) { try { this.ops.len(this.anchor); } catch { this.anchor = null; } }
  }

  #clearOverlays() {
    for (const el of this.viewer.pagesEl.querySelectorAll('.od-caret, .od-sel, .od-comp, .od-cell, .od-celldot, .od-tblbox, .od-side')) el.remove();
    // 치는 동안 다시 그리지 않은 쪽의 투명 선과 메모는 그대로 둔다
    const v = this.viewer, own = this.only && new Set([...this.only].map((i) => v.pageEls[i]));
    for (const el of v.pagesEl.querySelectorAll('.od-lines, .od-memo, .od-memo-text, .od-memo-line, .od-track')) if (!own || own.has(el.closest('.page'))) el.remove();
  }

  /** 커서·선택을 다시 얹는다. scroll이면 커서가 보이게 굴린다. */
  paint(scroll = true) {
    this.#clearOverlays();
    if (!this.enabled || !this.caret || !this.adapter) return;
    this.#holdField();
    this.caretRect = this.ops.rect(this.caret);
    this.selRects = this.columnSpans()?.flatMap(([a, b]) => this.ops.selectionRects(a, b) || []) ?? (this.#hasSel() ? this.ops.blockRects(this.anchor, this.caret) : []);
    let comp = [];
    if (this.comp) comp = this.#compRects(this.comp);
    this.compRects = comp;
    const pages = new Set([this.caretRect?.pageIndex, ...this.tableLines.pages(), ...(this.cells.block ? this.cells.ops.boxes(this.cells.block.p).map((b) => b.pageIndex) : []), ...this.objects.all.map((o) => o.page), ...this.selRects.map((r) => r.pageIndex), ...comp.map((r) => r.pageIndex)]);
    for (const i of pages) if (i != null && this.viewer.pageEls[i]) this.#paintPage(i, this.viewer.pageEls[i]);
    if (scroll) this.#scrollToCaret();
    this.#placeInput();
    this.#emitState();
  }

  /** 커서가 누름틀 안이면 이제 치는 글이 그 안에 들어가게 한다(안내문도 숨는다). 틀 끝에서 →를 누르면 밖으로 나온다 */
  #holdField() {
    if (this.outside && !samePos(this.outside, this.caret)) this.outside = null;
    const f = this.outside || this.anchor ? null : fieldAt(this.ops, this.caret);
    if (!f && !this.field) return;
    this.field = f;
    if (holdField(this.ops, this.caret, !!f)) this.viewer.invalidate();
  }

  /**
   * 조합 중인 글자의 밑줄 상자. 엔진의 선택 상자는 줄 첫 글자일 때 줄 왼쪽 끝부터 잡혀(가운데·오른쪽 정렬 문단에서
   * 줄 전체가 회색이 됨) 앞뒤 커서 자리로 글자 폭만큼만 그린다. 한 줄에 있지 않으면 선택 상자를 쓴다.
   */
  #compRects(comp) {
    try {
      const a = this.ops.rect(comp.start), b = this.ops.rect(comp.end);
      if (a?.lying && b?.lying && a.pageIndex === b.pageIndex && Math.abs(a.x - b.x) < 0.5 && b.y > a.y) return [{ pageIndex: a.pageIndex, x: a.x, y: a.y, width: a.width, height: b.y - a.y }];
      if (a && b && a.pageIndex === b.pageIndex && Math.abs(a.y - b.y) < 0.5 && b.x > a.x) {
        return [{ pageIndex: a.pageIndex, x: a.x, y: a.y, width: b.x - a.x, height: Math.max(a.height, b.height) }];
      }
      return this.ops.selectionRects(comp.start, comp.end) || [];
    } catch { return []; }
  }

  #paintPage(i, el) {
    if (!this.enabled || !this.adapter) return;
    el.querySelectorAll('.od-caret, .od-sel, .od-comp, .od-cell, .od-celldot, .od-tblbox, .od-side, .od-lines, .od-memo, .od-memo-text, .od-memo-line, .od-track').forEach((x) => x.remove());
    const size = this.adapter.pageSize(i);
    if (!size) return;
    const pct = (v, total) => `${(v / total) * 100}%`;
    // 조합 중인 글자: 문서에 이미 그려졌으니 밑줄 상자만 얹는다
    for (const r of this.compRects || []) {
      if (r.pageIndex !== i) continue;
      const m = document.createElement('div');
      m.className = 'od-comp';
      Object.assign(m.style, { left: pct(r.x, size.width), top: pct(r.y, size.height), width: pct(Math.max(r.width, 2), size.width), height: pct(r.height, size.height) });
      el.appendChild(m);
    }
    // 고른 글은 한 덩어리 그림으로 반전한다(줄마다 따로 얹으면 맞닿은 자리에 가는 줄이 보이고, 겹치면 도로 하얘진다)
    const sel = (this.selRects || []).filter((r) => r.pageIndex === i);
    if (sel.length) {
      const path = sel.map((r) => `M${r.x} ${r.y}h${Math.max(r.width, 1)}v${r.height}h${-Math.max(r.width, 1)}z`).join('');
      el.insertAdjacentHTML('beforeend', `<svg class="od-sel" viewBox="0 0 ${size.width} ${size.height}" preserveAspectRatio="none" aria-hidden="true"><path d="${path}"/></svg>`);
    }
    this.memoMarks?.paint(i, el, pct, size);
    this.objects.paintTracks(i, el, size);
    this.spell?.paint(i, el, size);
    this.tableLines.paint(i, el, size);
    this.cells.paint(i, el, pct, size);
    this.objects.paint(i, el, pct, size);
    const r = this.caretRect;
    if (this.caret?.box && r?.pageIndex === i) this.sideBar.paint(i, el, pct, size);
    if (r && r.pageIndex === i && !this.cells.block && !this.objects.sel) {
      const c = document.createElement('div');
      c.className = `od-caret${this.overwrite ? ' over' : ''}${r.lying ? ' lying' : ''}`;
      Object.assign(c.style, { left: pct(r.x, size.width), top: pct(r.y, size.height), ...(r.lying ? { width: pct(r.width, size.width) } : { height: pct(r.height, size.height) }) });
      el.appendChild(c);
      // 깜빡임을 처음부터
      c.style.animation = 'none'; void c.offsetWidth; c.style.animation = '';
    }
  }

  #scrollToCaret() {
    const r = this.caretRect;
    if (!r) return;
    const el = this.viewer.pageEls[r.pageIndex];
    if (!el) return;
    const s = this.viewer.scale;
    const sc = this.viewer.scrollEl;
    const y = el.offsetTop + r.y * s, h = r.height * s;
    const x = el.offsetLeft + r.x * s;
    if (y < sc.scrollTop + 8) sc.scrollTop = Math.max(0, y - 40);
    else if (y + h > sc.scrollTop + sc.clientHeight - 8) sc.scrollTop = y + h - sc.clientHeight + 40;
    if (x < sc.scrollLeft + 8) sc.scrollLeft = Math.max(0, x - 40);
    else if (x > sc.scrollLeft + sc.clientWidth - 8) sc.scrollLeft = x - sc.clientWidth + 40;
  }

  /** 입력기 후보 창이 커서 옆에 뜨게 입력칸을 커서 자리로 */
  #placeInput() {
    const r = this.caretRect;
    const el = r && this.viewer.pageEls[r.pageIndex];
    if (!el) return;
    const b = el.getBoundingClientRect();
    const size = this.adapter.pageSize(r.pageIndex);
    const k = b.width / size.width;
    Object.assign(this.ta.style, { left: `${Math.round(b.left + r.x * k)}px`, top: `${Math.round(b.top + r.y * k)}px`, height: `${Math.max(12, Math.round(r.height * k))}px`, fontSize: `${Math.max(10, Math.round(r.height * k * 0.8))}px` });
  }


  // ---------------- 도구 줄에 알릴 상태 ----------------
  state() {
    if (!this.enabled || !this.caret || !this.ops) return { enabled: false };
    const at0 = this.#hasSel() ? this.#ordered()[0] : this.caret;
    // 글자 모양은 커서 앞 글자 기준(한글과 같음). 고른 글이 있으면 그 첫 글자.
    const probe = this.#hasSel() ? at0 : at(at0, at0.para, Math.max(0, at0.off - 1)); // 엔진은 그 자리 뒤의 글자를 읽는다
    const char = overlayChar(this.ops.charProps(probe) || {}, this.pending);
    return {
      enabled: true,
      char,
      para: this.ops.paraProps(at0) || {},
      style: this.ops.styleAt(at0),
      hasSel: this.#hasSel(),
      block: this.cells.block ? this.cells.region()?.cells.length || 0 : 0,
      inCell: !!this.caret.cell,
      side: this.caret.box?.kind || '',
      objects: this.objects.all.length,
      object: this.objects.sel ? 'object' : this.cells.block?.object ? 'table' : '',
      canUndo: this.history.canUndo,
      canRedo: this.history.canRedo,
    };
  }

  #emitState() {
    clearTimeout(this.stateTimer);
    this.stateTimer = setTimeout(() => this.onState(this.state()), 0);
  }
}
