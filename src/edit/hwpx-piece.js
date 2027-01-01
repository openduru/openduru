// 엔진에 넣는 명령이 없는 것(자동으로 바뀌는 글, 양식 개체, 숨은 설명 …)을 넣는 길.
// 그것 하나만 든 작은 HWPX 문서를 지어 엔진으로 연 뒤, 그 글을 커서 자리에 끼운다. 화면(DOM)을 모른다.
import { readZip, writeZip } from '../tools/zip.js';
import { insertDocument } from './repeat-ops.js';
import { at } from './doc-ops.js';

export const xml = (s) => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const SECTION = 'Contents/section0.xml';
let blank = null; // 빈 문서의 조각들(한 번만 짓는다)
async function blankFiles(HwpDocument) {
  if (blank) return blank;
  const d = HwpDocument.createEmpty();
  try { d.createBlankDocument(); blank = (await readZip(d.exportHwpx())).map(({ name, data }) => ({ name, data })); } finally { d.free(); }
  return blank;
}
/** 첫 문단에 runs(`<hp:run>…</hp:run>`들)만 든 HWPX 바이트 */
export async function pieceBytes(HwpDocument, runs, more = {}) {
  const files = await blankFiles(HwpDocument), enc = new TextEncoder();
  return writeZip(files.map(({ name, data }) => {
    if (more[name]) return { name, data: enc.encode(more[name](new TextDecoder().decode(data))) };
    if (name !== SECTION) return { name, data };
    const s = new TextDecoder().decode(data), i = s.indexOf('</hp:secPr>'), k = s.indexOf('</hp:run>', i) + 9, end = s.lastIndexOf('</hs:sec>');
    return { name, data: enc.encode(`${s.slice(0, k)}${runs}</hp:p>${s.slice(end)}`) };
  }));
}
const TAIL = '<hp:run charPrIDRef="0"><hp:t>|</hp:t></hp:run>'; // 글자가 없는 문단은 엔진이 다음 문단에 넣으므로 한 글자를 붙였다가 지운다
/** runs를 커서 p에 넣고 바로 뒤 자리를 돌려준다. 고른 글자 모양을 이어받는다 */
export async function makePiece(HwpDocument, runs) { return pieceBytes(HwpDocument, runs + TAIL); }
export function insertPiece(ops, p, bytes) {
  const d = new ops.doc.constructor(bytes), was = ops.len(p);
  try { insertDocument(ops, p, d, { keepCharShape: false, keepParaShape: false }); } finally { d.free(); }
  const end = p.off + ops.len(p) - was;
  if (ops.text(p, end - 1, 1) !== '|') throw new Error('넣은 자리를 찾지 못했습니다');
  if (p.cell) { // 칸 안 글을 지우는 함수는 개체를 세지 않는다
    const plain = ops.text(p, 0, end - 1).replace(/\uFFFC/g, '').length, path = JSON.stringify(p.cell.path.map((v, i, l) => (i === l.length - 1 ? { ...v, cellParaIndex: p.para } : v)));
    ops.doc.deleteTextInCellByPath(p.sec, p.cell.ppi, path, plain, 1);
  } else ops.deleteRange(at(p, p.para, end - 1), at(p, p.para, end));
  ops.layoutChanged();
  return at(p, p.para, end - 1);
}

