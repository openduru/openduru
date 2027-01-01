// 슬라이드 고치기의 화면: 누르고 끌어 고르기, 글 치기(한글 입력기 포함), 옮기고 크기 바꾸기, 도구 모음 '슬라이드' 탭, 오른쪽 단추 메뉴.
// 문서를 바꾸는 일은 editor.js가, 자리 셈은 shapes.js가 한다.
import './edit.css';
import { keyText as key } from '../ui/key-text.js';
import { icon } from '../ui/icons.js';
import { openMenu } from '../ui/menu.js';
import { openColorPop } from '../ui/color-pop.js';
import { dialog } from '../ui/dialog.js';
import { openDialog } from '../edit/hwp-dialog.js';
import { newTableDialog } from '../edit/table-dialogs.js';
import { BULLETS, DeckEditor } from './editor.js';
import { angleTo, caretAt, corners, editBoxes, EMU, frameOf, HANDLES, isLine, isTable, lookAt, marksOf, pickAt, placeAt, placed, rectOf, resize, snapMove, stepText, topShape } from './shapes.js';

const SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 44, 48, 54, 60, 72, 96], FONTS = ['맑은 고딕', '함초롬돋움', '함초롬바탕', '굴림', '돋움', '바탕', '나눔고딕', 'Arial', 'Calibri', 'Times New Roman'];
const SHAPES = [['rect', '네모'], ['roundRect', '둥근 네모'], ['ellipse', '타원'], ['triangle', '세모'], ['diamond', '마름모'], ['rightArrow', '오른쪽 화살표'], ['wedgeRoundRectCallout', '말풍선'], ['star5', '별']];
/** 떠 둔 도형. 다른 발표 문서의 탭에도 붙일 수 있다 */
let kept = null;
const GAPS = [1, 1.15, 1.3, 1.5, 1.6, 2, 2.5, 3], ANCHOR = { top: 't', center: 'ctr', bottom: 'b' };
const LINES = [0.5, 1, 1.5, 2.25, 3, 4.5, 6], NS = 'http://www.w3.org/2000/svg';
const mac = /Mac/.test(globalThis.navigator?.platform || ''), esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const LOOK = { bold: 'bold', italic: 'italic', underline: 'underline' };

function toolsHtml() {
  const t = (k, name) => ` title="${name}${k ? ` (${key(k)})` : ''}" aria-label="${name}"`, small = (a, i, name, k = '') => `<button type="button" class="rb-icon" data-s="${a}" data-icon="${i}"${t(k, name)}></button>`;
  const big = (a, i, name, about, menu) => `<button type="button" class="rb-big" data-s="${a}" data-icon="${i}" title="${about}"${menu ? ' aria-haspopup="menu"' : ''}><span>${name}</span></button>`, line = (a, i, name, about, menu) => big(a, i, name, about, menu).replace('rb-big', 'rb-sm');
  const group = (name, html, row = '') => `<div class="rb-group"><div class="rb-items${row}">${html}</div><div class="rb-label">${name}</div></div>`;
  return group('되돌리기', small('undo', 'undo', '되돌리기', 'Ctrl+Z') + small('redo', 'redo', '다시 실행', 'Ctrl+Y'), ' rb-row')
    + group('슬라이드', `${big('add', 'newdoc', '새 슬라이드', '새 슬라이드', true)}<div class="rb-col">${line('dup', 'pagecopy', '복제', '슬라이드 복제')}${line('drop', 'pagedel', '지우기', '슬라이드 지우기')}</div><div class="rb-col">${line('up', 'prev', '앞으로', '슬라이드 앞으로')}${line('down', 'next', '뒤로', '슬라이드 뒤로')}</div>`)
    + group('글자', `<div class="osl-font"><div><select data-p="font" title="글꼴" aria-label="글꼴"></select><select data-p="size" title="글자 크기" aria-label="글자 크기"></select></div><div>${small('bold', 'bold', '굵게', 'Ctrl+B')}${small('italic', 'italic', '기울임', 'Ctrl+I')}${small('underline', 'underline', '밑줄', 'Ctrl+U')}${small('ink', 'textcolor', '글자 색')}</div></div>`)
    + group('문단', small('l', 'alignleft', '왼쪽 맞춤', 'Ctrl+L') + small('ctr', 'aligncenter', '가운데 맞춤', 'Ctrl+E') + small('r', 'alignright', '오른쪽 맞춤', 'Ctrl+R') + small('just', 'alignjustify', '양쪽 맞춤', 'Ctrl+J') + small('bullet', 'bullet', '글머리표') + small('number', 'numbering', '번호') + small('in', 'leveldown', '한 수준 아래로', 'Tab') + small('out', 'levelup', '한 수준 위로', 'Shift+Tab') + small('gap', 'linespacing', '줄 간격') + small('stand', 'textstand', '글의 위아래 자리'), ' rb-row')
    + group('넣기', big('text', 'textbox', '글상자', '글상자 넣기') + big('shape', 'shape', '도형', '도형 넣기', true) + big('picture', 'picture', '그림', '그림 넣기') + big('grid', 'table', '표', '표 넣기'))
    + group('고른 것', `${big('fill', 'cellfill', '채우기', '도형 채우기')}${big('line', 'cellborder', '선', '도형 선', true)}<div class="rb-col">${line('order', 'overlap', '순서', '도형 순서', true)}${line('table', 'table', '표 줄·칸', '표 줄·칸 넣기, 지우기', true)}${line('remove', 'del', '지우기', '지우기 (Delete)')}</div>`)
    + group('발표', big('memo', 'memo', '메모', '발표자 메모'))
    + group('편집', big('swap', 'replace', '찾아 바꾸기', `찾아 바꾸기 (${key('Ctrl+H')})`))
    + '<div class="rb-note"><span class="exp-badge">실험</span></div>';
}

