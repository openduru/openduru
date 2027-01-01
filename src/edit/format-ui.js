// '서식' 탭과 찾아가기·골라 붙이기·통계의 일: 창을 열고, 고른 대로 문서를 고친다
import { at } from './doc-ops.js';
import * as D from './format-dialogs.js';
import * as F from './format-ops.js';
import { moveParagraphs } from './text-tools.js';
import { lineIndex, pageStart, controlKinds, nextControl, nextStyle } from './find-ops.js';
import { bookmarks } from './insert-ops.js';
import * as S from './style-sets.js';
import { DocOps } from './doc-ops.js';
import { saveBytes } from '../platform.js';
import { pickFiles } from '../tools/tools-panel.js';
import { roomOf, columnShape } from './page-more.js';
import { BANDS, addBand } from './band.js';
import { APP_NAME } from '../app-name.js';

/** askChar(지금, 제목)·askPara(지금, 제목): 글자·문단 모양 창. 고친 값 | null. fontNames(): 글꼴 이름들 */
export function setupFormat({ editor, notify, dialog, askChar, askPara, fontNames, prepareFont, docInfo, onStyles }) {
  const last = { bullet: '●', number: 0 }; // 마지막에 고른 모양. 글쇠와 단추는 이것을 입힌다
  const each = (fn, opts = {}) => editor.edit((c) => { for (const [a, b] of editor.spans()) fn(a, b); return c; }, { keepSel: true, keepBlock: true, batch: true, ...opts });
  const here = () => F.headOf(editor.ops, editor.spans()[0][0]);

  function setHead(h, mode = 0, start = 1) {
    each((a, b) => {
      const { ops } = editor;
      if (h.type === 'None' || h.type === 'Outline') { F.setHead(ops, a, b, { id: 0, ...h }); return; }
      if (h.picture) { F.setHead(ops, a, b, { type: 'Bullet', id: h.pictureId ??= F.pictureBullet(ops, h.picture.bytes, h.picture.name.split('.').pop().toLowerCase()) }); return; }
      if (h.type === 'Bullet') { F.setHead(ops, a, b, { type: 'Bullet', id: F.bulletId(ops, h.char) }); return; }
      const before = F.listsBefore(ops, a), same = before.filter((id) => F.isKind(ops, id, h.index));
      const id = mode === 2 ? F.numberingId(ops, h.index, true, start) : (mode === 1 ? same[1] : null) ?? same[0] ?? F.numberingId(ops, h.index, !!before.length);
      const now = F.headOf(ops, a), rest = now.type === 'Number' && mode; // 이미 번호 문단이면 뒤따르는 문단도 함께 새 목록으로
      if (rest) F.changeList(ops, a, id);
      F.setHead(ops, a, b, { type: 'Number', id });
    });
  }
  function toggle(type) {
    if (here().type === type) setHead({ type: 'None' });
    else setHead(type === 'Bullet' ? { type, char: last.bullet } : { type, index: last.number });
  }
  async function heads(tab) {
    const { ops } = editor, h = here(), a = editor.spans()[0][0];
    const r = await D.headDialog(dialog, { ...h, char: h.type === 'Bullet' ? F.bulletOf(ops, h.id) : null, index: h.type === 'Number' ? F.numberingIndex(ops, h.id) : -1, kind: h.type === 'Number' ? F.numberingKind(ops, h.id) : null, lists: F.listsBefore(ops, a).length }, tab, async () => (await pickFiles({ exts: ['png', 'jpg', 'jpeg', 'gif', 'bmp'], multiple: false, title: '글머리표 그림 고르기', label: '그림' }))[0]);
    if (!r) return;
    if (r.type === 'Bullet' && r.char) last.bullet = r.char;
    if (r.type === 'Number') last.number = r.index;
    setHead(r, r.mode, r.start);
  }
  function level(d) {
    let n = 0;
    each((a, b) => { n += F.stepLevel(editor.ops, a, b, d); });
    if (!n) notify(here().type === 'None' ? '글머리표나 문단 번호가 있는 문단에서만 쓸 수 있습니다.' : d > 0 ? '가장 아래 수준입니다.' : '가장 위 수준입니다.');
  }
  function restart() {
    const h = here();
    if (h.type !== 'Number') { notify('문단 번호가 있는 문단에서만 쓸 수 있습니다.'); return; }
    const k = F.numberingKind(editor.ops, h.id) ?? 0;
    each((a) => F.changeList(editor.ops, a, F.numberingId(editor.ops, k, true, 1)));
  }

  async function dropcap() {
    if (!editor.onlyBody('첫 글자를 장식할', false)) return;
    if (editor.selection()) { notify('고른 것을 풀고 문단에 커서를 두십시오.'); return; }
    const { ops } = editor, c = at(editor.caret, editor.caret.para, 0), now = F.dropCap(ops, c);
    if (!now && !/^[^\s\uFFFC]/.test(ops.text(c, 0, 1))) { notify('글자로 시작하는 문단에서만 쓸 수 있습니다.'); return; }
    const r = await D.dropCapDialog(dialog, now, ops.charProps(c)?.fontFamily || '', fontNames());
    if (!r || (!r.shape && !now)) return;
    await prepareFont(r.font);
    editor.edit(() => { if (r.shape) F.setDropCap(ops, c, r); else F.removeDropCap(ops, c); return c; }, { table: true });
  }

  async function band() {
    if (!editor.onlyBody('문단 띠를 넣을', false)) return;
    if (editor.caret.cell) { notify('문단 띠는 본문에만 넣을 수 있습니다.'); return; }
    const r = await D.bandDialog(dialog, BANDS);
    if (r) editor.edit((c) => addBand(editor.ops, c, BANDS[r.i], bandRoom(c), r.part), { table: true });
  }
  /** 커서가 든 단의 글 너비(HU) */
  function bandRoom(c) {
    const { ops } = editor, all = roomOf(ops, c.sec), n = JSON.parse(ops.doc.getColumnDefAt(c.sec, c.para)), s = columnShape(ops, c.sec, c.para, all);
    return s.widths.length ? Math.min(...s.widths) : n.columnCount > 1 ? Math.floor((all - n.spacing * (n.columnCount - 1)) / n.columnCount) : all;
  }

  // ---------------- 스타일 ----------------
  const paraStyles = () => editor.ops.styles().filter((s) => s.type === 0 || s.type == null);
  async function styles() {
    let pick = editor.ops.styleAt(editor.caret)?.id ?? 0;
    for (;;) {
      const list = paraStyles(), r = await D.stylesDialog(dialog, list, pick, (id) => F.styleDetail(editor.ops, id), editor.ops.styleAt(editor.caret)?.id);
      if (!r) return;
      pick = r.id;
      if (r.act === 'apply') { editor.setStyle(r.id); return; }
      if (r.act === 'delete') { if (editor.edit((c) => { F.deleteStyle(editor.ops, r.id); return c; })) onStyles(); pick = 0; continue; }
      if (r.act === 'para' || r.act === 'char') { // 목록에서 바로 모양만 고친다
        const s = list.find((x) => x.id === r.id), now = F.styleDetail(editor.ops, r.id);
        const v = r.act === 'char' ? await askChar(now.charProps, `글자 모양: ${s.name}`) : await askPara(now.paraProps, `문단 모양: ${s.name}`);
        if (v && Object.keys(v).length) editor.edit((c) => { F.changeStyle(editor.ops, s.id, { name: s.name, englishName: s.englishName, next: s.nextStyleId }, r.act === 'char' ? editor.ops.expandLangs(v, now.charProps) : null, r.act === 'para' ? v : null); return c; }, { table: true });
        continue;
      }
      if (r.act === 'up' || r.act === 'down') {
        const to = r.id + (r.act === 'up' ? -1 : 1);
        if (editor.edit((c) => (editor.ops.doc.moveStyle(r.id, to) ? c : false), { table: true })) { pick = to; onStyles(); }
        continue;
      }
      if (r.act === 'export') { if (await saveBytes(S.stylesToFile(S.takeStyles(editor.ops)), '내 스타일.json')) notify('스타일을 파일로 저장했습니다.'); continue; }
      if (r.act === 'import') { await importStyles(); continue; }
      if (r.act === 'sets') { if (await styleSets()) return; continue; }
      const id = await editStyle(r.act === 'new' ? null : list.find((s) => s.id === r.id), list);
      if (id != null) pick = id;
    }
  }
  async function importStyles() {
    const [file] = await pickFiles({ exts: ['json', 'hwpx', 'hwp'], multiple: false, title: '스타일 파일이나 한글 문서 고르기', label: '스타일·한글 문서' });
    if (!file) return;
    let items = null, doc = null;
    try {
      if (/\.json$/i.test(file.name)) items = S.stylesFromFile(file.bytes);
      else { doc = new editor.ops.doc.constructor(file.bytes); items = S.takeStyles(new DocOps(doc)); }
    } catch (e) { console.warn('스타일', e); notify(/\.json$/i.test(file.name) ? e.message : '스타일을 읽지 못했습니다.'); return; } finally { doc?.free(); }
    const r = items.length ? await D.importStylesDialog(dialog, items, paraStyles().map((s) => s.name)) : null;
    if (!r?.items.length) return;
    let n = null;
    editor.edit((c) => { n = S.giveStyles(editor.ops, r.items, r.same); return n.added + n.changed ? c : false; }, { table: true });
    if (n) { onStyles(); notify(`스타일 ${n.added}개를 더하고 ${n.changed}개를 바꿨습니다.`); }
  }
  async function styleSets() {
    const id = await D.styleSetsDialog(dialog, S.SETS), set = S.SETS.find((s) => s.id === id);
    if (!set) return false;
    let n = 0;
    editor.edit((c) => { n = S.wearSet(editor.ops, set); return n ? c : false; }, { table: true });
    onStyles(); notify(n ? `스타일 ${n}개를 바꿨습니다.` : '바탕글이나 개요 스타일이 없습니다.');
    return true;
  }
  /** old가 없으면 커서 자리의 모양으로 새로 만든다. 만든(고친) 번호 | null */
  async function editStyle(old, list) {
    const { ops } = editor, base = old ? F.styleDetail(ops, old.id) : { charProps: ops.charProps(editor.caret), paraProps: ops.paraProps(editor.caret) };
    let name = '새 스타일'; for (let i = 2; list.some((x) => x.name === name); i++) name = `새 스타일 ${i}`;
    let s = old ? { id: old.id, name: old.name, englishName: old.englishName, next: old.nextStyleId === old.id ? null : old.nextStyleId } : { name, englishName: '', next: null };
    let char = old ? {} : keepChar(base.charProps), para = old ? {} : keepPara(base.paraProps);
    for (;;) {
      const now = { charProps: { ...base.charProps, ...char, fontFamily: char.fontName || base.charProps.fontFamily }, paraProps: { ...base.paraProps, ...para } };
      const r = await D.styleDialog(dialog, old ? '스타일 고치기' : '스타일 추가하기', s, list, now, !old);
      if (!r) return null;
      s = { ...s, ...r };
      if (r.act === 'char') { const v = await askChar(now.charProps, `글자 모양: ${s.name}`); if (v) { if (v.fontName || v.langs?.fontNames) { delete char.fontName; delete char.fontIds; } char = { ...char, ...ops.expandLangs(v, now.charProps) }; } continue; }
      if (r.act === 'para') { const v = await askPara(now.paraProps, `문단 모양: ${s.name}`); if (v) para = { ...para, ...v }; continue; }
      let id = old?.id ?? null;
      if (!editor.edit((c) => { if (old) F.changeStyle(ops, old.id, s, char, para); else id = F.createStyle(ops, s, char, para); return c; }, { table: true })) return null;
      onStyles();
      return id;
    }
  }
  const keepChar = (c) => ({ fontName: c.fontFamily, fontSize: c.fontSize, ratios: c.ratios, spacings: c.spacings, bold: !!c.bold, italic: !!c.italic, underline: !!c.underline, underlineType: c.underlineType || 'None', textColor: c.textColor });
  const keepPara = (p) => ({ alignment: p.alignment, lineSpacingType: p.lineSpacingType, lineSpacing: p.lineSpacing, marginLeft: p.marginLeft, marginRight: p.marginRight, indent: p.indent, spacingBefore: p.spacingBefore, spacingAfter: p.spacingAfter });

  // ---------------- 문자열 ↔ 표 ----------------
  async function toTable() {
    if (!editor.onlyBody('표를 만들')) return;
    const s = editor.selection();
    if (!s) { notify('표로 바꿀 글을 고르십시오.'); return; }
    const first = editor.ops.text(at(s[0], s[0].para, 0)), r = await D.toTableDialog(dialog, !/\t| {3,}/.test(first) && first.includes(',') ? 'comma' : 'auto');
    if (r) editor.edit(() => F.textToTable(editor.ops, s[0], s[1], r), { table: true });
  }
  async function toText() {
    const c = editor.cells.pos || editor.caret;
    if (!c?.cell) { notify('글로 바꿀 표에 커서를 두십시오.'); return; }
    const mark = await D.toTextDialog(dialog);
    if (mark != null) editor.edit(() => F.tableToText(editor.ops, editor.cells.ops, c, mark), { table: true, fit: false });
  }

  // ---------------- 찾아가기·통계·골라 붙이기 ----------------
  async function goTo() {
    const { ops } = editor, lines = lineIndex(ops), marks = bookmarks(ops).filter((b) => b.pos), page = editor.caretRect?.pageIndex ?? 0;
    const r = await D.gotoDialog(dialog, { pages: ops.doc.pageCount(), page: page + 1, sections: ops.doc.getSectionCount(), sec: editor.caret.sec + 1, lines: lines.total, line: lines.of(editor.caret), marks, styles: paraStyles(), controls: controlKinds(ops) });
    if (!r) return;
    const v = r.value, lim = (n) => Math.max(1, Math.min(n, v || 1));
    const p = { page: () => pageStart(ops, lim(ops.doc.pageCount()) - 1), section: () => ({ sec: lim(ops.doc.getSectionCount()) - 1, para: 0, off: 0, cell: null }), line: () => lines.at(lim(lines.total)),
      control: () => nextControl(ops, editor.caret, v), style: () => nextStyle(ops, editor.caret, v), bookmark: () => marks[v]?.pos }[r.to]();
    if (p) editor.go(p); else notify('찾는 곳이 없습니다.');
  }
  async function pasteSpecial() {
    const got = await editor.readClipboard(), list = [];
    if (got.internal) list.push(['same', `${APP_NAME} 글`, '글자·문단 모양과 표까지 그대로']);
    const cells = editor.cellsToPaste(got);
    if (cells) for (const [v, t] of [['over', '셀: 내용만 덮어 쓰기'], ['up', '셀: 위쪽에 끼워 넣기'], ['down', '셀: 아래쪽에 끼워 넣기'], ['left', '셀: 왼쪽에 끼워 넣기'], ['right', '셀: 오른쪽에 끼워 넣기']]) list.push([`cells-${v}`, t]);
    if (cells && got.html) list.push(['html', '셀 안에 표로 넣기']);
    else if (got.html) list.push(['html', 'HTML 문서']);
    if (got.text) list.push(['text', '서식 없는 글']);
    if (got.image) list.push(['image', '그림']);
    if (!list.length) { notify('붙일 내용이 없습니다.'); return; }
    const r = await D.pasteDialog(dialog, list, { look: !!cells && !!editor.looksOf(cells) }); if (!r) return;
    if (r.kind.startsWith('cells-')) editor.pasteCells(cells, r.kind.slice(6), r.look); else await editor.pasteAs(r.kind, got, r.want);
  }

  async function nextFont(d) {
    const list = [...new Set(fontNames())], now = editor.state().char?.fontFamily, i = list.indexOf(now);
    if (!list.length) return;
    const name = list[(i + d + list.length) % list.length];
    await prepareFont(name);
    editor.setFont(name); notify(`글꼴: ${name}`);
  }
  function move(d) {
    if (editor.caret.box) { notify('본문과 표 안에서만 할 수 있습니다.'); return; }
    const s = editor.selection() || [editor.caret, editor.caret], back = editor.anchor && editor.caret === s[0];
    let r = null;
    editor.edit(() => { r = moveParagraphs(editor.ops, s[0], s[1], d); return r ? r[back ? 0 : 1] : false; }, { table: true });
    if (r && editor.selection() === null && (s[0].para !== s[1].para || s[0].off !== s[1].off)) editor.select(back ? r[1] : r[0], back ? r[0] : r[1]);
  }

  const run = {
    bullet: () => toggle('Bullet'), numbering: () => toggle('Number'), heads: () => heads(null), bullets: () => heads('bullet'), numbers: () => heads('number'),
    'level-down': () => level(1), 'level-up': () => level(-1), 'number-restart': restart, dropcap, style: styles, styles, 'style-sets': styleSets, band, text2table: toTable, table2text: toText, goto: goTo, 'paste-special': pasteSpecial,
    stats: () => docInfo('stats'),
    'font-next': () => nextFont(1), 'font-prev': () => nextFont(-1), 'para-up': () => move(-1), 'para-down': () => move(1), cellselect: () => { editor.focus(); editor.startColumn(); },
  };
  /** 문단 종류(문단 모양 창): 없음·개요·번호·글머리표와 수준 */
  function setKind({ type, level: to }) {
    if (here().type !== type) setHead(type === 'Bullet' ? { type, char: last.bullet } : type === 'Number' ? { type, index: last.number } : { type });
    if (type !== 'None') each((a, b) => { for (let k = a.para; k <= b.para; k++) { const q = at(a, k, 0), h = F.headOf(editor.ops, q); if (h.type !== 'None' && h.level !== to) F.stepLevel(editor.ops, q, q, to - h.level); } });
  }
  return { setKind, async command(cmd) { if (!run[cmd]) return false; await run[cmd](); if (!document.querySelector('.od-dlg')) editor.focus(); return true; } };
}
