// 편집 탭(도구 모음)과 서식 도구 줄. 배치는 한글(한컴오피스) 사용자가 익숙한 자리를 따르되,
// 그림·이름·모양은 오픈두루 것이다(docs/EDITING.md). 엔진이 아직 못 하는 단추는 흐리게 두고 누르면 "다음 버전" 안내.
import { styleLabel } from '../i18n/index.js';
import { firstLook, forgetLook } from './shape-first.js';
import { setupSpell } from '../spell/ui.js';
import './edit.css';
import { HwpEditor } from './editor.js';
import { fontLabel, fontTip } from '../ui/font-label.js';
import { applyIcons } from '../ui/icons.js';
import { openColorPop } from '../ui/color-pop.js';
import { openDialog, colorField } from './hwp-dialog.js';
import { numberInner } from '../ui/number-box.js';
import { SIZES, LINE_SPACINGS } from './sizes.js';
import { formatCopyDialog } from './format-copy.js';
import { MARGINS, sameMargins, pageDef, columnsAt, setPage, setColumns, splitColumns, lineGrid, setLineGrid } from './page-ops.js';
import { codesIn } from './text-tools.js';
import { linkAt } from './insert-ops.js';
import { paraShapeDialog } from './shape-dialogs.js';
import { charShapeDialog } from './char-dialog.js';
import { roomOf, columnShape, setColumnShapes } from './page-more.js';
import { pageDialog, columnsDialog, sortDialog, changeDialog, codesDialog } from './page-dialogs.js';
import { setupTables } from './table-ui.js';
import { setupAuto } from './auto-ui.js';
import { setupPicture } from './picture-ui.js';
import { setupInsert } from './insert-ui.js';
import { setupLong } from './long-ui.js';
import { setupCite } from './cite-ui.js';
import { placeStore } from './place-store.js';
import { pickFiles } from '../tools/tools-panel.js';
import { setupWords } from './word-ui.js';
import { setupRepeat } from './repeat-ui.js';
import { setupLicense } from './license-ui.js';
import { hasHanVariant, hanVariant } from '../platform.js';
import { setupMacro } from './macro-ui.js';
import { setupProtect } from './protect-ui.js';
import { setupVideo, MOST } from './video-ui.js';
import { isPicture } from '../drop.js';
import { setupTrack } from './track-ui.js';
import { setupFormat } from './format-ui.js';
import { setupWord, WORD_CMDS } from '../word/word-ui.js';
import { MemoMarks } from './memo-marks.js';
import { fontInstalled, loadLocalFonts } from '../fonts.js';
import { listFonts, findFonts, substituteOf, fontSets } from '../font-list.js';


const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/**
 * viewer: PageViewer, $: id로 찾기, notify·status, onDocChanged({ pagesChanged }): 제목·쪽 수·쪽 목록 갱신,
 * openFind(replace): 찾기 창
 */