/** h: { viewer, scroll, pages, panel, applyIcons, notify, status, onChange({ slides, order }) } */
export function setupSlideEdit(h) {
  const { viewer, scroll, pages, panel, notify, status } = h, ta = document.createElement('textarea');
  ta.className = 'osl-ta'; ta.setAttribute('aria-label', '슬라이드 고치기'); ta.spellcheck = false; ta.autocapitalize = 'off'; ta.rows = 1; scroll.append(ta);
  panel.innerHTML = toolsHtml(); h.applyIcons(panel); const pick = document.createElement('input'); pick.type = 'file'; pick.accept = 'image/png,image/jpeg,image/gif,image/bmp,image/webp'; pick.hidden = true; panel.append(pick);
  const $ = (s) => panel.querySelector(s); $('[data-p=size]').innerHTML = SIZES.map((n) => `<option>${n}</option>`).join('');
  let a = null, ed = null;
  let sel = null; // { i: 슬라이드, ids: 고른 도형들, text: { story, a: 고정한 끝, b: 커서, want: 위아래로 갈 때의 가로 자리 } | null }
  let pen = null; // 다음에 칠 글자의 모양 { story, at, like: 앞 글자의 모양, style: 눌러 둔 모양 }
  let run = null; // 이어 치는 중인 글 { want: 넣을 글, have: 넣은 글, i, story, at, to }
  let drag = null, ghost = null;

  const slideAt = (i) => a && placed(a.slides[i], a.seen(i)), slide = () => (sel ? slideAt(sel.i) : null), list = () => (sel ? a.seen(sel.i) : null), shapesNow = () => (slide() ? sel.ids.map((id) => slide().shapes.find((s) => s.id === id)).filter(Boolean) : []);
  const box = () => { const l = sel?.text && list(); return l ? editBoxes(l).find((b) => b.p.storyId === sel.text.story) || null : null; };
  const endOf = (b) => b?.p.lines.at(-1)?.end ?? 0, scale = () => (pages.children[sel.i]?.clientWidth || a.size.width) / a.size.width, here = () => (sel ? sel.i : viewer.current);
  /** 상자의 글. 자리 번호와 글자가 하나씩 맞는다(문단 끝은 \n) */
  const words = (b) => { const out = Array(endOf(b)).fill('\n'); for (const l of b?.p.lines || []) for (const r of l.runs) if (r.end - r.start === r.text.length) for (let k = 0; k < r.text.length; k++) out[r.start + k] = r.text[k]; return out.join(''); };
  const boxesOf = (s) => (list() ? editBoxes(list()).filter(({ p }) => p.shapeId === s.id || p.shapeId?.startsWith(`${s.id}.`)) : []);
  /** 글자 모양을 입힐 곳들 */
  const places = () => { if (sel?.text) { const { story, a: x, b: y } = sel.text; return x === y ? [] : [[story, Math.min(x, y), Math.max(x, y)]]; } return shapesNow().flatMap(boxesOf).filter((b) => endOf(b)).map((b) => [b.p.storyId, 0, endOf(b)]); };

  async function act(f) { if (!ed) return null; try { return await f(ed) ?? true; } catch (e) { console.warn('슬라이드 고치기', e, e.why || ''); notify(e.message); return null; } finally { draw(); } }
  // 글쇠와 단추가 시킨 일은 모두 한 줄로 서서, 앞의 일이 슬라이드에 그려진 뒤에 한다(빨리 쳐도 차례가 바뀌지 않게)
  const fresh = new Map(); // 우리가 넣은 빈 도형의 글 → 처음 칠 글자의 모양
  let turn = Promise.resolve(), waits = 0;
  function queue(f) { waits++; const mine = a, job = turn.then(() => (a && a === mine ? f() : null)); turn = job.catch((e) => { console.warn('슬라이드 고치기', e); }).finally(() => { waits--; }); return job; }
  /** 치던 글을 여기서 끊고, 그 글이 들어간 뒤에 f를 한다 */
  function later(f) { run = null; ta.value = ''; return queue(async () => { await ed.settle(); if (sel) await a.list(sel.i).catch(() => {}); return f(); }); }
  const shapeOps = async (name, more = {}) => { const ids = shapesNow().map((s) => s.id); if (!ids.length) { notify('도형을 고르십시오.'); return null; } return act((e) => e.do(sel.i, ids.map((shape) => [name, { slide: e.slideId(sel.i), shape, ...more }]))); };

  // ---- 그리기: 고른 테두리, 손잡이, 커서 ----
  function draw() { for (const el of pages.children) paint(el); tools(); }
  /** 비어 있는 제목·내용 자리는 파워포인트처럼 점선과 안내 글로 보인다(인쇄와 발표에는 나오지 않는다) */
  function hints(i, l) {
    let out = ''; for (const { p, turns } of editBoxes(l)) {
      const kind = p.lines.at(-1).end === 0 && !(sel?.i === i && sel.text?.story === p.storyId) && a.slides[i]?.shapes.find((s) => s.id === p.shapeId)?.placeholder; if (!kind) continue; const f = { x: p.x, y: p.y, w: p.w, h: p.h, turn: turns[0]?.transform.rotationDeg || 0 }, [[x, y], [, y2]] = caretAt({ p, turns }, 0), mid = Math.abs(x - p.x - p.w / 2) < 3, size = Math.min((y2 - y) * 0.75, p.h * 0.6);
      out += `<polygon class="osl-room" points="${corners(f).map((q) => q.join(',')).join(' ')}"/><text class="osl-hint" x="${x}" y="${y + (y2 - y) * 0.78}" font-size="${size}" text-anchor="${mid ? 'middle' : 'start'}" ${f.turn ? `transform="rotate(${f.turn} ${x} ${y})"` : ''}>${{ title: '눌러서 제목 쓰기', ctrTitle: '눌러서 제목 쓰기', subTitle: '눌러서 부제목 쓰기' }[kind.placeholderType] || '눌러서 내용 쓰기'}</text>`;
    } return out;
  }
  function paint(el) {
    const i = [...pages.children].indexOf(el), l = a?.seen(i); if (!l || !el.querySelector('canvas')) return; const k = (el.clientWidth || a.size.width) / a.size.width, px = 1 / k, room = hints(i, l), mine = sel?.i === i; if (!mine && !room) { el.querySelector(':scope > .osl')?.remove(); return; } let svg = el.querySelector(':scope > .osl');
    if (!svg) { svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', 'osl'); svg.setAttribute('aria-hidden', 'true'); el.append(svg); }
    svg.setAttribute('viewBox', `0 0 ${a.size.width} ${a.size.height}`); const poly = (c, cls, more = '') => `<polygon class="${cls}" points="${c.map((q) => q.map((n) => n.toFixed(2)).join(',')).join(' ')}" ${more}/>`; let out = room; if (!mine) { svg.innerHTML = out; return; }
    const b = box(); if (sel.text && !b) sel.text = null;
    for (const s of shapesNow()) out += poly(corners(frameOf(s)), sel.text ? 'osl-frame text' : 'osl-frame');
    if (sel.text && b) {
      const { a: x, b: y } = sel.text; for (const m of marksOf(b, x, y)) out += poly(m, 'osl-mark'); const [[x1, y1], [x2, y2]] = caretAt(b, Math.min(y, endOf(b)));
      if (x === y) out += `<line class="osl-caret" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke-width="${Math.max(1.5 * px, 0.8)}"/>`;
      const p = el.getBoundingClientRect(), s = scroll.getBoundingClientRect(); ta.style.left = `${p.left - s.left + scroll.scrollLeft + x2 * k}px`; ta.style.top = `${p.top - s.top + scroll.scrollTop + y1 * k}px`; ta.style.height = `${Math.max(8, (y2 - y1) * k)}px`; ta.style.fontSize = `${Math.max(8, (y2 - y1) * k * 0.8)}px`;
    } else if (sel.ids.length === 1 && !drag) {
      const s = shapesNow()[0]; if (s) { const f = frameOf(s), c = corners(f), mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], at = { nw: c[0], n: mid(c[0], c[1]), ne: c[1], e: mid(c[1], c[2]), se: c[2], s: mid(c[2], c[3]), sw: c[3], w: mid(c[3], c[0]) };
        const flat = isTable(s) ? [] : isLine(s) ? ['nw', 'ne', 'se', 'sw'].filter((n) => (f.h > 1 && f.w > 1 ? true : f.h > 1 ? /^(nw|sw)$/.test(n) : /^(nw|ne)$/.test(n))) : Object.keys(at).filter((n) => (f.w * k > 28 || !/^[ns]$/.test(n)) && (f.h * k > 28 || !/^[ew]$/.test(n)));
        if (!isTable(s) && !isLine(s)) { const up = at.n, a0 = (f.turn * Math.PI) / 180, far = 22 * px, r = [up[0] + Math.sin(a0) * far, up[1] - Math.cos(a0) * far]; out += `<line class="osl-stem" x1="${up[0]}" y1="${up[1]}" x2="${r[0]}" y2="${r[1]}"/><circle class="osl-turn" data-h="turn" cx="${r[0]}" cy="${r[1]}" r="${5.5 * px}"/>`; }
        for (const n of flat) out += `<circle class="osl-grip" data-h="${n}" cx="${at[n][0]}" cy="${at[n][1]}" r="${5 * px}" style="cursor:${cursorOf(n, f.turn)}"/>`; } }
    if (ghost) { for (const f of ghost.frames || []) out += poly(corners(f), 'osl-ghost'); for (const [d, v] of ghost.lines || []) out += d === 'x' ? `<line class="osl-guide" x1="${v}" y1="0" x2="${v}" y2="${a.size.height}"/>` : `<line class="osl-guide" x1="0" y1="${v}" x2="${a.size.width}" y2="${v}"/>`; }
    svg.innerHTML = out;
  }
  const cursorOf = (n, turn) => { const [x, y] = HANDLES[n], d = (Math.round(((Math.atan2(y, x) * 180) / Math.PI + turn) / 45) % 4 + 4) % 4; return ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][d]; };

  /** 도구 모음에 지금 고른 것의 모양을 보인다 */
  function tools() {
    if (!a || panel.hidden) return; const b = sel?.text ? box() : shapesNow().flatMap(boxesOf).find((x) => endOf(x)), look = b && lookAt(b, sel.text ? Math.max(Math.min(sel.text.a, sel.text.b) + (sel.text.a === sel.text.b ? 0 : 1), 0) : 1), s = { ...look, ...(pen?.style && penHere() ? { ...pen.style, size: pen.style.fontSizePt ?? look?.size } : {}) };
    for (const [n, k] of Object.entries(LOOK)) $(`[data-s=${n}]`).setAttribute('aria-pressed', String(k === 'underline' ? !!s.underline && s.underline !== 'none' : !!s[k]));
    const font = $('[data-p=font]'), size = $('[data-p=size]'), names = [...new Set([...a.named, ...FONTS])]; if (font.dataset.names !== names.join()) { font.dataset.names = names.join(); font.innerHTML = names.map((n) => `<option>${esc(n)}</option>`).join(''); }
    const now = s.fontFamily; if (now && !names.includes(now)) font.append(new Option(now)); font.value = now || ''; const n = s.size ? String(s.size) : ''; if (n && ![...size.options].some((o) => o.value === n)) size.add(new Option(n), [...size.options].findIndex((o) => Number(o.value) > s.size)); size.value = n;
    const has = !!shapesNow().length, set = (q, on) => { $(`[data-s=${q}]`).disabled = !on; }; for (const q of ['fill', 'line', 'order', 'remove']) set(q, has); set('table', !!cellNow()); set('stand', !cellNow() && shapesNow().some((s) => s.kind === 'shape')); set('gap', !!b || !!sel?.text); for (const q of ['undo', 'redo']) set(q, ed[q === 'undo' ? 'canUndo' : 'canRedo'] || !!run);
    for (const q of [...Object.keys(LOOK), 'ink', 'l', 'ctr', 'r', 'just', 'bullet', 'number', 'out', 'in']) set(q, !!b || !!sel?.text); listed(); font.disabled = size.disabled = !(b || sel?.text); const i = here(); set('drop', a.pageCount() > 1); set('up', i > 0); set('down', i < a.pageCount() - 1);
  }
  const penHere = () => !!pen && !!sel?.text && pen.story === sel.text.story && pen.at === sel.text.b && sel.text.a === sel.text.b;

  // ---- 고르기 ----
  function focus() { ta.focus({ preventScroll: true }); }
  function choose(i, ids = [], text = null) { sel = { i, ids, text: text && { want: null, ...text } }; if (pen && !penHere()) pen = null; draw(); }
  /** 도형의 글로 들어간다. all이면 글을 모두 고른다 */
  function enter(s, all = false) { const b = boxesOf(s)[0]; if (!b) { notify(s.kind === 'shape' ? '글을 넣을 수 없는 도형입니다.' : '글을 넣을 수 없는 개체입니다.'); return false; } choose(sel.i, [s.id], { story: b.p.storyId, a: all ? 0 : endOf(b), b: endOf(b) }); return true; }
  const spot = (e, page) => { const r = page.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * a.size.width, ((e.clientY - r.top) / r.height) * a.size.height]; };
  const near = () => Math.max(3, Math.min(14, 7 / ((pages.children[here()]?.clientWidth || a.size.width) / a.size.width)));
  function wordAt(b, at, whole) { const t = words(b), stop = whole ? /\n/ : /[\s]/; let x = at, y = at; while (x > 0 && !stop.test(t[x - 1])) x--; while (y < t.length && !stop.test(t[y])) y++; return [x, y]; }

  function press(e, page) {
    const i = Number(page.dataset.index), grip = e.target.dataset?.h, was = sel; if (!a.seen(i)) return; const [x, y] = spot(e, page);
    if (grip && sel?.i === i) { drag = { kind: grip === 'turn' ? 'turn' : 'size', grip, i, page, x, y, from: frameOf(shapesNow()[0]), pic: shapesNow()[0].kind === 'picture', line: isLine(shapesNow()[0]) }; return; }
    const hit = pickAt(slideAt(i), a.seen(i), x, y, near()), many = e.shiftKey || e.ctrlKey || e.metaKey;
    if (hit?.text && !(many && !sel?.text)) {
      const at = placeAt(hit.box, x, y), t = { story: hit.box.p.storyId, a: at, b: at }; if (e.shiftKey && was?.i === i && was.text?.story === t.story) t.a = was.text.a; if (e.detail > 1) [t.a, t.b] = wordAt(hit.box, at, e.detail > 2);
      choose(i, [hit.shape.id], t); drag = { kind: 'text', i, page }; return;
    }
    if (hit) {
      const old = was?.i === i ? was.ids : [], again = old.includes(hit.shape.id), ids = many ? (again ? old.filter((n) => n !== hit.shape.id) : [...old, hit.shape.id]) : again ? old : [hit.shape.id]; choose(i, ids);
      if (e.detail > 1 && hit.box && !many) { enter(hit.shape); return; } // 두 번 누르면 글을 고친다
      if (ids.includes(hit.shape.id)) drag = { kind: 'move', i, page, x, y, from: shapesNow().map(frameOf) }; return;
    }
    choose(i); drag = { kind: 'band', i, page, x, y };
  }
  function pull(e) {
    const d = drag, [x, y] = spot(e, d.page), k = scale(), free = e.altKey || e.ctrlKey || e.metaKey; if (!d.on && d.kind !== 'text') { if (Math.hypot(x - d.x, y - d.y) * k < 4) return; d.on = true; }
    if (d.kind === 'text') { const b = box(); if (b) { const at = placeAt(b, x, y); if (at !== sel.text.b) { sel.text.b = at; draw(); } } return; }
    if (d.kind === 'move') { let dx = x - d.x, dy = y - d.y; if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; } let lines = []; if (!free && d.from.length === 1) { const s = snapMove(d.from[0], slide().shapes.filter((q) => !sel.ids.includes(q.id)).map(frameOf), a.size, dx, dy, 5 / k); if (!e.shiftKey || dx) dx = s.dx; if (!e.shiftKey || dy) dy = s.dy; lines = s.lines; } d.dx = dx; d.dy = dy; ghost = { frames: d.from.map((f) => ({ ...f, x: f.x + dx, y: f.y + dy })), lines }; }
    if (d.kind === 'size') { d.to = resize(d.from, d.grip, x, y, d.pic ? !e.shiftKey : e.shiftKey); if (d.line) { if (d.from.h < 1) Object.assign(d.to, { y: d.from.y, h: d.from.h }); if (d.from.w < 1) Object.assign(d.to, { x: d.from.x, w: d.from.w }); } ghost = { frames: [d.to] }; }
    if (d.kind === 'turn') { d.to = { ...d.from, turn: angleTo(d.from, x, y, e.shiftKey) }; ghost = { frames: [d.to] }; status(`${d.to.turn}도`); }
    if (d.kind === 'band') { d.to = { x: Math.min(x, d.x), y: Math.min(y, d.y), w: Math.abs(x - d.x), h: Math.abs(y - d.y), turn: 0 }; ghost = { frames: [d.to] }; }
    paint(d.page);
  }
  function drop() { const d = drag; drag = null; ghost = null; if (!d) return; if (d.on) later(() => done(d)); else draw(); }
  async function done(d) {
    const id = ed.slideId(d.i);
    if (d.kind === 'move') await act((e) => e.do(d.i, sel.ids.map((shape, n) => ['rect', { slide: id, shape, rect: rectOf({ ...d.from[n], x: d.from[n].x + d.dx, y: d.from[n].y + d.dy }) }])));
    else if (d.kind === 'size') await act((e) => e.do(d.i, [['rect', { slide: id, shape: sel.ids[0], rect: rectOf(d.to) }]]));
    else if (d.kind === 'turn') await act((e) => e.do(d.i, [...(shapesNow()[0]?.lent ? [['rect', { slide: id, shape: sel.ids[0], rect: rectOf(d.from) }]] : []), ['rotate', { slide: id, shape: sel.ids[0], degrees: d.to.turn }]]));
    else if (d.kind === 'band') { const f = d.to; choose(d.i, slideAt(d.i).shapes.filter((s) => s.width || s.height).filter((s) => corners(frameOf(s)).every(([x, y]) => x >= f.x && x <= f.x + f.w && y >= f.y && y <= f.y + f.h)).map((s) => s.id)); }
  }
  let down = false; const on = (e) => a && e.target.closest?.('.page');
  pages.addEventListener('pointerdown', (e) => {
    const page = on(e); if (!page || e.button || (e.pointerType === 'touch' && !e.target.dataset?.h)) return; // 손가락은 화면을 넘기는 데 쓰고, 톡 누르면 고른다(click)
    e.preventDefault(); down = true; if (waits) { const at = { clientX: e.clientX, clientY: e.clientY, target: e.target, detail: e.detail, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey }; later(() => { press(at, page); if (!down) drag = null; draw(); }); } else { run = null; ta.value = ''; press(e, page); }
    focus(); pages.setPointerCapture?.(e.pointerId);
  });
  pages.addEventListener('click', (e) => { const page = on(e); if (page && e.pointerType === 'touch' && !e.target.dataset?.h) later(() => { press(e, page); drag = null; if (sel?.text) focus(); draw(); }); });
  pages.addEventListener('pointermove', (e) => {
    if (drag) { if (e.buttons || e.pointerType === 'touch') pull(e); else drop(); return; }
    const page = on(e); if (!page || e.target.dataset?.h || e.pointerType === 'touch') return; const i = Number(page.dataset.index), l = a.seen(i), hit = l && pickAt(slideAt(i), l, ...spot(e, page), near()); page.style.cursor = !hit ? '' : hit.text ? 'text' : 'move';
  });
  pages.addEventListener('pointerup', () => { down = false; drop(); }); pages.addEventListener('pointercancel', () => { down = false; drag = ghost = null; draw(); });

  // ---- 글 치기 ----
  // 보이지 않는 글칸이 글쇠를 받고, 거기에 있는 글을 그대로 슬라이드에 옮긴다. 짜는 중인 한글도 짜는 대로 넣어 줄이 바로 다시 나뉜다
  function typed() {
    if (!a || (!run && !ta.value)) return;
    if (!run) { const s = sel && !sel.text && sel.ids.length === 1 && shapesNow()[0]; if (!waits && !sel?.text && !(s && boxesOf(s).length && !isTable(s))) { ta.value = ''; return; } run = { have: '' }; }
    const r = run; r.want = ta.value; if (!r.waiting) { r.waiting = true; queue(() => feed(r)); }
  }
  async function feed(r) {
    r.waiting = false;
    if (!r.story) { // 칠 자리는 앞의 일이 다 끝난 지금 정한다
      await ed.settle(); if (sel) await a.list(sel.i).catch(() => {}); const s = sel && !sel.text && sel.ids.length === 1 && shapesNow()[0]; if (s && !isTable(s) && boxesOf(s).length) enter(s, true); // 도형을 고르고 치면 그 글을 갈아 치운다
      if (!sel?.text) { if (run === r) { run = null; ta.value = ''; } return; } const { story, a: x, b: y } = sel.text; Object.assign(r, { i: sel.i, story, at: Math.min(x, y), to: Math.max(x, y), first: true, pen: penHere() ? pen : fresh.has(story) && !endOf(box()) ? { like: fresh.get(story) } : null });
    }
    try {
      while (r.have !== r.want) {
        const to = r.want, old = r.have; let p = 0, q = 0; while (p < old.length && p < to.length && old[p] === to[p]) p++; if (/[\udc00-\udfff]/.test(to[p] || '') || /[\udc00-\udfff]/.test(old[p] || '')) p = Math.max(0, p - 1);
        while (q < old.length - p && q < to.length - p && old.at(-1 - q) === to.at(-1 - q)) q++; if (q && /[\udc00-\udfff]/.test(to.at(-q))) q--;
        const got = await ed.type(r.i, r.story, r.at + p, r.first ? r.to : r.at + old.length - q, to.slice(p, to.length - q), { like: r.pen?.like || null, style: r.pen?.style || null }, !r.first);
        r.first = false; r.have = to; const c = r.at + (run === r && r.want === to ? ta.selectionEnd : to.length); pen = { story: r.story, at: c, like: got.style, style: null }; if (sel?.i === r.i && sel.text?.story === r.story) sel.text = { story: r.story, a: c, b: c, want: null };
      }
    } catch (e) { console.warn('글 치기', e, e.why || ''); notify(e.message); if (run === r) { run = null; ta.value = ''; } } finally { draw(); }
  }
  ta.addEventListener('input', typed);
  /** 고른 글(없으면 커서 앞뒤 한 글자)을 text로 바꾼다 */
  async function put(text, x = null, y = null) {
    if (!sel?.text) return; const t = sel.text, from = x ?? Math.min(t.a, t.b), to = y ?? Math.max(t.a, t.b); if (from === to && !text) return; const p = penHere() ? pen : null, like = p?.like || (text === '\n' || text === '\u000b' ? null : undefined);
    const got = await act((e) => e.type(sel.i, t.story, from, to, text, { like: like ?? null, style: p?.style || null })); if (got && got !== true && sel?.text) { pen = { story: t.story, at: got.at, like: got.style, style: p?.style || null }; Object.assign(sel.text, { a: got.at, b: got.at, want: null }); await a.list(sel.i).catch(() => {}); draw(); }
  }
  const cellNow = () => { const m = /:table:(\d+):(\d+)$/.exec(sel?.text?.story || ''); return m ? { r: Number(m[1]), c: Number(m[2]), shape: sel.ids[0] } : null; };
  function nextCell(d) { const all = boxesOf(shapesNow()[0]), k = all.findIndex((b) => b.p.storyId === sel.text.story) + d; if (all[k]) choose(sel.i, sel.ids, { story: all[k].p.storyId, a: 0, b: endOf(all[k]) }); else if (d > 0) tableOp('addRow', cellNow().r); }
  async function tableOp(name, at, before = false) { const c = cellNow(); if (!c) return; if (await act((e) => e.do(sel.i, [[name, { slide: e.slideId(sel.i), shape: c.shape, at, before }]]))) { choose(sel.i, [c.shape]); } }

  // 고른 글이나 도형의 모양
  async function look(style) {
    if (sel?.text && sel.text.a === sel.text.b) { const { story, b } = sel.text, old = penHere() ? pen : null; pen = { story, at: b, like: old?.like || null, style: { ...old?.style, ...style } }; if (style.fontFamily) act(() => a.learn('', [style.fontFamily])); tools(); focus(); return; }
    const at = places(); if (!at.length) { notify('글이나 도형을 고르십시오.'); return; } await act((e) => e.look(sel.i, at, style)); focus();
  }
  const pressed = (n) => $(`[data-s=${n}]`).getAttribute('aria-pressed') === 'true', flip = (n) => look({ [n]: n === 'underline' ? (pressed(n) ? 'none' : 'sng') : !pressed(n) });
  /** 문단에 입힐 곳들: 커서만 있어도 그 문단 */
  const paras = () => (sel?.text ? [[sel.text.story, Math.min(sel.text.a, sel.text.b), Math.max(sel.text.a, sel.text.b)]] : shapesNow().flatMap(boxesOf).map((b) => [b.p.storyId, 0, endOf(b)]));
  /** 고른 문단들의 글머리표와 단계 → [{ level, bullet, … }, …] */
  async function listsNow() {
    const out = []; for (const [story, from, to] of paras()) { const b = boxesOf(shapesNow()[0] || {}).concat(shapesNow().slice(1).flatMap(boxesOf)).find((q) => q.p.storyId === story); if (!b) continue; const t = words(b), n = (at) => t.slice(0, at).split('\n').length - 1; out.push(...(await ed.lists(sel.i, story)).slice(n(from), n(Math.max(from, to > from && t[to - 1] === '\n' ? to - 1 : to)) + 1)); } return out;
  }
  const kindOf = (all) => (all.length && all.every((p) => p.bullet?.type === 'character') ? 'bullet' : all.length && all.every((p) => p.bullet?.type === 'autoNumber') ? 'number' : null);
  let asked = '', wait = 0; /** 글머리표와 번호 단추의 눌린 모양. 엔진에 물어야 알 수 있어, 자리나 글이 바뀌고 잠깐 뒤에 묻는다 */
  function listed() {
    const at = paras(), key = at.length ? JSON.stringify([sel.i, at, a.edits]) : ''; if (key === asked) return; asked = key; clearTimeout(wait); const show = (k) => { for (const q of ['bullet', 'number']) $(`[data-s=${q}]`).setAttribute('aria-pressed', String(k === q)); }; if (!key) { show(null); return; }
    wait = setTimeout(async () => { const mine = a; try { const k = kindOf(await listsNow()); if (a === mine && asked === key) show(k); } catch { /* 그사이에 사라진 글 */ } }, 120);
  }
  async function mark(kind) { const at = paras(); if (at.length) await act(async (e) => e.list(sel.i, at, BULLETS[kindOf(await listsNow()) === kind ? 'none' : kind])); focus(); }
  async function level(d) { const at = paras(); if (at.length) await act((e) => e.list(sel.i, at, null, d)); focus(); }
  /** Tab: 여러 문단을 골랐거나 글머리표 있는 문단의 맨 앞이면 단계, 아니면 탭 글자 */
  async function tab(d) { const b = box(), s = sel?.text; if (!b || !s) return; const t = words(b), many = t.slice(Math.min(s.a, s.b), Math.max(s.a, s.b)).includes('\n'), first = s.a === s.b && (!s.a || t[s.a - 1] === '\n'); if (many || (first && (await listsNow())[0]?.bullet)) await level(d); else if (d > 0) await put('\t'); }
  /** 줄 간격. 고른 문단이 모두 같으면 그 값에 표시한다 */
  async function gaps(b) { const all = await listsNow().catch(() => []), now = all.length && all.every((p) => p.spacing === all[0].spacing) ? all[0].spacing : null; under(b, GAPS.map((n) => [() => gap(n), `${Math.abs((now ?? 0) - n) < 0.005 ? '✓' : ''}${n.toFixed(n * 100 % 10 ? 2 : 1)}`])); }
  async function gap(share) { const at = paras(); if (at.length) await act((e) => e.do(sel.i, at.map(([story, from, to]) => ['spacing', { story, from, to, share }]), { light: true })); focus(); }
  const standing = () => { const s = shapesNow().filter((x) => x.kind === 'shape'), now = s.length ? boxesOf(s[0])[0]?.p.anchor : null; return [['top', '위'], ['center', '가운데'], ['bottom', '아래']].map(([to, name]) => [() => act((e) => e.do(sel.i, s.map((x) => ['anchor', { slide: e.slideId(sel.i), shape: x.id, to: ANCHOR[to] }]))).then(focus), `${now === to || (now === 'middle' && to === 'center') ? '✓' : ''}${name}`]); };
  async function align(to) { const at = paras(); if (at.length) await act((e) => e.do(sel.i, at.map(([story, from, end]) => ['align', { story, from, to: end, align: to }]), { light: true })); focus(); }

  // ---- 넣기 ----
  /** 가운데에 놓는다. 같은 자리에 이미 있으면 조금 비켜 놓는다 */
  function room(w, hh) { const f = { x: (a.size.width - w) / 2, y: (a.size.height - hh) / 2, w, h: hh }, taken = (slideAt(here())?.shapes || []).map(frameOf); while (taken.some((t) => Math.abs(t.x - f.x) < 4 && Math.abs(t.y - f.y) < 4) && f.x + w < a.size.width) { f.x += 16; f.y += 16; } return rectOf(f); }
  const nameFor = (what) => `${what} ${(a.slides[here()]?.shapes.length || 0) + 1}`;
  async function insert(name, draft, then = null) {
    const i = here(), got = await act((e) => e.do(i, [[name, { slide: e.slideId(i), draft }]])); if (!got || got === true) return null; const id = got[0].shapeId; if (then) await act((e) => e.do(i, then(id), { join: true }));
    await a.list(i).catch(() => {}); choose(i, [id]); focus(); return id;
  }
  async function addText() { const id = await insert('addText', { name: nameFor('글상자'), rect: room(a.size.width * 0.4, 48), text: '', style: { fontSizePt: 18 } }); if (id) { fresh.set(`story:${id}:0`, { fontSizePt: 18 }); enter(shapesNow()[0]); } }
  async function addShape(geometry, what) {
    const s = Math.min(a.size.width, a.size.height); accent ||= await a.session.call('accent').then((c) => (/^#?[0-9a-f]{6}$/i.test(c || '') ? `#${c.replace('#', '')}` : '#4472c4')).catch(() => '#4472c4');
    if (geometry === 'line' || geometry === 'arrow') { const r = room(s * 0.4, 0); await insert('addLine', { name: nameFor('선'), from: { x: r.x, y: r.y }, to: { x: r.x + r.width, y: r.y }, stroke: { color: accent, widthPt: 1.5, ...(geometry === 'arrow' ? { tailEnd: { type: 'triangle', width: null, length: null } } : {}) } }); return; }
    const wide = /Arrow|Rect|rect|ellipse/.test(geometry); const id = await insert('addShape', { name: nameFor(what), geometry, rect: room(s * (wide ? 0.4 : 0.3), s * (wide ? 0.25 : 0.3)), fill: accent, text: '', style: { color: '#ffffff' }, textAnchor: 'ctr' }, (id) => [['align', { story: `story:${id}:0`, from: 0, to: 0, align: 'ctr' }]]); if (id) fresh.set(`story:${id}:0`, { color: '#ffffff' });
  }
  let accent = null;
  const size = { rows: 3, cols: 3 };
  async function grid() { const v = await newTableDialog((title, body, opts) => openDialog({ focus }, title, body, opts), size, true); if (v) { Object.assign(size, { rows: Math.min(75, v.rows), cols: v.cols }); later(() => addGrid(size.rows, size.cols)); } }
  async function addGrid(rows, cols) { const i = here(), id = await act((e) => e.table(i, rows, cols, nameFor('표'))); if (!id || id === true) return; await a.list(i).catch(() => {}); choose(i, [id]); const c = boxesOf(shapesNow()[0])[0]; if (c) choose(i, [id], { story: c.p.storyId, a: 0, b: 0 }); focus(); }
  function memo() {
    if (!ed || document.querySelector('.odc-backdrop')) return; const i = here(), was = a.slides[i]?.notes || '', d = dialog('발표자 메모', '<textarea class="osl-memo" rows="9" aria-label="발표자 메모" spellcheck="false"></textarea><footer><button data-act="close">취소</button><button class="primary" data-act="go">확인</button></footer>'), t = d.$('.osl-memo');
    t.value = was; d.onclose = focus; t.focus(); d.$('[data-act=go]').onclick = () => { const text = t.value.replace(/\r\n?/g, '\n'); d.close(); if (text !== was) later(() => act((e) => e.do(i, [['notes', { slide: e.slideId(i), text }]]))); };
  }
  function swap() {
    if (!ed || document.querySelector('.odc-backdrop')) return; const d = dialog('찾아 바꾸기', `<label class="osl-key"><span>찾을 글</span><input type="text" class="w-from"></label><label class="osl-key"><span>바꿀 글</span><input type="text" class="w-to"></label><label class="osl-check"><input type="checkbox" class="w-case"> 대소문자 구분</label><footer><button data-act="close">닫기</button><button class="primary" data-act="go">모두 바꾸기</button></footer>`);
    d.$('.w-from').value = sel?.text ? picked().split('\n')[0] : ''; d.onclose = focus; d.$('.w-from').focus();
    const go = () => { const from = d.$('.w-from').value; if (!from) { d.$('.w-from').focus(); return; } later(async () => { const r = await act((e) => e.replace(from, d.$('.w-to').value, d.$('.w-case').checked)); if (!r) return; notify(r.done ? `슬라이드 ${r.slides}장에서 ${r.done}곳을 바꿨습니다.` : '찾는 글이 없습니다.'); if (r.done) d.close(); }); };
    d.$('[data-act=go]').onclick = go; d.box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('[type=text]') && !e.isComposing) { e.preventDefault(); go(); } });
  }
  async function addPicture(file) {
    try {
      const im = await createImageBitmap(file); let bytes = new Uint8Array(await file.arrayBuffer()), type = file.type; const max = 4000, big = Math.max(im.width, im.height) > max;
      if (!/^image\/(png|jpeg|gif)$/.test(type) || big) { const k = Math.min(1, max / Math.max(im.width, im.height)), c = document.createElement('canvas'); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); type = type === 'image/jpeg' ? type : 'image/png'; bytes = new Uint8Array(await (await new Promise((r) => c.toBlob(r, type, 0.92))).arrayBuffer()); }
      const k = Math.min(1, (a.size.width * 0.6) / im.width, (a.size.height * 0.6) / im.height); let s = ''; for (let n = 0; n < bytes.length; n += 0x8000) s += String.fromCharCode(...bytes.subarray(n, n + 0x8000));
      await insert('addPicture', { name: nameFor('그림'), rect: room(im.width * k, im.height * k), contentType: type, mediaBase64: btoa(s) });
    } catch (e) { console.warn('그림', e); notify('읽을 수 없는 그림입니다. PNG나 JPG로 바꾼 뒤 넣으십시오.'); }
  }
  pick.addEventListener('change', () => { const f = pick.files[0]; pick.value = ''; if (f) later(() => addPicture(f)); });

  // ---- 슬라이드 ----
  const slideOp = async (list2, to) => { const i = here(); sel = null; if (await act((e) => e.do(i, list2(e.slideId(i), i), { order: true }))) { viewer.goTo(Math.max(0, Math.min(to(i), a.pageCount() - 1)), false); draw(); } };
  const newSlide = (layout, at = here()) => slideOp(() => [['addSlide', { at: at + 1, layout }]], () => at + 1);
  const moveSlide = (from, to) => { if (from === to || to < 0 || to >= a.pageCount()) return null; const id = ed.slideId(from); return slideOp(() => [['moveSlide', { slide: id, at: to }]], () => to); };
  async function layouts() { a.layouts ||= (await a.session.call('layouts')).map((l) => ({ path: l.partPath, name: l.name || '이름 없는 배치', type: l.layoutType })); return a.layouts; }
  async function slideMenu(x, y, owner) {
    const all = await layouts().catch(() => []), now = a.slides[here()]?.layoutPartPath, l = all.find((q) => q.path === now), next = l?.type === 'title' ? all.find((q) => q.type === 'obj') || l : l; // 제목 슬라이드 다음은 제목과 내용
    menu([[() => newSlide(next?.path ?? null), `지금과 같은 배치로${next && next !== l ? ` (${esc(next.name)})` : ''}`, '', 'newdoc'], null, ...all.map((q) => [() => newSlide(q.path), `${q.path === now ? '✓' : ''}${esc(q.name)}`])], x, y, owner);
  }

  // ---- 도구 모음과 메뉴 ----
  const wrap = (items) => items.map((i) => i && [typeof i[0] === 'function' ? () => later(i[0]) : i[0], ...i.slice(1, 5), i[5] && wrap(i[5])]), menu = (items, x, y, owner) => openMenu(wrap(items), x, y, { back: focus, owner }), under = (el, items) => { const r = el.getBoundingClientRect(); menu(items, r.left, r.bottom + 4, el); };
  const orders = () => [[() => shapeOps('order', { to: 'front' }), '맨 앞으로'], [() => shapeOps('order', { to: 'forward' }), '앞으로 한 단계'], [() => shapeOps('order', { to: 'backward' }), '뒤로 한 단계'], [() => shapeOps('order', { to: 'back' }), '맨 뒤로']];
  const cells = () => { const c = cellNow(); return c ? [[() => tableOp('addRow', c.r, true), '위에 줄 넣기', '', 'rowabove'], [() => tableOp('addRow', c.r), '아래에 줄 넣기', '', 'rowbelow'], [() => tableOp('addColumn', c.c, true), '왼쪽에 칸 넣기', '', 'colleft'], [() => tableOp('addColumn', c.c), '오른쪽에 칸 넣기', '', 'colright'], null, [() => tableOp('deleteRow', c.r), '이 줄 지우기', '', 'rowdel'], [() => tableOp('deleteColumn', c.c), '이 칸 지우기', '', 'coldel']] : []; };
  const colorOf = (s, k) => { const c = s?.[k]; return /^#[0-9a-f]{6}$/i.test(c || '') ? c : '#000000'; };
  async function remove() { const ids = shapesNow().map((s) => s.id); if (ids.length && await act((e) => e.do(sel.i, ids.map((shape) => ['removeShape', { slide: e.slideId(sel.i), shape }])))) { choose(sel.i); focus(); } }
  async function step(name) { const was = sel?.text ? words(box()) : ''; const i = await act((e) => e[name]().then((n) => (n == null ? 'none' : n))); if (i === 'none') { status(name === 'undo' ? '되돌릴 내용이 없습니다' : '다시 실행할 내용이 없습니다'); return; } if (typeof i !== 'number') return; pen = null; const keep = sel?.i === i ? sel : null; if (keep) { keep.ids = keep.ids.filter((id) => a.slides[i]?.shapes.some((s) => s.id === id)); await a.list(i).catch(() => {}); if (keep.text) { const b = box(); if (b) { const now = words(b); let q = 0; while (q < was.length && q < now.length && was.at(-1 - q) === now.at(-1 - q)) q++; const n = was === now ? Math.min(keep.text.b, endOf(b)) : now.length - q; keep.text = { ...keep.text, a: n, b: n }; } else keep.text = null; } } else sel = null; if (viewer.current !== i) viewer.goTo(i, false); draw(); }
  const does = {
    undo: () => step('undo'), redo: () => step('redo'), bold: () => flip('bold'), italic: () => flip('italic'), underline: () => flip('underline'), l: () => align('l'), ctr: () => align('ctr'), r: () => align('r'), just: () => align('just'), bullet: () => mark('bullet'), number: () => mark('number'), out: () => level(-1), in: () => level(1),
    ink: (b) => openColorPop(b, { value: colorOf(sel?.text && box() ? lookAt(box(), sel.text.b) : null, 'color'), onPick: (color) => later(() => look({ color })), onClose: focus }),
    add: (b) => { const r = b.getBoundingClientRect(); slideMenu(r.left, r.bottom + 4, b); }, dup: () => slideOp((id, i) => [['copySlide', { slide: id, at: i + 1 }]], (i) => i + 1), drop: () => (a.pageCount() > 1 ? slideOp((id) => [['deleteSlide', { slide: id }]], (i) => i) : notify('마지막 슬라이드는 지울 수 없습니다.')), up: () => moveSlide(here(), here() - 1), down: () => moveSlide(here(), here() + 1),
    text: addText, shape: (b) => under(b, [...SHAPES.map(([g, n]) => [() => addShape(g, n), n]), null, [() => addShape('line'), '선'], [() => addShape('arrow'), '화살표 선']]), picture: () => pick.click(),
    fill: (b) => openColorPop(b, { value: colorOf(shapesNow()[0], 'resolvedFillColor'), none: '채우기 없음', onPick: (color) => { later(() => shapeOps('fill', { color })); focus(); }, onClose: focus }),
    line: (b) => under(b, [[() => openColorPop(b, { value: colorOf(shapesNow()[0], 'resolvedOutlineColor'), onPick: (color) => { later(() => shapeOps('stroke', { stroke: { color, ...(shapesNow()[0]?.outline?.width ? {} : { widthPt: 1 }) } })); focus(); }, onClose: focus }), '선 색'], null, ...LINES.map((n) => [() => shapeOps('stroke', { stroke: { widthPt: n, ...(shapesNow()[0]?.outline ? {} : { color: '#000000' }) } }), `${Math.abs((shapesNow()[0]?.outline?.width || 0) / 12700 - n) < 0.05 ? '✓' : ''}${n}pt`])]),
    gap: gaps, stand: (b) => under(b, standing()), grid, memo,
    swap, order: (b) => under(b, orders()), table: (b) => under(b, cells()), remove,
  };
  panel.addEventListener('mousedown', (e) => { if (!e.target.closest('select')) e.preventDefault(); }); // 글쇠는 슬라이드에 남긴다
  panel.addEventListener('click', (e) => { const b = e.target.closest('[data-s]'); if (b && a && !b.disabled) later(() => does[b.dataset.s](b)); });
  panel.addEventListener('change', (e) => { const p = e.target.dataset.p; const v = e.target.value; if (p === 'font') later(() => look({ fontFamily: v })); else if (p === 'size') later(() => look({ fontSizePt: Number(v) })); });
  pages.addEventListener('contextmenu', (e) => {
    const page = on(e); if (!page) return; e.preventDefault(); const i = Number(page.dataset.index), l = a.seen(i); if (!l) return; const hit = pickAt(slideAt(i), l, ...spot(e, page), near());
    if (hit && !(sel?.i === i && sel.ids.includes(hit.shape.id))) choose(i, [hit.shape.id], hit.text ? { story: hit.box.p.storyId, a: placeAt(hit.box, ...spot(e, page)), b: placeAt(hit.box, ...spot(e, page)) } : null); else if (!hit) choose(i);
    const clip = [[() => copy(true), '오려 두기', key('Ctrl+X'), 'cut', !sel?.text && !sel?.ids.length], [() => copy(), '복사하기', key('Ctrl+C'), 'copy', !sel?.text && !sel?.ids.length], [pasteNow, '붙이기', key('Ctrl+V'), 'paste']];
    menu(hit ? [...clip, null, ...(cellNow() ? [...cells(), null] : []), ...(hit.box && !sel.text ? [[() => enter(hit.shape), '글 고치기', '', 'textedit']] : []), [null, '순서', '', 'overlap', false, orders()], [remove, isTable(hit.shape) ? '표 지우기' : '지우기', sel.text ? '' : 'Delete', 'del']] : [clip[2], null, [addText, '글상자 넣기', '', 'textbox'], [() => pick.click(), '그림 넣기', '', 'picture'], [memo, '발표자 메모', '', 'memo'], null, [() => slideMenu(e.clientX, e.clientY), '새 슬라이드', '', 'newdoc'], [does.dup, '슬라이드 복제', '', 'pagecopy'], [does.drop, '슬라이드 지우기', '', 'pagedel', a.pageCount() < 2]], e.clientX, e.clientY);
  });

  // ---- 복사와 붙이기(글, 그림) ----
  const picked = () => { const b = box(); return b ? words(b).slice(Math.min(sel.text.a, sel.text.b), Math.max(sel.text.a, sel.text.b)) : ''; };
  /** 고른 도형을 떠 둔다 → 클립보드에 둘 글(도형 속의 글). 클립보드의 글이 그대로면 붙일 때 도형으로 붙인다 */
  async function takeShapes(cut) {
    const now = shapesNow(), i = sel.i, clip = await act((e) => e.take(i, now)); if (!clip || clip === true) { if (clip === true) notify('표, 차트, 묶음은 복사할 수 없습니다.'); return null; }
    clip.text = now.flatMap((s) => (s.textStories || []).flatMap((t) => t.paragraphs.map((p) => p.runs.map((r) => r.text).join('')))).join('\n').trim() || now.map((s) => s.name).join('\n') || '도형'; kept = clip; if (cut) await remove(); return clip.text;
  }
  async function putShapes() { const i = here(), same = kept.from === a && kept.slide === ed.slideId(i), n = (kept.times = same ? (kept.times || 0) + 1 : 0), ids = await act((e) => e.put(i, kept, n * 190500)); if (ids && ids !== true) { choose(i, ids); focus(); } }
  async function copy(cut = false) { const t = sel?.text ? picked() : sel?.ids.length ? await takeShapes(cut) : ''; if (!t) return; await navigator.clipboard.writeText(t); if (cut && sel?.text) await put(''); }
  async function pasteNow() { try { const t = await navigator.clipboard.readText(); if (t) await paste(t); } catch { notify(`${key('Ctrl+V')}로 붙이십시오.`); } }
  async function paste(text) { text = text.replace(/\r\n?/g, '\n').replace(/\n$/, ''); if (!sel?.text) { if (kept && text === kept.text.replace(/\r\n?/g, '\n')) { await putShapes(); return; } if (sel?.ids.length === 1 && boxesOf(shapesNow()[0]).length && !isTable(shapesNow()[0])) enter(shapesNow()[0]); else { await addText(); if (!sel?.text) return; } } await put(text); }
  for (const n of ['copy', 'cut']) ta.addEventListener(n, (e) => { if (sel?.ids.length && !sel.text) { e.preventDefault(); later(() => copy(n === 'cut')); return; } const t = sel?.text && picked(); if (!t) return; e.preventDefault(); e.clipboardData.setData('text/plain', t); if (n === 'cut') later(() => put('')); });
  ta.addEventListener('paste', (e) => { e.preventDefault(); const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith('image/')), t = e.clipboardData?.getData('text/plain'); if (t) later(() => paste(t)); else if (f) later(() => addPicture(f)); else notify('글이나 그림만 붙일 수 있습니다.'); });

  // ---- 글쇠 ----
  ta.addEventListener('keydown', (e) => {
    if (!a || e.isComposing || e.key === 'Process') return; const ctrl = e.ctrlKey || e.metaKey, code = /^Key([A-Z])$/.exec(e.code || '')?.[1]?.toLowerCase(), eat = () => { e.preventDefault(); e.stopPropagation(); };
    if (ctrl && !e.altKey) {
      const f = { z: e.shiftKey ? does.redo : does.undo, y: does.redo, b: does.bold, i: does.italic, u: does.underline, h: swap, l: does.l, e: does.ctr, r: does.r, j: does.just, a: all }[code]; if (f) { eat(); later(f); return; }
      if (code && 'cxv'.includes(code)) { e.stopPropagation(); return; }
    }
    if (!sel) return;
    if (sel.text) {
      if (!box()) return;
      if (/^(Arrow|Home$|End$)/.test(e.key) && !e.altKey) { eat(); const ask = [e.key, e.shiftKey]; later(() => { const c = box(), s = sel?.text; if (!c || !s) return; const [name, far] = ask, n = !far && s.a !== s.b && /^Arrow(Left|Right)$/.test(name) ? { at: name === 'ArrowLeft' ? Math.min(s.a, s.b) : Math.max(s.a, s.b), want: null } : stepText(c, s.b, name, { word: ctrl, want: s.want, text: words(c) }); Object.assign(s, { b: n.at, want: n.want }, far ? {} : { a: n.at }); if (!penHere()) pen = null; draw(); }); return; }
      if ((e.key === 'Backspace' || e.key === 'Delete') && !(ta.value && !ctrl && e.key === 'Backspace')) { eat(); const d = e.key === 'Delete' ? 'ArrowRight' : 'ArrowLeft'; later(async () => { const c = box(), s = sel?.text; if (!c || !s) return; if (d === 'ArrowLeft' && s.a === s.b && (!s.b || words(c)[s.b - 1] === '\n') && (await listsNow())[0]?.bullet) { await act((x) => x.list(sel.i, paras(), BULLETS.none)); return; } // 문단 맨 앞에서 지우면 글머리표부터
        const n = s.a === s.b ? stepText(c, s.b, d, { word: ctrl, text: words(c) }).at : s.a; if (n !== s.b) await put('', Math.min(n, s.b), Math.max(n, s.b)); }); return; }
      if (e.key === 'Enter') { eat(); const line = e.shiftKey ? '\u000b' : '\n'; later(() => put(line)); return; }
      if (e.key === 'Tab') { eat(); const d = e.shiftKey ? -1 : 1; later(() => (cellNow() ? nextCell(d) : tab(d))); return; }
      if (e.key === 'Escape') { eat(); later(() => choose(sel.i, sel.ids)); return; }
      if (e.key.length === 1 && !ctrl && !e.altKey) { e.stopPropagation(); if (ta.value.length > 80 && e.key === ' ') { run = null; ta.value = ''; } }
      return;
    }
    if (sel.ids.length) {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (d && !e.altKey) { eat(); const k = ctrl ? 1 : 5, join = e.repeat; later(() => act((x) => x.do(sel.i, shapesNow().map((s) => { const f = frameOf(s); return ['rect', { slide: x.slideId(sel.i), shape: s.id, rect: rectOf({ ...f, x: f.x + d[0] * k, y: f.y + d[1] * k }) }]; }), { join }))); return; }
      if (e.key === 'Delete' || e.key === 'Backspace') { eat(); later(remove); return; }
      if ((e.key === 'Enter' || e.key === 'F2') && sel.ids.length === 1) { eat(); enter(shapesNow()[0], true); return; }
      if (e.key === 'Escape') { eat(); choose(sel.i); return; }
    }
    if (e.key === 'Tab') { const all2 = slide().shapes; if (all2.length) { eat(); const k = all2.findIndex((s) => s.id === sel.ids[0]); choose(sel.i, [all2[(k + (e.shiftKey ? -1 : 1) + all2.length + (k < 0 && e.shiftKey ? 1 : 0)) % all2.length].id]); } return; }
    if (['PageDown', 'PageUp', 'ArrowDown', 'ArrowUp'].includes(e.key)) { eat(); viewer.goTo(viewer.current + (/Down/.test(e.key) ? 1 : -1)); }
  });
  function all() { if (sel?.text) { const b = box(); if (b) { sel.text.a = 0; sel.text.b = endOf(b); draw(); } } else { const i = here(); choose(i, a.slides[i].shapes.map((s) => s.id)); } }

  return {
    /** 파워포인트 문서가 앞에 오면 고치기를 붙이고, 다른 문서면 뗀다 */
    attach(next) {
      if (a && a !== next) { a.afterPaint = a.typing = a.flush = null; run = null; ta.value = ''; } if (a !== next) { sel = pen = drag = ghost = accent = null; pages.querySelectorAll('.osl').forEach((x) => x.remove()); } a = next; ta.hidden = !a; if (!a) { ed = null; return; }
      a.typing = () => waits > 0; a.flush = async () => { run = null; ta.value = ''; await turn; }; a.editing = true; ed = a.editor ||= new DeckEditor(a); ed.onChange = (c) => { if (c.order) sel = null; h.onChange(a, c); }; ed.onBad = notify; a.afterPaint = (i, el) => { if (el.parentElement === pages) { paint(el); if (sel?.i === i) tools(); } }; draw();
    },
    undo: () => later(() => step('undo')), redo: () => later(() => step('redo')), tools, move: (from, to) => later(() => moveSlide(from, to)), get on() { return !!a; },
    /** 쪽 목록의 오른쪽 단추 메뉴 */
    thumbMenu(i, x, y) { sel = null; viewer.goTo(i, false); draw(); menu([[() => slideMenu(x, y), '새 슬라이드', '', 'newdoc'], [does.dup, '복제', '', 'pagecopy'], null, [does.up, '앞으로 옮기기', '', 'prev', i === 0], [does.down, '뒤로 옮기기', '', 'next', i >= a.pageCount() - 1], null, [does.drop, '지우기', '', 'pagedel', a.pageCount() < 2]], x, y); },
    get state() { return { sel, pen, run, waits }; }, ta, // 시험용
  };
}
