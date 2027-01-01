// '쪽'·'입력' 탭의 일: 창을 열고, 고른 대로 문서를 고친다. 창은 insert-dialogs.js, 엔진 쪽은 insert-ops.js
import { at } from './doc-ops.js';
import * as D from './insert-dialogs.js';
import * as C from './chart-ops.js';
import { chartDialog, chartLookDialog } from './chart-dialog.js';
import { lookOf, setLook } from './chart-look.js';
import { artOf, setArt, addArt, artDialog } from './text-art-ui.js';
import { borderOf, setBorderOf, setSection, HEADS, wearHead, roomOf, deletePage, copyPage } from './page-more.js';
import { sectionDialog, headsDialog } from './page-dialogs.js';
import { pageNumber, setPageNumber, newNumber, pageHide, setPageHide, pageBorder, setPageBorder, splitSection, linkAt, objectLink, hrefOf, addLink, changeLink, removeLink, bookmarks, addBookmark, renameBookmark, deleteBookmark, addRuby, addOverlap, addField, fieldAt, removeField, memos, addMemo, setMemo, removeMemo, linkFile } from './insert-ops.js';

/** openUrl(주소): 기본 브라우저로 연다 */
export function setupInsert({ editor, notify, dialog, openUrl, file = () => null, openFile = null, pickFile = null }) {
  const page = () => editor.caretRect?.pageIndex ?? 0;
  /** 고른 글이 한 문단 안에 있으면 [a, b], 없으면 null, 여러 문단이면 false */
  const picked = () => { const s = editor.selection(); return s && (s[0].para === s[1].para ? s : false); };
  const pickedText = (s) => (s ? editor.ops.text(s[0], s[0].off, s[1].off - s[0].off).replace(/\uFFFC/g, '') : '');
  const wide = () => notify('한 문단 안에서만 고를 수 있습니다.');

  /** 고른 그림·도형 전체에 거는 링크 */
  async function linkObject() {
    const { ops, objects } = editor, now = objectLink(objects.props());
    const r = await D.linkDialog(dialog, { now, text: '', marks: bookmarks(ops).map((b) => b.name), pickFile, object: true });
    if (r) objects.setAll({ href: r.act === 'remove' ? '' : hrefOf(r.to) });
  }
  async function link() {
    if (editor.objects.sel) { await linkObject(); return; }
    if (!editor.onlyBody('하이퍼링크를 넣을')) return;
    const { ops } = editor, s = picked(), now = linkAt(ops, editor.caret), here = editor.caret;
    if (!now && s === false) { wide(); return; }
    const r = await D.linkDialog(dialog, { now, text: now ? '' : pickedText(s), marks: bookmarks(ops).map((b) => b.name), pickFile });
    if (!r) return;
    if (r.act === 'remove') editor.edit(() => { removeLink(ops, here, now); return here; });
    else if (now) editor.edit(() => { changeLink(ops, here, now, r.to); return here; });
    else editor.edit((c) => { const a = s ? s[0] : c, b = s ? s[1] : ops.insert(c, r.text); addLink(ops, a, b, r.to); return b; });
  }
  /** 커서의 링크를 연다. 책갈피면 그 자리로 간다 */
  async function follow(p = editor.caret) {
    const l = p.link || (p === editor.caret && editor.objects.sel ? objectLink(editor.objects.props()) : linkAt(editor.ops, p));
    if (!l) return false;
    if (l.bookmark) {
      const b = bookmarks(editor.ops).find((x) => x.name === l.bookmark);
      if (b?.pos) editor.go(b.pos); else notify(`'${l.bookmark}' 책갈피가 없습니다.`);
    } else if (!/^(https?:|mailto:)/i.test(l.uri || '')) {
      const path = openFile && linkFile(l.uri, file()?.folder || '');
      if (!path) notify('열 수 없는 링크입니다.');
      else if (await D.openLinkDialog(dialog, path)) openFile(path);
    }
    else if (await D.openLinkDialog(dialog, l.uri)) openUrl(l.uri);
    return true;
  }

  async function bookmark() {
    if (!editor.onlyBody('책갈피를 넣을')) return;
    const { ops } = editor, list = bookmarks(ops), c = editor.caret;
    const near = (pickedText(picked() || null) || ops.text(c, c.off, 12)).replace(/\uFFFC/g, '').trim().split(/\s/)[0] || '책갈피';
    let name = near; for (let i = 2; list.some((b) => b.name === name); i++) name = `${near} ${i}`;
    const r = await D.bookmarkDialog(dialog, list.map((b) => b.name), name), b = r && list[r.i];
    if (!r) return;
    if (r.act === 'add') { if (editor.edit((p) => addBookmark(ops, p, r.name) && p, { keepSel: true })) notify(`'${r.name}' 책갈피를 넣었습니다.`); }
    else if (r.act === 'go') { if (b.pos) editor.go(b.pos); else notify('갈 수 없는 책갈피입니다.'); }
    else if (r.act === 'rename') editor.edit((p) => renameBookmark(ops, b, r.name) && p);
    else if (r.act === 'remove' && !editor.edit((p) => deleteBookmark(ops, b) && p)) notify('지울 수 없는 책갈피입니다.');
  }

  async function memo(m = null) {
    const { ops } = editor, c = editor.caret;
    if (!m && !editor.onlyBody('메모를 넣을')) return;
    const inside = (x) => x.a && x.a.para === c.para && c.off >= x.a.off && c.off <= x.b.off && JSON.stringify(x.a.cell) === JSON.stringify(at(c, c.para, x.a.off).cell) && x.a.sec === c.sec;
    let s = picked();
    m = m || (!s && memos(ops).find(inside)) || null;
    if (!m) {
      if (s === false) { wide(); return; }
      if (!s) s = editor.wordAt(c);
      if (!s) { notify('메모를 달 글을 고르십시오.'); return; }
    }
    const r = await D.memoDialog(dialog, m);
    if (!r) return;
    if (r.act === 'remove') { if (!editor.edit((p) => removeMemo(ops, m.id) && p)) notify('지울 수 없는 메모입니다.'); }
    else if (m) { if (r.text !== m.text) editor.edit((p) => { setMemo(ops, m.id, r.text); return p; }); }
    else editor.edit(() => { addMemo(ops, s[0], s[1], r.author, r.text); return s[1]; });
  }

  /** 고른 칸들의 글로 차트 처음 값을 만든다. 두 칸 이상 고르지 않았으면 null */
  function fromCells() {
    const { cells } = editor, b = cells.block;
    if (!b || b.object) return null;
    const g = cells.region();
    return g && !g.loose ? C.fromRows(cells.ops.copy(b.p, g).rows) : null;
  }
  async function chart() {
    const o = editor.objects.sel;
    if (o?.kind === 'ole') { await chartValues(o); return; }
    if (!editor.onlyBody('차트를 넣을')) return;
    const c = editor.caret, path = c.cell?.path;
    if (path?.length > 1) { notify('표 안의 표에는 차트를 넣을 수 없습니다.'); return; }
    const r = await chartDialog(dialog, fromCells() || { labels: ['1월', '2월', '3월', '4월'], series: [{ name: '계열 1', values: ['4', '3', '5', '6'] }, { name: '계열 2', values: ['2', '4', '3', '5'] }] }, { draw: look });
    if (!r) return;
    // 표 안에서는 표 바로 뒤에 넣는다
    const { ops } = editor, p = path ? { sec: c.sec, para: c.cell.ppi, off: ops.objectOffset(c.sec, c.cell.ppi, path[0].controlIndex) + 1, cell: null } : c;
    editor.cells.leave(false);
    editor.edit(() => C.addChart(ops, p, r, r.w, r.h));
  }
  const look = (r) => C.chartPicture(editor.ops.doc.constructor, r, 30000, 18000);
  /** 차트를 지우고 같은 자리에 새로 넣는다. 놓인 방식(글자처럼·배치·자리)은 그대로 */
  function remake(o, r) {
    const { ops, objects } = editor, now = objects.props(o), keep = Object.fromEntries(['treatAsChar', 'textWrap', 'horzRelTo', 'vertRelTo', 'horzAlign', 'vertAlign', 'horzOffset', 'vertOffset'].filter((k) => now[k] != null).map((k) => [k, now[k]]));
    editor.edit(() => ops.raw(() => {
      const p = objects.anchor(o);
      ops.doc.deleteShapeControl(o.sec, o.para, o.ctrl);
      const next = C.addChart(ops, p, r, r.w, r.h), made = C.charts(ops).find((v) => v.section === p.sec && v.paragraph === p.para && v.control === o.ctrl);
      if (made) objects.write(keep, o);
      return next;
    }), { table: true });
    objects.refresh();
  }
  async function chartValues(o, kind = false) {
    const now = o.path ? null : C.chartData(editor.ops, o);
    if (!now) { notify(o.path ? '표나 글상자 안의 차트는 값을 고칠 수 없습니다.' : '값을 고칠 수 없는 차트입니다.'); return; }
    const r = await chartDialog(dialog, now, { edit: true, kind, plot: now.plot, draw: look, size: (({ width: w, height: h }) => ({ w, h }))(editor.objects.props(o)) });
    if (!r) return;
    let why = '';
    if (r.again) { remake(o, r); return; }
    editor.edit((c) => { try { C.setChartData(editor.ops, o, r); return c; } catch (e) { why = e.message; return false; } }, { table: true, keepObject: true });
    if (why) notify(`${why}.`);
    editor.objects.refresh();
  }

  /** 있는 차트의 축·색·추세선·글자 */
  async function chartLook() {
    const o = editor.objects.sel, { ops } = editor, xml = o?.kind === 'ole' && !o.path && C.chartSource(ops, o);
    if (!xml) { notify(o?.path ? '표나 글상자 안의 차트는 모양을 고칠 수 없습니다.' : '모양을 고칠 차트를 고르십시오.'); return; }
    const now = lookOf(xml), data = C.chartData(ops, o), { width: w, height: h } = editor.objects.props(o);
    if (!now.kind) { notify('모양을 고칠 수 없는 차트입니다.'); return; }
    const names = now.series.map((_, i) => (now.round ? data?.labels[i] : data?.series[i]?.name) || `${now.round ? '조각' : '계열'} ${i + 1}`);
    const r = await chartLookDialog(dialog, now, names, (v) => C.xmlPicture(ops.doc.constructor, setLook(xml, v), w, h)), next = r && setLook(xml, r);
    if (!r || next === xml) return;
    if (!editor.edit((c) => { try { C.setChartSource(ops, o, next); return c; } catch { return false; } }, { table: true, keepObject: true })) notify('차트의 모양을 바꾸지 못했습니다.');
    editor.objects.refresh();
  }

  /** 글맵시: 고른 것이 글맵시면 고치고, 아니면 새로 넣는다 */
  async function textArt() {
    const { ops, objects } = editor, o = objects.sel, now = o && !o.path && artOf(ops, o);
    if (o && !now) { notify(o.path ? '표나 글상자 안의 글맵시는 고칠 수 없습니다.' : '글맵시가 아닌 개체입니다.'); return; }
    if (!now && !editor.onlyBody('글맵시를 넣을')) return;
    const s = picked(), r = await artDialog(dialog, now ? { ...objects.props(o), ...now } : null, pickedText(s || null).trim());
    if (!r) return;
    if (now) { if (!editor.edit((c) => { setArt(ops, o, r); return c; }, { keepObject: true })) notify('글맵시를 고치지 못했습니다.'); objects.refresh(); }
    else addArt(editor, r);
  }

  const RUN = {
    'text-art': textArt,
    chart, 'chart-values': () => chart(), 'chart-kind': () => { const o = editor.objects.sel; if (o?.kind !== 'ole') { notify('종류를 바꿀 차트를 고르십시오.'); return; } return chartValues(o, true); }, 'chart-look': chartLook,
    header: () => header(true), footer: () => header(false),
    async pagenum() { const { sec } = editor.caret, r = await D.pageNumberDialog(dialog, pageNumber(editor.ops, sec)); if (r) editor.edit((c) => { setPageNumber(editor.ops, sec, r); return c; }); },
    async newnum() {
      if (!editor.onlyBody('새 번호를 넣을')) return;
      const r = await D.newNumberDialog(dialog, 1);
      if (r) editor.edit((c) => newNumber(editor.ops, c, r.n, r.what));
    },
    async pagehide() {
      if (!editor.onlyBody('감추기를 할')) return;
      const i = page(), r = await D.hideDialog(dialog, pageHide(editor.ops, i));
      if (r) editor.edit((c) => setPageHide(editor.ops, i, c, r));
    },
    async pageborder() {
      const { ops } = editor, { sec } = editor.caret, put = new Map(); // 쪽 갈래(0 양쪽, 1 짝수, 2 홀수)마다 적은 것을 모았다가 한 번에 넣는다
      const registerImage = async (f) => ops.doc.registerFillImage(new Uint8Array(await f.arrayBuffer()), (f.name.split('.').pop() || 'png').toLowerCase());
      let where = null; // 어느 쪽에 넣을지는 구역에 하나씩이라 갈래가 바뀌어도 이어진다
      for (let side = 0; ;) {
        const B = { ...borderOf(ops, sec, side), ...put.get(side), ...where };
        if (side && !('hideBorder' in B)) { const { firstBorder, hideBorder, firstFill, hideFill } = borderOf(ops, sec, 0); Object.assign(B, { firstBorder, hideBorder, firstFill, hideFill }); }
        const r = await D.pageBorderDialog(dialog, B, ops.doc.getSectionCount() > 1, side, B.hideBorder ? 'except' : 'all', registerImage);
        if (!r) return;
        const { firstBorder, hideBorder, firstFill, hideFill } = r.props; where = { firstBorder, hideBorder, firstFill, hideFill };
        put.set(side, r.props);
        if (r.turn != null) { side = r.turn; continue; }
        editor.edit((c) => { for (const [k, props] of put) setBorderOf(ops, sec, { ...props, ...where }, k, r.all); return c; });
        return;
      }
    },
    sectionset, headset, 'page-del': () => onePage(true), 'page-copy': () => onePage(false),
    section() { if (editor.onlyBody('구역을 나눌', false)) editor.edit((c) => splitSection(editor.ops, c)); editor.focus(); },
    footnote: () => editor.insertNote('footnote'), endnote: () => editor.insertNote('endnote'),
    async symbol() { const t = await D.symbolDialog(dialog); if (t) editor.typeText(t); },
    link, bookmark, memo: () => memo(), 'link-open': () => follow(),
    'link-remove'() { const l = linkAt(editor.ops, editor.caret); if (l) editor.edit((c) => { removeLink(editor.ops, c, l); return c; }); },
    async ruby() {
      if (!editor.onlyBody('덧말을 넣을')) return;
      const s = picked(); if (s === false) { wide(); return; }
      const r = await D.rubyDialog(dialog, pickedText(s));
      if (r) editor.edit((c) => addRuby(editor.ops, s ? editor.ops.deleteRange(...s) : c, r.main, r.ruby, r.below));
    },
    async overlap() {
      if (!editor.onlyBody('글자를 겹칠')) return;
      const s = picked(); if (s === false) { wide(); return; }
      const r = await D.overlapDialog(dialog, pickedText(s));
      if (r) editor.edit((c) => addOverlap(editor.ops, s ? editor.ops.deleteRange(...s) : c, r));
    },
    async clickhere() {
      if (!editor.onlyBody('누름틀을 넣을')) return;
      if (fieldAt(editor.ops, editor.caret)) { notify('누름틀 안에는 누름틀을 넣을 수 없습니다.'); return; }
      const r = await D.fieldDialog(dialog);
      if (r) editor.edit((c) => addField(editor.ops, c, r));
    },
    'field-remove'() { if (!editor.edit((c) => removeField(editor.ops, c))) notify('지울 수 없는 누름틀입니다.'); },
    async date() { const t = await D.dateDialog(dialog); if (t) editor.typeText(t); },
    'date-now'() { editor.typeText(D.lastDate()); },
  };
  async function sectionset() {
    const { ops } = editor, { sec } = editor.caret, r = await sectionDialog(dialog, JSON.parse(ops.doc.getSectionDef(sec)), ops.doc.getSectionCount() > 1);
    if (r) editor.edit((c) => { setSection(ops, sec, r.props, r.all); return c; });
  }
  async function headset() {
    const { ops } = editor, { sec, box } = editor.caret, r = await headsDialog(dialog, HEADS, box?.kind !== 'footer');
    if (!r) return;
    if (box) editor.leaveSide();
    editor.edit((c) => { wearHead(ops, sec, r.top, r.apply, HEADS[r.i], r.title, roomOf(ops, sec)); return c.box ? { sec, para: 0, off: 0, cell: null } : c; });
  }
  function onePage(del) {
    if (!editor.onlyBody(del ? '쪽을 지울' : '쪽을 복사할')) return;
    const i = page();
    if (del && editor.ops.doc.pageCount() < 2) { notify('한 쪽뿐인 문서에서는 쪽을 지울 수 없습니다.'); return; }
    try { if (editor.edit(() => (del ? deletePage : copyPage)(editor.ops, i))) notify(del ? `${i + 1}쪽을 지웠습니다.` : `${i + 1}쪽을 바로 뒤에 복사했습니다.`); } catch (e) { notify(`${e.message}.`); }
  }
  async function header(top) {
    const r = await D.headerDialog(dialog, top, editor.ops.side.headerExists(page(), top));
    if (r) editor.openHeader(r.header, r.apply);
  }

  return {
    follow, memo,
    async command(cmd) { if (!Object.hasOwn(RUN, cmd)) return false; await RUN[cmd](); return true; },
    /** 오른쪽 단추 메뉴에 더할 줄(링크·누름틀 위에서) */
    menu() {
      const c = editor.caret, out = [];
      if (linkAt(editor.ops, c)) out.push(['link-open', '링크 열기(K)…', 'Ctrl+누르기', 'link'], ['link', '하이퍼링크 고치기(H)…', 'Ctrl+K, H', 'link'], ['link-remove', '하이퍼링크 풀기(R)'], null);
      if (fieldAt(editor.ops, c)) out.push(['field-remove', '누름틀 지우기(R)', '', 'clickhere'], null);
      return out;
    },
  };
}
