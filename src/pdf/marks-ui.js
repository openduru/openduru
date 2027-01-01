// PDF 편집·주석 탭: 형광펜·밑줄·메모·손글씨·글·체크·서명 그림을 넣고 옮기고 지운다. 쪽 번호·워터마크·여백 자르기·스캔 글자 읽기 창을 연다.
import { drawMarks, frame, apply, localBox, pageBox, shift, touches, thin, NOTE } from './marks.js';
import { quadOf, joinQuads, pickedIn } from './text.js';
import { textWidth } from '../pdf-doc.js';
import { setupPdfText } from './edit-ui.js';
import { openColorPop } from '../ui/color-pop.js';

const TOOLS = { hl: '형광펜', ul: '밑줄', st: '취소선', note: '메모', ink: '펜', erase: '지우개', text: '글 쓰기', check: '체크', cross: '가위표', circle: '동그라미', img: '서명·도장', rd: '가릴 곳', edit: '글 고치기' };
const SAY = {
  hl: '칠할 글을 끌어서 고르십시오.', ul: '밑줄 칠 글을 끌어서 고르십시오.', st: '취소선 칠 글을 끌어서 고르십시오.', note: '메모를 붙일 곳을 누르십시오.', ink: '끌어서 그리십시오. (끝내기: Esc)',
  erase: '지울 표시를 누르거나 문지르십시오.', text: '글을 쓸 곳을 누르십시오.', check: '체크할 곳을 누르십시오.', cross: '가위표 할 곳을 누르십시오.', circle: '동그라미 할 곳을 누르십시오.', img: '그림을 놓을 곳을 누르십시오.',
};
SAY.rd = '가릴 곳을 끌어서 고른 뒤 ‘가리고 저장’을 누르십시오.'; SAY.edit = '고칠 글을 누르십시오.';
const LINES = ['hl', 'ul', 'st', 'rd'], SHAPE = ['check', 'cross', 'circle'], KEY = 'openduru.pdfmark';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function setupPdfMarks({ $, viewer, current, notify, status, afterMark, busy, repaint, saveBytes, fileStem }) {
  const look = { hl: '#ffe066', ul: '#dc2626', st: '#dc2626', note: '#ffd43b', ink: '#1d4ed8', text: '#111827', check: '#dc2626', cross: '#dc2626', circle: '#dc2626', w: 2, size: 12 };
  try { const o = JSON.parse(localStorage.getItem(KEY) || '{}'); for (const k of Object.keys(look)) if (typeof o[k] === typeof look[k]) look[k] = o[k]; } catch { /* 처음 값 */ }
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(look)); } catch { /* 저장소를 못 쓰는 곳 */ } };
  let tool = null, pic = null; // pic: { img, w, h } 놓을 그림
  let sel = null; // { page, at } 고른 표시
  let live = null; // 끄는 중인 일
  let typing = null, memo = null;

  const marksOf = (i) => current()?.entries[i]?.marks || [];
  const chosen = () => (sel && marksOf(sel.page)[sel.at]) || null;
  const locked = () => { const a = current(); if (!a?.locked) return false; notify(a.locked); return true; };
  const put = (i, list) => { current().patch(new Map([[i, { marks: list }]])); afterMark([i]); };
  const add = (i, m) => { put(i, [...marksOf(i), m]); };
  const swap = (i, at, m) => { if (!same(marksOf(i)[at], m)) put(i, marksOf(i).map((x, n) => (n === at ? m : x))); };

  // ---------------- 자리 ----------------
  const pageEl = (i) => viewer.pageEls[i];
  function place(e, i = null) {
    const over = (t) => t?.closest?.('#pages .page'), el = i == null ? over(e.target) || over(document.elementFromPoint(e.clientX, e.clientY)) : pageEl(i); // 끄는 동안 붙잡으면 target이 쪽 묶음이 된다 if (!el || !current()) return null;
    const r = el.getBoundingClientRect(), page = Number(el.dataset.index), k = el.clientWidth / current().pageSize(page).width, v = current().view(page, (96 / 72) * k), px = e.clientX - r.left - el.clientLeft, py = e.clientY - r.top - el.clientTop;
    const [x, y] = v.vp.convertToPdfPoint(px, py);
    return { page, el, px, py, x, y, v, k: v.vp.scale };
  }
  const toPx = (v, x, y) => apply(v.t, x, y);
  function boxPx(m, v) { const b = pageBox(m, textWidth), p = [toPx(v, b[0], b[1]), toPx(v, b[2], b[3])]; return { x: Math.min(p[0][0], p[1][0]), y: Math.min(p[0][1], p[1][1]), w: Math.abs(p[0][0] - p[1][0]), h: Math.abs(p[0][1] - p[1][1]) }; }

  const words = setupPdfText({ viewer, current, notify, status, repaint, place });

  // ---------------- 도구 ----------------
  function setTool(t, { quiet = false } = {}) {
    words.stop(); closeTyping(); closeMemo();
    if (t && locked()) t = null;
    tool = t === tool && t !== 'img' ? null : t;
    if (!tool) { delete document.body.dataset.pdfTool; pic = null; } else { document.body.dataset.pdfTool = tool; choose(null); }
    for (const b of document.querySelectorAll('.rb-panel [data-mk]')) b.setAttribute('aria-pressed', String(b.dataset.mk === tool));
    showLook();
    if (!quiet) status(tool ? SAY[tool] : '');
    if (LINES.includes(tool) && markPicked()) return;
  }
  const kindNow = () => { const m = chosen(); return m ? (m.type === 'shape' ? m.shape : m.type) : tool || 'hl'; };
  function showLook() {
    const k = kindNow(), m = chosen(), c = m ? m.color : look[k];
    $('mk-color').style.setProperty('--c', c || 'transparent'); $('mk-color').disabled = !c || k === 'img';
    $('mk-width').value = String(m?.w && m.type === 'ink' ? m.w : look.w); $('mk-size').value = String(m?.size && m.type === 'text' ? m.size : look.size);
    $('mk-width').disabled = k !== 'ink'; $('mk-size').disabled = k !== 'text';
    $('mk-delete').disabled = !m;
  }
  function restyle(v) {
    const m = chosen(), k = kindNow();
    if (m) swap(sel.page, sel.at, { ...m, ...v }); else if (v.color && look[k]) look[k] = v.color;
    if (v.w) look.w = v.w; if (v.size) look.size = v.size;
    keep(); drawSel(); showLook();
  }

  // ---------------- 고른 글에 칠하기 ----------------
  function markPicked() {
    const s = getSelection(), a = current(); if (!a || !s.rangeCount || s.isCollapsed) return false;
    const range = s.getRangeAt(0), jobs = [];
    for (const el of viewer.pageEls) {
      const layer = el.querySelector('.pdf-text'); if (!layer || !range.intersectsNode(layer)) continue;
      const got = pickedIn(layer, range); if (got.length) jobs.push([Number(el.dataset.index), got]);
    }
    if (!jobs.length) return false;
    const kind = tool;
    Promise.all(jobs.map(async ([i, got]) => {
      const list = await a.text(i), box = kind === 'rd' ? await a.exact(i) : quadOf, quads = joinQuads(got.map(([n, f, t]) => box(list[n], f, t))), text = got.map(([n, f, t]) => list[n].s.slice(f, t) + (list[n].eol && t === list[n].s.length ? ' ' : '')).join('').trim();
      return [i, { marks: [...(a.entries[i].marks || []), { type: kind, color: look[kind] || '#000000', quads, ...(text ? { text: text.slice(0, 20000) } : {}) }] }];
    })).then((l) => { a.patch(new Map(l)); s.removeAllRanges(); afterMark(l.map((x) => x[0])); status(`${kind === 'rd' ? '가릴 곳으로 표시했습니다' : `${TOOLS[kind]}을 칠했습니다`}`.replace('밑줄을 칠했', '밑줄을 쳤').replace('취소선을 칠했', '취소선을 쳤')); });
    return true;
  }

  // ---------------- 고르기·옮기기 ----------------
  function choose(page, at = -1, focus = true) {
    sel = page == null ? null : { page, at };
    drawSel(focus); showLook();
  }
  function drawSel(focus = false) {
    document.querySelectorAll('.pdf-sel').forEach((x) => x.remove());
    const m = chosen(); if (!m) { sel = null; return; }
    const el = pageEl(sel.page); if (!el) return;
    const s = current().pageSize(sel.page), v = current().view(sel.page), b = boxPx(m, v), d = document.createElement('div'), pc = (n, of) => `${(n / of) * 100}%`;
    d.className = 'pdf-sel'; d.tabIndex = 0; d.setAttribute('role', 'group'); d.setAttribute('aria-label', `${TOOLS[m.type === 'shape' ? m.shape : m.type]} 표시 (지우기 Delete, 옮기기 화살표)`);
    d.style.cssText = `left:calc(${pc(b.x, s.width)} - 3px);top:calc(${pc(b.y, s.height)} - 3px);width:calc(${pc(b.w, s.width)} + 6px);height:calc(${pc(b.h, s.height)} + 6px)${m.quads ? ';cursor:default' : ''}`;
    if (['text', 'shape', 'img'].includes(m.type)) d.innerHTML = '<i title="크기 바꾸기"></i>';
    el.append(d); if (focus) d.focus({ preventScroll: true });
  }
  const hit = (p, slack = 3) => { const l = marksOf(p.page); for (let n = l.length - 1; n >= 0; n--) if (!l[n].bake && touches(l[n], p.x, p.y, textWidth, slack)) return n; return -1; };
  function remove() { const m = chosen(); if (!m) return false; const { page, at } = sel; choose(null); put(page, marksOf(page).filter((_, n) => n !== at)); status('표시를 지웠습니다'); return true; }

  // ---------------- 메모와 글 ----------------
  function closeMemo(save = true) { if (!memo) return; const { el, page, at, ta } = memo; memo = null; const m = marksOf(page)[at]; if (save && m) { const text = ta.value.trim().slice(0, 20000), { text: _, ...rest } = m; swap(page, at, text ? { ...rest, text } : rest); } el.remove(); }
  function openMemo(page, at) {
    closeMemo(); const m = marksOf(page)[at], host = pageEl(page); if (!m || !host) return;
    const s = current().pageSize(page), k = host.clientWidth / s.width, b = boxPx(m, current().view(page)), el = document.createElement('div');
    el.className = 'pdf-memo'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', '메모');
    el.innerHTML = '<textarea aria-label="메모 내용" placeholder="메모"></textarea><div><button data-a="del">지우기</button><button data-a="ok" class="primary">닫기</button></div>';
    el.style.left = `${Math.max(4, Math.min(b.x * k, host.clientWidth - 254))}px`; el.style.top = `${Math.max(4, Math.min((b.y + b.h) * k + 6, host.clientHeight - 160))}px`;
    const ta = el.querySelector('textarea'); ta.value = m.text || ''; host.append(el); memo = { el, page, at, ta };
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    el.addEventListener('keydown', (e) => { if (e.isComposing) return; if (e.key === 'Escape') { e.preventDefault(); closeMemo(); } e.stopPropagation(); });
    el.querySelector('[data-a=ok]').onclick = () => closeMemo();
    el.querySelector('[data-a=del]').onclick = () => { closeMemo(false); choose(page, at, false); remove(); };
    ta.focus();
  }
  function closeTyping(save = true) {
    if (!typing) return; const { ta, page, at, m } = typing; typing = null; const a = current(), text = ta.value.replace(/\r/g, '').replace(/\s+$/, '').slice(0, 20000);
    ta.remove(); if (a) a.hidden = null;
    if (save && text && at < 0) { add(page, { ...m, text }); choose(page, marksOf(page).length - 1, false); }
    else if (save && at >= 0 && !text) put(page, marksOf(page).filter((_, n) => n !== at));
    else if (save && at >= 0) { swap(page, at, { ...m, text }); choose(page, at, false); }
    if (a) for (const el of [pageEl(page)]) if (el) a.paint(page, el);
  }
  function openTyping(page, m, at = -1) {
    closeTyping(); const a = current(), host = pageEl(page), ta = document.createElement('textarea'), k = host.clientWidth / a.pageSize(page).width * (96 / 72), v = a.view(page, k), [x, y] = toPx(v, m.x, m.y), turn = (v.rot - (m.rot || 0) + 360) % 360;
    ta.className = 'pdf-type'; ta.setAttribute('aria-label', '글'); ta.spellcheck = false; ta.value = m.text || ''; ta.rows = 1;
    ta.style.cssText = `left:${x}px;top:${y}px;font-size:${m.size * k}px;color:${m.color};${turn ? `transform:rotate(${turn}deg)` : ''}`;
    const fit = () => { const ls = ta.value.split('\n'); ta.style.width = `${Math.max(m.size * 2, ...ls.map((l) => textWidth(l, m.size))) * k + 4}px`; ta.style.height = `${ls.length * 1.35 * m.size * k}px`; };
    ta.oninput = fit; host.append(ta); typing = { ta, page, at, m };
    if (at >= 0) { a.hidden = { page, at }; a.paint(page, host); choose(null); }
    fit(); ta.focus(); ta.select();
    ta.addEventListener('pointerdown', (e) => e.stopPropagation());
    ta.addEventListener('keydown', (e) => { if (e.isComposing) return; if (e.key === 'Escape') { e.preventDefault(); closeTyping(); } e.stopPropagation(); });
    ta.addEventListener('blur', () => { if (typing?.ta === ta) closeTyping(); });
  }
  function edit(page, at) { const m = marksOf(page)[at]; if (!m || current().locked) return; if (m.type === 'text') openTyping(page, m, at); else if (m.type === 'note' || m.quads || m.type === 'ink') openMemo(page, at); }

  // ---------------- 마우스·펜·손가락 ----------------
  const layer = (el) => { const c = document.createElement('canvas'); c.className = 'pdf-live'; const d = window.devicePixelRatio || 1; c.width = el.clientWidth * d; c.height = el.clientHeight * d; el.append(c); return c; };
  function preview() {
    const { c, el, page, m } = live, g = c.getContext('2d'), a = current(), k = (c.width / a.pageSize(page).width) * (96 / 72); g.clearRect(0, 0, c.width, c.height); void el;
    drawMarks(g, [m], a.view(page, k).t, { images: a.images });
  }
  function down(e) {
    const a = current(); if (!a || e.button !== 0 || document.body.classList.contains('pdf-picking') || e.target.closest('.pdf-memo, .pdf-type, .pdf-form, .pdf-retext')) return;
    if (tool === 'edit') { words.down(e); return; }
    closeMemo(); closeTyping();
    const p = place(e); if (!p) return;
    if (!tool) {
      if (a.locked) return;
      const grip = e.target.closest('.pdf-sel'), m0 = grip && chosen();
      if (m0) { e.preventDefault(); if (m0.quads) return; live = { kind: e.target.tagName === 'I' ? 'size' : 'move', page: sel.page, at: sel.at, m0, m: m0, from: p }; hold(e); return; }
      const n = hit(p); if (n < 0 || marksOf(p.page)[n].quads) { if (sel) choose(null); live = n >= 0 ? { kind: 'maybe', page: p.page, at: n, cx: e.clientX, cy: e.clientY } : null; return; }
      e.preventDefault(); choose(p.page, n); const m = marksOf(p.page)[n];
      live = { kind: 'move', page: p.page, at: n, m0: m, m, from: p }; hold(e); return;
    }
    if (LINES.includes(tool)) { live = e.target.closest('.pdf-text span') ? { kind: 'pick' } : { kind: 'area', page: p.page, from: p }; if (live.kind === 'area') { e.preventDefault(); getSelection().removeAllRanges(); hold(e); } return; }
    e.preventDefault();
    if (tool === 'ink') { live = { kind: 'ink', page: p.page, el: p.el, c: layer(p.el), m: { type: 'ink', color: look.ink, w: look.w, paths: [[p.x, p.y]] } }; preview(); hold(e); return; }
    if (tool === 'erase') { live = { kind: 'erase', page: p.page, gone: new Set() }; rub(p); hold(e); return; }
    if (tool === 'note') { add(p.page, { type: 'note', color: look.note, x: p.x - NOTE / 2, y: p.y + NOTE / 2 }); setTool(null); openMemo(p.page, marksOf(p.page).length - 1); return; }
    const turned = { rot: p.v.rot };
    if (tool === 'text') { const [x, y] = p.v.vp.convertToPdfPoint(p.px, p.py - look.size * p.k * 0.7), at = { type: 'text', color: look.text, size: look.size, x, y, ...turned }; setTool(null); setTimeout(() => openTyping(p.page, at)); return; }
    if (SHAPE.includes(tool)) { add(p.page, { type: 'shape', shape: tool, color: look[tool], size: 16, x: p.x, y: p.y, ...turned }); return; }
    if (tool === 'img' && pic) { const [x, y] = p.v.vp.convertToPdfPoint(p.px - (pic.w * p.k) / 2, p.py - (pic.h * p.k) / 2); add(p.page, { type: 'img', color: '#000000', ...pic, x, y, ...turned }); setTool(null); choose(p.page, marksOf(p.page).length - 1); }
  }
  const hold = (e) => { try { viewer.pagesEl.setPointerCapture(e.pointerId); } catch { /* 이미 놓음 */ } live.id = e.pointerId; };
  function rub(p) { const n = hit(p, 4); if (n < 0) return; const m = marksOf(p.page)[n]; live.gone.add(m); live.page = p.page; put(p.page, marksOf(p.page).filter((x) => x !== m)); }
  function move(e) {
    if (tool === 'edit') { words.move(e); return; }
    if (!live) { hover(e); return; }
    if (live.kind === 'maybe' || live.kind === 'pick') return;
    if (live.id !== e.pointerId) return;
    const p = place(e, live.page); if (!p) return;
    if (live.kind === 'ink') { for (const x of e.getCoalescedEvents?.() || [e]) { const q = place(x.clientX || x.clientY ? x : e, live.page); live.m.paths[0].push(q.x, q.y); } preview(); }
    else if (live.kind === 'erase') { const q = place({ clientX: e.clientX, clientY: e.clientY, target: document.elementFromPoint(e.clientX, e.clientY) || e.target }); if (q) rub(q); }
    else if (live.kind === 'area') { live.box ??= p.el.appendChild(Object.assign(document.createElement('div'), { className: 'pdf-area' })); const f = live.from; Object.assign(live.box.style, { left: `${Math.min(f.px, p.px)}px`, top: `${Math.min(f.py, p.py)}px`, width: `${Math.abs(f.px - p.px)}px`, height: `${Math.abs(f.py - p.py)}px` }); live.to = p; }
    else {
      const f = live.from, dx = p.x - f.x, dy = p.y - f.y; if (!live.on && Math.hypot(p.px - f.px, p.py - f.py) < 3) return;
      if (!live.on) { live.on = true; const a = current(); a.hidden = { page: live.page, at: live.at }; a.paint(live.page, p.el); live.c = layer(p.el); live.el = p.el; document.querySelectorAll('.pdf-sel').forEach((x) => { x.style.visibility = 'hidden'; }); }
      live.m = live.kind === 'move' ? shift(live.m0, dx, dy) : sized(live.m0, p); preview();
    }
  }
  /** 오른쪽 아래를 p까지 끌었을 때. 글은 글자 크기, 그림은 비율을 지킨다 */
  function sized(m, p) {
    const t = frame(m), det = t[0] * t[3] - t[1] * t[2], X = p.x - t[4], Y = p.y - t[5], u = (t[3] * X - t[2] * Y) / det, v = (-t[1] * X + t[0] * Y) / det, b = localBox(m, textWidth);
    const k = Math.max(0.05, m.type === 'shape' ? Math.max(u / b[2], -v / -b[1]) : Math.max(u / (b[2] - b[0]), -v / (b[3] - b[1]))), lim = (n, lo, hi) => Math.round(Math.max(lo, Math.min(hi, n)) * 10) / 10;
    if (m.type === 'img') { const w = lim(m.w * k, 6, 2000); return { ...m, w, h: (m.h * w) / m.w }; }
    return { ...m, size: lim(m.size * k, 4, 400) };
  }
  function up(e) {
    if (tool === 'edit') { words.up(e); return; }
    const l = live; if (!l || (l.id != null && l.id !== e.pointerId)) return; live = null;
    l.c?.remove(); l.box?.remove();
    const a = current(); if (!a) return;
    if (l.kind === 'pick') { setTimeout(() => { if (tool) markPicked(); }); return; }
    if (l.kind === 'maybe') { if (Math.hypot(e.clientX - l.cx, e.clientY - l.cy) < 4 && getSelection().isCollapsed) { choose(l.page, l.at); } return; }
    if (e.type === 'pointercancel') { a.hidden = null; const el = pageEl(l.page); if (el) a.paint(l.page, el); drawSel(); return; }
    if (l.kind === 'ink') { const path = thin(l.m.paths[0]).map((v) => Math.round(v * 100) / 100), last = marksOf(l.page).at(-1); void last; add(l.page, { ...l.m, paths: [path] }); }
    else if (l.kind === 'area') { if (!l.to || Math.abs(l.to.px - l.from.px) < 4 || Math.abs(l.to.py - l.from.py) < 4) return; const f = l.from, t = l.to, vp = f.v.vp, x1 = Math.min(f.px, t.px), x2 = Math.max(f.px, t.px), y1 = Math.min(f.py, t.py), y2 = Math.max(f.py, t.py); add(l.page, { type: tool, color: look[tool] || '#000000', quads: [[...vp.convertToPdfPoint(x1, y1), ...vp.convertToPdfPoint(x2, y1), ...vp.convertToPdfPoint(x1, y2), ...vp.convertToPdfPoint(x2, y2)]] }); }
    else if (l.on) { a.hidden = null; swap(l.page, l.at, l.m); const el = pageEl(l.page); if (el) a.paint(l.page, el); choose(l.page, l.at); }
  }
  let tip = 0;
  function hover(e) {
    if (tool || e.timeStamp - tip < 120) return; tip = e.timeStamp;
    const a = current(), p = a && place(e); if (!p) return;
    const n = marksOf(p.page).some((m) => m.type === 'note' && m.text) ? hit(p, 0) : -1, m = marksOf(p.page)[n]; p.el.title = m?.type === 'note' ? m.text || '' : '';
  }
  viewer.pagesEl.addEventListener('pointerdown', down);
  viewer.pagesEl.addEventListener('pointermove', move);
  viewer.pagesEl.addEventListener('dblclick', (e) => { const a = current(); if (!a || a.locked || tool || e.target.closest('.pdf-memo, .pdf-type, .pdf-form') || document.body.classList.contains('pdf-picking')) return; const p = place(e), n = p ? hit(p) : -1; if (n >= 0) { getSelection().removeAllRanges(); choose(p.page, n); edit(p.page, n); } });
  window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);

  window.addEventListener('keydown', (e) => {
    if (!current() || e.isComposing || document.querySelector('.odc-backdrop, .color-pop')) return;
    const t = e.target, field = /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable;
    const stop = () => { e.preventDefault(); e.stopPropagation(); };
    if (e.key === 'Escape' && (tool || sel) && !field) { stop(); if (tool) setTool(null); else choose(null); return; }
    if (field || !chosen() || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Delete' || e.key === 'Backspace') { stop(); remove(); } else if (e.key === 'Enter' && t.closest?.('.pdf-sel')) { stop(); edit(sel.page, sel.at); }
    else if (/^Arrow/.test(e.key) && t.closest?.('.pdf-sel') && !chosen().quads) {
      stop(); const v = current().view(sel.page), k = (e.shiftKey ? 10 : 1) / v.vp.scale * (96 / 72), d = { ArrowLeft: [-k, 0], ArrowRight: [k, 0], ArrowUp: [0, -k], ArrowDown: [0, k] }[e.key], o = v.vp.convertToPdfPoint(0, 0), q = v.vp.convertToPdfPoint(...d);
      swap(sel.page, sel.at, shift(chosen(), q[0] - o[0], q[1] - o[1])); drawSel(true);
    }
  }, true);

  // ---------------- 단추 ----------------
  document.querySelectorAll('.rb-panel [data-mk]').forEach((b) => { b.addEventListener('mousedown', (e) => e.preventDefault()); b.onclick = () => (b.dataset.mk === 'img' ? sign() : setTool(b.dataset.mk)); });
  $('mk-color').onclick = () => { const k = kindNow(), m = chosen(); openColorPop($('mk-color'), { value: m ? m.color : look[k], onPick: (c) => { if (c) restyle({ color: c }); } }); };
  $('mk-width').onchange = (e) => restyle({ w: Number(e.target.value) });
  $('mk-size').onchange = (e) => { const v = Number(e.target.value); if (v >= 4 && v <= 400) restyle({ size: v }); };
  $('mk-delete').onclick = remove;
  async function sign() {
    if (!current() || locked()) return;
    setTool(null); const { signDialog } = await import('./sign.js'), got = await signDialog({ notify }); if (!got || !current()) return;
    const big = got.w > got.h * 1.6 ? 130 : 60, img = await current().addImage(got.bytes); pic = { img, w: big, h: Math.round((big * got.h * 10) / got.w) / 10 }; const p = pic; setTool('img'); pic = p; showLook();
  }
  const job = (name, load = () => import('./page-jobs.js')) => async () => { if (!current() || locked()) return; setTool(null); choose(null); const m = await load(); m[name]({ adapter: current(), viewer, notify, status, afterMark, busy }); };
  $('mk-redact').onclick = async () => { if (!current() || locked()) return; setTool(null); choose(null); (await import('./redact-ui.js')).redactDialog({ adapter: current(), notify, status, afterMark, saveBytes, name: fileStem }); };
  $('mk-number').onclick = job('pageNumbers'); $('mk-water').onclick = job('watermark'); $('mk-crop').onclick = job('crop'); $('mk-ocr').onclick = job('readScan', () => import('./ocr.js'));

  return {
    setTool, drawSel, remove,
    leave() { words.stop(); closeTyping(); closeMemo(); if (tool) setTool(null); sel = null; document.querySelectorAll('.pdf-sel').forEach((x) => x.remove()); showLook(); },
    /** 쪽을 다시 그린 뒤 */
    onLayer(i) { if (sel?.page === i) drawSel(); },
    /** 되돌리기 뒤에는 번호가 달라질 수 있다 */
    forget() { choose(null); },
    hasSel: () => !!chosen(), showLook,
  };
}
