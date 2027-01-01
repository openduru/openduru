// 긴 문서의 일: 창을 열고, 고른 대로 문서를 고친다. 창은 long-dialogs.js, 엔진 쪽은 long-ops.js
import * as D from './long-dialogs.js';
import * as L from './long-ops.js';
import * as I from './index-ops.js';
import { at } from './doc-ops.js';

export function setupLong({ editor, notify, dialog }) {
  const many = () => editor.ops.doc.getSectionCount() > 1;
  const page = () => editor.caretRect?.pageIndex ?? 0;
  let lastToc = null; // 이 문서에서 마지막으로 만든 차례의 모양

  async function toc() {
    if (!editor.onlyBody('차례를 만들', false)) return;
    const { ops } = editor, all = L.targets(ops), c = editor.caret, g = L.tocAt(ops, c);
    const n = (k) => all.filter((t) => t.kind === k && (k === 'outline' || (k === 'equation' ? t.number != null : t.text))).length;
    const r = await D.tocDialog(dialog, { count: { marked: [...L.titleMarks(ops).values()].filter((k) => k === 1).length, outline: n('outline'), table: n('table'), picture: n('picture'), equation: n('equation') }, styles: ops.styles().filter((s) => (s.type === 0 || s.type == null) && s.id > 0), again: !!g });
    if (!r) return;
    let empty = false;
    // 차례가 자리를 차지하면 뒤 제목의 쪽이 밀린다. 쪽을 다시 나눈 뒤 번호를 한 번 더 맞춘다
    const ok = editor.edit((p) => { const end = g ? L.remakeToc(ops, g, r) : L.makeToc(ops, p, r); if (!end) { empty = true; return false; } L.refreshReferences(ops); return end; });
    if (ok) lastToc = r;
    else if (empty) notify('차례에 넣을 제목이 없습니다.');
  }
  function update() {
    const { ops } = editor;
    if (!L.references(ops).length) { notify('새로 고칠 차례나 상호 참조가 없습니다.'); return; }
    let r = null;
    editor.edit((c) => { r = L.refreshReferences(ops); return r.changed ? at(c, c.para, Math.min(c.off, ops.len(c))) : false; });
    if (r) notify(`${r.changed ? `${r.changed}곳의 번호를 새로 고쳤습니다.` : '바꿀 번호가 없습니다.'}${r.lost ? `  대상이 없는 참조가 ${r.lost}곳 있습니다.` : ''}${lastToc && r.changed ? '' : ''}`);
  }
  async function crossref() {
    if (!editor.onlyBody('상호 참조를 넣을')) return;
    const list = L.targets(editor.ops).filter((t) => !['table', 'picture', 'equation'].includes(t.kind) || t.number != null); // 캡션 번호가 없는 것은 가리킬 수 없다
    if (!list.length) { notify('참조할 캡션, 각주, 제목, 책갈피가 없습니다.'); return; }
    const r = await D.referenceDialog(dialog, list);
    if (r) editor.edit((c) => L.addReference(editor.ops, c, r.target, r.content, r.link));
  }
  async function master() {
    const { ops } = editor, { sec } = editor.caret;
    const r = await D.masterDialog(dialog, L.masterPages(ops, sec).filter((m) => !m.isExtension || m.pageNumber == null).map((m) => (m.isExtension ? 'last' : String(m.applyTo))));
    if (!r) return;
    const i = page();
    editor.edit(() => { const p = L.openMaster(ops, sec, r.kind, i), n = ops.paraCount(p) - 1, q = at(p, n, 0); return at(q, n, ops.len(q)); });
  }
  async function noteshape() {
    const { ops } = editor, { sec, box } = editor.caret;
    const r = await D.noteShapeDialog(dialog, L.noteShape(ops, sec, false), L.noteShape(ops, sec, true), { tab: box?.kind === 'endnote' ? 'end' : 'foot', many: many() });
    if (r && (r.foot || r.end)) editor.edit((c) => { if (r.foot) L.setNoteShape(ops, sec, false, r.foot, r.all); if (r.end) L.setNoteShape(ops, sec, true, r.end, r.all); return c; });
  }
  async function outlinenum() {
    const { ops } = editor, { sec } = editor.caret, r = await D.outlineNumberDialog(dialog, L.outlineNumbering(ops, sec), many());
    if (r) editor.edit((c) => { L.setOutlineNumbering(ops, sec, r.index, r.start, r.all); return c; });
  }
  async function linenum() {
    const { ops } = editor, { sec } = editor.caret, r = await D.lineNumberDialog(dialog, L.lineNumbers(ops, sec), many());
    if (r) editor.edit((c) => { L.setLineNumbers(ops, sec, r, r.all); return c; });
  }
  async function indexmark() {
    if (!editor.onlyBody('찾아보기 표시를 달', false)) return;
    const { ops } = editor, c = editor.caret, pick = editor.selection() || editor.wordAt(c), one = pick && pick[0].para === pick[1].para;
    const r = await D.indexMarkDialog(dialog, one ? ops.text(pick[0], pick[0].off, pick[1].off - pick[0].off).replace(/[\uFFFC\t\n]/g, ' ').trim() : '', I.indexMarks(ops).length);
    if (!r) return;
    let n = 0;
    editor.edit((p) => { n = I.addIndexMark(ops, one ? pick[0] : p, r); return n ? p : false; }, { keepSel: true });
    notify(n ? `찾아보기 표시를 ${n}개 달았습니다.` : r.all ? '표시할 낱말이 없습니다.' : '표시를 달지 못했습니다.');
  }
  async function index() {
    if (!editor.onlyBody('찾아보기를 만들', false)) return;
    const { ops } = editor, count = I.indexMarks(ops).length;
    if (!count) { notify('찾아보기 표시(Ctrl+K 다음 I)가 없습니다.'); return; }
    const r = await D.indexDialog(dialog, count);
    if (r) editor.edit((p) => I.makeIndex(ops, p, r) || false);
  }
  function join() {
    if (!editor.onlyBody('구역을 합칠', false)) return;
    const c = editor.caret;
    if (!c.sec) { notify('합칠 앞 구역이 없습니다.'); return; }
    editor.edit(() => { const p = L.joinSection(editor.ops, c.sec); return at(p, p.para + c.para, c.off); });
  }

  async function titleMark() {
    if (!editor.onlyBody('제목 차례 표시를 달', false)) return;
    const { ops } = editor, s = editor.selection() || [editor.caret, editor.caret], now = L.titleMarks(ops).get(`${s[0].sec}/${s[0].para}`);
    const kind = await D.titleMarkDialog(dialog, now, s[1].para > s[0].para ? s[1].para - s[0].para + 1 : 0);
    if (kind != null) editor.edit((c) => { L.setTitleMarks(ops, s[0], s[1], kind); return c; }, { keepSel: true });
  }
  /** 고른 그림·도형·표를 바탕쪽으로 */
  function toMaster(kind) {
    const { ops, objects } = editor, o = objects.current();
    if (!o || o.path) { notify(o ? '표나 글상자 안의 개체는 바탕쪽으로 옮길 수 없습니다.' : '바탕쪽으로 옮길 개체를 고르십시오.'); return; }
    if (editor.edit((c) => { L.sendToMaster(ops, o, kind, o.page, { x: o.x * 75, y: o.y * 75 }, (v) => objects.write(v, o)); return c.para === o.para && !c.cell ? { ...c, off: 0 } : { sec: o.sec, para: o.para, off: 0, cell: null }; })) notify(`${kind === 0 ? '모든 쪽' : kind === 1 ? '짝수 쪽' : '홀수 쪽'} 바탕쪽으로 옮겼습니다.`);
    else notify('바탕쪽으로 옮길 수 없는 개체입니다.');
  }
  /** 바탕쪽을 고치는 동안: 마지막 개체를 본문으로 꺼낸다 */
  function fromMaster() {
    const { ops } = editor, { sec, box } = editor.caret;
    if (box?.master == null) return;
    const a = editor.adapter.layout(box.page), p = a && ops.hit(box.page, a.left + 2, a.top + 2), para = p?.sec === sec ? (p.cell ? p.cell.ppi : p.para) : 0;
    let got = false;
    editor.leaveSide();
    editor.edit(() => { got = L.takeFromMaster(ops, sec, box.apply, para); return got; });
    notify(got ? '바탕쪽의 개체를 본문으로 꺼냈습니다.' : '바탕쪽에 꺼낼 그림이나 도형이 없습니다.');
  }
  const RUN = { 'to-master': () => toMaster(0), 'to-master-even': () => toMaster(1), 'to-master-odd': () => toMaster(2), 'from-master': fromMaster, toc, 'title-mark': titleMark, 'refs-update': update, crossref, master, noteshape, outlinenum, linenum, indexmark, index, 'section-join': join };
  return {
    async command(cmd) { if (!Object.hasOwn(RUN, cmd)) return false; await RUN[cmd](); if (!document.querySelector('.od-dlg')) editor.focus(); return true; },
    /** 상호 참조·차례 줄을 따라간다 */
    follow(p) { const r = L.referenceAt(editor.ops, p); if (!r) return false; if (r.pos) editor.go(r.pos); else notify('참조 대상이 없습니다.'); return true; },
    /** 저장한 뒤: 차례가 지금 문서와 다르면 알릴 말, 맞으면 '' */
    stale() {
      let r = null; try { r = editor.enabled && editor.ops ? L.staleToc(editor.ops) : null; } catch (e) { console.warn('차례 살피기', e); }
      if (!r) return '';
      return `차례가 지금 문서와 다릅니다(${[r.pages && `쪽 번호 ${r.pages}곳`, r.heads && `새 제목 ${r.heads}개`].filter(Boolean).join(', ')})`;
    },
    reset() { lastToc = null; },
  };
}
