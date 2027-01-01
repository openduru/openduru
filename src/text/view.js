// 텍스트 탭: TXT와 마크다운을 읽고 고친다. PC와 안드로이드가 함께 쓴다.
import './view.css';
import { icon } from '../ui/icons.js';
import { CODES } from '../convert/data/read-data.js';
import { TextDoc } from './text-doc.js';
import { enter, lineMark, link, wrap } from './md-edit.js';
import { mdToHtml } from './md.js';
import { isMd } from './names.js';

const MAC_APP = !!globalThis.__TAURI_INTERNALS__ && /Mac/.test(globalThis.navigator?.platform || '');
const PRINT_CSS = `@page{margin:18mm}body{margin:0;color:#000;font:11pt/1.65 "Malgun Gothic","맑은 고딕",sans-serif;overflow-wrap:anywhere}.plain{white-space:pre-wrap;font-family:"D2Coding",Consolas,"Malgun Gothic",monospace;font-size:10pt}pre{padding:8pt;border:.5pt solid #bbb;white-space:pre-wrap}code{font-family:"D2Coding",Consolas,"Malgun Gothic",monospace;font-size:.92em}table{border-collapse:collapse}th,td{padding:4pt 8pt;border:.5pt solid #888}blockquote{margin-left:0;padding-left:10pt;border-left:2pt solid #bbb}h1,h2,h3{break-after:avoid}tr,img{break-inside:avoid}.otx-todo{list-style:none}`;