export function setupEditing({ viewer, notify, status, onDocChanged, openFind, onTable = () => {}, onCaret = () => {}, saveImage = null, docInfo = null, openUrl = () => {}, openDoc = async () => {}, busy = () => {}, tabs = () => [], password = null, writePassword = null, useSubst = () => true, spelling, docFile = () => null, openLinked = null, pickFile = null }) {
  const $ = (id) => document.getElementById(id);
  const bar = $('fmt-bar');
  const panel = $('rb-edit');
  let fontCtx = { subs: new Map(), missing: [] };
  let docFonts = [];
  let last = { enabled: false };

  const editor = new HwpEditor({
    viewer,
    notify,
    onChange: (info) => { onDocChanged(info); spell.changed(); },
    onState: (s) => { last = s; render(s); onTable(!!s.inCell); onCaret(); },
    onCommand: (cmd) => run(cmd),
    onContextMenu: (x, y) => tables.contextMenu(x, y),
  });

  // ---------------- 도구 모음(편집 탭) ----------------
  panel.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    run(b.dataset.ed, b);
  });
  const more = ['rb-insert', 'rb-format', 'rb-pagetab', 'rb-security', 'rb-review', 'rb-tools'].map($);
  for (const el of more) el.addEventListener('click', (e) => { const b = e.target.closest('button[data-ed]'); if (b) run(b.dataset.ed, b); });
  const tablePanel = $('rb-table');
  tablePanel.addEventListener('click', (e) => { const b = e.target.closest('button[data-ed]'); if (b) run(b.dataset.ed, b); });
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-ed]');
    if (b) run(b.dataset.ed);
  });

  let word = null; // 워드 문서를 고치는 중이면 그 편집기. 서식 줄은 지금 문서의 편집기에 시킨다
  const now = () => word || editor;

  function needEditor() {
    if (word) { if (!word.enabled) notify(word.adapter?.readOnlyReason || '지금은 고칠 수 없습니다.'); return word.enabled; }
    if (!editor.enabled) { notify(editor.adapter?.readOnlyReason || '한글 문서에서만 쓸 수 있습니다.'); return false; }
    return true;
  }

  async function run(cmd, from = null) {
    if (!cmd) return;
    if (cmd === 'find' || cmd === 'replace') { openFind(cmd === 'replace'); return; }
    if (await repeats.free(cmd)) return;
    if (cmd === 'write-password' && !word) { await protect.command(cmd); return; } // 고칠 수 없게 잠긴 문서에서도 연다
    if (cmd === 'spell' || cmd.startsWith('spell-')) { if (needEditor()) await spell.command(cmd); return; }
    if (word) { await words2.command(cmd, from); return; }
    if (!needEditor() || await macros.command(cmd)) return;
    if (await tables.command(cmd, from)) return;
    if (await inserts.command(cmd, from)) return;
    if (await autos.command(cmd, from)) return;
    if (await pictures.command(cmd)) return;
    if (await formats.command(cmd, from)) return;
    if (await longs.command(cmd)) return;
    if (await cites.command(cmd)) return;
    if (await words.command(cmd)) return;
    if (await repeats.command(cmd)) return;
    if (await protect.command(cmd) || await track.command(cmd) || await videos.command(cmd)) return;
    switch (cmd) {
      case 'cut': case 'copy': case 'paste': await editor.clipboard(cmd); break;
      case 'brush': await editor.formatCopy((inCell) => formatCopyDialog((...a) => openDialog(editor, ...a), inCell)); break;
      case 'ccl': await putLicense('CCL'); break;
      case 'kogl': await putLicense('KOGL'); break;
      case 'insert-tab': editor.insertTab(); break;
      case 'hang-here': editor.hangHere(); break;
      case 'undo': editor.undo(); editor.focus(); break;
      case 'redo': editor.redo(); editor.focus(); break;
      case 'bold': case 'italic': case 'underline': case 'strikethrough': editor.toggle(cmd); break;
      case 'charshape': await charDialog(); break;
      case 'parashape': await paraDialog(from === 'tab' ? 'tab' : null); break;
      case 'pagebreak': editor.pageBreak(); break;
      case 'picture': pickPicture(); break;
      case 'pagesetup': {
        const { sec } = editor.caret, r = await pageDialog(dialog, pageDef(editor.ops, sec), editor.ops.doc.getSectionCount() > 1, false, { grid: lineGrid(editor.ops, sec) });
        if (r) changePage(sec, r.props, r.all, r.grid);
        break;
      }
      case 'portrait': case 'landscape': { const { sec } = editor.caret, landscape = cmd === 'landscape'; if (!!pageDef(editor.ops, sec).landscape !== landscape) changePage(sec, { landscape }); else editor.focus(); break; }
      case 'margins': marginMenu(from, pageDef(editor.ops, editor.caret.sec)); break;
      case 'margins-normal': case 'margins-narrow': case 'margins-wide': changePage(editor.caret.sec, MARGINS[cmd.slice(8)]); break;
      case 'columns': {
        const p = editor.caret, para = p.cell ? p.cell.ppi : p.para, sel = !p.cell && editor.selection(), { ops } = editor;
        const r = await columnsDialog(dialog, { ...columnsAt(ops, p.sec, para), room: roomOf(ops, p.sec), shape: columnShape(ops, p.sec, para, roomOf(ops, p.sec)) }, ops.doc.getSectionCount() > 1, false, !!sel);
        editor.focus();
        if (!r) break;
        if (r.scope === 'here' && !editor.onlyBody('단을 나눌', false)) break;
        editor.edit((c) => { const [a, b] = sel || [c, c], q = setColumns(ops, p.sec, r, c.cell ? { ...c, para } : a, b); if (r.count > 1 || r.shaped) setColumnShapes(ops, p.sec, c.cell ? para : q.para, r.shape, r.scope); return c.cell ? c : q; });
        break;
      }
      case 'multicol': if (editor.onlyBody('다단을 나눌', false)) { editor.edit((c) => splitColumns(editor.ops, c)); editor.focus(); } break;
      case 'colbreak': editor.columnBreak(); editor.focus(); break;
      case 'textbox': case 'rectangle': case 'ellipse': case 'line': case 'arc': case 'sector': case 'chord': case 'polygon': case 'curve': case 'free': case 'link-straight': case 'link-bent': case 'link-curved': editor.draw(cmd); break;
      case 'shape': {
        const r = (from || panel).getBoundingClientRect();
        tables.menu([['rectangle', '네모(R)', '', 'rectangle'], ['ellipse', '타원(E)', '', 'ellipse'], ['line', '선(L)', '', 'line'], null, ['arc', '호(A)', '', 'arc'], ['sector', '부채꼴(S)', '', 'sector'], ['chord', '활꼴(H)', '', 'chord'], ['polygon', '다각형(P)', '', 'polygon'], ['curve', '곡선(C)', '', 'curve'], ['free', '자유선(F)', '', 'free'], null, ['link-straight', '곧은 연결선(K)', '', 'linkstraight'], ['link-bent', '꺾인 연결선(N)', '', 'linkbent'], ['link-curved', '굽은 연결선(V)', '', 'linkcurved'], null, ['textbox', '글상자(B)', 'Ctrl+N, B', 'textbox'], ...(firstLook('rectangle') ? [null, [() => { forgetLook(); notify('새 도형의 모양을 처음으로 되돌렸습니다.'); }, '처음 모양 되돌리기(Q)']] : [])], r.left, r.bottom + 2);
        break;
      }
      case 'sort': {
        const what = editor.sortable();
        if (!what) { notify('문단이나 표의 줄을 둘 이상 고르십시오.'); break; }
        const g = what === 'cells' && editor.cells.region();
        const r = await sortDialog(dialog, g ? Array.from({ length: g.c1 - g.c0 + 1 }, (_, i) => [g.c0 + i, `${g.c0 + i + 1}번째 칸`]) : null, what === 'paras' ? editor.pickedTexts() : []);
        if (r) editor.sort(r);
        break;
      }
      case 'letters': case 'letters-china': {
        if (!editor.hasText()) { notify('바꿀 글을 고르십시오.'); break; }
        const how = await changeDialog(dialog, { china: hasHanVariant(), first: cmd === 'letters-china' && hasHanVariant() ? 'trad' : null });
        if (how === 'simp' || how === 'trad') { try { editor.changeText(await hanVariant(editor.pickedTexts().join(''), how === 'simp')); } catch (e) { console.error(e); notify('간체와 번체를 바꾸지 못했습니다.'); } } else if (how) editor.changeText(how);
        break;
      }
      case 'codes': {
        const list = codesIn(editor.ops);
        if (!list.length) { notify('지울 조판 부호가 없습니다.'); break; }
        const kinds = await codesDialog(dialog, list);
        editor.focus();
        if (kinds?.length) editor.eraseCodes(kinds);
        break;
      }
      case 'size-up': editor.growFont(1); break;
      case 'size-down': editor.growFont(-1); break;
      default:
        if (cmd.startsWith('align-')) editor.setPara({ alignment: cmd.slice(6) });
    }
  }

  /** 많이 쓰는 쪽 여백. 지금 것에 표시하고, 맨 아래에서 직접 적는 창을 연다 */
  function marginMenu(from, d) {
    const r = from.getBoundingClientRect(), row = (k, name, say) => [`margins-${k}`, `${sameMargins(d, MARGINS[k]) ? '✓' : ''}${name}`, say, 'margins'];
    tables.menu([row('normal', '보통', '위 20, 아래 15, 좌우 30mm'), row('narrow', '좁게', '위아래 10, 좌우 15mm'), row('wide', '넓게', '위 30, 아래 25, 좌우 40mm'), null, ['pagesetup', '직접 적기…', 'F7', 'pagesetup']], r.left, r.bottom + 2);
  }
  function changePage(sec, props, all = false, grid = undefined) {
    editor.focus();
    editor.edit((c) => { if (!setPage(editor.ops, sec, props, all)) throw new Error('여백이 너무 커서 글이 들어갈 자리가 없습니다'); if (grid !== undefined) setLineGrid(editor.ops, sec, grid, all); return c; });
  }

  // ---------------- 서식 줄 ----------------
  $('fb-style').addEventListener('change', (e) => { if (word) { word.setStyle(e.target.value); word.focus(); return; } const id = Number(e.target.value); if (id >= 0) now().setStyle(id); });
  // 크기와 줄 간격: 단추와 펼치는 목록이 있는 숫자 칸(ui/number-box.js)
  bar.querySelector('.fb-size').innerHTML = numberInner({ id: 'fb-size', min: 1, max: 4096, step: 'any', 'aria-label': '글자 크기(pt)', title: '글자 크기 (Alt+Shift+E 크게, Alt+Shift+R 작게)' }, { unit: 'pt', list: SIZES, by: 1 });
  bar.querySelector('.fb-ls .nb').innerHTML = numberInner({ id: 'fb-linespacing', min: 50, max: 500, step: 1, 'aria-label': '줄 간격(%)', title: '줄 간격 (%)' }, { unit: '%', list: LINE_SPACINGS, by: 10 });
  const size = $('fb-size');
  // 고른 글의 크기가 서로 다르면 저마다 한 단계씩
  size.addEventListener('nb-blank', (e) => { e.preventDefault(); now().growFont?.(e.detail); });
  bar.addEventListener('nb-take', () => now().focus());
  const applySize = () => { const v = parseFloat(size.value); if (v > 0) now().setSize(v); };
  size.addEventListener('change', applySize);
  size.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); applySize(); now().focus(); } if (e.key === 'Escape') now().focus(); });
  // 색 단추: 왼쪽은 밑줄로 보이는 색을 바로 입히고, 오른쪽 화살표는 색판을 연다(한글과 같음)
  const ink = { text: '#000000', mark: '#ffff00' };
  const setText = (c) => { ink.text = c; $('fb-color-apply').style.setProperty('--swatch', c); now().setChar({ textColor: c }); };
  const setMark = (c) => { if (c) { ink.mark = c; $('fb-mark-apply').style.setProperty('--swatch', c); } now().setChar({ shadeColor: c || '#ffffff' }); };
  const refocus = () => now().focus();
  $('fb-color-apply').addEventListener('click', () => setText(ink.text));
  $('fb-color').addEventListener('click', () => openColorPop($('fb-color'), { value: last.char?.textColor, onPick: setText, onClose: refocus }));
  $('fb-mark-apply').addEventListener('click', () => setMark(ink.mark));
  $('fb-mark').addEventListener('click', () => openColorPop($('fb-mark'), { value: ink.mark, none: '형광펜 지우기', onPick: setMark, onClose: refocus }));
  const ls = $('fb-linespacing');
  const applyLs = () => { const v = parseInt(ls.value, 10); if (v >= 50 && v <= 500) now().setPara({ lineSpacing: v, lineSpacingType: 'Percent' }); else notify('줄 간격은 50%부터 500%까지 넣을 수 있습니다.'); };
  ls.addEventListener('change', applyLs);
  ls.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); applyLs(); now().focus(); } if (e.key === 'Escape') now().focus(); });
  // 글꼴 묶음: '대표'는 모든 글자, 나머지는 그 언어의 글꼴만 보여 주고 바꾼다
  const fontLang = () => Number($('fb-lang').value);
  $('fb-lang').addEventListener('change', () => { render(now().state()); now().focus(); });

  // 글꼴 칸: 원래 이름 + (이 PC에 없어 대신 그리면) '대체'·'비슷' 표시. 눌러서 고르거나 이름을 적는다.
  const fontBtn = $('fb-font');
  const fontPop = $('fb-font-pop');
  const fontInput = $('fb-font-input');
  const fontList = $('fb-font-list');
  // 엔진은 글꼴을 주는 순간 글자 폭을 재므로, 이름으로 바로 못 찾는 글꼴은 이 PC에서 먼저 찾아 놓고 준다.
  // 이 PC에 없으면 대체 글꼴을 불러온다. 문서에는 고른 이름을 그대로 적는다.
  async function prepareFont(name) {
    if (word || !name || fontCtx.subs.has(name) || fontInstalled(name)) return;
    await loadLocalFonts([name]);
    if (fontInstalled(name) || !useSubst()) return;
    try { await (await import('../font-subst.js')).loadSubstitutes([name]); } catch (e) { console.warn('대체 글꼴', name, e); }
    noteFonts();
  }
  async function applyFont(name) {
    await prepareFont(name);
    now().setFont(name, fontLang());
  }
  /** 언어마다 글꼴을 정해 둔 묶음을 한 번에 입힌다 */
  async function applyFontSet({ fonts }) {
    for (const f of new Set(fonts)) await prepareFont(f);
    editor.setChar({ langs: { fontNames: fonts } }); editor.focus();
  }
  const mySets = () => (word ? [] : fontSets(spelling?.get?.('font.sets')));
  const fontNames = () => { const hide = new Set(spelling?.get?.('font.hide') || []); return listFonts(docFonts).filter((n) => !hide.has(n) || docFonts.includes(n)); };
  const pickFont = (name, set) => { const s = set && mySets().find((x) => x.name === name); return s ? applyFontSet(s) : applyFont(name); };
  let listCtx = fontCtx; // 목록의 '대체'·'비슷' 표시: 문서에 아직 안 쓴 글꼴도
  function noteFonts() {
    const out = fontNames().filter((n) => !fontInstalled(n));
    const subs = new Map(fontCtx.subs);
    if (useSubst()) for (const n of out) if (!subs.has(n) && substituteOf(n)) subs.set(n, substituteOf(n));
    listCtx = { subs, missing: out };
  }
  function fillFontList(filter = '') {
    const names = findFonts(fontNames(), filter), q = filter.trim().toLowerCase(), sets = mySets().filter((s) => s.name.toLowerCase().includes(q));
    fontList.innerHTML = sets.map((s) => `<li role="option" tabindex="-1" data-font="${esc(s.name)}" data-set title="${esc([...new Set(s.fonts)].join(', '))}">${esc(s.name)}<small>대표</small></li>`).join('') + names.map((n, k) => `<li role="option" tabindex="-1" data-font="${esc(n)}" id="fb-font-o${k}">${fontLabel(n, listCtx)}${docFonts.includes(n) ? '<small>문서</small>' : ''}</li>`).join('');
    if (!fontList.innerHTML) fontList.innerHTML = '<li class="empty">찾는 글꼴이 없습니다.</li>';
  }
  function openFontPop(open = fontPop.hidden) {
    fontPop.hidden = !open;
    fontBtn.setAttribute('aria-expanded', String(open));
    if (open) {
      fontInput.value = '';
      noteFonts();
      fillFontList();
      fontInput.focus();
    }
  }
  fontBtn.addEventListener('click', (e) => { e.stopPropagation(); if (needEditor()) openFontPop(); });
  fontInput.addEventListener('input', () => fillFontList(fontInput.value));
  fontInput.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'Escape') { openFontPop(false); now().focus(); }
    if (e.key === 'ArrowDown') { e.preventDefault(); fontList.querySelector('li[data-font]')?.focus(); }
    if (e.key === 'Enter') {
      e.preventDefault();
      const first = fontList.querySelector('li[data-font]');
      const name = fontInput.value.trim() && !(first && first.dataset.font.toLowerCase() === fontInput.value.trim().toLowerCase()) ? fontInput.value.trim() : first?.dataset.font;
      if (name) { openFontPop(false); pickFont(name, !!first?.hasAttribute('data-set') && first.dataset.font === name); }
    }
  });
  fontList.addEventListener('click', (e) => { const li = e.target.closest('li[data-font]'); if (li) { openFontPop(false); pickFont(li.dataset.font, li.hasAttribute('data-set')); } });
  fontList.addEventListener('keydown', (e) => {
    const li = e.target.closest('li[data-font]');
    if (!li) return;
    if (e.key === 'Enter') { e.preventDefault(); openFontPop(false); pickFont(li.dataset.font, li.hasAttribute('data-set')); }
    if (e.key === 'ArrowDown') { e.preventDefault(); (li.nextElementSibling || li).focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); (li.previousElementSibling || fontInput).focus(); }
    if (e.key === 'Escape') { openFontPop(false); now().focus(); }
  });
  document.addEventListener('pointerdown', (e) => { if (!fontPop.hidden && !fontPop.contains(e.target) && !fontBtn.contains(e.target)) openFontPop(false); });

  // 글쇠(입력칸에서): Alt+L 글자 모양, Alt+T 문단 모양, F6 스타일, Alt+C 모양 복사, Ctrl+N T 표, Ctrl+N I 그림 (한글과 같은 글쇠)
  let chordN = 0;
  editor.ta.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    const code = /^Key([A-Z])$/.exec(e.code || '')?.[1]?.toLowerCase();
    if (chordN && Date.now() - chordN < 2500 && code) {
      chordN = 0;
      e.preventDefault(); e.stopPropagation();
      const inTable = editor.caret?.cell && { a: 'table-split', z: 'table-join', f: 'calc', c: 'table-caption', k: 'cell-props' }[code];
      const go = (cmd) => editor.afterIme(e, () => run(cmd));
      if (code === 't') go('table'); else if (code === 'i') go('picture'); else if (code === 'b') go('textbox');
      else if (code === 'k' && (editor.objects.sel || editor.cells.block?.object)) go('object-props');
      else if (code === 'c' && editor.objects.sel) go('object-caption');
      else if (inTable) go(inTable);
      else if (code === 'k' && linkAt(editor.ops, editor.caret)) go('link');
      else if (code === 'm') go('equation');
      else if (code === 'g') go('pagesetup');
      else if ({ n: 1, e: 1, h: 1, p: 1, s: 1 }[code]) go({ n: 'footnote', e: 'endnote', h: 'header', p: 'pagenum', s: 'pagehide' }[code]);
      else {
        if (e.key === 'Process') editor.cancelIme();
        const name = { l: '문단 띠', c: '캡션 넣기', o: 'OLE 개체', d: '호환 문서', k: '고치기(교정)', a: '표 나누기', z: '표 붙이기', f: '표 계산식' }[code];
        if (name) editor.notify(`${name}(Ctrl+N ${code.toUpperCase()})은(는) 아직 지원하지 않습니다.`);
      }
      return;
    }
    chordN = 0;
    if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && code && { l: 1, t: 1, c: 1, i: 1, m: 1 }[code]) {
      e.preventDefault(); e.stopPropagation();
      editor.afterIme(e, () => run({ l: 'charshape', t: 'parashape', c: 'brush', i: 'phrase', m: 'merge' }[code]));
    } else if (e.key === 'F3' && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) { e.preventDefault(); e.stopPropagation(); run('phrases'); }
    else if (e.key === 'F6' && !e.ctrlKey && !e.altKey) { e.preventDefault(); e.stopPropagation(); run('style'); }
    else if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && code === 'n') { e.preventDefault(); e.stopPropagation(); chordN = Date.now(); status('Ctrl+N 다음 글쇠: T 표, I 그림, B 글상자, M 수식, N 각주, E 미주, H 머리말, P 쪽 번호, S 감추기 · 표 안에서 F 계산식, A 표 나누기, Z 표 붙이기, C 캡션, K 표/셀 속성'); }
  }, true);

  // ---------------- 상태 → 단추 ----------------
  let mixedTimer = 0;
  function render(s) {
    const on = !!s.enabled;
    track.show();
    bar.classList.toggle('off', !on);
    for (const el of bar.querySelectorAll('button, select, input')) el.disabled = !on;
    for (const box of [panel, ...more]) for (const el of box.querySelectorAll('button[data-ed]:not([data-ed="find"]):not([data-ed="replace"]):not([data-ed="labels"]):not([data-ed="manuscript"]):not([data-ed="madang"])')) el.disabled = (el.dataset.ed !== 'write-password' || !!s.word || !editor.adapter?.writeClosed) && !on || (!!s.word && !WORD_CMDS.has(el.dataset.ed));
    for (const el of tablePanel.querySelectorAll('button[data-ed]')) el.disabled = !!s.word && !WORD_CMDS.has(el.dataset.ed);
    document.body.classList.toggle('od-word', !!s.word);
    if (!on) return;
    $('fb-lang').disabled = !!s.word;
    if (s.word) for (const b of bar.querySelectorAll('button[data-ed]')) b.disabled = !WORD_CMDS.has(b.dataset.ed);
    const c = s.char || {}, p = s.para || {};
    $('fb-undo').disabled = !s.canUndo;
    $('fb-redo').disabled = !s.canRedo;
    for (const k of ['bold', 'italic', 'underline', 'strikethrough']) {
      const b = bar.querySelector(`[data-ed="${k}"]`);
      b.setAttribute('aria-pressed', String(!!c[k]));
    }
    for (const b of bar.querySelectorAll('[data-ed^="align-"]')) b.setAttribute('aria-pressed', String(b.dataset.ed === `align-${p.alignment}`));
    if (document.activeElement !== size) size.value = c.fontSize ? String(Math.round(c.fontSize) / 100) : '';
    if (document.activeElement !== ls) ls.value = p.lineSpacingType === 'Percent' && p.lineSpacing ? String(Math.round(p.lineSpacing)) : '';
    ls.title = p.lineSpacingType && p.lineSpacingType !== 'Percent' ? `줄 간격: ${p.lineSpacingType === 'Fixed' ? '고정 값' : p.lineSpacingType} ` : '줄 간격 (%)';
    const name = (s.word || fontLang() < 0 ? c.fontFamily : c.fontFamilies?.[fontLang()]) || '';
    fontBtn.innerHTML = name ? fontLabel(name, fontCtx) : '<span class="font-label"><span class="font-name">글꼴</span></span>';
    fontBtn.title = name ? `글꼴: ${name}${fontTip(name, fontCtx) ? `\n${fontTip(name, fontCtx)}` : ''}` : '글꼴';
    // 스타일
    if (word && word.adapter && $('fb-style').dataset.names !== namesOf(word)) fillStyles();
    const st = $('fb-style');
    if (s.style && document.activeElement !== st) st.value = String(s.style.id);
    st.disabled = !s.style;
    // 고른 곳의 크기나 줄 간격이 서로 다르면 칸을 비운다(한글과 같음). 끄는 동안 느려지지 않게 잠깐 뒤에
    clearTimeout(mixedTimer);
    if (!s.word && (editor.selection() || editor.cells.block)) mixedTimer = setTimeout(() => {
      if (word) return;
      if (document.activeElement !== size && editor.mixed('char').has('fontSize')) size.value = '';
      if (document.activeElement !== ls && editor.mixed('para').has('lineSpacing')) ls.value = '';
    }, 60);
  }

  const namesOf = (w) => w.adapter.info.styles.map((x) => x.join('\t')).join('\n');
  function fillStyles() {
    const st = $('fb-style');
    st.dataset.names = word ? namesOf(word) : '';
    const list = word ? word.adapter.info.styles.map(([id, name]) => ({ id, name })) : editor.ops ? editor.ops.styles() : [];
    st.innerHTML = list.filter((x) => x.type === 0 || x.type == null).map((x) => `<option value="${esc(x.id)}">${esc(styleLabel(x.name, x.englishName))}</option>`).join('');
  }

  // ---------------- 대화상자 ----------------
  const dialog = (title, body, opts) => openDialog(editor, title, body, opts);

  async function charDialog() { const v = await askChar(editor.state().char || {}, '글자 모양', { mixed: editor.mixed('char') }); if (v && Object.keys(v).length) editor.setChar(v); }
  async function askChar(c, title, more = { style: true }) {
    const v = await charShapeDialog(dialog, c, { title, fonts: fontNames(), ...more });
    for (const f of new Set([v?.fontName, ...(v?.langs?.fontNames || [])])) if (f) await prepareFont(f);
    return v;
  }
  async function paraDialog(tab = null) { const v = await askPara(editor.state().para || {}, '문단 모양', { mixed: editor.mixed('para'), tab }); if (!v) return; const { head, ...rest } = v; if (Object.keys(rest).length) editor.setPara(rest); if (head) formats.setKind(head); }
  const askPara = (p, title, more = { style: true }) => paraShapeDialog(dialog, p, { title, ...more });

  function pickPicture() {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.png,.jpg,.jpeg,.gif,.bmp';
    inp.onchange = async () => {
      const f = inp.files && inp.files[0];
      if (!f) return;
      await editor.insertPicture(new Uint8Array(await f.arrayBuffer()), f.name);
      editor.focus();
    };
    inp.oncancel = () => editor.focus();
    inp.click();
  }


  const tables = setupTables({ editor, notify, dialog, run, saveImage, more: () => [...(autos.composeAt()?.v.kind === 'ruby' ? [['ruby-edit', '덧말 고치기(E)…', '', 'ruby'], null] : []), ...inserts.menu()] });
  const words2 = setupWord({ viewer, notify, onChange: (i) => { onDocChanged(i); spell.changed(); }, onState: (s) => { if (!word) return; last = s; render(s); onTable(!!s.inCell); onCaret(); }, run: (c) => run(c), menu: (...a) => tables.menu(...a), marginMenu, fontNames, prepareFont });
  const spell = editor.spell = words2.word.spell = setupSpell({ editor, word: words2.word, notify, head: (type) => run(type === 'Bullet' ? 'bullet' : 'numbering'), ...spelling });
  const inserts = setupInsert({ editor, notify, dialog, openUrl, file: docFile, openFile: openLinked, pickFile });
  const autos = setupAuto({ editor, notify, dialog, openMenu: (list, x, y) => tables.menu(list, x, y), file: docFile });
  editor.placeStore = placeStore(docFile);
  editor.onForm = autos.pressForm;
  const pictures = setupPicture({ editor, notify, dialog, engine: async () => { const [{ HwpDocument }, { initHwp }, { makeBlank }] = await Promise.all([import('@rhwp/core'), import('../hwp-doc.js'), import('../sample.js')]); await initHwp(); return { HwpDocument, blank: await makeBlank('hwpx') }; } });
  const longs = setupLong({ editor, notify, dialog });
  const cites = setupCite({ editor, notify, dialog, pickFiles });
  const words = setupWords({ editor, notify, dialog, get: spelling?.get });
  const repeats = setupRepeat({ editor, notify, dialog, openDoc, busy });
  const putLicense = setupLicense({ editor, notify, dialog });
  const videos = setupVideo({ editor, notify, dialog, pickFiles, openUrl });
  const track = setupTrack({ editor, notify, status, dialog, openDoc, busy, tabs });
  const protect = setupProtect({ editor, notify, dialog, openDoc, busy, tabs, password, writePassword });
  editor.onEquation = (p, side) => words.openAt(p, side);
  const formats = setupFormat({ editor, notify, dialog, askChar, askPara, fontNames, prepareFont, docInfo, onStyles: fillStyles });
  editor.onLink = async (p) => (await inserts.follow(p)) || longs.follow(p);
  editor.memoMarks = new MemoMarks(editor, (m) => { if (needEditor()) inserts.memo(m); });
  const macros = setupMacro({ editor, dialog, notify, roots: [panel, ...more, tablePanel, bar], status, onRecord: (n) => {
    const b = document.querySelector('[data-ed="macro-rec"]'); b.setAttribute('aria-pressed', String(n >= 0)); b.querySelector('span').textContent = n < 0 ? '매크로 기록' : '기록 중지';
    if (n >= 0) status(`매크로 기록 중 · ${n}단계 (중지: Alt+Shift+X)`);
  } });
  applyIcons(panel); more.forEach((el) => applyIcons(el));
  applyIcons(tablePanel);
  applyIcons(bar);
  render({ enabled: false });

  return {
    editor,
    spell,
    shelf: pictures.shelf,
    staleToc: () => (word ? '' : longs.stale()),
    run,
    dialog,
    menu: (items, x, y) => tables.menu(items, x, y),
    /** 파일을 끌고 있는 동안 들어갈 자리를 보이고, 끝나면 거둔다 */
    dragTo(x, y) { (word || editor).dragTo(x, y); },
    dragEnd(dropped) { (word || editor).dragEnd(dropped); },
    /** 끌어다 놓은 그림·동영상·소리를 놓은 자리에 넣는다. files: [{ name, read(most) }], x·y는 화면 자리 */
    async dropFiles(files, x, y) {
      if (word) { word.dragTo(x, y); word.dragEnd(true); for (const f of files) { if (!needEditor()) return; await word.insertPicture(await f.read(MOST)); } word.focus(); return; }
      if (!needEditor()) return;
      editor.caretAt(x, y);
      for (const f of files) {
        let bytes; try { bytes = await f.read(MOST); } catch (e) { notify(e?.tooBig ? `${f.name}: ${e.message}` : `${f.name} 파일을 읽지 못했습니다.`); continue; }
        if (isPicture(f.name)) await editor.insertPicture(bytes, f.name); else await videos.put({ name: f.name, bytes });
      }
      editor.focus();
    },
    /** 지금 구역의 편집 용지에서 몇 가지만 바꾼다. now: pageDef를 받아 바꿀 값을 준다 */
    changePage: (now) => { const { sec } = editor.caret; changePage(sec, now(pageDef(editor.ops, sec))); },
    fontNames,
    prepareFont,
    /** 탭을 바꾸거나 문서를 열고 닫을 때. adapter가 한글 문서가 아니면 null. flags: hwpFlags 결과 */
    async attach(adapter, flags = null) {
      editor.attach(adapter); longs.reset(); spell.attach();
      bar.hidden = !adapter; // 서식 도구 줄(글꼴·크기·정렬)은 한글 문서가 열려 있으면 늘 보인다
      if (!adapter) { docFonts = []; editor.enable(false); return; }
      adapter.readOnlyReason = flags?.distributed ? '배포용 문서는 고칠 수 없습니다.' : adapter.writeClosed ? '고치려면 보안 › 쓰기 암호에서 암호를 넣으십시오.' : null;
      if (flags?.trackChanges || editor.ops?.tracked) status('변경 기록이 있는 문서입니다');
      docFonts = adapter.usedFonts ? adapter.usedFonts() : [];
      try {
        const { substituted } = await import('../font-subst.js');
        fontCtx = { subs: substituted, missing: adapter.missingFonts ? adapter.missingFonts() : [] };
      } catch { fontCtx = { subs: new Map(), missing: [] }; }
      fillStyles();
      // 한글 문서는 열면 바로 고칠 수 있다(0.3.1 의견: '편집' 탭은 도구 모음일 뿐, 켜고 끄는 스위치가 아님).
      // 배포용·암호 문서는 조용히 보기만 하고, 고치려 하면 그 까닭을 알린다.
      editor.enable(!adapter.readOnlyReason);
      spell.attach();
    },
    word: words2.word,
    /** 워드 문서를 열거나 떠날 때(null) */
    async attachWord(adapter) {
      const was = word;
      word = adapter ? words2.word : null;
      words2.word.attach(adapter); spell.attach();
      if (!adapter) { if (was) render({ enabled: false }); return; }
      bar.hidden = false;
      docFonts = adapter.info.fonts || [];
      try { const { substituted } = await import('../font-subst.js'); fontCtx = { subs: substituted, missing: docFonts.filter((n) => !fontInstalled(n)) }; } catch { /* 표시만 */ }
      if (word) { fillStyles(); render(word.state()); }
    },
    /** 도구 모음 탭을 바꿀 때. 편집은 탭과 상관없이 늘 켜져 있고, 다른 탭으로 가면 글꼴 목록만 닫는다 */
    setActive(on) {
      if (!on) openFontPop(false);
      return editor.enabled;
    },
    /** 글꼴을 새로 불러온 뒤 '대체' 표시를 다시 */
    refreshFonts(adapter) {
      if (!adapter || adapter !== editor.adapter) return;
      editor.ops?.layoutChanged(); spell.changed();
      import('../font-subst.js').then(({ substituted }) => { fontCtx = { subs: substituted, missing: adapter.missingFonts() }; render(last); }).catch(() => {});
    },
  };
}
