// 원고지: 바탕쪽에 칸을 그리고, 글이 칸마다 한 글자씩 들어가게 글자 격자와 줄 격자를 켠 새 문서를 짓는다. 화면(DOM)을 모른다.
import { readZip, writeZip } from '../tools/zip.js';
import { DocOps } from './doc-ops.js';
import { TableOps } from './table-ops.js';
import { setPage } from './page-ops.js';
import { openMaster } from './long-ops.js';

const HEADER = 'Contents/header.xml';
const HU = 7200 / 25.4, hu = (mm) => Math.round(mm * HU), SECTION = 'Contents/section0.xml', MASTER = 'Contents/masterpage0.xml', BODY = '바탕';
/** 크기는 mm. cell 칸, gap 줄 사이 */
export const SHEETS = [
  { id: '200', name: '200자 (20칸 10줄)', cols: 20, rows: 10, cell: 12, gap: 5.5, wide: true, pt: 20 },
  { id: '400', name: '400자 (20칸 20줄)', cols: 20, rows: 20, cell: 8.5, gap: 4, wide: false, pt: 14 },
  { id: '1000', name: '1000자 (25칸 40줄)', cols: 25, rows: 40, cell: 6.4, gap: 0, wide: false, pt: 11 },
];
export const INKS = [['#c0392b', '붉은색'], ['#2e7d5b', '초록색'], ['#33619e', '파란색'], ['#555555', '회색']];
/** 글 칸 하나와 사이 칸 하나로 된 표를 원고지 크기로 늘린다 */
function grow(table, s) {
  const made = table.match(/<hp:tc [\s\S]*?<\/hp:tc>/g), rows = s.gap ? s.rows * 2 - 1 : s.rows;
  let id = 1;
  const row = (r) => `<hp:tr>${Array.from({ length: s.cols }, (_, c) => made[s.gap && r % 2 ? 1 : 0].replace(/<hp:cellAddr [^>]*>/, `<hp:cellAddr colAddr="${c}" rowAddr="${r}"/>`).replace(/<hp:p id="\d+"/, () => `<hp:p id="${++id}"`)).join('')}</hp:tr>`;
  return table.replace(/ rowCnt="\d+" colCnt="\d+"/, ` rowCnt="${rows}" colCnt="${s.cols}"`)
    .replace(/<hp:sz width="\d+"/, `<hp:sz width="${hu(s.cell) * s.cols}"`).replace(/(<hp:sz [^>]* height=")\d+/, `$1${hu(s.cell) * s.rows + hu(s.gap) * (rows - s.rows)}`)
    .replace(/<hp:tr>[\s\S]*<\/hp:tr>/, () => Array.from({ length: rows }, (_, r) => row(r)).join(''));
}
/** → HWPX 바이트 */
export async function manuscript(HwpDocument, s, ink = INKS[0][0]) {
  const d = HwpDocument.createEmpty();
  let files;
  try {
    d.createBlankDocument();
    const ops = new DocOps(d), W = s.wide ? 297 : 210, H = s.wide ? 210 : 297, w = s.cols * s.cell, pitch = s.cell + s.gap, h = s.rows * pitch - s.gap, left = (W - w) / 2, top = (H - h) / 2;
    const lift = -s.gap / 2; // 글은 줄(칸+사이) 높이의 가운데에 놓인다. 칸 가운데에 오게 본문을 사이의 반만큼 올린다
    const spare = Math.round(hu(s.cell) / 4); // 본문이 칸·줄 수에 딱 맞으면 정품이 반올림 끝에 한 칸, 한 줄 적게 센다. 한 칸이 안 되는 여유를 둔다
    setPage(ops, 0, { width: hu(210), height: hu(297), landscape: s.wide, marginLeft: hu(left), marginRight: hu(W) - hu(left) - hu(s.cell) * s.cols - spare, marginTop: hu(top + lift), marginBottom: Math.max(0, hu(H) - hu(top + lift) - hu(pitch) * s.rows - spare), marginHeader: 0, marginFooter: 0, marginGutter: 0 }, true);
    // 칸이 많으면 하나씩 만드는 데 몇 초씩 걸린다. 글 칸과 사이 칸을 하나씩만 만들고 아래에서 늘린다
    const p = ops.table({ sec: 0, para: 0, off: 0, cell: null }, 2, 1);
    ops.layoutChanged();
    const t = new TableOps(ops), all = t.cells(p), gap = (c) => !!s.gap && c.row % 2 === 1, zero = { paddingLeft: 0, paddingRight: 0, paddingTop: 0, paddingBottom: 0, applyInnerMargin: true };
    t.setTableProps(p, { treatAsChar: false, textWrap: 'BehindText', horzRelTo: 'Paper', horzAlign: 'Left', horzOffset: hu(left), vertRelTo: 'Paper', vertAlign: 'Top', vertOffset: hu(top), restrictInPage: false, pageBreak: 0, repeatHeader: false, outerLeft: 0, outerRight: 0, outerTop: 0, outerBottom: 0 });
    const line = { type: 1, width: 0, color: ink }, none = { type: 0, width: 0, color: '#000000' };
    if (s.gap) t.setProps(p, { cells: all.filter(gap) }, { ...zero, borderLeft: none, borderRight: none, borderTop: line, borderBottom: line });
    t.setProps(p, { cells: all.filter((c) => !gap(c)) }, { ...zero, borderLeft: line, borderRight: line, borderTop: line, borderBottom: line });
    for (const [a, b] of all.filter(gap).map((c) => t.content(p, c.cellIdx))) ops.applyChar(a, b, { fontSize: 100 });
    d.resizeTableCellsByPath(p.sec, p.cell.ppi, JSON.stringify(p.cell.path), JSON.stringify(all.map((c) => { const now = t.props(p, c.cellIdx); return { cellIdx: c.cellIdx, widthDelta: hu(s.cell) - now.width, heightDelta: hu(gap(c) ? s.gap : s.cell) - now.height }; })));
    const own = JSON.parse(d.getSectionDef(0));
    d.setSectionDef(0, JSON.stringify({ ...own, charGrid: hu(s.cell), lineGrid: hu(pitch), wonggojiFormat: true }));
    openMaster(ops, 0, 0, 0); d.insertTextInHeaderFooter(0, true, 16, 0, 0, BODY);
    files = await readZip(d.exportHwpx());
  } finally { d.free(); }
  // 엔진은 바탕쪽에 표를 넣지 못한다. 본문에 만든 표를 바탕쪽으로 옮긴다
  const dec = new TextDecoder(), enc = new TextEncoder(), text = (n) => dec.decode(files.find((f) => f.name === n).data), sec = text(SECTION), a = sec.indexOf('<hp:tbl '), b = sec.lastIndexOf('</hp:tbl>') + 9;
  if (a < 0 || !text(MASTER).includes(`<hp:t>${BODY}</hp:t>`)) throw new Error('원고지를 만들지 못했습니다');
  // 줄 격자는 표 칸 안의 글에도 걸려 줄 사이 칸을 키운다. 칸 글의 문단 모양을 격자를 따르지 않는 것으로 바꾼다
  let table = sec.slice(a, b), head = text(HEADER), next = Math.max(...[...head.matchAll(/<hh:paraPr id="(\d+)"/g)].map((m) => Number(m[1]))) + 1;
  for (const id of new Set([...table.matchAll(/ paraPrIDRef="(\d+)"/g)].map((m) => m[1]))) {
    const shape = new RegExp(`<hh:paraPr id="${id}"[\\s\\S]*?</hh:paraPr>`).exec(head)?.[0];
    if (!shape) continue;
    head = head.replace('</hh:paraProperties>', () => `${shape.replace(`id="${id}"`, `id="${next}"`).replace(/snapToGrid="1"/, 'snapToGrid="0"')}</hh:paraProperties>`);
    table = table.replaceAll(` paraPrIDRef="${id}"`, ` paraPrIDRef="#${next++}"`);
  }
  table = grow(table.replaceAll('paraPrIDRef="#', 'paraPrIDRef="'), s);
  head = head.replace(/<hh:paraProperties itemCnt="\d+"/, `<hh:paraProperties itemCnt="${next}"`);
  const put = { [HEADER]: head, [SECTION]: sec.slice(0, a) + sec.slice(b), [MASTER]: text(MASTER).replace(`<hp:t>${BODY}</hp:t>`, `${table}<hp:t/>`) };
  const made = new HwpDocument(await writeZip(files.map(({ name, data }) => ({ name, data: put[name] ? enc.encode(put[name]) : data }))));
  try {
    const ops = new DocOps(made), base = ops.styles().find((x) => x.name === '바탕글');
    ops.applyPara({ sec: 0, para: 0, off: 0, cell: null }, { sec: 0, para: 0, off: 0, cell: null }, { alignment: 'left', lineSpacingType: 'Percent', lineSpacing: 100 });
    if (base) made.updateStyleShapes(base.id, JSON.stringify({ fontSize: s.pt * 100 }), JSON.stringify({ alignment: 'left', lineSpacingType: 'Percent', lineSpacing: 100 }));
    return made.exportHwpx();
  } finally { made.free(); }
}
/** 문서 본문의 글을 문단마다. 표와 그림은 뺀다 */
export function bodyLines(ops) {
  const lines = [];
  for (let sec = 0; sec < ops.doc.getSectionCount(); sec++) for (let para = 0, n = ops.doc.getParagraphCount(sec); para < n; para++) {
    const t = ops.text({ sec, para, off: 0, cell: null }), plain = t.replace(/\uFFFC/g, '').replace(/[\u0000-\u0008\u000b-\u001f]/g, '').replace(/\t/g, ' ').trimEnd();
    if (plain || !t) lines.push(plain); // 개체만 든 문단은 빈 줄로도 남기지 않는다
  }
  while (lines.length && !lines.at(-1)) lines.pop();
  return lines;
}
/** 원고지에 글을 담는다. indent면 문단의 첫 칸을 비운다 → HWPX 바이트 */
export function fillSheet(HwpDocument, bytes, lines, indent = true) {
  const d = new HwpDocument(bytes);
  try { new DocOps(d).insert({ sec: 0, para: 0, off: 0, cell: null }, lines.map((t) => (indent && t && !/^\s/.test(t) ? ` ${t}` : t)).join('\n')); return d.exportHwpx(); } finally { d.free(); }
}