const KEY = 'openduru.text', EOL = { '\r\n': '윈도우 (CRLF)', '\n': '유닉스 (LF)', '\r': '옛 맥 (CR)' }, BIG = 3e6; // 이보다 긴 마크다운은 꾸미지 않고 보인다
const look = (() => { try { return { zoom: 1, wrap: true, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { zoom: 1, wrap: true }; } })();
const keepLook = () => { try { localStorage.setItem(KEY, JSON.stringify(look)); } catch { /* 저장 못 함 */ } };
const MD = [['h', 'heads', '제목 (Ctrl+1)'], ['bold', 'bold', '굵게 (Ctrl+B)'], ['italic', 'italic', '기울임 (Ctrl+I)'], ['strike', 'strike', '취소선'], ['ul', 'bullet', '글머리표'], ['ol', 'numbering', '번호'], ['todo', 'checkmark', '할 일'], ['link', 'link', '링크 (Ctrl+K)']];

/** write: 바로 고칠 수 있게 연다. 마크다운은 처음에 읽기로 연다 */
export function openText({ bytes, name, write = !isMd(name) }) {
  const editor = new TextDoc(bytes, name), ta = document.createElement('textarea');
  Object.assign(ta, { className: 'otx-ta', spellcheck: false, value: editor.text }); ta.setAttribute('aria-label', '글'); ta.setAttribute('autocapitalize', 'off');
  return { editor, ta, write, get name() { return editor.name; }, at: 0, close() { ta.remove(); } };
}

/**
 * onEdit(arc): 글이나 저장 상태가 바뀌었다. toDoc(arc): 한글 문서로 바꿔 연다(없으면 단추를 감춘다)
 * ribbon: 위에 도구 모음이 있다(PC, 태블릿). 되돌리기·찾기·줄 바꿈은 거기에 두고, 여기에는 마크다운의 서식 단추만 둔다. onLook({ read, write, wrap, can(cmd) }), onZoom(배율)
 */
export function setupTextPage({ box, notify, openUrl, onEdit = () => {}, onFind = () => {}, onLook = () => {}, onZoom = () => {}, toDoc = null, ribbon = false }) {
  const b = (id, art, title, more = '') => `<button type="button" data-t="${id}" title="${title}" aria-label="${title.replace(/ \(.*/, '')}"${more}>${icon(art, 20)}</button>`;
  box.innerHTML = `<div class="otx"><div class="otx-tools" role="toolbar" aria-label="텍스트"><span class="otx-seg"><button type="button" data-t="read">읽기</button><button type="button" data-t="write">쓰기</button></span>
      ${ribbon ? '' : `<i></i>${b('undo', 'undo', '되돌리기 (Ctrl+Z)')}${b('redo', 'redo', '다시 실행 (Ctrl+Y)')}`}<i class="otx-md"></i>${MD.map(([id, art, t]) => b(id, art, t, ' class="otx-md"')).join('')}${ribbon ? '' : `<i></i>${b('find', 'find', '찾기 (Ctrl+F)')}<button type="button" data-t="wrap" class="otx-word">자동 줄 바꿈</button><span class="otx-gap"></span><button type="button" data-t="doc" class="otx-word"${toDoc ? '' : ' hidden'}>한글 문서로 변환</button>`}</div>
    <form class="otx-find" hidden><input name="q" type="search" placeholder="찾을 글" aria-label="찾을 글" autocomplete="off" enterkeyhint="search"><button type="button" data-t="prev" title="이전 (Shift+Enter)" aria-label="이전">↑</button><button type="button" data-t="next" title="다음 (Enter)" aria-label="다음">↓</button><output aria-live="polite"></output><input name="r" class="otx-w" placeholder="바꿀 글" aria-label="바꿀 글" autocomplete="off"><button type="button" class="otx-w" data-t="one">바꾸기</button><button type="button" class="otx-w" data-t="all">모두 바꾸기</button><button type="button" data-t="unfind" title="닫기 (Esc)" aria-label="찾기 닫기">✕</button></form>
    <div class="otx-main"><div class="otx-read" tabindex="0" aria-label="읽기"></div></div>
    <div class="otx-bottom"><span class="otx-pos"></span><span class="otx-count"></span><span class="otx-gap"></span><select aria-label="문자 코드">${CODES.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select><span class="otx-eol"></span><span class="otx-zoom"><button type="button" data-t="less" aria-label="작게">−</button><output></output><button type="button" data-t="more" aria-label="크게">+</button></span></div></div>`;
  const $ = (s) => box.querySelector(s), read = $('.otx-read'), bar = $('.otx-find'), main = $('.otx-main'); let arc = null, was = [0, 0], drawn = null, waiting = 0, swapping = !ribbon;
  const sel = () => [arc.ta.selectionStart, arc.ta.selectionEnd], md = () => isMd(arc.editor.name);

  // ---------------- 쓰기 ----------------
  function wrote() { sync(); onEdit(arc); }
  /** 칸에 친 글을 넣는다(글자를 모으는 중에 저장할 때도 부른다) */
  function settle() { if (arc?.write && arc.editor.change(arc.ta.value, was, sel())) { was = sel(); wrote(); } }
  function put({ from, to, ins, sel: [x, y] }) {
    const { ta } = arc, back = sel(), top = ta.scrollTop; ta.setRangeText(ins, from, to, 'end'); ta.setSelectionRange(x, y); ta.scrollTop = top;
    if (arc.editor.change(ta.value, back, [x, y])) wrote(); ta.focus({ preventScroll: true }); was = [x, y]; inView();
  }
  function step(way) {
    settle(); const s = arc.editor[way](); if (!s) return; const { ta } = arc, top = ta.scrollTop;
    ta.setRangeText(s.ins, s.at, s.at + s.n, 'end'); ta.setSelectionRange(...s.sel); ta.scrollTop = top; was = s.sel; ta.focus({ preventScroll: true }); inView(); wrote();
  }
  let probe = null;
  /** 고른 자리가 보이게 굴린다. 글 칸은 자리를 알려 주지 않으므로 같은 모양의 칸에 앞의 글을 넣어 잰다 */
  function inView(at = arc.ta.selectionEnd) {
    const { ta } = arc, cs = getComputedStyle(ta); probe ||= main.appendChild(Object.assign(document.createElement('div'), { className: 'otx-ta' })); probe.className = ta.className; probe.setAttribute('aria-hidden', 'true');
    Object.assign(probe.style, { visibility: 'hidden', height: 'auto', bottom: 'auto', overflow: 'hidden', width: `${ta.clientWidth}px`, pointerEvents: 'none' }); probe.textContent = ta.value.slice(0, at);
    const mark = probe.appendChild(document.createElement('span')); mark.textContent = '\u200b'; const line = parseFloat(cs.lineHeight), y = mark.offsetTop, x = mark.offsetLeft; probe.textContent = '';
    if (y < ta.scrollTop + line || y + line * 2 > ta.scrollTop + ta.clientHeight) ta.scrollTop = Math.max(0, y - ta.clientHeight / 3);
    if (!look.wrap && (x < ta.scrollLeft + 24 || x > ta.scrollLeft + ta.clientWidth - 40)) ta.scrollLeft = Math.max(0, x - ta.clientWidth / 2);
  }
  function mark(kind) { const t = arc.ta.value, [x, y] = sel(); settle(); put({ bold: () => wrap(t, x, y, '**'), italic: () => wrap(t, x, y, '*'), strike: () => wrap(t, x, y, '~~'), link: () => link(t, x, y) }[kind]?.() || lineMark(t, x, y, kind)); }

  // ---------------- 읽기 ----------------
  function draw() {
    const text = arc.editor.text, plain = !md() || text.length > BIG, key = `${plain}`; if (drawn?.arc === arc && drawn.text === text && drawn.key === key) return;
    read.classList.toggle('plain', plain); if (plain) read.textContent = text; else read.innerHTML = mdToHtml(text); drawn = { arc, text, key };
  }
  function go(e) {
    const url = e.target.closest?.('[data-url]')?.dataset.url; if (!url) return; e.preventDefault();
    if (url[0] !== '#') { openUrl(url); return; }
    let id = url.slice(1); try { id = decodeURIComponent(id); } catch { /* 그대로 */ } [...read.querySelectorAll('[data-h]')].find((h) => h.dataset.h === id.toLowerCase())?.scrollIntoView({ block: 'start' });
  }
  read.addEventListener('click', go); read.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(e); });

  // ---------------- 화면 ----------------
  function sync() {
    if (!arc) return; const w = arc.write, d = arc.editor;
    $('[data-t=read]').setAttribute('aria-pressed', String(!w)); $('[data-t=write]').setAttribute('aria-pressed', String(w)); $('.otx-tools').hidden = ribbon && !md();
    for (const x of box.querySelectorAll('.otx-md')) x.hidden = !w || !md(); for (const x of box.querySelectorAll('.otx-w')) x.hidden = !w || !swapping;
    if (!ribbon) { const x = $('[data-t=wrap]'); x.setAttribute('aria-pressed', String(look.wrap)); x.hidden = !w && md(); for (const k of ['undo', 'redo']) $(`[data-t=${k}]`).disabled = !can(k); } onLook({ read: !w, write: w, wrap: look.wrap, can });
    const code = $('.otx-bottom select'); code.value = d.code; code.disabled = d.dirty || !d.bytes?.length; $('.otx-eol').textContent = EOL[d.eol]; $('.otx-zoom output').textContent = `${Math.round(look.zoom * 100)}%`; box.style.setProperty('--otx-k', look.zoom);
    for (const x of [arc.ta, read]) x.classList.toggle('long', !look.wrap); where();
  }
  /** 지금 할 수 있는가 */
  function can(cmd) {
    const w = arc.write, h = arc.editor.hist; if (cmd === 'undo') return w && !!h.done.length; if (cmd === 'redo') return w && !!h.undone.length;
    if (cmd === 'wrap') return w || !md(); if (cmd === 'doc') return !!toDoc; return w || !['cut', 'paste', 'swap'].includes(cmd);
  }
  function where() {
    waiting ||= requestAnimationFrame(() => {
      waiting = 0; if (!arc || box.hidden) return; const { value } = arc.ta, [x, y] = sel(), n = arc.editor.text.length;
      let line = 1, from = 0; for (let i = value.indexOf('\n'); i >= 0 && i < y; i = value.indexOf('\n', i + 1)) { line++; from = i + 1; }
      $('.otx-pos').textContent = arc.write ? `${line}줄 ${y - from + 1}칸` : ''; $('.otx-count').textContent = arc.write && x !== y ? `${(y - x).toLocaleString()}자 / ${n.toLocaleString()}자` : `${n.toLocaleString()}자`;
    });
  }
  /** 읽기와 쓰기를 바꾼다. 보던 곳 언저리로 간다 */
  function turn(write) {
    if (arc.write === write) return; settle(); const from = arc.write ? arc.ta : read, part = from.scrollTop / Math.max(1, from.scrollHeight - from.clientHeight);
    arc.write = write; if (!write) draw(); show(arc, false); const to = write ? arc.ta : read; to.scrollTop = part * (to.scrollHeight - to.clientHeight); (write ? arc.ta : read).focus({ preventScroll: true }); if (!bar.hidden) search(0);
  }
  function show(next, again = true) {
    if (arc && arc !== next) leave(); arc = next; if (!arc.ta.isConnected) main.append(arc.ta);
    for (const t of main.querySelectorAll('textarea')) t.hidden = t !== arc.ta || !arc.write; read.hidden = arc.write; if (!arc.write) draw(); sync(); was = sel();
    if (again) { (arc.write ? arc.ta : read).scrollTop = arc.at; if (arc.write && !matchMedia('(pointer: coarse)').matches) arc.ta.focus({ preventScroll: true }); }
  }
  function leave() { if (!arc) return; settle(); arc.at = (arc.write ? arc.ta : read).scrollTop; closeFind(); }
  function zoom(z) { look.zoom = Math.min(3, Math.max(0.5, Math.round(z * 20) / 20)); keepLook(); sync(); onZoom(look.zoom); }

  // ---------------- 찾기 ----------------
  const low = (s) => { const l = s.toLowerCase(); return l.length === s.length ? l : s; }; let spots = [], now = -1, range = null;
  const field = (n) => bar.elements[n];
  /** way: 0 지금 자리부터, 1 다음, -1 이전 */
  function search(way) {
    const q = low(field('q').value), say = bar.querySelector('output'); spots = []; range = null; if (!q || !arc) { say.textContent = ''; now = -1; return; }
    let text; if (arc.write) text = arc.ta.value; else { range = []; const walk = document.createTreeWalker(read, NodeFilter.SHOW_TEXT); text = ''; for (let n; (n = walk.nextNode());) { range.push([text.length, n]); text += n.data; } }
    const all = low(text); for (let i = all.indexOf(q); i >= 0; i = all.indexOf(q, i + q.length)) spots.push(i);
    if (!spots.length) { say.textContent = '없음'; now = -1; return; }
    if (arc.write) { const [x, y] = sel(), here = spots.indexOf(x), on = here >= 0 && y - x === q.length; if (way < 0) { now = spots.findLastIndex((s) => s < x); if (now < 0) now = spots.length - 1; } else { now = way === 0 && on ? here : spots.findIndex((s) => s >= (on ? y : x)); if (now < 0) now = 0; } } else now = way ? (now + way + spots.length) % spots.length : Math.min(Math.max(now, 0), spots.length - 1);
    say.textContent = `${now + 1}/${spots.length}`; const a = spots[now], b2 = a + q.length;
    if (arc.write) { const back = document.activeElement; arc.ta.focus({ preventScroll: true }); arc.ta.setSelectionRange(a, b2); was = [a, b2]; inView(b2); if (bar.contains(back)) back.focus({ preventScroll: true }); where(); return; }
    const at = (p, end) => { let k = range.findLastIndex(([s]) => (end ? s < p : s <= p)); k = Math.max(k, 0); return [range[k][1], p - range[k][0]]; }, r = document.createRange(); r.setStart(...at(a)); r.setEnd(...at(b2, true));
    const s = getSelection(); s.removeAllRanges(); s.addRange(r); const p = r.getBoundingClientRect(), v = read.getBoundingClientRect(); if (p.top < v.top + 20 || p.bottom > v.bottom - 20) read.scrollTop += p.top - v.top - v.height / 3;
  }
  /** swap: 바꿀 칸도 보인다. 휴대폰에는 늘 보인다 */
  function openFind(swap = false) { swapping = !ribbon || (swap && arc.write); bar.hidden = false; sync(); const [x, y] = sel(), s = arc.write ? arc.ta.value.slice(x, y) : String(getSelection()); if (s && s.length < 100 && !s.includes('\n')) field('q').value = s; const to = ribbon && swapping && field('q').value ? 'r' : 'q'; field(to).focus(); field(to).select(); if (field('q').value) search(0); onFind(); }
  function closeFind() { if (bar.hidden) return; bar.hidden = true; spots = []; now = -1; if (arc && !box.hidden) (arc.write ? arc.ta : read).focus({ preventScroll: true }); onFind(); }
  function replace(all) {
    const q = field('q').value, r = field('r').value; if (!q) return; search(0); if (!spots.length) return;
    if (!all) { const a = spots[now], f = document.activeElement; put({ from: a, to: a + q.length, ins: r, sel: [a + r.length, a + r.length] }); search(1); f?.focus?.({ preventScroll: true }); return; }
    const t = arc.ta.value, n = spots.length; let out = '', p = 0; for (const s of spots) { out += t.slice(p, s) + r; p = s + q.length; } out += t.slice(p); put({ from: 0, to: t.length, ins: out, sel: [0, 0] }); bar.querySelector('output').textContent = ''; notify(`${n.toLocaleString()}개를 바꿨습니다.`);
  }
  bar.addEventListener('submit', (e) => { e.preventDefault(); search(1); }); field('q').addEventListener('input', () => { now = -1; search(0); });
  bar.addEventListener('keydown', (e) => { if (e.isComposing) return; if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeFind(); } else if (e.key === 'Enter' && e.shiftKey) { e.preventDefault(); search(-1); } else if (e.key === 'Enter' && e.target === field('r')) { e.preventDefault(); replace(false); } });

  // ---------------- 단추와 글쇠 ----------------
  async function copy(cut) {
    const [x, y] = sel(), s = arc.write ? arc.ta.value.slice(x, y) : String(getSelection()); if (!s) { notify('고른 글이 없습니다.'); return; }
    try { await navigator.clipboard.writeText(s); } catch { notify('복사하지 못했습니다.'); return; } if (cut) { settle(); put({ from: x, to: y, ins: '', sel: [x, x] }); }
  }
  async function paste() {
    let s; try { s = await navigator.clipboard.readText(); } catch { notify('Ctrl+V로 붙이십시오.'); return; } if (!s || !arc?.write) return;
    s = s.replace(/\r\n?/g, '\n'); settle(); const [x, y] = sel(); put({ from: x, to: y, ins: s, sel: [x + s.length, x + s.length] });
  }
  const RUN = {
    read: () => turn(false), write: () => turn(true), undo: () => step('undo'), redo: () => step('redo'), find: () => (bar.hidden || (ribbon && swapping) ? openFind() : closeFind()), swap: () => (bar.hidden || !swapping ? openFind(true) : closeFind()), cut: () => copy(true), copy: () => copy(false), paste, unfind: closeFind, prev: () => search(-1), next: () => search(1), one: () => replace(false), all: () => replace(true),
    wrap: () => { look.wrap = !look.wrap; keepLook(); sync(); }, less: () => zoom(look.zoom - 0.1), more: () => zoom(look.zoom + 0.1), doc: () => { settle(); toDoc(arc); },
  };
  box.addEventListener('pointerdown', (e) => { if (e.target.closest('.otx-tools button')) e.preventDefault(); }); // 단추를 눌러도 고른 자리를 잃지 않게
  box.addEventListener('mousedown', (e) => { if (e.target.closest('.otx-tools button')) e.preventDefault(); });
  box.addEventListener('click', (e) => { const id = e.target.closest('[data-t]')?.dataset.t; if (!id || !arc) return; if (RUN[id]) RUN[id](); else mark(id); });
  $('.otx-bottom select').addEventListener('change', (e) => { arc.editor.again(e.target.value); arc.ta.value = arc.editor.text; was = [0, 0]; arc.ta.setSelectionRange(0, 0); if (!arc.write) draw(); sync(); });
  main.addEventListener('beforeinput', (e) => { if (e.inputType === 'historyUndo' || e.inputType === 'historyRedo') { e.preventDefault(); step(e.inputType === 'historyUndo' ? 'undo' : 'redo'); } else if (!e.isComposing && e.target === arc?.ta) was = sel(); });
  main.addEventListener('compositionstart', () => { was = sel(); });
  main.addEventListener('input', (e) => { if (!e.isComposing) settle(); else where(); }); main.addEventListener('compositionend', () => setTimeout(settle));
  document.addEventListener('selectionchange', () => { if (arc && document.activeElement === arc.ta) where(); });
  box.addEventListener('keydown', (e) => {
    if (e.isComposing || !arc) return; const on = arc.write && e.target === arc.ta, take = (f) => { e.preventDefault(); e.stopPropagation(); f(); };
    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      const c = e.code;
      if (c === 'KeyF' || (c === 'KeyH' && arc.write)) return take(() => openFind(c === 'KeyH')); if (c === 'KeyE' && (md() || !ribbon)) return take(() => turn(!arc.write));
      if (c === 'Equal' || c === 'NumpadAdd') return take(RUN.more); if (c === 'Minus' || c === 'NumpadSubtract') return take(RUN.less); if (c === 'Digit0' || c === 'Numpad0') return take(() => zoom(1));
      if (!on) return undefined; if (c === 'KeyZ') return take(e.shiftKey ? RUN.redo : RUN.undo); if (c === 'KeyY') return take(RUN.redo);
      const m = md() && { KeyB: 'bold', KeyI: 'italic', KeyK: 'link', Digit1: 'h' }[c]; if (m) return take(() => mark(m));
      if ('ACVXBIU'.includes(c.slice(3)) && c.startsWith('Key')) e.stopPropagation(); return undefined;
    }
    if (e.key === 'F3') return take(() => (field('q').value ? search(e.shiftKey ? -1 : 1) : openFind()));
    if (e.key === 'Escape' && !bar.hidden) return take(closeFind);
    if (!on || e.altKey) return undefined; const [x, y] = sel();
    if (e.key === 'Tab' && !e.shiftKey) return take(() => { settle(); put({ from: x, to: y, ins: '\t', sel: [x + 1, x + 1] }); });
    if (e.key === 'Enter' && !e.shiftKey && x === y && md()) { settle(); const s = enter(arc.ta.value, x); if (s) return take(() => put(s)); }
    return undefined;
  });
  main.addEventListener('wheel', (e) => { if (e.ctrlKey) { e.preventDefault(); zoom(look.zoom + (e.deltaY < 0 ? 0.1 : -0.1)); } }, { passive: false });

  /** 인쇄할 글을 종이에 맞춰 따로 그린다 */
  function print(a) {
    settle(); const body = document.createElement('div'), plain = !isMd(a.editor.name);
    if (plain) { body.className = 'plain'; body.textContent = a.editor.text; } else body.innerHTML = mdToHtml(a.editor.text);
    const title = document.title; document.title = a.editor.name.replace(/\.[^.]+$/, '');
    if (MAC_APP || window.duruPrintView) return printHere(body, title);
    const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0'; document.body.append(f); const doc = f.contentDocument, css = doc.createElement('style');
    css.textContent = PRINT_CSS;
    doc.title = a.editor.name; doc.head.append(css); doc.body.append(body);
    f.contentWindow.addEventListener('afterprint', () => setTimeout(() => f.remove(), 500)); f.contentWindow.focus(); f.contentWindow.print(); document.title = title;
  }
  /** 안드로이드 앱: 앱 화면에 인쇄할 글만 남겨 기기의 인쇄 창으로 보낸다(고른 용지에 맞춰 글이 다시 흐른다).
   *  맥 앱: Tauri는 앱 화면의 window.print()만 맥 인쇄 창으로 잇고 iframe 안의 print()는 잇지 않아, 앱 화면에 인쇄할 글만 남겨 찍는다.
   *  인쇄 창은 '인쇄'·'PDF로 저장'을 누를 때 그리므로 글은 다음 인쇄 때까지 남겨 둔다(화면에는 안 보인다) */
  async function printHere(body, title) {
    ['otx-print', 'otx-print-style'].forEach((id) => document.getElementById(id)?.remove()); (await import('../convert/print-layout.js')).unmountPrintRoot();
    const root = document.createElement('div'), css = document.createElement('style'); root.id = 'otx-print'; css.id = 'otx-print-style'; root.append(body);
    const scoped = PRINT_CSS.replace(/(^|\})([^@{}][^{}]*)\{/g, (m, b, sel) => b + sel.split(',').map((x) => (x.trim() === 'body' ? '#otx-print' : `#otx-print ${x.trim()}`)).join(',') + '{');
    css.textContent = `@media screen{#otx-print{display:none}}@media print{html,body{height:auto!important}body>*:not(#otx-print){display:none!important}#otx-print{display:flow-root}${scoped}}`;
    document.head.append(css); document.body.append(root);
    if (window.duruPrintView) window.duruPrintView(document.title); else window.print();
    setTimeout(() => { document.title = title; }, 1000);
  }
  return { zoom, stepZoom: (n) => zoom(look.zoom + n * 0.1), run: (cmd) => { if (arc && can(cmd)) RUN[cmd](); },
    show(b) { show(b); onZoom(look.zoom); }, leave, settle, print, sync: () => { sync(); if (arc && !arc.write) draw(); }, find: () => RUN.find(), finding: () => !bar.hidden && !box.hidden, closeFind };
}
