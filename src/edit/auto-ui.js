// 입력 탭의 자동으로 바뀌는 글·양식 개체·숨은 설명·주석 바꾸기와 저장·메모 모양·덧말 고치기.
import { at } from './doc-ops.js';
import { AUTO, DATE_CODES, autoNow, dateText, formAt, formInfo, formItems, noteTexts, refreshAuto, setForm } from './auto-text.js';
import { FORMS, fieldRun, formRun, hiddenRun, insertPiece, makePiece, pageRun } from './hwpx-piece.js';
import { fieldAt } from './insert-ops.js';
import { check, color, field, group, mm, fromMm, radio, select } from './hwp-dialog.js';
import { saveBytes } from '../platform.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const parse = (s) => (typeof s === 'string' ? JSON.parse(s) : s);

/** openMenu(항목들, x, y), file(): 지금 문서의 { name, folder } */
export function setupAuto({ editor, notify, dialog, openMenu, file }) {
  /** 작은 조각(runs)을 커서에 넣는다 */
  async function put(runs) {
    const bytes = await makePiece(editor.ops.doc.constructor, runs);
    let why = null;
    editor.edit((c) => { try { return insertPiece(editor.ops, c, bytes); } catch (e) { why = e; return false; } });
    if (why) { console.warn('넣기', why); notify('넣을 수 없는 자리입니다.'); }
    editor.focus();
  }
  const freeId = () => 1 + Math.floor(Math.random() * 0x3fffffff);
  /** 다른 필드 안에는 넣지 않는다 */
  const clear = (what) => { if (!editor.onlyBody(what)) return false; if (fieldAt(editor.ops, editor.caret)) { notify('누름틀 안에는 넣을 수 없습니다.'); return false; } return true; };

  // ---------------- 자동으로 바뀌는 글 ----------------
  const putAuto = (type, code) => {
    if (!clear('자동으로 바뀌는 글을 넣을')) return;
    const text = type === 'DATE' ? dateText(code) : autoNow(editor.ops, type, code, file()), more = type === 'DATE' ? { DateNation: 'KOR' } : type === 'PATH' ? { Format: code } : { Property: code };
    if (!text) { notify(type === 'PATH' ? '저장하지 않은 문서에는 파일 이름이 없습니다.' : '문서 정보에 내용이 없습니다.'); return; }
    put(fieldRun(type, type === 'DATE' ? `:${code}` : code, text, more, freeId()));
  };
  const autoMenu = () => [
    ['', '오늘 날짜·시간(D)', '', 'date', false, DATE_CODES.map((c) => [() => putAuto('DATE', c), dateText(c)])],
    ...AUTO.map(([, label, type, code]) => [() => putAuto(type, code), label]), null,
    [() => pages(false), '현재 쪽 번호(P)'], [() => pages(true), '전체 쪽수(T)'], [() => pages(null), '현재 쪽/전체 쪽(A)'], null,
    [() => { const n = refresh(); notify(n ? `${n}곳을 지금 값으로 바꿨습니다.` : '바꿀 곳이 없습니다.'); }, '모두 지금 값으로(U)'],
  ];
  const pages = (all) => { if (clear('쪽 번호를 넣을')) put(all === null ? `${pageRun(false)}<hp:run charPrIDRef="0"><hp:t>/</hp:t></hp:run>${pageRun(true)}` : pageRun(all)); };
  function refresh() { let n = 0; editor.edit((c) => { n = refreshAuto(editor.ops, file()); return n ? c : false; }); return n; }

  // ---------------- 양식 개체 ----------------
  async function form(kind) {
    if (!clear('양식 개체를 넣을')) return;
    const text = kind === 'edit', combo = kind === 'combo';
    const fd = await dialog(`${FORMS[kind]} 넣기`, `${field('name', '이름', `${{ push: '단추', check: '선택', combo: '목록', radio: '라디오', edit: '입력' }[kind]}1`, 'maxlength="60"')}
      ${text ? field('text', '처음 글', '') : combo ? '<label class="hd-stack">항목 (한 줄에 하나)<textarea name="items" rows="5">첫째\n둘째\n셋째</textarea></label>' : field('caption', '보일 글', kind === 'push' ? '확인' : '동의합니다', 'maxlength="80"')}
      ${kind === 'radio' ? field('group', '묶음 이름', '묶음1', 'maxlength="60"') + '' : ''}
      <div class="hd-grid">${mm('width', '너비', text || combo ? 9921 : 8504, { min: 5, max: 200 })}${mm('height', '높이', 1984, { min: 4, max: 200 })}</div>
      ${kind === 'push' ? '' : combo ? '<p class="hint">HWP로 저장하면 지금 고른 것 하나만 남습니다.</p>' : ''}`, { okLabel: '넣기', width: 470 });
    if (!fd) return;
    const items = combo ? fd.get('items').split('\n').map((s) => s.trim()).filter(Boolean) : null;
    if (combo && !items.length) { notify('항목을 하나 이상 적으십시오.'); return; }
    await put(formRun(kind, { name: fd.get('name').trim() || FORMS[kind], caption: fd.get('caption') || '', text: fd.get('text') || '', items, group: fd.get('group')?.trim() || '', width: Math.max(1000, fromMm(fd.get('width'))), height: Math.max(800, fromMm(fd.get('height'))) }));
  }
  /** 문서의 양식 개체를 눌렀다. 처리했으면 true */
  function pressForm(page, x, y, e) {
    const f = formAt(editor.ops, page, x, y);
    if (!f) return false;
    const change = (list) => { editor.edit((c) => { for (const [g, v] of list) setForm(editor.ops, g, v); return c; }, { table: true }); };
    if (f.type === 'CheckBox') change([[f, { value: f.value ? 0 : 1 }]]);
    else if (f.type === 'RadioButton') change([...mates(f).map((g) => [g, { value: 0 }]), [f, { value: 1 }]]);
    else if (f.type === 'ComboBox') {
      const items = f.cell ? f.items : formItems(formInfo(editor.ops, f));
      if (!items.length) { typeInto(f); return true; } // HWP로 저장한 목록에는 고른 것만 남는다
      openMenu(items.map((t) => { const v = typeof t === 'string' ? t : t.text || t.value; return [() => change([[f, { text: v }]]), `${v === f.text ? '✓' : ''}${esc(v)}`]; }), e.clientX, e.clientY);
    } else if (f.type === 'Edit') typeInto(f);
    else return false;
    return true;
  }
  async function typeInto(f) { const fd = await dialog(esc(f.name) || '입력 상자', field('text', '넣을 글', f.text), { width: 380 }); if (fd && fd.changed('text')) editor.edit((c) => { setForm(editor.ops, f, { text: fd.get('text') }); return c; }, { table: true }); }
  /** 같은 묶음의 다른 라디오 단추(본문에 놓인 것) */
  function mates(f) {
    const mine = formInfo(editor.ops, f)?.properties?.RadioGroupName, out = [], { doc } = editor.ops;
    if (mine == null) return out;
    for (let sec = 0; sec < doc.getSectionCount(); sec++) for (let para = 0; para < doc.getParagraphCount(sec); para++) {
      if (!editor.ops.text(at({ sec, cell: null }, para, 0)).includes('\uFFFC')) continue;
      for (let ctrl = 0; ctrl < 64; ctrl++) { const i = formInfo(editor.ops, { sec, para, ctrl }); if (i?.formType === 'RadioButton' && i.properties.RadioGroupName === mine && i.value && !(sec === f.sec && para === f.para && ctrl === f.ctrl)) out.push({ sec, para, ctrl }); }
    }
    return out;
  }

  // ---------------- 숨은 설명 ----------------
  const hiddenList = () => { try { return parse(editor.ops.doc.getHiddenComments()); } catch { return []; } };
  async function hidden() {
    if (!clear('숨은 설명을 넣을')) return;
    const list = hiddenList(), here = editor.caret, mine = list.findIndex((h) => h.section === here.sec && h.para === (here.cell ? here.cell.ppi : here.para));
    if (mine >= 0) { await hiddens(mine); return; }
    const fd = await dialog('숨은 설명', `<label class="hd-stack">설명<textarea name="text" rows="6" maxlength="4000"></textarea></label>`, { okLabel: '넣기', width: 420 });
    if (fd?.get('text').trim()) await put(hiddenRun(fd.get('text').replace(/\r/g, '').trimEnd()));
  }
  async function hiddens(start = 0) {
    const list = hiddenList();
    if (!list.length) { notify('숨은 설명이 없습니다.'); return; }
    const text = list.map((h) => h.text);
    const fd = await dialog('숨은 설명 보기', `<select name="i" size="6" class="hd-list" aria-label="숨은 설명">${list.map((h, i) => `<option value="${i}" ${i === start ? 'selected' : ''}>${h.para + 1}째 문단: ${esc(h.text.split('\n')[0].slice(0, 40)) || '(빈 설명)'}</option>`).join('')}</select><label class="hd-stack">설명<textarea name="text" rows="6"></textarea></label>`, { okLabel: '고치기', width: 460, onOpen: (f) => {
      const show = () => { f.elements.text.value = text[f.elements.i.value]; };
      f.elements.i.addEventListener('change', show); f.elements.text.addEventListener('input', () => { text[f.elements.i.value] = f.elements.text.value; }); show();
    } });
    const now = fd ? list.map((h, i) => [i, text[i].replace(/\r/g, '')]).filter(([i, t]) => t !== list[i].text) : [];
    if (now.length) editor.edit((c) => { for (const [i, t] of now) editor.ops.doc.setHiddenComment(i, t); return c; });
  }

  // ---------------- 각주·미주 ----------------
  function convert() {
    const b = editor.caret?.box;
    if (b?.kind !== 'footnote' && b?.kind !== 'endnote') { notify('바꿀 각주나 미주에 커서를 두십시오.'); return; }
    if (b.path?.length || b.cell) { notify('표 안의 주석은 바꿀 수 없습니다.'); return; }
    const { sec } = editor.caret, was = b.kind;
    editor.leaveSide();
    let ok = true;
    editor.edit((c) => { try { editor.ops.doc.convertNote(sec, b.host, b.ctrl); editor.ops.layoutChanged(); return c; } catch (e) { console.warn('주석', e); ok = false; return false; } });
    notify(ok ? `${was === 'footnote' ? '각주를 미주로' : '미주를 각주로'} 바꿨습니다.` : '바꿀 수 없는 주석입니다.');
  }
  async function convertAll(to) {
    const { doc } = editor.ops, from = to === 'endnote' ? 'footnote' : 'endnote', jobs = [];
    for (let sec = 0; sec < doc.getSectionCount(); sec++) for (let para = 0; para < doc.getParagraphCount(sec); para++) if (editor.ops.text(at({ sec, cell: null }, para, 0)).includes('\uFFFC')) for (let c = 0; c < 256; c++) { try { if (parse(doc.getNoteEditInfo(sec, para, c)).kind === from) jobs.push([sec, para, c]); } catch (e) { if (/범위/.test(String(e))) break; } }
    if (!jobs.length) { notify(from === 'footnote' ? '본문에 각주가 없습니다.' : '본문에 미주가 없습니다.'); return; }
    if (editor.caret?.box) editor.leaveSide();
    editor.edit((c) => { for (const j of jobs) doc.convertNote(...j); editor.ops.layoutChanged(); return c; });
    notify(`${jobs.length}개를 ${to === 'endnote' ? '미주로' : '각주로'} 바꿨습니다.`);
  }
  async function saveNotes() {
    const list = noteTexts(editor.ops);
    if (!list.length) { notify('본문에 단 각주나 미주가 없습니다.'); return; }
    const part = (k, t) => { const l = list.filter((n) => n.kind === k); return l.length ? `[${t}]\r\n${l.map((n) => `${n.no}) ${n.text.replace(/\n/g, '\r\n')}`).join('\r\n')}\r\n\r\n` : ''; };
    const name = `${(file()?.name || '문서').replace(/\.[^.]+$/, '')} 주석.txt`;
    if (await saveBytes(new TextEncoder().encode(`\uFEFF${part('footnote', '각주')}${part('endnote', '미주')}`), name)) notify(`주석 ${list.length}개를 저장했습니다.`);
  }

  // ---------------- 메모 모양·덧말 ----------------
  const LINES = [[0, '선 없음'], [1, '실선'], [2, '파선'], [3, '점선'], [4, '일점쇄선'], [5, '이점쇄선'], [6, '긴 파선'], [7, '원형 점선'], [8, '이중선'], [9, '가는 선과 굵은 선'], [10, '굵은 선과 가는 선'], [11, '삼중선']], WIDTHS = [0.1, 0.12, 0.15, 0.2, 0.25, 0.3, 0.4, 0.6, 0.7, 1, 1.5, 2, 3, 4, 5];
  async function memoShape() {
    const { sec } = editor.caret, M = parse(editor.ops.doc.getMemoShape(sec)), many = editor.ops.doc.getSectionCount() > 1;
    const fd = await dialog('메모 모양', `${group('메모 상자', `<div class="hd-grid">${mm('width', '너비', M.width, { min: 20, max: 200 })}${color('fillColor', '바탕색', M.fillColor)}${color('activeColor', '고른 메모', M.activeColor)}</div>`)}
      ${group('테두리', `<div class="hd-grid">${select('lineType', '종류', LINES, M.lineType)}${select('lineWidth', '굵기', WIDTHS.map((w, i) => [i, `${w}mm`]), M.lineWidth)}${color('lineColor', '색', M.lineColor)}</div>`)}
      ${many ? check('all', '모든 구역에 쓰기', true) : ''}`, { width: 430 });
    if (!fd) return;
    const v = { width: fromMm(fd.get('width')), lineType: Number(fd.get('lineType')), lineWidth: Number(fd.get('lineWidth')), lineColor: fd.get('lineColor'), fillColor: fd.get('fillColor'), activeColor: fd.get('activeColor') };
    editor.edit((c) => { editor.ops.doc.setMemoShape(many && !fd.has('all') ? sec : -1, JSON.stringify({ ...M, ...v })); return c; });
  }
  /** 커서 바로 앞이나 뒤의 덧말·겹친 글자 { ctrl, off, v } */
  function composeAt(c = editor.caret) {
    if (!c || c.box) return null;
    const { ops } = editor;
    for (const off of [c.off - 1, c.off]) {
      if (off < 0 || ops.text(c, off, 1) !== '\uFFFC') continue;
      const n = (ops.text(c, 0, off).match(/\uFFFC/g) || []).length;
      for (let k = n; k < n + 24; k++) {
        try {
          const v = parse(c.cell ? ops.doc.getComposeControlByPath(c.sec, c.cell.ppi, pathOf(c), k) : ops.doc.getComposeControl(c.sec, c.para, k));
          if (v.kind && (c.cell || ops.objectOffset(c.sec, c.para, k) === off)) return { ctrl: k, off, v };
        } catch { /* 다른 조판 부호 */ }
        if (c.cell) break;
      }
    }
    return null;
  }
  const pathOf = (c) => JSON.stringify(c.cell.path.map((s, i, all) => (i === all.length - 1 ? { ...s, cellParaIndex: c.para } : s)));
  async function rubyEdit() {
    const c = editor.caret, r = composeAt();
    if (r?.v.kind !== 'ruby') { notify('고칠 덧말 바로 뒤에 커서를 두십시오.'); return; }
    const fd = await dialog('덧말 고치기', `${field('main', '본말', r.v.mainText)}${field('ruby', '덧말', r.v.rubyText)}${group('덧말 위치', `<div class="hd-line">${radio('below', '0', '위', !r.v.below)}${radio('below', '1', '아래', r.v.below)}</div>`)}`, { width: 400 });
    if (!fd) return;
    const v = JSON.stringify({ mainText: fd.get('main'), rubyText: fd.get('ruby'), below: fd.get('below') === '1', styleId: r.v.styleId ?? null });
    editor.edit((p) => { if (c.cell) editor.ops.doc.setComposeControlByPath(c.sec, c.cell.ppi, pathOf(c), r.ctrl, v); else editor.ops.doc.setComposeControl(c.sec, c.para, r.ctrl, v); return p; });
  }

  const below = (from, list) => { const r = from?.getBoundingClientRect?.() || { left: 200, bottom: 160 }; openMenu(list, r.left, r.bottom + 2, { owner: from }); };
  const RUN = {
    autotext: (from) => below(from, autoMenu()),
    forms: (from) => below(from, Object.entries(FORMS).map(([k, t]) => [() => form(k), `${t}…`])),
    hidden, hiddens: () => hiddens(), 'note-convert': convert, 'notes-save': saveNotes, 'memo-shape': memoShape, 'ruby-edit': rubyEdit,
    notes: (from) => below(from, [['note-convert', '커서가 든 주석 바꾸기(각주↔미주)(C)', '', '', !['footnote', 'endnote'].includes(editor.caret?.box?.kind)], [() => convertAll('endnote'), '각주를 모두 미주로(E)'], [() => convertAll('footnote'), '미주를 모두 각주로(F)'], null, ['notes-save', '주석만 파일로 저장(S)…']]),
  };
  return {
    pressForm, composeAt,
    async command(cmd, from) { if (!Object.hasOwn(RUN, cmd)) return false; await RUN[cmd](from); return true; },
    /** 문서를 열었을 때: 자동으로 바뀌는 글을 지금 값으로(고친 것으로 치지 않는다) */
    opened() { try { return refreshAuto(editor.ops, file()); } catch (e) { console.warn('자동으로 바뀌는 글', e); return 0; } },
  };
}
