// 표 탭·오른쪽 단추 메뉴·표 대화상자. 이름과 차례는 한글 사용자에게 익숙한 것을 따르고 그림은 오픈두루 것이다.
import { openMenu } from '../ui/menu.js';
import { artOf } from './text-art-ui.js';
import { videoOf } from './video-ui.js';
import { pointsOf } from './object-points.js';
import { takeShape, giveShape, copyShapeDialog } from './shape-copy.js';
import { fromBgr, toBgr, objectPropsDialog, tablePropsDialog, borderFillDialog, looksDialog, splitCellDialog, newTableDialog, insertLinesDialog, deleteLinesDialog, formulaDialog, askName, fillListsDialog } from './table-dialogs.js';
import { lists, keepLists, shadeStep } from './table-ops.js';

export function setupTables({ editor, notify, dialog, run, saveImage = null, more = () => [] }) {
  const sel = editor.cells, obj = editor.objects;
  let line = { type: 1, width: 1, color: '#000000' }; // 마지막에 쓴 테두리
  let looked = null; // 마지막에 고른 표마당
  let last = { rows: 2, cols: 2, treatAsChar: false }; // 마지막에 만든 표

  /** 고른 칸을 고친다. fn(표 층, 자리, 네모) → 새 커서 자리(없으면 그대로). keep이면 칸 블록을 남긴다 */
  function edit(fn, keep = false) {
    const g = sel.region(), p = sel.pos;
    if (!g) { notify('표 안을 누르십시오.'); return false; }
    return editor.edit((c) => fn(sel.ops, p, g) || c, { keepBlock: keep, table: true, batch: true });
  }
  /** 이어진 네모를 골랐을 때만. 띄엄띄엄 고른 칸은 한글처럼 막는다 */
  const solid = (what) => { if (!sel.region()?.loose) return true; notify(`띄엄띄엄 고른 셀에는 ${what} 할 수 없습니다.`); return false; };
  /** 엔진이 본문 표에서만 하는 일 */
  const outer = (what) => {
    if (!sel.region()) { notify('표 안을 누르십시오.'); return false; }
    if (sel.pos.cell.path.length === 1) return true;
    notify(`표 안의 표에서는 ${what} 할 수 없습니다.`);
    return false;
  };
  const whole = (t, p) => { const d = t.ops.tableDims(p); return { r0: 0, c0: 0, r1: d.rowCount - 1, c1: d.colCount - 1, cells: t.cells(p) }; };

  // ---------------- 통째로 고른 개체(그림·도형·표) ----------------
  const picked = () => (obj.sel ? 'object' : sel.block?.object ? 'table' : '');
  const objProps = () => (obj.sel ? obj.props() : sel.ops.tableProps(sel.pos));
  const setObj = (props) => { if (obj.sel) obj.setProps(props); else edit((t, p) => { t.setTableProps(p, props); }, true); if (sel.block) sel.selectObject(); };
  async function objectCommand(cmd, part) {
    const kind = picked();
    if (!kind) { if (cmd === 'object-unlockall') obj.unlockAll(); else if (cmd === 'object-lock') notify('보호할 그림이나 도형, 표를 고르십시오.'); return; }
    if (cmd === 'object-line' || cmd === 'object-fill') { await (kind === 'table' ? command(cmd === 'object-line' ? 'cell-border' : 'cell-fill') : objectCommand('object-props', cmd.slice(7))); return; }
    if (cmd === 'object-props' || cmd === 'object-caption') {
      const tab = cmd === 'object-props' ? 'base' : 'margin';
      if (kind === 'table') { await propsDialog(tab); if (sel.block) sel.selectObject(); return; }
      const v = await objectPropsDialog(dialog, obj.props(), tab === 'base' ? part || tab : tab, obj.sel.kind, { registerImage, notify });
      if (v) obj.setAll(v);
    } else if (cmd.startsWith('object-align-')) {
      obj.align(cmd.slice(13));
    } else if (cmd.startsWith('object-same-')) {
      obj.sameSize(cmd.slice(12));
    } else if (cmd.startsWith('object-turn-')) {
      obj.turn(cmd.slice(12));
    } else if (cmd === 'object-group') {
      obj.group();
    } else if (cmd === 'object-ungroup') {
      obj.ungroup();
    } else if (cmd === 'object-delete') {
      if (kind === 'table') edit((t, p) => t.deleteTable(p)); else obj.remove();
    } else if (cmd === 'object-image') {
      const b = kind === 'object' ? obj.sel : tableBox();
      if (b) await saveImage?.({ page: b.page, x: b.x, y: b.y, w: b.w, h: b.h, name: kind === 'table' ? '표' : '그림' });
    } else if (cmd.startsWith('object-wrap-')) {
      const w = cmd.slice(12);
      setObj(w === 'char' ? { treatAsChar: true } : { treatAsChar: false, textWrap: w });
    } else if (cmd.startsWith('object-order-')) {
      obj.order(cmd.slice(13));
    } else if (cmd === 'object-copyshape') {
      if (kind === 'table') { notify('그림이나 도형을 고르십시오.'); return; }
      const v = await copyShapeDialog(dialog, worn.want, obj.sel.kind === 'image');
      if (v) { worn.want = v; worn.props = takeShape(obj.props(), v, obj.sel.kind); notify('개체 모양을 복사했습니다. (입히기: Alt+Shift+V)'); }
    } else if (cmd === 'object-pasteshape') {
      if (!worn.props) { notify('복사한 개체 모양이 없습니다.'); return; }
      if (kind === 'table') { notify('그림이나 도형에만 입힐 수 있습니다.'); return; }
      const v = giveShape(worn.props, obj.sel.kind);
      if (Object.keys(v).length) obj.setAll(v); else notify('입힐 모양이 없습니다.');
    } else if (cmd === 'object-points') {
      obj.editPoints();
    } else if (cmd === 'object-tobox' || cmd === 'object-toshape') {
      if (cmd === 'object-toshape' && !window.confirm('도형으로 바꾸면 글상자 안의 글이 지워집니다. 바꾸시겠습니까?')) return;
      obj.textBox(cmd === 'object-tobox');
    } else if (cmd === 'object-unlockall') {
      obj.unlockAll();
    } else if (cmd === 'object-uncrop') {
      const P = obj.props(), k = 1 - ((P.cropLeft || 0) + (P.cropRight || 0)) / P.originalWidth, m = 1 - ((P.cropTop || 0) + (P.cropBottom || 0)) / P.originalHeight;
      obj.setProps({ cropLeft: 0, cropTop: 0, cropRight: 0, cropBottom: 0, width: Math.round(P.width / k), height: Math.round(P.height / m) });
    } else if (cmd === 'object-shade-up' || cmd === 'object-shade-down') {
      if (kind === 'table') { await command(cmd.slice(7)); if (sel.block) sel.selectObject(); return; }
      const P = obj.props(), up = cmd.endsWith('up');
      if (P.fillType === undefined || P.fillType === 'image' || P.fillType === 'gradient') { notify(P.fillType === undefined ? '채울 수 있는 도형을 고르십시오.' : '한 가지 색으로 채운 도형을 고르십시오.'); return; }
      const now = P.fillType === 'solid' ? P.fillBgColor ?? 0xffffff : 0xffffff, next = toBgr(shadeStep(fromBgr(now), up));
      if (next !== now || P.fillType !== 'solid') obj.setAll({ fillType: 'solid', fillBgColor: next });
    } else if (cmd === 'object-first') {
      const { rememberLook } = await import('./shape-first.js'); rememberLook(obj.props());
      notify('새 도형의 기본 모양으로 정했습니다.');
    } else if (cmd === 'object-lock') {
      obj.lock(!obj.isLocked());
    }
  }
  const worn = { want: { line: true, size: false, shadow: true, fill: true, effect: true }, props: null }; // 담아 둔 개체 모양(앱을 끌 때까지)
  /** 고른 표에서 지금 쪽에 보이는 부분 */
  function tableBox() {
    const all = sel.ops.boxes(sel.pos), page = all.some((b) => b.pageIndex === editor.viewer.current) ? editor.viewer.current : all[0]?.pageIndex;
    const on = all.filter((b) => b.pageIndex === page);
    if (!on.length) return null;
    const x = Math.min(...on.map((b) => b.x)), y = Math.min(...on.map((b) => b.y));
    return { page, x, y, w: Math.max(...on.map((b) => b.x + b.w)) - x, h: Math.max(...on.map((b) => b.y + b.h)) - y };
  }

  /** 표 명령. 처리했으면 true */
  async function command(cmd, from = null) {
    if (cmd.startsWith('object-')) { await objectCommand(cmd); return true; }
    switch (cmd) {
      case 'row-above': edit((t, p, g) => t.insertRows(p, g, false)); return true;
      case 'row-below': edit((t, p, g) => t.insertRows(p, g, true)); return true;
      case 'col-left': edit((t, p, g) => t.insertCols(p, g, false)); return true;
      case 'col-right': edit((t, p, g) => t.insertCols(p, g, true)); return true;
      case 'row-delete': if (solid('줄 지우기를')) edit((t, p, g) => t.deleteRows(p, g)); return true;
      case 'col-delete': if (solid('칸 지우기를')) edit((t, p, g) => t.deleteCols(p, g)); return true;
      case 'table-delete': edit((t, p) => t.deleteTable(p)); return true;
      case 'cell-clear': edit((t, p, g) => { t.clear(p, g); return t.ops.cellStart(p, sel.block ? sel.block.f : g.cells[0].cellIdx); }, true); return true;
      case 'cell-merge':
        if ((sel.region()?.cells.length || 0) < 2) { notify('합칠 셀을 두 개 이상 고르십시오.'); return true; }
        if (solid('셀 합치기를')) edit((t, p, g) => t.merge(p, g)); return true;
      case 'cell-split': if (solid('셀 나누기를')) await splitDialog(); return true;
      case 'same-width': case 'same-height': {
        if ((sel.region()?.cells.length || 0) < 2) { notify('크기를 같게 할 셀을 두 개 이상 고르십시오.'); return true; }
        if (!solid('크기 맞추기를')) return true;
        let ok = true;
        edit((t, p, g) => { try { ok = t.equalize(p, g, cmd.slice(5)); } catch { ok = null; } }, true);
        if (ok === null) notify('합치거나 나눈 셀이 있어 크기를 같게 할 수 없습니다.');
        return true;
      }
      case 'cell-border': await borderDialog('border'); return true;
      case 'cell-fill': await borderDialog('fill'); return true;
      case 'shade-up': case 'shade-down': {
        if (picked() === 'object') { await objectCommand(`object-${cmd}`); return true; }
        // 셀마다 지금 색에서 한 걸음씩
        edit((t, p, g) => { for (const c of g.cells) { const P = t.props(p, c.cellIdx); if (P.fillType && !['none', 'solid'].includes(P.fillType)) continue; t.setProps(p, { cells: [c] }, { fillType: 'solid', fillColor: shadeStep(P.fillType === 'solid' ? P.fillColor : '#ffffff', cmd === 'shade-up'), patternType: P.patternType ?? -1, patternColor: P.patternColor || '#000000' }); } }, true);
        return true;
      }
      case 'table-looks': {
        if (!sel.region()) { notify('표 안을 누르십시오.'); return true; }
        const { LOOKS, PARTS, dress, wear, take, mine, keep } = await import('./table-looks.js'), all = () => [...LOOKS, ...mine().map((l) => ({ ...l, mine: true }))];
        const asks = {
          add: async () => {
            const got = take(sel.ops, sel.pos), name = await askName(dialog, '표 모양 담기', `내 표 모양 ${mine().length + 1}`);
            if (!name) return null;
            const id = `my-${Date.now()}`;
            if (!keep([...mine(), { ...got.look, id, name }])) { notify('저장하지 못했습니다.'); return null; }
            return { looks: all(), id, parts: got.parts };
          },
          del: (id) => { keep(mine().filter((l) => l.id !== id)); return { looks: all(), id: LOOKS[1].id }; },
        };
        const v = await looksDialog(dialog, { looks: all(), dress, asks, ...(looked || { id: LOOKS[1].id, parts: PARTS, text: true }) }), look = v && all().find((l) => l.id === v.id);
        if (look) { looked = v; edit((t, p) => wear(t, p, look, v.parts, v.text), true); }
        return true;
      }
      case 'cell-diagonal': await borderDialog('diag'); return true;
      case 'cell-props': await propsDialog(sel.block?.object ? 'base' : 'cell'); return true;
      case 'table-props': await propsDialog('base'); return true;
      case 'table-caption': await propsDialog('margin'); return true;
      case 'table-split':
        if (!solid('표 나누기를')) return true;
        if (sel.region().r0 === 0) { notify('첫 줄에서는 표를 나눌 수 없습니다.'); return true; }
        tryEdit((t, p, g) => t.splitTable(p, g.r0), '세로로 합친 셀이 걸쳐 있어 나눌 수 없습니다.'); return true;
      case 'table-join':
        tryEdit((t, p) => t.joinNext(p), '바로 아래에 붙일 표가 없습니다.'); return true;
      case 'table-transpose':
        tryEdit((t, p) => t.transpose(p), '합친 셀이 있는 표는 줄과 칸을 바꿀 수 없습니다.');
        return true;
      case 'autofill': {
        let n = 0;
        if ((sel.region()?.cells.length || 0) < 2 || !solid('자동 채우기를')) { if (!sel.region()?.loose) notify('채울 셀까지 이어서 고르십시오.'); return true; }
        edit((t, p, g) => { n = t.autofill(p, g); }, true);
        if (!n) notify('채울 셀이 없습니다.');
        return true;
      }
      case 'fill-lists': {
        const v = await fillListsDialog(dialog, lists());
        if (v && !keepLists(v)) notify('저장하지 못했습니다.');
        return true;
      }
      case 'comma-on': case 'comma-off': {
        let n = 0;
        edit((t, p, g) => { n = t.commas(p, g, cmd === 'comma-on'); }, true);
        if (!n) notify('고른 셀에 바꿀 숫자가 없습니다.');
        return true;
      }
      case 'decimal-more': case 'decimal-less': {
        let n = 0;
        edit((t, p, g) => { n = t.decimals(p, g, cmd === 'decimal-more'); }, true);
        if (!n) notify(cmd === 'decimal-more' ? '고른 셀에 바꿀 숫자가 없습니다.' : '고른 셀에 줄일 소수 자리가 없습니다.');
        return true;
      }
      case 'calc': await calcDialog(); return true;
      case 'sum-row': case 'sum-col': case 'average-row': case 'average-col': case 'product-row': case 'product-col': {
        if (!outer('계산을')) return true;
        const [fn, axis] = cmd.split('-'), F = { sum: 'SUM', average: 'AVERAGE', product: 'PRODUCT' }[fn];
        tryEdit((t, p, g) => { t.formula(p, g.cells[0].cellIdx, `${F}(${axis === 'row' ? 'LEFT' : 'ABOVE'})`, { comma: true }); }, '계산할 숫자가 없습니다.');
        return true;
      }
      case 'block-sum': case 'block-average': case 'block-product': blockCalc({ sum: 'SUM', average: 'AVERAGE', product: 'PRODUCT' }[cmd.slice(6)]); return true;
      case 'calc-menu': menu([['calc', '계산식…', 'Ctrl+N, F'], null, ['sum-row', '가로 합계', 'Ctrl+Shift+H'], ['sum-col', '세로 합계', 'Ctrl+Shift+V'], ['average-row', '가로 평균', 'Ctrl+Shift+J'], ['average-col', '세로 평균', 'Ctrl+Shift+B'], ['product-row', '가로 곱', 'Ctrl+Shift+K'], ['product-col', '세로 곱', 'Ctrl+Shift+N'], null, ['block-sum', '블록 합계', 'Ctrl+Shift+S'], ['block-average', '블록 평균', 'Ctrl+Shift+A'], ['block-product', '블록 곱', 'Ctrl+Shift+P'], null, ['comma-on', '세 자리마다 쉼표 넣기'], ['comma-off', '쉼표 빼기'], ['decimal-more', '소수 자리 늘리기'], ['decimal-less', '소수 자리 줄이기']], from.getBoundingClientRect().left, from.getBoundingClientRect().bottom + 2); return true;
      case 'table': await tableDialog(); return true;
      case 'valign-top': case 'valign-middle': case 'valign-bottom':
        edit((t, p, g) => { t.setProps(p, g, { verticalAlign: { top: 0, middle: 1, bottom: 2 }[cmd.slice(7)] }); }, true); return true;
      case 'valign': menu([['valign-top', '위쪽'], ['valign-middle', '가운데'], ['valign-bottom', '아래쪽']], from.getBoundingClientRect().left, from.getBoundingClientRect().bottom + 2); return true;
      case 'select-cell': sel.selectCell(); editor.focus(); return true;
      case 'select-row': sel.selectLine('row'); editor.focus(); return true;
      case 'select-col': sel.selectLine('col'); editor.focus(); return true;
      case 'select-table': sel.selectLine('table'); editor.focus(); return true;
      case 'select-object': sel.selectObject(); editor.focus(); return true;
      case 'insert-lines': await insertDialog(); return true;
      case 'delete-lines': await deleteDialog(); return true;
      default: return false;
    }
  }

  // ---------------- 대화상자 ----------------
  /** 엔진이 거절할 수 있는 일. 거절하면 까닭을 쉬운 말로 알리고 문서는 그대로 둔다 */
  function tryEdit(fn, why, keep = false) {
    let bad = false;
    edit((t, p, g) => { try { return fn(t, p, g); } catch (e) { console.info('표', e); bad = true; return null; } }, keep);
    if (bad) { editor.undo(); notify(why); }
    return !bad;
  }

  async function tableDialog() {
    const v = await newTableDialog(dialog, last);
    if (!v) return;
    last = { rows: v.rows, cols: v.cols, treatAsChar: v.treatAsChar };
    editor.insertTable(v.rows, v.cols, v);
  }
  async function insertDialog() {
    if (!sel.region()) return;
    const v = await insertLinesDialog(dialog);
    if (v) edit((t, p, g) => (v.where.startsWith('row') ? t.insertRows(p, g, v.where === 'row-below', v.n) : t.insertCols(p, g, v.where === 'col-right', v.n)));
  }
  async function deleteDialog() {
    if (!sel.region()) return;
    const what = await deleteLinesDialog(dialog);
    if (what) await command(`${what}-delete`);
  }
  async function splitDialog() {
    const g = sel.region();
    if (!g) return;
    const v = await splitCellDialog(dialog, g.cells.length > 1);
    if (v && v.rows * v.cols > 1) edit((t, p, g2) => t.split(p, g2, v.rows, v.cols, v));
  }

  const registerImage = async (f) => editor.adapter.doc.registerFillImage(new Uint8Array(await f.arrayBuffer()), (f.name.split('.').pop() || 'png').toLowerCase());

  async function propsDialog(tab) {
    const g = sel.region(), p = sel.pos;
    if (!g) { notify('표 안을 누르십시오.'); return; }
    const v = await tablePropsDialog(dialog, sel.ops.tableProps(p), sel.ops.props(p, g.cells[0].cellIdx), tab);
    if (!v) return;
    const [tw, th] = v.tableSize, [cw, ch] = v.cellSize;
    if (!Object.keys(v.table).length && !Object.keys(v.cell).length && !tw && !th && !cw && !ch) return;
    edit((t, q, g2) => {
      if (tw || th) t.setTableSize(q, tw, th);
      if (cw || ch) t.setCellSize(q, g2, cw, ch);
      if (Object.keys(v.cell).length) t.setProps(q, g2, v.cell);
      if (Object.keys(v.table).length) t.setTableProps(q, v.table);
    }, true);
  }

  async function borderDialog(tab) {
    const g = sel.region(), p = sel.pos;
    if (!g) { notify('표 안을 누르십시오.'); return; }
    // 고른 네모의 네 모서리 칸에서 바깥 선을 읽는다
    const t0 = sel.ops, C = t0.props(p, g.cells[0].cellIdx), end = t0.cellAt(p, g.r1, g.c1);
    if (end && !g.loose) { const e = t0.props(p, end.cellIdx); C.borderRight = e.borderRight; C.borderBottom = e.borderBottom; }
    await borderFillDialog(dialog, { C, g, line, tab, notify,
      registerImage,
      apply: (list, used) => {
        if (used.type) line = used;
        edit((t, q, g2) => {
          for (const x of list) {
            const to = x.all ? whole(t, q) : g2;
            for (const b of x.borders || []) for (const r of to.loose ? to.cells.map((c) => t.region(q, c.cellIdx)) : [to]) t.setBorders(q, r, b.sides, b.line);
            if (x.fill) t.setProps(q, to, x.fill);
          }
        }, true);
      } });
  }

  async function calcDialog() {
    if (!outer('계산식을 넣는 것은')) return;
    const c = sel.region().cells[0];
    const v = await formulaDialog(dialog, sel.ops.name(c.row, c.col), '=');
    if (v && v.text.replace(/^[=@\s]+/, '')) tryEdit((t, p) => { t.formula(p, c.cellIdx, v.text, v); }, '계산식이 올바르지 않습니다. (예: =SUM(A1:A5))', true);
  }
  /** 고른 칸의 마지막 줄(또는 칸)이 비어 있으면 거기에 저마다의 답을 넣는다(한글의 블록 계산) */
  function blockCalc(fn) {
    if (!outer('블록 계산을') || !solid('블록 계산을')) return;
    const g = sel.region();
    if (g.cells.length < 2) { notify('숫자가 든 셀과 답을 넣을 빈 셀을 함께 고르십시오.'); return; }
    const t = sel.ops, p = sel.pos, empty = (c) => !t.text(p, c.cellIdx).trim();
    const down = g.cells.filter((c) => c.row === g.r1), right = g.cells.filter((c) => c.col === g.c1);
    const byRow = g.r1 > g.r0 && down.every(empty), byCol = !byRow && g.c1 > g.c0 && right.every(empty);
    if (!byRow && !byCol) { notify('답을 넣을 빈 셀까지 고르십시오.'); return; }
    tryEdit((t2, q) => {
      for (const c of byRow ? down : right) t2.formula(q, c.cellIdx, byRow ? `${fn}(${t2.name(g.r0, c.col)}:${t2.name(g.r1 - 1, c.col)})` : `${fn}(${t2.name(c.row, g.c0)}:${t2.name(c.row, g.c1 - 1)})`, { comma: true });
    }, '고른 셀에 계산할 숫자가 없습니다.', true);
  }

  // ---------------- 오른쪽 단추 메뉴 ----------------
  /** items: [명령, 이름, 글쇠, 그림, 흐리게, 아랫메뉴] 또는 null(가름선) */
  const menu = (items, x, y) => openMenu(items, x, y, { run, back: () => editor.focus() });
  /** 개체를 통째로 골랐을 때. 차례와 글쇠는 한글의 개체 메뉴를 따른다 */
  function objectMenu(x, y) {
    if (obj.more.length) {
      const few = obj.all.length < 3;
      menu([
        ['object-props', '개체 속성(P)…', 'P', 'cellprops'], ['object-pasteshape', '개체 모양 붙이기(Y)', 'Alt+Shift+V', 'brush', !worn.props], null, ['object-group', '개체 묶기(G)', 'G', 'group'], ['object-delete', '지우기(D)', 'Delete', 'tabledel'], null,
        ['object-align-left', '왼쪽 맞춤(L)'], ['object-align-center', '가운데 맞춤(C)'], ['object-align-right', '오른쪽 맞춤(R)'], null,
        ['object-align-top', '위쪽 맞춤(T)'], ['object-align-middle', '중간 맞춤(M)'], ['object-align-bottom', '아래쪽 맞춤(B)'], null,
        ['object-align-across', '가로 간격을 같게(H)', '', '', few], ['object-align-down', '세로 간격을 같게(V)', '', '', few], null,
        ['', '같은 크기로(S)', '', '', false, [['object-same-width', '너비를 같게(W)'], ['object-same-height', '높이를 같게(H)'], ['object-same-both', '너비와 높이를 같게(B)']]],
      ], x, y);
      return;
    }
    const kind = picked(), P = objProps(), on = (k, name) => (k ? `✓${name}` : name);
    const now = P.treatAsChar ? 'char' : P.textWrap;
    const inCell = !!obj.current()?.path, locked = !inCell && obj.isLocked(); // 칸 안 개체의 보호는 엔진이 아직 못 바꾼다
    menu([
      ...(kind === 'object' && obj.sel.kind === 'ole' ? [['chart-values', '차트 값 고치기(V)…', '', 'chart', inCell], ['chart-kind', '차트 종류 바꾸기(Y)…', '', 'chart', inCell], ['chart-look', '차트 모양(Q)…', '', 'chartlook', inCell]] : []),
      ...(kind === 'object' && !inCell && artOf(editor.ops, obj.sel) ? [['text-art', '글맵시 고치기(V)…', '', 'textart']] : []),
      ...(kind === 'object' && videoOf(editor.ops, obj.sel) ? [['video-play', '재생(V)…', '두 번 누르기', 'video'], ['video-save', '파일로 꺼내기(F)…', '', 'save']] : []),
      ['object-props', '개체 속성(P)…', 'P', 'cellprops'],
      ...(P?.href !== undefined ? [['link', P.href ? '하이퍼링크 고치기(H)…' : '하이퍼링크(H)…', 'Ctrl+K, H', 'link'], ...(P.href ? [['link-open', '링크 열기(K)…', 'Ctrl+누르기', 'link']] : [])] : []), null,
      ['cut', '오려 두기(T)', 'Ctrl+X', 'cut'], ['copy', '복사하기(C)', 'Ctrl+C', 'copy'], ['object-delete', '지우기(D)', 'Delete', 'tabledel'],
      ...(kind === 'object' ? [['object-copyshape', '개체 모양 복사(M)…', 'Alt+Shift+C', 'brush'], ['object-pasteshape', '개체 모양 붙이기(Y)', 'Alt+Shift+V', 'brush', !worn.props]] : []),
      ...(kind === 'table' ? [['cell-fill', '채우기(H)…', 'C', 'cellborder'], ['cell-border', '테두리(L)…', 'L', 'cellborder'], ['table-looks', '표마당(K)…', '', 'tablelooks']] : []), null,
      ['', '순서(N)', '', '', now === 'char' && inCell, [['object-order-front', '맨 앞으로(T)', 'Shift+PageUp'], ['object-order-back', '맨 뒤로(K)', 'Shift+PageDown'], null, ['object-order-forward', '앞으로(F)'], ['object-order-backward', '뒤로(B)']]],
      ['', '배치(J)', '', '', false, [['object-wrap-char', on(now === 'char', '글자처럼 취급(C)')], null, ['object-wrap-Square', on(now === 'Square', '어울림(S)')], ['object-wrap-TopAndBottom', on(now === 'TopAndBottom', '자리 차지(T)')], ['object-wrap-InFrontOfText', on(now === 'InFrontOfText', '글 앞으로(F)')], ['object-wrap-BehindText', on(now === 'BehindText', '글 뒤로(B)')]]],
      ...(kind === 'object' && !['group', 'line', 'ole'].includes(obj.sel.kind) ? [['', '회전/대칭(R)', '', '', false, [['object-turn-right', '오른쪽으로 90도(R)'], ['object-turn-left', '왼쪽으로 90도(L)'], null, ['object-turn-horz', on(P.horzFlip, '좌우 대칭(H)')], ['object-turn-vert', on(P.vertFlip, '상하 대칭(V)')]]]] : []),
      ...(P && obj.sel?.kind === 'group' ? [['object-ungroup', '개체 풀기(U)', 'U', 'group', inCell]] : []),
      ...(kind === 'object' && !inCell && ['shape', 'rect', 'ellipse', 'polygon', 'arc', 'curve', 'path'].includes(obj.sel.kind) ? [
        ...(artOf(editor.ops, obj.sel) ? [] : P.tbMarginLeft === undefined ? [['object-tobox', '도형 안에 글 넣기(X)', '', 'textbox']] : [['object-toshape', '글상자를 도형으로(X)', '', 'shape']]),
        ...(pointsOf(editor.ops, obj.sel).length ? [['object-points', on(obj.points, '점 고치기(E)'), '', 'points']] : [])] : []),
      ...(kind === 'object' && P.lineType !== undefined && obj.sel.kind !== 'group' ? [['object-first', '새 도형의 처음 모양으로(M)']] : []),
      ...(kind === 'object' && obj.sel.kind === 'image' && (P.cropLeft || P.cropTop || P.cropRight || P.cropBottom) ? [['object-uncrop', '자른 그림 되돌리기(X)', '', 'crop']] : []),
      ['object-lock', on(locked, '개체 보호(L)'), '', '', inCell], ['object-unlockall', '모든 개체 보호 풀기(Z)'], null,
      ...(inCell || locked ? [] : [['', '바탕쪽으로 옮기기(G)', '', 'masterpage', false, [['to-master', '모든 쪽(A)'], ['to-master-odd', '홀수 쪽(O)'], ['to-master-even', '짝수 쪽(E)']]]]),
      ['object-caption', '캡션 넣기(A)…', 'Ctrl+N, C', 'caption'], null,
      ...(kind === 'object' && obj.sel.kind === 'image' ? [['photo-fix', '사진 보정(H)…', '', 'photofix'], ['picture-text', '그림에서 글자 읽기(W)…', '', 'ocr']] : []),
      ...(inCell || obj.more.length ? [] : [['shelf-add', '그림 모음에 담기(Q)', '', 'shelf']]),
      ['object-image', '그림 파일로 저장(S)…', '', 'picture'],
    ], x, y);
  }
  function contextMenu(x, y) {
    const spell = editor.spell?.menu(x, y) || [];
    if (picked()) { objectMenu(x, y); return; }
    const s = editor.state();
    const none = !s.hasSel && !s.block;
    const one = !s.block || s.block < 2;
    const edits = [...more(), ['cut', '오려 두기(T)', 'Ctrl+X', 'cut', none], ['copy', '복사하기(C)', 'Ctrl+C', 'copy', none], ['paste', '붙이기(P)', 'Ctrl+V', 'paste'], ...(s.inCell ? [['paste-special', '셀 붙이기(R)…', 'Ctrl+Alt+V', 'paste']] : [])];
    const shapes = [['charshape', '글자 모양(L)…', 'Alt+L', 'charshape'], ['parashape', '문단 모양(M)…', 'Alt+T', 'parashape']];
    menu(s.inCell ? [...spell, ...edits, null, ...shapes, ['insert-tab', '탭 넣기(K)', editor.cellTab ? 'Ctrl+Tab' : ''], ['hang-here', '빠른 내어쓰기(Q)', editor.cellTab ? 'Ctrl+Shift+Tab' : ''], null,
      ['cell-props', '표/셀 속성(E)…', 'P', 'cellprops'], ['cell-border', '셀 테두리/배경(F)…', 'L', 'cellborder'], ['table-looks', '표마당(K)…', '', 'tablelooks'], ['select-object', '표 통째로 고르기(O)', 'F11', 'table'], null,
      ['insert-lines', '줄/칸 추가하기(I)…', 'Alt+Insert', 'rowbelow'], ['delete-lines', '줄/칸 지우기(D)…', 'Alt+Delete', 'rowdel'], ['table-delete', '표 지우기', '', 'tabledel'], null,
      ['cell-merge', '셀 합치기(G)', 'M', 'cellmerge', one], ['cell-split', '셀 나누기(S)…', 'S', 'cellsplit'],
      ['same-height', '셀 높이를 같게(H)', 'H', 'sameheight', one], ['same-width', '셀 너비를 같게(W)', 'W', 'samewidth', one], null,
      ['calc', '계산식(U)…', 'Ctrl+N, F', 'calc'], ['autofill', '자동 채우기(A)', 'A', 'autofill', one], ['fill-lists', '자동 채우기 목록…'], ['table-split', '표 나누기(V)', 'Ctrl+N, A', 'tablesplit'], ['table-join', '표 붙이기(J)', 'Ctrl+N, Z', 'tablejoin'],
    ] : [...spell, ...edits, null, ...shapes, null, ['table', '표 만들기(B)…', 'Ctrl+N, T', 'table'], ['picture', '그림 넣기(I)…', 'Ctrl+N, I', 'picture']], x, y);
  }

  return { command, contextMenu, menu };
}
