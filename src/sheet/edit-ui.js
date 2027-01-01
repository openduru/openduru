// 엑셀 고치기의 화면: 칸에 치기(한글 입력기 포함), 값 줄, 도구 줄, 붙여넣기, 채우기, 줄·칸·시트 메뉴.
// 보고 고르는 일은 view.js가 하고, 파일을 바꾸는 일은 editor.js가 한다.
import { either } from '../i18n/index.js';
import './edit.css';
import { keyText as key } from '../ui/key-text.js';
import { icon } from '../ui/icons.js';
import { openMenu } from '../ui/menu.js';
import { openColorPop } from '../ui/color-pop.js';
import { askChoice } from '../convert/convert-panel.js';
import { dialog, esc } from '../ui/dialog.js';
import { MOST, ODD } from './editor.js';
import { choices, gaps, grown, visible } from './filter.js';
import { cellName, colName } from './model.js';
import { fontOf } from './paint.js';
import { pasteArea, pasteCells, series, splitCells, wantsRef } from './typed.js';

const SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48, 72], FONTS = ['맑은 고딕', '함초롬돋움', '함초롬바탕', '굴림', '돋움', '바탕', '나눔고딕', 'Arial', 'Calibri', 'Times New Roman'];
const FORMS = [['automatic', '일반'], ['#,##0', '1,234'], ['#,##0.00', '1,234.00'], ['"₩"#,##0', '₩1,234'], ['0%', '12%'], ['0.0%', '12.3%'], ['yyyy-mm-dd', '2026-03-05'], ['yyyy"년" m"월" d"일"', '2026년 3월 5일'], ['h:mm', '13:30'], ['plainText', '글자 그대로']];
const EDGES = [['all', '모든 테두리'], ['outer', '바깥쪽 테두리'], null, ['top', '위쪽'], ['bottom', '아래쪽'], ['left', '왼쪽'], ['right', '오른쪽'], null, ['none', '테두리 없음']];

