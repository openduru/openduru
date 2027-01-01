// 자동으로 바뀌는 글(문서 정보·날짜·파일 이름)의 셈과 새로 고치기. 화면(DOM)을 모른다.
import { at } from './doc-ops.js';
const parse = (s) => (typeof s === 'string' ? JSON.parse(s) : s);

/** 날짜 코드(정품 한글이 읽는 것과 같다): 1 년, 2 월, 3 일, 4 시(12시간), 5 분, 6 요일, 7 오전·오후 */
export const DATE_CODES = ['1년 2월 3일', '1년 2월 3일 6요일', '1. 2. 3.', '1. 2. 3. (6)', '1-2-3', '1/2/3', '2월 3일 (6)', '1년 2월 3일 7 4:5', '7 4:5'];
export function dateText(code, d = new Date()) {
  const v = [null, d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours() % 12 || 12, String(d.getMinutes()).padStart(2, '0'), '일월화수목금토'[d.getDay()], d.getHours() < 12 ? '오전' : '오후'];
  return String(code).replace(/^:/, '').replace(/[0-7]/g, (c) => (c === '0' ? '' : v[c]));
}
const day = (s) => { const d = new Date(s); return s && !Number.isNaN(d.getTime()) ? dateText('1년 2월 3일 6요일 7 4:5', d) : ''; };
/** 넣을 수 있는 것: [이름, 갈래, 코드, 설명] */
export const AUTO = [
  ['title', '문서 제목', 'SUMMERY', '$title'], ['author', '지은이', 'SUMMERY', '$author'], ['created', '만든 날짜', 'SUMMERY', '$createtime'],
  ['editor', '마지막에 고친 사람', 'SUMMERY', '$lastsaveby'], ['modified', '마지막에 고친 날짜', 'SUMMERY', '$modifiedtime'],
  ['file', '파일 이름', 'PATH', '$F'], ['path', '파일 이름과 폴더', 'PATH', '$P$F'],
];
/** 코드가 지금 보여야 할 글. 모르는 코드면 null(그대로 둔다). info: 문서 정보, file: { name, folder } */
export function autoValue(type, command, info, file, now = new Date()) {
  const c = String(command || '');
  if (type === 'date') return /^:/.test(c) ? dateText(c, now) : null;
  if (type === 'path') return /^(\$P)?\$F$/.test(c) && file?.name ? (c === '$F' ? file.name : `${file.folder || ''}${file.name}`) : null;
  if (type !== 'summary') return null;
  const v = { $title: info.title, $author: info.author, $createtime: day(info.createdAt), $lastsaveby: info.lastSavedBy, $modifiedtime: day(info.lastSavedAt), $subject: info.subject, $keywords: info.keywords }[c.toLowerCase()];
  return v ?? null;
}
const info = (ops) => { try { return parse(ops.doc.getDocumentSummary()); } catch { return {}; } };
export const autoNow = (ops, type, command, file) => autoValue({ SUMMERY: 'summary', PATH: 'path', DATE: 'date' }[type], command, info(ops), file) || '';
/** 문서의 자동으로 바뀌는 글을 지금 값으로. 바꾼 개수. 빈 값이면 적힌 글을 지키려고 그대로 둔다 */
export function refreshAuto(ops, file, now = new Date()) {
  let list = [], n = 0;
  try { list = parse(ops.doc.getFieldList()).filter((f) => ['summary', 'date', 'path'].includes(f.fieldType)); } catch { return 0; }
  if (!list.length) return 0;
  const about = info(ops);
  for (const f of list) {
    const v = autoValue(f.fieldType, f.command, about, file, now);
    if (!v || v === f.value || (f.fieldType === 'date' && !/[1-7]/.test(f.command))) continue;
    try { if (parse(ops.doc.setFieldValue(f.fieldId, v)).ok !== false) n++; } catch { /* 이 글은 그대로 */ }
  }
  if (n) ops.layoutChanged();
  return n;
}

// ---------------- 양식 개체 ----------------
/** 쪽 안 (x, y)의 양식 개체 { sec, para, ctrl, cell, type, name, value, text, caption } 또는 null */
export function formAt(ops, page, x, y) {
  let f = null;
  try { f = parse(ops.doc.getFormObjectAt(page, x, y)); } catch { return null; }
  if (!f?.found) return null;
  return { sec: f.sec, para: f.para, ctrl: f.ci, cell: f.inCell ? { para: f.tablePara, ctrl: f.tableCi, idx: f.cellIdx, inner: f.cellPara, form: f.formCi ?? f.ci } : null, type: f.formType, name: f.name, value: f.value, text: f.text, caption: f.caption, box: f.bbox, items: f.items || [] };
}
export function formInfo(ops, f) {
  if (f.cell) return null;
  try { const i = parse(ops.doc.getFormObjectInfo(f.sec, f.para, f.ctrl)); return i.ok ? i : null; } catch { return null; }
}
export const formItems = (i) => { const out = []; for (let k = 0; i?.properties?.[`listItem${k}`] !== undefined || i?.properties?.[`listItemDisplay${k}`] !== undefined; k++) out.push(i.properties[`listItem${k}`] ?? i.properties[`listItemDisplay${k}`]); return out; };
export function setForm(ops, f, v) {
  const s = JSON.stringify(v), r = parse(f.cell ? ops.doc.setFormValueInCell(f.sec, f.cell.para, f.cell.ctrl, f.cell.idx, f.cell.inner, f.cell.form, s) : ops.doc.setFormValue(f.sec, f.para, f.ctrl, s));
  if (r?.ok === false) throw new Error(r.error || '양식을 바꾸지 못했습니다');
}

// ---------------- 주석 모으기 ----------------
/** 본문에 단 각주·미주 [{ kind, no, text }] 문서 차례 */
export function noteTexts(ops) {
  const out = [];
  for (let sec = 0; sec < ops.doc.getSectionCount(); sec++) for (let para = 0; para < ops.doc.getParagraphCount(sec); para++) {
    const some = (ops.text(at({ sec, cell: null }, para, 0)).match(/\uFFFC/g) || []).length;
    for (let c = 0; some && c < some + 32; c++) { // 구역 정의 같은 보이지 않는 조판 부호도 번호를 차지한다
      let i = null;
      try { i = parse(ops.doc.getNoteEditInfo(sec, para, c)); } catch (e) { if (/범위/.test(String(e))) break; continue; }
      const f = parse(ops.doc.getFootnoteInfo(sec, para, c));
      out.push({ kind: i.kind, no: f.number, text: (f.texts || []).join('\n').trim() });
    }
  }
  return out;
}