// ---------------- 자동으로 바뀌는 글 ----------------
const FIELDS = { SUMMERY: 628321650, DATE: 627340389, PATH: 628121972 };
/** type: SUMMERY(문서 요약) | DATE(오늘 날짜) | PATH(파일 이름). text: 지금 보일 글 */
export function fieldRun(type, command, text, params = {}, id = 1) {
  const list = Object.entries({ Command: command, ...params }).map(([k, v]) => `<hp:stringParam name="${k}">${xml(v)}</hp:stringParam>`);
  return `<hp:run charPrIDRef="0"><hp:ctrl><hp:fieldBegin id="${id}" type="${type}" name="" editable="${type === 'SUMMERY' ? 1 : 0}" dirty="0" zorder="-1" fieldid="${FIELDS[type]}"><hp:parameters cnt="${list.length + 1}" name=""><hp:integerParam name="Prop">8</hp:integerParam>${list.join('')}</hp:parameters></hp:fieldBegin></hp:ctrl><hp:t>${xml(text)}</hp:t><hp:ctrl><hp:fieldEnd beginIDRef="${id}" fieldid="${FIELDS[type]}"/></hp:ctrl><hp:t/></hp:run>`;
}
export const pageRun = (total = false) => `<hp:run charPrIDRef="0"><hp:ctrl><hp:autoNum num="1" numType="${total ? 'TOTAL_PAGE' : 'PAGE'}"><hp:autoNumFormat type="DIGIT" userChar="" prefixChar="" suffixChar="" supscript="0"/></hp:autoNum></hp:ctrl><hp:t/></hp:run>`;

// ---------------- 숨은 설명 ----------------
export const hiddenRun = (text) => `<hp:run charPrIDRef="0"><hp:ctrl><hp:hiddenComment><hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="TOP" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">${text.split('\n').map((t) => `<hp:p id="0" paraPrIDRef="0" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0"><hp:run charPrIDRef="0"><hp:t>${xml(t)}</hp:t></hp:run></hp:p>`).join('')}</hp:subList></hp:hiddenComment></hp:ctrl><hp:t/></hp:run>`;

// ---------------- 양식 개체 ----------------
export const FORMS = { push: '명령 단추', check: '선택 상자', combo: '콤보 상자', radio: '라디오 단추', edit: '입력 상자' };
const SIZE = { push: [7087, 1984], check: [9921, 1984], combo: [9921, 1984], radio: [8504, 1984], edit: [9921, 1984] };
/** v: { name, caption, items: [글], text, group, width, height } */
export function formRun(kind, v = {}) {
  const [w0, h0] = SIZE[kind], back = kind === 'check' || kind === 'radio' ? '#FFFFFF' : '#F0F0F0';
  const common = `name="${xml(v.name)}" foreColor="#000000" backColor="${back}" groupName="" tabStop="1" editable="1" tabOrder="1" enabled="1" borderTypeIDRef="${{ push: 4, check: 0, radio: 0 }[kind] ?? 5}" drawFrame="1" printable="1" command=""`;
  const char = '<hp:formCharPr charPrIDRef="0" followContext="0" autoSz="0" wordWrap="0"/>';
  const box = `<hp:sz width="${v.width || w0}" widthRelTo="ABSOLUTE" height="${v.height || h0}" heightRelTo="ABSOLUTE" protect="0"/><hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="1" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/><hp:outMargin left="0" right="0" top="0" bottom="0"/>`;
  const at = {
    push: ['btn', `caption="${xml(v.caption)}" radioGroupName="" triState="0"`, char],
    check: ['checkBtn', `caption="${xml(v.caption)}" value="UNCHECKED" radioGroupName="" triState="0" backStyle="OPAQUE"`, char],
    radio: ['radioBtn', `caption="${xml(v.caption)}" value="UNCHECKED" radioGroupName="${xml(v.group)}" triState="0" backStyle="OPAQUE"`, char],
    combo: ['comboBox', `listBoxRows="10" listBoxWidth="0" editEnable="1" selectedValue="${xml(v.items?.[0] || '')}"`, char + (v.items?.length ? v.items : ['']).map((t) => `<hp:listItem displayText="${xml(t)}" value="${xml(t)}"/>`).join('')],
    edit: ['edit', 'multiLine="0" passwordChar="" maxLength="2147483647" scrollBars="NONE" tabKeyBehavior="NEXT_OBJECT" numOnly="0" readOnly="0" alignText="LEFT"', `${char}<hp:text>${xml(v.text)}</hp:text>`],
  }[kind];
  return `<hp:run charPrIDRef="0"><hp:${at[0]} ${at[1]} ${common}>${at[2]}${box}</hp:${at[0]}><hp:t/></hp:run>`;
}