export function toolsHtml() {
  const b = (a, i, name, k = '') => `<button type="button" data-e="${a}" title="${name}${k ? ` (${key(k)})` : ''}" aria-label="${name}">${icon(i, 18)}</button>`, sep = '<i></i>';
  return `<div class="osh-tools" role="toolbar" aria-label="엑셀 고치기" hidden>${b('undo', 'undo', '되돌리기', 'Ctrl+Z')}${b('redo', 'redo', '다시 하기', 'Ctrl+Y')}${sep}
    <select data-s="font" title="글꼴" aria-label="글꼴"></select><select data-s="size" title="글자 크기" aria-label="글자 크기"></select>
    ${b('bold', 'bold', '굵게', 'Ctrl+B')}${b('italic', 'italic', '기울임', 'Ctrl+I')}${b('underline', 'underline', '밑줄', 'Ctrl+U')}${b('ink', 'textcolor', '글자 색')}${b('fill', 'cellfill', '칸 바탕색')}${b('edges', 'cellborder', '테두리')}${sep}
    ${b('left', 'alignleft', '왼쪽 맞춤')}${b('center', 'aligncenter', '가운데 맞춤')}${b('right', 'alignright', '오른쪽 맞춤')}<button type="button" data-e="wrap" title="칸 안에서 줄 바꿈">줄 바꿈</button>${b('merge', 'cellmerge', '칸 합치기·나누기')}${sep}
    <select data-s="form" title="표시 형식" aria-label="표시 형식"><option value="" hidden>표시 형식</option>${FORMS.map(([v, t]) => `<option value="${v.replace(/"/g, '&quot;')}">${t}</option>`).join('')}</select>${sep}
    <button type="button" data-e="lines" aria-haspopup="menu">줄·열</button>${b('sort', 'sort', either('정렬', 'Sort'))}${b('filter', 'filter', '필터', 'Ctrl+Shift+L')}${b('swap', 'replace', '찾아 바꾸기', 'Ctrl+H')}${sep}
    ${b('picture', 'picture', '그림 넣기')}${b('note', 'memo', '메모', 'Shift+F2')}<button type="button" data-e="freeze" aria-haspopup="menu">틀 고정</button></div>`;
}

/** v: 보기 화면이 내주는 것들 { box, roll, main, canvas, book, sheet, p, k, anchor, pick, choose, reveal, soon, info, go, notify, status, step } */
export function setupEdit(v) {
  const { box, roll, notify, status } = v, $ = (s) => box.querySelector(s), tools = $('.osh-tools'), bar = $('.osh-val'), ta = document.createElement('textarea');
  ta.className = 'osh-edit'; ta.setAttribute('aria-label', '칸에 치기'); ta.spellcheck = false; ta.autocapitalize = 'off'; ta.rows = 1; ta.hidden = true; $('.osh-main').append(ta);
  $('[data-s=size]').innerHTML = SIZES.map((n) => `<option>${n}</option>`).join(''); $('[data-s=font]').innerHTML = FONTS.map((n) => `<option>${n}</option>`).join('');
  let now = null; // 치는 중인 칸 { at, r, c, mode: 'type'(화살표가 옮김) | 'edit'(화살표가 글 안에서), from: 처음 글, ref: 식에 넣고 있는 칸 자리 }
  let copied = null, touchy = false, failed = null;
  const ed = () => v.book?.editor || null, at = () => v.book.at, area = () => { const { r1, c1, r2, c2 } = v.pick(); return { r1, c1, r2: Math.min(r2, 1048575), c2: Math.min(c2, 16383) }; };
  const whole = () => { const a = area(), p = v.p; return { rows: a.c1 === 0 && a.c2 >= p.cols.n - 1, cols: a.r1 === 0 && a.r2 >= p.rows.n - 1 }; };
  /** 줄이나 칸을 통째로 골랐으면 시트 끝까지 */
  const spread = () => { const a = area(), w = whole(); return { ...a, r2: w.cols ? 1048575 : a.r2, c2: w.rows ? 16383 : a.c2 }; };

  // ---- 엔진에 시키기 ----
  async function act(f, { busy = false } = {}) {
    const e = ed(); if (!e) { v.book?.whyNot && notify(v.book.whyNot); return null; }
    const slow = busy || !e.awake, late = slow ? setTimeout(() => v.busy(true, e.awake ? '고치는 중' : '고칠 준비를 하는 중'), 250) : 0;
    try { return await f(e) ?? true; } catch (x) { failed = x.code; console.warn('엑셀 고치기', x); notify(x.message); return null; } finally { clearTimeout(late); if (slow) v.busy(false); v.info(); v.soon(); }
  }
  /** 필터로 걸러져 안 보이는 줄은 고치지 않는다 */
  const seen = (a) => { const all = visible(v.sheet(), a); if (!all.length) notify('고른 곳이 모두 필터에 걸러져 있습니다.'); return all; };
  const blocked = (a, rows = 1) => { if (rows === 1 || !gaps(v.sheet(), a).length) return false; notify('필터에 걸러진 줄이 있는 곳에는 여러 줄을 붙이거나 채울 수 없습니다. 필터의 조건을 지운 뒤 하십시오.'); return true; };
  const style = (patch) => { const all = seen(spread()); return all.length ? act((e) => e.style(at(), all, patch)) : null; };
  const ops = (list, more) => act((e) => e.ops(at(), list, more), { busy: true });
  async function step(name) {
    if (now) return; const r = await act((e) => e[name](), { busy: true }); if (!r || r === true) { if (r === true) status(name === 'undo' ? '되돌릴 내용이 없습니다' : '다시 실행할 내용이 없습니다'); return; }
    if (r.at !== at() && v.book.list.some((s) => s.at === r.at)) await v.go(r.at);
    const here = r.cells?.filter((c) => c[0] === at()); if (here?.length) { const a = here.reduce((m, [, y, x]) => [Math.min(m[0], y), Math.min(m[1], x)], [1e9, 1e9]); if (here.length < 5000) v.reveal(...a); }
  }

  // ---- 칸에 치기 ----
  /** 글쇠를 받을 자리에 초점을 둔다. 한글 입력기가 첫 글자부터 여기서 짜이게 늘 이 칸이 받는다(손가락으로 쓸 때는 자판이 튀어나오지 않게 시트가 받는다) */
  function focus() { if (!ed() || touchy) roll.focus({ preventScroll: true }); else { ta.hidden = false; rest(); ta.focus({ preventScroll: true }); } }
  function rest() { ta.value = ''; ta.classList.remove('on'); ta.style.cssText = ''; const [x, y] = v.p?.v ? v.p.toScreen(v.anchor()[1], v.anchor()[0]) : [0, 0]; ta.style.left = `${Math.max(0, x)}px`; ta.style.top = `${Math.max(0, y)}px`; }
  function shape() { // 치는 글이 칸보다 길면 오른쪽과 아래로 자란다
    if (!now) return; const { r, c } = now, s = v.sheet(), p = v.p, k = v.k(), m = s.merge(r, c), [x, y] = p.toScreen(c, r), w = (p.cols.at[(m?.[3] ?? c) + 1] - p.cols.at[c]) * k, h = (p.rows.at[(m?.[2] ?? r) + 1] - p.rows.at[r]) * k, l = s.look(r, c, s.cell(r, c)), max = roll.clientWidth - x - 4;
    ta.style.cssText = `left:${x}px;top:${y}px;font:${fontOf(l, k)};width:${w + 1}px;height:${h + 1}px;text-align:${ta.value.startsWith('=') ? 'left' : l.h || 'left'}`; ta.style.setProperty('--cell-ink', l.ink || '#000'); ta.style.setProperty('--cell-fill', l.fill || '#fff');
    if (l.wrap || ta.value.includes('\n')) ta.style.whiteSpace = 'pre-wrap'; else if (ta.scrollWidth > ta.clientWidth) ta.style.width = `${Math.min(max, ta.scrollWidth + 12)}px`;
    if (ta.scrollHeight > ta.clientHeight) ta.style.height = `${Math.min(roll.clientHeight - y - 4, ta.scrollHeight + 2)}px`;
  }
  /** 칸을 고치기 시작한다. text가 있으면 그 글로 갈아 치운다 */
  async function start(mode, text = null, field = ta) {
    if (now) return; if (!ed()) { if (v.book?.whyNot) status(v.book.whyNot); return; }
    const [r, c] = v.anchor(), cell = v.sheet().cell(r, c), known = !cell ? '' : cell.f ? `=${cell.f.replace(/^=/, '')}` : cell.kind === 'n' ? (cell.g ? String(cell.v) : null) : cell.t;
    const job = now = { at: at(), r, c, mode, from: known }; v.reveal(r, c); ta.hidden = false; ta.classList.add('on');
    if (text == null) { ta.value = bar.value = known ?? cell.t; } else if (field === ta) bar.value = ta.value; shape(); if (field === ta && document.activeElement !== ta) ta.focus({ preventScroll: true });
    if (text == null) field.setSelectionRange(field.value.length, field.value.length);
    ed().warm().catch(() => {}); // 엔진은 처음 칠 때 띄운다
    if (text == null && cell && (known == null || cell.f)) { const seen = ta.value; try { const got = await ed().input(job.at, r, c); if (now === job && ta.value === seen) { job.from = got; ta.value = bar.value = got; field.setSelectionRange(got.length, got.length); shape(); } else if (now === job) job.from = got; } catch (e) { console.warn('칸 내용', e); } }
  }
  function cancel() { if (!now) return; now = null; focus(); v.info(); v.soon(); }
  /** 친 것을 넣는다. move: 넣은 뒤 옮길 방향, all: 고른 칸 모두에 */
  function commit(move = null, all = false) { if (!now) return putting || Promise.resolve(true); const job = putting = put(move, all); job.finally(() => { if (putting === job) putting = null; }); return job; }
  let putting = null; // 넣는 중인 일. 저장과 닫기는 이것이 끝난 뒤에 고쳤는지 본다
  async function put(move, all) {
    const job = now, text = ta.value; now = null; ta.classList.remove('on');
    if (move) v.step(...move); focus(); v.info(); v.soon();
    if (!all && text === (job.from ?? '')) return true;
    let cells = [[job.r, job.c, text]]; if (all) { const { r1, c1, r2, c2 } = area(); cells = []; for (const p of visible(v.sheet(), { r1, c1, r2, c2 })) for (let r = p.r1; r <= p.r2 && cells.length <= MOST; r++) for (let c = c1; c <= c2; c++) cells.push([r, c, text]); if (cells.length > MOST) { notify('한 번에 5만 칸까지 할 수 있습니다.'); return false; } }
    const ok = await act((e) => e.type(job.at, cells)); if (ok == null && failed === 'crash' && v.book?.at === job.at && !now) { v.choose(job.r, job.c); start('edit', text); ta.value = bar.value = text; shape(); } // 엔진이 멈춰 못 넣었으면 친 글을 돌려준다
    return ok != null;
  }
  ta.addEventListener('input', () => { if (!now) start('type', ta.value); else { bar.value = ta.value; now.ref = null; } shape(); });
  ta.addEventListener('compositionstart', () => { if (!now) start('type', ''); });
  bar.addEventListener('focus', () => { if (!now && ed()) start('edit', null, bar); });
  bar.addEventListener('input', () => { if (!now) return; ta.value = bar.value; now.ref = null; shape(); });
  for (const f of [ta, bar]) f.addEventListener('blur', (e) => { if (now && ![ta, bar].includes(e.relatedTarget) && document.hasFocus()) setTimeout(() => { if (now && ![ta, bar].includes(document.activeElement)) commit(); }); });
  /** 치는 중의 글쇠. 다루었으면 true */
  function typing(e) {
    const f = e.target === bar ? bar : ta, ctrl = e.ctrlKey || e.metaKey; if (e.isComposing || e.key === 'Process') return true;
    if (e.key === 'Escape') cancel();
    else if (e.key === 'Enter' && e.altKey) { f.setRangeText('\n', f.selectionStart, f.selectionEnd, 'end'); (f === ta ? bar : ta).value = f.value; now.mode = 'edit'; shape(); } else if (e.key === 'Enter') commit(ctrl ? null : [e.shiftKey ? -1 : 1, 0], ctrl); else if (e.key === 'Tab') commit([0, e.shiftKey ? -1 : 1]); else if (e.key === 'F2') now.mode = now.mode === 'edit' ? 'type' : 'edit';
    else if (e.key.startsWith('Arrow') && !ctrl && !e.altKey && now.mode === 'type' && f === ta) {
      const way = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key]; if (now.ref || wantsRef(ta.value, ta.selectionStart)) { const [r, c] = now.ref?.cell || [now.r, now.c]; point(Math.max(0, r + way[0]), Math.max(0, c + way[1])); } else commit(way);
    } else { if (ctrl && e.key.toLowerCase() === 's') commit(); else if (!(ctrl && ['b', 'i', 'u'].includes(e.key.toLowerCase()))) e.stopPropagation(); return true; } // 나머지는 글 칸이 스스로 한다. 저장(Ctrl+S)은 넣은 뒤 앱이 받는다
    e.preventDefault(); e.stopPropagation(); return true;
  }
  /** 식을 치는 중에 시트의 칸을 누르면 그 이름을 넣는다 */
  function point(r, c, far = null) {
    const name = far && (far[0] !== r || far[1] !== c) ? `${cellName(Math.min(r, far[0]), Math.min(c, far[1]))}:${cellName(Math.max(r, far[0]), Math.max(c, far[1]))}` : cellName(r, c), from = now.ref?.from ?? ta.selectionStart, to = now.ref ? from + now.ref.len : ta.selectionEnd;
    ta.setRangeText(name, from, to, 'end'); bar.value = ta.value; now.ref = { from, len: name.length, cell: [r, c] }; now.show = { r1: Math.min(r, far?.[0] ?? r), c1: Math.min(c, far?.[1] ?? c), r2: Math.max(r, far?.[0] ?? r), c2: Math.max(c, far?.[1] ?? c) }; shape(); v.soon();
  }

  // ---- 붙여넣기 ----
  const same = (a, b) => a.replace(/\r\n?/g, '\n').replace(/\n$/, '') === b.replace(/\r\n?/g, '\n').replace(/\n$/, '');
  function took(text, cut = false) { copied = ed() ? { book: v.book, at: at(), ...area(), text, cut } : null; if (copied) { const s = v.sheet(); copied.r2 = Math.min(copied.r2, Math.max(s.lastRow, copied.r1)); copied.c2 = Math.min(copied.c2, Math.max(s.lastCol, copied.c1)); } }
  async function paste(text, what = 'all') {
    const { r1, c1 } = area(), all = whole(), src = copied?.book === v.book && v.book.sheets.get(copied.at), mine = src && same(copied.text, text) && same(src.text(copied, src.painter?.hidden), text) ? copied : null; // 복사한 뒤 그 칸을 고쳤으면 복사한 글 그대로 붙인다
    if (mine) {
      const h = mine.r2 - mine.r1 + 1, w = mine.c2 - mine.c1 + 1, put = mine.cut ? { r2: r1 + h - 1, c2: c1 + w - 1 } : pasteArea(area(), h, w, all, v.sheet()), to = [at(), r1, c1, put.r2, put.c2], from = [mine.at, mine.r1, mine.c1, mine.r2, mine.c2], into = { r1, c1, r2: put.r2, c2: put.c2 }; if (blocked(into, mine.cut ? 0 : h) || (mine.cut && gaps(src, mine).length && (notify('필터에 걸러진 줄이 섞인 곳은 오려 붙일 수 없습니다.'), true)) || (!mine.cut && gaps(src, mine).length && (await pasteText(), true))) return;
      if (await act((e) => (mine.cut && mine.at === at() ? e.move(from, r1, c1) : e.copy(from, to, { what, cut: mine.cut, skip: gaps(v.sheet(), into) })), { busy: true })) { if (mine.cut) copied = null; v.choose(to[3], to[4], [r1, c1]); if (put.cut) upTo(put, all); }
      return;
    }
    await pasteText();
    async function pasteText() {
      const rows = splitCells(text), put = pasteArea(area(), 1, 1, all, v.sheet()), cells = pasteCells(rows, { r1, c1, r2: put.r2, c2: put.c2 }, MOST); if (!cells) { notify('한 번에 5만 칸까지 붙일 수 있습니다.'); return; }
      const one = rows.length === 1 && rows[0].length === 1; // 값 하나는 고른 곳 모두에
      if (!one && blocked({ r1, c1, r2: r1 + rows.length - 1, c2: c1 }, rows.length)) return; const gone = one ? gaps(v.sheet(), { r1, c1, r2: put.r2, c2: put.c2 }) : [], left = gone.length ? cells.filter(([r]) => !gone.some(([a, n]) => r >= a && r < a + n)) : cells;
      if (await act((e) => e.type(at(), left), { busy: true })) { if (one) v.choose(put.r2, put.c2, [r1, c1]); else v.choose(r1 + Math.max(rows.length, 1) - 1, c1 + Math.max(...rows.map((r) => r.length)) - 1, [r1, c1]); if (one && put.cut) upTo(put, all); }
    }
  }
  /** 줄이나 열을 통째로 골라 붙였을 때: 어디까지 붙였는지 알린다 */
  function upTo({ r2, c2 }, w) { notify(`글이 있는 ${w.cols ? `${r2 + 1}행` : ''}${w.cols && w.rows ? ', ' : ''}${w.rows ? `${colName(c2)}열` : ''}까지 붙였습니다.`); }
  ta.addEventListener('paste', (e) => { if (now) return; const text = e.clipboardData?.getData('text/plain'), shot = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith('image/')); e.preventDefault(); if (text) paste(text); else if (shot) addPicture(shot); else notify('글, 표, 그림만 붙일 수 있습니다.'); });
  async function pasteNow(what) { try { await paste(await navigator.clipboard.readText(), what); } catch { notify(`${key('Ctrl+V')}로 붙이십시오.`); } }
  function clear(what = 'text') {
    if (what === 'look') return style({ clear: ['bold', 'italic', 'underline', 'strikethrough', 'textColor', 'fillColor', 'borders', 'horizontalAlignment', 'textWrapping'] });
    const gone = gaps(v.sheet(), area()), cells = v.sheet().used(area()).filter(([r]) => !gone.some(([a, n]) => r >= a && r < a + n)).map(([r, c]) => [r, c, '']);
    return cells.length ? act((e) => e.type(at(), cells), { busy: true }) : null;
  }
  /** 고른 곳의 첫 줄(칸)을 끝까지, 또는 채우기 손잡이로 끈 데까지. 수가 같은 간격으로 두 개 이상이면 이어 간다 */
  function fill(from, to) {
    const s = v.sheet(), put = [], down = to.r2 > from.r2, n = down ? to.r2 - from.r1 + 1 : to.c2 - from.c1 + 1, len = down ? from.r2 - from.r1 + 1 : from.c2 - from.c1 + 1;
    for (let i = down ? from.c1 : from.r1; i <= (down ? from.c2 : from.r2); i++) { const cells = Array.from({ length: len }, (_, j) => (down ? s.cell(from.r1 + j, i) : s.cell(i, from.c1 + j))), got = cells.every((x) => x?.kind === 'n' && !x.f) && series(cells.map((x) => x.v), n); if (got) got.slice(len).forEach((x, j) => put.push(down ? [from.r1 + len + j, i, x] : [i, from.c1 + len + j, x])); }
    if (blocked(to, down ? len : 1)) return Promise.resolve();
    return act((e) => e.copy([at(), from.r1, from.c1, from.r2, from.c2], [at(), to.r1, to.c1, to.r2, to.c2], { put, skip: gaps(s, to) }), { busy: true }).then((ok) => { if (ok) v.choose(to.r2, to.c2, [to.r1, to.c1]); });
  }

  // ---- 도구 줄과 메뉴 ----
  const look = () => { const [r, c] = v.anchor(), s = v.sheet(); return s.look(r, c, s.cell(r, c)); }, sheetAt = () => at(), rg = (a = area()) => ({ r1: a.r1, c1: a.c1, r2: a.r2, c2: a.c2 });
  const hereMerged = () => { const a = area(); return v.sheet().merges.filter(([r1, c1, r2, c2]) => r1 <= a.r2 && r2 >= a.r1 && c1 <= a.c2 && c2 >= a.c1); };
  async function merge() {
    const old = hereMerged(), a = area(); if (!old.length && blocked(a, 2)) return; if (old.length) { ops(old.map(([r1, c1, r2, c2]) => ({ type: 'unmergeCells', sheet: at(), range: { r1, c1, r2, c2 } }))); return; }
    if (a.r1 === a.r2 && a.c1 === a.c2) { notify('합칠 칸을 두 개 이상 고르십시오.'); return; }
    const filled = v.sheet().used(a).filter(([r, c]) => r !== a.r1 || c !== a.c1).length; if (filled > MOST) { notify('내용이 있는 칸은 한 번에 5만 칸까지 합칠 수 있습니다.'); return; }
    if (filled && (await askChoice({ title: '칸 합치기', text: `왼쪽 위 칸을 뺀 ${filled}개 칸의 내용이 지워집니다. 합치시겠습니까?`, buttons: [{ a: 'no', label: '취소' }, { a: 'ok', label: '합치기', primary: true }] })) !== 'ok') return;
    const one = [at(), a.r1, a.c1, a.r1, a.c2], rest2 = [at(), a.r1 + 1, a.c1, a.r2, a.c2], wipe = filled ? [...(a.c2 > a.c1 ? [[one[0], a.r1, a.c1 + 1, a.r1, a.c2]] : []), ...(a.r2 > a.r1 ? [rest2] : [])] : [];
    ops([{ type: 'mergeCells', sheet: at(), range: rg(a) }, { type: 'patchRangeStyle', sheet: at(), range: rg(a), patch: { horizontalAlignment: 'center', verticalAlignment: 'middle' } }], { clear: wipe });
  }
  const lines = (what) => {
    const a = area(), rows = a.r2 - a.r1 + 1, cols = a.c2 - a.c1 + 1, s = at(); if (/^(ins|del)/.test(what) && (what.endsWith('Row') ? rows : cols) > 1000 && what.startsWith('ins')) { notify('한 번에 1,000개까지 넣을 수 있습니다.'); return null; }
    if (what === 'delRow' && gaps(v.sheet(), a).length) { const all = seen(a); return all.length ? ops(all.reverse().map((p) => ({ type: 'deleteRows', sheet: s, at: p.r1, count: p.r2 - p.r1 + 1 }))) : null; } // 아래부터 지워야 줄 번호가 밀리지 않는다
    return ops([{ insRow: { type: 'insertRows', sheet: s, at: a.r1, count: rows }, insRowBelow: { type: 'insertRows', sheet: s, at: a.r2 + 1, count: rows }, insCol: { type: 'insertCols', sheet: s, at: a.c1, count: cols }, insColAfter: { type: 'insertCols', sheet: s, at: a.c2 + 1, count: cols }, delRow: { type: 'deleteRows', sheet: s, at: a.r1, count: rows }, delCol: { type: 'deleteCols', sheet: s, at: a.c1, count: cols }, hideRow: { type: 'setRowsVisibility', sheet: s, row: a.r1, count: rows, hidden: true }, showRow: { type: 'setRowsVisibility', sheet: s, row: a.r1, count: rows, hidden: false }, hideCol: { type: 'setColsVisibility', sheet: s, col: a.c1, count: cols, hidden: true }, showCol: { type: 'setColsVisibility', sheet: s, col: a.c1, count: cols, hidden: false } }[what]], what.startsWith('ins') ? { like: { sheet: s, ...({ insRow: a.r1 && { rows: [a.r1 - 1, a.r1, rows] }, insRowBelow: { rows: [a.r2, a.r2 + 1, rows] }, insCol: a.c1 && { cols: [a.c1 - 1, a.c1, cols] }, insColAfter: { cols: [a.c2, a.c2 + 1, cols] } }[what] || {}) } } : {});
  };
  // ---- 정렬 ----
  /** down: 한 열로 바로 정렬, 없으면 기준을 묻는 창 */
  async function sort(down) {
    if (!ed()) return; const pick = area(), col = v.anchor()[1]; if (whole().rows && pick.r2 > pick.r1) { pick.c1 = 0; pick.c2 = v.sheet().lastCol; } const a = await act((e) => e.sortArea(at(), pick), { busy: true }); if (!a || a === true) return;
    if (a.r2 <= a.r1) { notify('정렬할 표 안의 칸을 고르십시오.'); return; } let keys = [{ c: Math.min(a.c2, Math.max(a.c1, col)), down: !!down }];
    if (down == null) { const got = await askSort(a, keys[0].c); if (!got) { focus(); return; } keys = got; }
    if (await act((e) => e.sort(at(), a, keys), { busy: true })) { v.choose(a.r2, a.c2, [a.r1, a.c1]); status(`${cellName(a.r1, a.c1)}:${cellName(a.r2, a.c2)}을 정렬했습니다${a.head ? '(제목 줄은 뺌)' : ''}`); } focus();
  }
  function askSort(a, first) {
    return new Promise((done) => {
      const s = v.sheet(), top = a.r1 - (a.head ? 1 : 0), cols = (head) => Array.from({ length: a.c2 - a.c1 + 1 }, (_, i) => { const c = a.c1 + i, t = head && s.cell(top, c)?.t; return `<option value="${c}">${esc(t ? `${t} (${colName(c)}열)` : `${colName(c)}열`)}</option>`; }).join('');
      const d = dialog(either('정렬', 'Sort'), `<p class="osh-range"></p>${['첫째 기준', '둘째 기준', '셋째 기준'].map((n, i) => `<div class="osh-key"><span>${n}</span><select data-k="${i}" aria-label="${n}"></select><select data-d="${i}" aria-label="${n}의 차례"><option value="">오름차순</option><option value="1">내림차순</option></select></div>`).join('')}
        ${a.fixed ? '' : `<label class="osh-check"><input type="checkbox" class="s-head"${a.head ? ' checked' : ''}> 첫 줄은 제목</label>`}<footer><button data-act="close">취소</button><button class="primary" data-act="go">${either('정렬', 'Sort')}</button></footer>`);
      const show = () => { const head = a.fixed ? a.head : d.$('.s-head').checked; if (!a.fixed) { a.head = head; a.r1 = top + (head ? 1 : 0); } d.$('.osh-range').textContent = `${cellName(a.r1, a.c1)}:${cellName(a.r2, a.c2)}`; d.box.querySelectorAll('[data-k]').forEach((el, i) => { const old = el.value; el.innerHTML = (i ? '<option value="">없음</option>' : '') + cols(head); el.value = old || (i ? '' : String(first)); }); };
      let got = null; show(); d.$('.s-head')?.addEventListener('change', show); d.onclose = () => done(got);
      d.$('[data-act=go]').onclick = () => { if (a.r2 <= a.r1) { notify('정렬할 줄이 두 줄 이상이어야 합니다.'); return; } got = [0, 1, 2].map((i) => ({ c: d.$(`[data-k="${i}"]`).value, down: !!d.$(`[data-d="${i}"]`).value })).filter((k) => k.c !== '').map((k) => ({ ...k, c: Number(k.c) })); d.close(); };
      d.$('[data-k="0"]').focus();
    });
  }
  // ---- 필터 ----
  const filtered = () => !!v.sheet()?.raw.filter;
  async function toggleFilter() { if (!ed()) return; const off = filtered(); if (await act((e) => e.setFilter(at(), off ? null : area()), { busy: true })) status(off ? '필터를 없앴습니다' : '필터를 걸었습니다. 제목 칸의 단추로 고르십시오'); focus(); }
  async function clearFilter() { if (await act((e) => e.filterBy(at(), null), { busy: true })) status('필터의 조건을 모두 지웠습니다'); focus(); }
  /** 한 열에서 남길 값을 고르는 창 */
  async function askFilter(col) {
    if (!ed() || document.querySelector('.odc-backdrop')) return; const f = await act((e) => e.filterOf(at()), { busy: true }); if (!f?.at) return; if (f.odd) { notify(ODD); return; }
    const s = v.sheet(), all = choices(s, grown(s, f.at), f.columns, col), MOST1 = 500; let on = new Set(all.filter((x) => x.on).map((x) => x.key)), list = all, before = null;
    const d = dialog(s.cell(f.at[0], col)?.t || `${colName(col)}열`, `<input type="search" class="f-find" placeholder="값 찾기" aria-label="값 찾기"><label class="osh-check f-all"><input type="checkbox"> <span></span></label><div class="osh-vals" role="group" aria-label="남길 값"></div>
      <footer><button data-act="clear"${f.columns.has(col) ? '' : ' disabled'}>조건 지우기</button><button data-act="close">취소</button><button class="primary" data-act="go">확인</button></footer>`), head = d.$('.f-all input'), go = d.$('[data-act=go]');
    const count = () => { const n = list.filter((x) => on.has(x.key)).length; head.checked = n > 0 && n === list.length; head.indeterminate = n > 0 && n < list.length; go.disabled = !n; };
    const show = () => { d.$('.osh-vals').innerHTML = (list.length ? '' : '<p>없음</p>') + list.slice(0, MOST1).map((x, i) => `<label><input type="checkbox" data-i="${i}"${on.has(x.key) ? ' checked' : ''}><span>${x.key === '' ? '(빈 칸)' : esc(x.t)}</span><small>${x.n.toLocaleString('ko-KR')}</small></label>`).join('') + (list.length > MOST1 ? `<p>나머지 ${(list.length - MOST1).toLocaleString('ko-KR')}개는 찾아서 고르십시오.</p>` : ''); d.$('.f-all span').textContent = before ? '찾은 값 모두' : '모두'; count(); };
    d.$('.osh-vals').addEventListener('change', (e) => { const x = list[e.target.dataset.i]; if (e.target.checked) on.add(x.key); else on.delete(x.key); count(); });
    head.addEventListener('change', () => { for (const x of list) if (head.checked) on.add(x.key); else on.delete(x.key); show(); });
    d.$('.f-find').addEventListener('input', (e) => { const w = e.target.value.trim().toLowerCase(); if (w) { before ||= on; list = all.filter((x) => x.key.includes(w)); on = new Set(list.map((x) => x.key)); } else { on = before || on; before = null; list = all; } show(); }); // 찾으면 찾은 값만 남긴다
    show(); d.onclose = focus; if (!touchy) d.$('.f-find').focus();
    const set = async (cond) => { d.close(); const r = await act((e) => e.filterBy(at(), col, cond), { busy: true }); if (r && r !== true) status(`${r.of.toLocaleString('ko-KR')}줄 중 ${r.shown.toLocaleString('ko-KR')}줄`); focus(); };
    d.$('[data-act=clear]').onclick = () => set(null);
    go.onclick = () => { if (go.disabled) return; const keep = list.filter((x) => on.has(x.key)); set(keep.length === all.length ? null : { values: new Set(keep.map((x) => x.key).filter(Boolean)), days: [], blank: keep.some((x) => x.key === '') }); };
    d.box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('input') && !e.isComposing) { e.preventDefault(); go.click(); } });
  }
  const buttonAt = (e) => { const b = v.canvas.getBoundingClientRect(); return ed() && v.p?.filterAt(e.clientX - b.left, e.clientY - b.top, touchy ? 10 : 0); };
  v.canvas.addEventListener('click', (e) => { const c = buttonAt(e); if (c != null && c !== false) askFilter(c); });
  /** 그릴 필터 단추. 조건이 걸린 열은 파일에서 읽고 나서 다시 그린다 */
  function marks() {
    const s = v.sheet(), f = s?.raw.filter; if (!f || !ed()) return null; if (!s.filter && !s.asked) { s.asked = true; const e = ed(), n = at(); setTimeout(() => e.filterOf(n).then(v.soon, (x) => console.warn('필터', x))); }
    return { at: f, on: new Set(s.filter?.columns.keys()) };
  }
  // ---- 찾아 바꾸기 ----
  function swap() {
    if (!ed() || document.querySelector('.odc-backdrop')) return; const p = area(), many = p.r1 !== p.r2 || p.c1 !== p.c2, all = { r1: 0, c1: 0, r2: 1048575, c2: 16383 };
    const d = dialog('찾아 바꾸기', `<div class="osh-key"><span>찾을 글</span><input type="text" class="w-from" aria-label="찾을 글"></div><div class="osh-key"><span>바꿀 글</span><input type="text" class="w-to" aria-label="바꿀 글"></div>
      <div class="sign-ways"><label><input type="radio" name="w-in" value="all"${many ? '' : ' checked'}> 이 시트</label><label><input type="radio" name="w-in" value="pick"${many ? ' checked' : ' disabled'}> 고른 칸</label></div>
      <label class="osh-check"><input type="checkbox" class="w-whole"> 칸 전체가 같을 때만</label><label class="osh-check"><input type="checkbox" class="w-case"> 대소문자 구분</label>
      <footer><button data-act="close">닫기</button><button class="primary" data-act="go">모두 바꾸기</button></footer>`);
    d.$('.w-from').value = box.querySelector('.osh-find input').value; d.onclose = focus; d.$('.w-from').focus();
    const go = async () => {
      const from = d.$('.w-from').value; if (!from) { d.$('.w-from').focus(); return; }
      const r = await act((e) => e.replace(at(), d.$('[name=w-in]:checked').value === 'pick' ? p : all, from, d.$('.w-to').value, { whole: d.$('.w-whole').checked, exact: d.$('.w-case').checked }), { busy: true }); if (!r) return;
      notify(`${r.done ? `${r.done.toLocaleString('ko-KR')}개 칸을 바꿨습니다.` : '바꿀 칸이 없습니다.'}${r.formulas ? ` 식이 든 칸 ${r.formulas}개는 바꾸지 않았습니다.` : ''}`); if (r.done) d.close();
    };
    d.$('[data-act=go]').onclick = go; d.box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('[type=text]') && !e.isComposing) { e.preventDefault(); go(); } });
  }
  // ---- 틀 고정 ----
  function freeze(rows, cols) {
    const p = v.p, z = v.k(); if (p.rows.at[rows] * z > roll.clientHeight * 0.8 || p.cols.at[cols] * z > roll.clientWidth * 0.8) { notify('고정할 줄과 열이 화면을 거의 다 차지합니다. 더 위나 왼쪽의 칸을 고르십시오.'); return; }
    ops([{ type: 'setFreezePane', sheet: at(), pane: rows || cols ? { rows, cols, top_left: { row: rows, col: cols } } : null }]).then(focus);
  }
  const freezeItems = () => { const [r, c] = v.anchor(), [fr, fc] = v.p.freeze; return [[() => freeze(r, c), `${cellName(r, c)} 칸의 위쪽과 왼쪽 고정`, '', '', !r && !c], [() => freeze(1, 0), '첫 줄 고정'], [() => freeze(0, 1), '첫 열 고정'], null, [() => freeze(0, 0), '고정 풀기', '', '', !fr && !fc]]; };
  // ---- 메모 ----
  const noteNow = () => v.sheet()?.notes.get(v.anchor().join());
  const dropNote = () => { const [r, c] = v.anchor(); act((e) => e.note(at(), r, c, null), { busy: true }).then(focus); };
  function note() {
    if (!ed() || document.querySelector('.odc-backdrop')) return; const [r, c] = v.anchor(), old = noteNow(), d = dialog(`${cellName(r, c)} 메모`, `<textarea class="osh-memo" rows="5" aria-label="메모"></textarea><footer>${old ? '<button data-act="drop">지우기</button>' : ''}<button data-act="close">취소</button><button class="primary" data-act="go">확인</button></footer>`), t = d.$('textarea');
    t.value = old?.text || ''; d.onclose = focus; t.focus(); const put = (x) => { d.close(); act((e) => e.note(at(), r, c, x), { busy: true }).then(focus); };
    d.$('[data-act=go]').onclick = () => { const x = t.value.trimEnd(); if (x === (old?.text || '')) d.close(); else put(x || null); }; if (old) d.$('[data-act=drop]').onclick = () => put(null);
    d.box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); d.$('[data-act=go]').click(); } });
  }
  // ---- 그림 ----
  const file1 = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/bmp,image/webp' }); file1.addEventListener('change', () => { const f = file1.files[0]; file1.value = ''; if (f) addPicture(f); });
  async function addPicture(f) {
    if (!ed()) return; const [r, c] = v.anchor(); let im, bytes, type = f.type;
    try {
      im = await createImageBitmap(f); bytes = new Uint8Array(await f.arrayBuffer()); const max = 4000, big = Math.max(im.width, im.height) > max;
      if (!/^image\/(png|jpeg|gif)$/.test(type) || big) { const n = Math.min(1, max / Math.max(im.width, im.height)), g = document.createElement('canvas'); g.width = Math.round(im.width * n); g.height = Math.round(im.height * n); g.getContext('2d').drawImage(im, 0, 0, g.width, g.height); type = type === 'image/jpeg' ? type : 'image/png'; bytes = new Uint8Array(await (await new Promise((ok) => g.toBlob(ok, type, 0.92))).arrayBuffer()); }
    } catch (e) { console.warn('그림', e); notify('읽을 수 없는 그림입니다. PNG나 JPG로 바꾼 뒤 넣으십시오.'); return; }
    const n = Math.min(1, 640 / im.width, 480 / im.height); if (await act((e) => e.addPicture(at(), { r, c, x: 0, y: 0, w: Math.max(1, im.width * n), h: Math.max(1, im.height * n) }, { bytes, type }), { busy: true }) != null) { const all = shots(); chosen = all.at(-1) || null; v.soon(); }
  }
  /** 고를 수 있는 그림들. 뒤에 그린 것이 위에 있다 */
  const shots = () => (v.sheet()?.raw.draws || []).filter((d) => d.kind === 'image' && d.from), frame = document.createElement('div'); let chosen = null;
  frame.className = 'osh-pic'; frame.hidden = true; frame.innerHTML = ['nw', 'ne', 'sw', 'se'].map((n) => `<i data-c="${n}"></i>`).join(''); $('.osh-main').append(frame);
  const seat = (d) => { const p = v.p, k = v.k(), [x, y] = p.toScreen(d.from[1], d.from[0]), a = p.place(d); return a && [x + (a[0] - p.cols.at[d.from[1]]) * k, y + (a[1] - p.rows.at[d.from[0]]) * k, a[2] * k, a[3] * k]; };
  const shotAt = (x, y) => shots().filter((d) => { const s = seat(d); return s && x >= s[0] && x <= s[0] + s[2] && y >= s[1] && y <= s[1] + s[3]; }).at(-1) || null;
  function outline() { // 고른 그림의 테두리와 손잡이
    if (chosen && !shots().includes(chosen)) chosen = null; const s = chosen && ed() && seat(chosen); frame.hidden = !s; if (!s || dragging) return; const [W, H] = v.p.head; frame.style.cssText = `left:${s[0]}px;top:${s[1]}px;width:${s[2]}px;height:${s[3]}px`; frame.style.clipPath = `inset(${Math.max(-8, H - s[1])}px -8px -8px ${Math.max(-8, W - s[0])}px)`;
  }
  let dragging = null;
  frame.addEventListener('pointerdown', (e) => { if (e.button || !chosen) return; e.preventDefault(); e.stopPropagation(); if (chosen.turn) { notify('돌린 그림은 옮기거나 크기를 바꿀 수 없습니다.'); return; } frame.setPointerCapture(e.pointerId); dragging = { c: e.target.dataset.c || '', x: e.clientX, y: e.clientY, from: seat(chosen), now: null }; });
  frame.addEventListener('pointermove', (e) => {
    if (!dragging) return; const { c, from: [x, y, w, h] } = dragging, dx = e.clientX - dragging.x, dy = e.clientY - dragging.y; if (!dragging.now && Math.hypot(dx, dy) < 3) return; let s;
    if (!c) s = [x + dx, y + dy, w, h]; else { const n = Math.max(12 / Math.min(w, h), Math.abs(dx) / w > Math.abs(dy) / h ? 1 + (c[1] === 'e' ? dx : -dx) / w : 1 + (c[0] === 's' ? dy : -dy) / h); s = [c[1] === 'e' ? x : x + w - w * n, c[0] === 's' ? y : y + h - h * n, w * n, h * n]; }
    const a = v.p.place(chosen), k = v.k(), left = a[0] + (s[0] - x) / k, top = a[1] + (s[1] - y) / k; if (left < 0) { s[0] -= left * k; } if (top < 0) { s[1] -= top * k; }
    dragging.now = s; Object.assign(frame.style, { left: `${s[0]}px`, top: `${s[1]}px`, width: `${s[2]}px`, height: `${s[3]}px`, clipPath: '' }); frame.classList.add('on');
  });
  const release = (e) => {
    const g = dragging; if (!g) return; dragging = null; frame.classList.remove('on'); if (!g.now || e.type === 'pointercancel') { outline(); return; }
    const d = chosen, p = v.p, k = v.k(), a = p.place(d), x = Math.max(0, a[0] + (g.now[0] - g.from[0]) / k), y = Math.max(0, a[1] + (g.now[1] - g.from[1]) / k), c = p.cols.hit(x), r = p.rows.hit(y), i = shots().indexOf(d);
    act((m) => m.setPicture(at(), d, { r, c, x: x - p.cols.at[c], y: y - p.rows.at[r], w: g.now[2] / k, h: g.now[3] / k }), { busy: true }).then(() => { chosen = shots()[i] || null; v.soon(); });
  };
  frame.addEventListener('pointerup', release); frame.addEventListener('pointercancel', release);
  const dropPicture = () => { const d = chosen; chosen = null; act((m) => m.setPicture(at(), d, null), { busy: true }).then(focus); };
  frame.addEventListener('contextmenu', (e) => { e.preventDefault(); menu([[dropPicture, '그림 지우기', 'Delete', 'del']], e.clientX, e.clientY); });
  const lineItems = () => { const a = area(), n = a.r2 - a.r1 + 1, m = a.c2 - a.c1 + 1; return [[() => lines('insRow'), `위에 줄 ${n}개 넣기`, '', 'rowabove'], [() => lines('insRowBelow'), `아래에 줄 ${n}개 넣기`, '', 'rowbelow'], [() => lines('insCol'), `왼쪽에 열 ${m}개 넣기`, '', 'colleft'], [() => lines('insColAfter'), `오른쪽에 열 ${m}개 넣기`, '', 'colright'], null, [() => lines('delRow'), `고른 줄 ${n}개 지우기`, '', 'rowdel'], [() => lines('delCol'), `고른 열 ${m}개 지우기`, '', 'coldel'], null, [() => lines('hideRow'), '고른 줄 숨기기'], [() => lines('showRow'), '숨긴 줄 보이기'], [() => lines('hideCol'), '고른 열 숨기기'], [() => lines('showCol'), '숨긴 열 보이기']]; };
  const menu = (items, x, y, owner) => openMenu(items, x, y, { back: focus, owner }), under = (el, items) => { const r = el.getBoundingClientRect(); menu(items, r.left, r.bottom + 4, el); };
  const does = {
    undo: () => step('undo'), redo: () => step('redo'), bold: () => style({ bold: !look().bold }), italic: () => style({ italic: !look().italic }), underline: () => style({ underline: !look().under }), strike: () => style({ strikethrough: !look().strike }),
    ink: (b) => openColorPop(b, { value: look().ink || '#000000', none: '자동', onPick: (c) => { style(c ? { textColor: c } : { clear: ['textColor'] }); focus(); }, onClose: focus }), fill: (b) => openColorPop(b, { value: look().fill || '#ffffff', none: '색 없음', onPick: (c) => { style(c ? { fillColor: c } : { clear: ['fillColor'] }); focus(); }, onClose: focus }),
    edges: (b) => under(b, EDGES.map((x) => x && [() => style({ border: { preset: x[0], style: 'solid', color: '#000000' } }), x[1]])), left: () => align('left'), center: () => align('center'), right: () => align('right'), wrap: () => style({ textWrapping: look().wrap ? 'overflow' : 'wrap' }), merge, lines: (b) => under(b, lineItems()), swap,
    filter: (b) => { if (!filtered()) { toggleFilter(); return; } const on = v.sheet().filter?.columns.size; under(b, [[clearFilter, '조건 모두 지우기', '', '', !on], [toggleFilter, '필터 없애기', key('Ctrl+Shift+L')]]); },
    picture: () => file1.click(), note, freeze: (b) => under(b, freezeItems()),
    sort: (b) => under(b, [[() => sort(false), '오름차순 정렬'], [() => sort(true), '내림차순 정렬'], null, [() => sort(), '정렬 기준…']]),
  };
  const align = (h) => style(look().h === h ? { clear: ['horizontalAlignment'] } : { horizontalAlignment: h });
  tools.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); }); // 단추를 눌러도 시트가 글쇠를 계속 받는다
  tools.addEventListener('click', async (e) => { const b = e.target.closest('[data-e]'); if (!b) return; if (now) await commit(); does[b.dataset.e](b); });
  tools.addEventListener('change', (e) => { const s = e.target.dataset.s, x = e.target.value; if (s === 'size') style({ fontSize: Number(x) }); if (s === 'font') style({ fontFamily: x }); if (s === 'form') { const all = seen(spread()); if (all.length) act((d) => d.form(at(), all, x)); e.target.value = ''; } focus(); });
  // 도구 줄에서는 화살표로 옮겨 다닌다
  tools.addEventListener('keydown', (e) => { if (e.target.matches('select') || !['ArrowLeft', 'ArrowRight', 'Escape'].includes(e.key)) return; e.preventDefault(); if (e.key === 'Escape') { focus(); return; } const all = [...tools.querySelectorAll('button:not(:disabled), select')]; all[(all.indexOf(e.target) + (e.key === 'ArrowRight' ? 1 : -1) + all.length) % all.length].focus(); });
  function sync() { // 고른 칸의 모양을 단추에 보인다
    const e = ed(); tools.hidden = !e; box.classList.toggle('can-edit', !!e); bar.readOnly = !e; if (!e || !v.sheet()) return; const l = look(), base = v.sheet().raw.looks[v.sheet().raw.base] || {}, on = { bold: l.bold, italic: l.italic, underline: l.under, left: l.h === 'left', center: l.h === 'center', right: l.h === 'right', wrap: l.wrap, merge: !!v.sheet().merge(...v.anchor()), filter: filtered(), note: !!noteNow(), freeze: v.p.freeze.some(Boolean) };
    for (const [k, x] of Object.entries(on)) $(`[data-e=${k}]`).setAttribute('aria-pressed', String(!!x)); $('[data-e=undo]').disabled = !e.canUndo; $('[data-e=redo]').disabled = !e.canRedo;
    for (const [s, x] of [['size', String(l.size || base.size || 11)], ['font', l.font || base.font || '맑은 고딕']]) { const el = $(`[data-s=${s}]`); if (![...el.options].some((o) => o.value === x)) el.add(new Option(x, x), 0); el.value = x; }
  }

  // ---- 시트 이름 ----
  const tabsBox = $('.osh-tabs'), sheetOps = (list, to) => act((e) => e.ops(at(), list), { busy: true }).then((ok) => { if (ok && to != null) { const s = v.book.list.find((x) => x.name === to) || v.book.list[0]; if (s) v.go(s.at); } });
  function addSheet() { const all = new Set(v.book.names); let n = all.size + 1; while (all.has(`시트${n}`)) n++; return sheetOps([{ type: 'addSheet', index: at() + 1, name: `시트${n}` }], `시트${n}`); }
  function rename(b) {
    const s = v.book.list.find((x) => x.at === Number(b.dataset.at)), i = document.createElement('input'); i.value = s.name; i.maxLength = 31; i.setAttribute('aria-label', '시트 이름'); i.style.width = `${Math.max(60, b.offsetWidth)}px`; b.replaceWith(i); i.select(); let done = false;
    const end = (ok) => { if (done) return; done = true; const name = i.value.trim(); if (ok && name && name !== s.name) act((e) => e.ops(s.at, [{ type: 'renameSheet', sheet: s.at, name }]), { busy: true }).then(() => v.tabs()); v.tabs(); focus(); };
    i.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.isComposing) end(true); if (e.key === 'Escape') end(false); }); i.addEventListener('blur', () => end(true));
  }
  async function dropSheet(s) { if (v.book.names.length < 2 || v.book.list.length < 2) { notify('마지막 시트는 지울 수 없습니다.'); return; } if ((await askChoice({ title: '시트 지우기', text: `'${s.name}' 시트를 지우시겠습니까? 이 시트를 쓰는 식은 오류가 됩니다.`, buttons: [{ a: 'no', label: '취소', primary: true }, { a: 'ok', label: '지우기', danger: true }] })) !== 'ok') return; const i = v.book.list.indexOf(s), next = v.book.list[i + 1] || v.book.list[i - 1]; sheetOps([{ type: 'removeSheet', index: s.at }], next.name); }
  tabsBox.addEventListener('dblclick', (e) => { const b = e.target.closest('[data-at]'); if (b && ed()) rename(b); });
  tabsBox.addEventListener('contextmenu', (e) => { const b = e.target.closest('[data-at]'); e.preventDefault(); if (!b || !ed()) return; const s = v.book.list.find((x) => x.at === Number(b.dataset.at)); menu([[() => rename(tabsBox.querySelector(`[data-at="${s.at}"]`)), '이름 바꾸기'], [addSheet, '오른쪽에 시트 넣기'], [() => dropSheet(s), '시트 지우기', '', 'del']], e.clientX, e.clientY); });

  // ---- 마우스 ----
  let hold = null; // 끄는 중: 채우기 손잡이 | 칸 너비 | 줄 높이 | 식에 넣을 칸
  const edge = (x, y) => { // 이름 줄의 금(칸 너비·줄 높이)
    const p = v.p, [W, H] = p.head, k = v.k(); if (y < H && x > W) { const [, c] = p.cellAt(x, y); for (const i of [c - 1, c]) if (i >= 0 && p.cols.size(i) && Math.abs(p.toScreen(i + 1, 0)[0] - x) < 5 && !(i + 1 === p.freeze[1])) return { col: i, from: x, size: p.cols.size(i) * k }; }
    if (x < W && y > H) { const [r] = p.cellAt(x, y); for (const i of [r - 1, r]) if (i >= 0 && p.rows.size(i) && Math.abs(p.toScreen(0, i + 1)[1] - y) < 4 && !(i + 1 === p.freeze[0])) return { row: i, from: y, size: p.rows.size(i) * k }; } return null;
  };
  const onKnob = (x, y) => { const h = v.p.knob; return h && Math.abs(x - h[0]) < 6 && Math.abs(y - h[1]) < 6; };
  function down(e, x, y) {
    touchy = e.pointerType === 'touch'; if (!ed()) return false; const p = v.p, [r, c] = p.cellAt(x, y), inside = x > p.head[0] && y > p.head[1];
    if (now) { if (inside && (now.ref || wantsRef(ta.value, ta.selectionStart))) { e.preventDefault(); hold = { point: [r, c] }; point(r, c); return true; } commit(); }
    const shot = inside ? shotAt(x, y) : null; if (shot !== chosen) { chosen = shot; v.soon(); } if (shot) { e.preventDefault(); focus(); return true; }
    if (!touchy && p.filterAt(x, y) != null) return true; // 필터 단추는 뗄 때(click) 연다
    if (inside && onKnob(x, y) && !touchy) { hold = { knob: area() }; return true; }
    const g = !touchy && edge(x, y); if (g) { hold = g; return true; } return false;
  }
  function move(e, x, y) {
    if (!hold) { if (!ed() || e.buttons) return false; if (v.p.filterAt(x, y) != null) { v.canvas.style.cursor = 'pointer'; return true; } const g = edge(x, y); v.canvas.style.cursor = g ? (g.col != null ? 'col-resize' : 'row-resize') : onKnob(x, y) ? 'crosshair' : ''; return !!v.canvas.style.cursor; }
    const [r, c] = v.p.cellAt(x, y);
    if (hold.point) point(...hold.point, [r, c]);
    else if (hold.knob) { const a = hold.knob, dr = r - a.r2, dc = c - a.c2; hold.to = dr <= 0 && dc <= 0 ? null : dr >= dc ? { ...a, r2: r } : { ...a, c2: c }; v.soon(); } else { hold.now = Math.max(0, hold.size + (hold.col != null ? x : y) - hold.from); status(`${hold.col != null ? '너비' : '높이'} ${Math.round(hold.now / v.k())}픽셀`); guide(); }
    return true;
  }
  const line = document.createElement('i'); line.className = 'osh-guide'; line.hidden = true; $('.osh-main').append(line);
  function guide() { line.hidden = false; const col = hold.col != null, [x, y] = v.p.toScreen(hold.col ?? 0, hold.row ?? 0); line.style.cssText = col ? `left:${x + hold.now}px;top:0;bottom:0;width:0` : `top:${y + hold.now}px;left:0;right:0;height:0`; }
  function up() {
    if (!hold) return false; const h = hold; hold = null; line.hidden = true;
    if (h.knob) { if (h.to) fill(h.knob, h.to); v.soon(); return true; } if (h.point) { ta.focus({ preventScroll: true }); return true; } if (h.now == null || Math.abs(h.now - h.size) < 2) return true;
    const px = h.now / v.k(), a = area(), w = whole(); // 여러 칸을 통째로 골랐으면 모두 같은 너비로
    if (h.col != null) { const [from, to] = w.cols && h.col >= a.c1 && h.col <= a.c2 ? [a.c1, a.c2] : [h.col, h.col]; ops(Array.from({ length: Math.min(500, to - from + 1) }, (_, i) => ({ type: 'setColWidth', sheet: at(), col: from + i, width: Math.round(px / v.p.mdw * 256) / 256 }))); } else { const [from, to] = w.rows && h.row >= a.r1 && h.row <= a.r2 ? [a.r1, a.r2] : [h.row, h.row]; ops(Array.from({ length: Math.min(500, to - from + 1) }, (_, i) => ({ type: 'setRowHeight', sheet: at(), row: from + i, height: Math.round(px * 0.75 * 4) / 4 }))); }
    return true;
  }
  v.canvas.addEventListener('dblclick', (e) => { const b = v.canvas.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top; if (x < v.p.head[0] || y < v.p.head[1] || v.p.filterAt(x, y) != null) return; start('edit'); });
  v.canvas.addEventListener('contextmenu', (e) => {
    if (!v.p) return; e.preventDefault(); if (now) return; const b = v.canvas.getBoundingClientRect(), [r, c] = v.p.cellAt(e.clientX - b.left, e.clientY - b.top), a = v.pick(); if (r < a.r1 || r > a.r2 || c < a.c1 || c > a.c2) v.choose(r, c);
    if (!ed()) { menu([[() => v.copy(), '복사', key('Ctrl+C'), 'copy']], e.clientX, e.clientY); return; }
    menu([[() => v.copy(true), '오려 두기', key('Ctrl+X'), 'cut'], [() => v.copy(), '복사', key('Ctrl+C'), 'copy'], [() => pasteNow(), '붙이기', key('Ctrl+V'), 'paste'], [() => pasteNow('values'), '값만 붙이기'], [() => pasteNow('looks'), '모양만 붙이기', '', 'brush', !copied], null, [() => clear(), '글 지우기', 'Delete', 'eraser'], [() => clear('look'), '모양 지우기'], null, [merge, hereMerged().length ? '합친 칸 나누기' : '칸 합치기', '', 'cellmerge'], [null, '줄·열', '', 'table', false, lineItems()], null, [note, noteNow() ? '메모 고치기' : '메모 넣기', key('Shift+F2'), 'memo'], ...(noteNow() ? [[dropNote, '메모 지우기', '', 'del']] : []), [() => file1.click(), '그림 넣기', '', 'picture']], e.clientX, e.clientY);
  });

  // ---- 글쇠 ----
  function onKey(e) {
    if (now) return typing(e); if (!ed()) { if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key.length === 1 || ['F2', 'Delete', 'Backspace', 'Process'].includes(e.key)) && v.book?.whyNot) status(v.book.whyNot); return false; }
    const ctrl = e.ctrlKey || e.metaKey, code = /^Key([A-Z])$/.exec(e.code || '')?.[1]?.toLowerCase() || e.key.toLowerCase(), done = () => { e.preventDefault(); e.stopPropagation(); return true; };
    if (ctrl && e.shiftKey && code === 'l') { toggleFilter(); return done(); }
    if (e.altKey && e.key === 'ArrowDown') { const f = v.sheet().raw.filter, [r, c] = v.anchor(); if (f && r === f[0] && c >= f[1] && c <= f[3]) { askFilter(c); return done(); } }
    if (ctrl && !e.altKey) {
      const f = { h: swap, z: () => step(e.shiftKey ? 'redo' : 'undo'), y: () => step('redo'), b: does.bold, i: does.italic, u: does.underline, 5: does.strike, x: () => v.copy(true), d: () => { const a = area(); if (a.r2 > a.r1) fill({ ...a, r2: a.r1 }, a); }, r: () => { const a = area(); if (a.c2 > a.c1) fill({ ...a, c2: a.c1 }, a); }, ';': () => { const d = new Date(); act((x) => x.type(at(), [[...v.anchor(), `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`]])); } }[code]; if (f) { f(); return done(); }
      if (code === 'v') { if (e.target !== ta) { pasteNow(); return done(); } e.stopPropagation(); return true; } return false; // 붙여넣기는 글 칸이 받는 paste에서 한다
    }
    if (chosen && (e.key === 'Delete' || e.key === 'Backspace')) { dropPicture(); return done(); } if (chosen && e.key === 'Escape') { chosen = null; v.soon(); return done(); } if (chosen && !e.shiftKey && !ctrl) { chosen = null; v.soon(); }
    if (e.key === 'F2' && e.shiftKey) { note(); return done(); } if (e.key === 'F2') { start('edit'); return done(); } if (e.key === 'Delete') { clear(); return done(); } if (e.key === 'Backspace') { start('type', ''); return done(); }
    if (e.target !== ta && (e.key.length === 1 || e.key === 'Process') && !e.altKey) { touchy = false; focus(); return true; } // 이 글쇠부터 글 칸이 받는다
    return e.target === ta && (e.key.length === 1 || e.key === 'Process');
  }
  ta.addEventListener('keydown', (e) => { if (!onKey(e)) v.key(e); });
  bar.addEventListener('keydown', (e) => { if (now) typing(e); else if (e.key === 'Escape') focus(); });
  return {
    onKey, down, move, up, focus, sync, commit, took, addSheet, busyTyping: () => !!now,
    /** 그림에 얹을 것: 채우기로 늘어날 곳, 식에 넣는 칸 */
    overlay: () => ({ knob: !!ed() && !now, ghost: hold?.to || now?.show || null, filter: marks() }), place: () => { outline(); if (now) shape(); else ta.hidden || rest(); },
  };
}
