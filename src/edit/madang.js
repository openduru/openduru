// 문서마당: 우리가 만든 서식. 서식은 아래 표에 글로 적어 두고, 고르면 그 자리에서 문서를 만든다. 화면(DOM)을 모른다.
import { DocOps, at } from './doc-ops.js';
import { TableOps } from './table-ops.js';
import { addField } from './insert-ops.js';
import { setPage } from './page-ops.js';
import { walk } from './find-ops.js';

const mm = (v) => Math.round((v * 7200) / 25.4);
// 글 안의 [[안내말]]은 누르면 바로 채우는 누름틀이 된다.
// 줄: t 제목, s 부제, h 소제목, p 본문, c 가운데, r 오른쪽, n 빈 줄, tb 표({ w: 칸 너비 mm, h: 줄 높이 mm, head: 첫 줄, side: 첫 칸을 제목으로, rows })
const D = '[[2027년 3월 2일]]';
const blank = (n, row) => Array.from({ length: n }, () => row);
const nums = (n, cols) => Array.from({ length: n }, (_, i) => [String(i + 1), ...Array(cols - 1).fill('')]);
export const TEMPLATES = [
  { id: 'letter-home', group: '학교', name: '가정통신문', desc: '알리는 글과 회신란', body: [
    ['t', '가정통신문'], ['c', '[[학교 이름과 담당 부서, 전화번호]]'], ['n'], ['h', '[[제목을 적으세요]]'],
    ['p', '학부모님 안녕하십니까? 늘 학교 교육에 관심을 가져 주셔서 고맙습니다.'], ['p', '[[알리는 내용을 적으세요]]'], ['n'],
    ['tb', { w: [35, 135], h: 9, side: true, rows: [['때', '[[날짜와 시간]]'], ['곳', '[[장소]]'], ['대상', '[[대상]]'], ['준비물', '[[준비물]]']] }], ['n'],
    ['c', D], ['c', '[[학교 이름]]장'], ['n'], ['c', '- - - - - - - - - - - - - - - 자르는 선 - - - - - - - - - - - - - - -'], ['h', '회신서'],
    ['tb', { w: [35, 135], h: 9, side: true, rows: [['학생', '      학년      반      번   이름:'], ['참가', '□ 참가합니다      □ 참가하지 않습니다'], ['보호자', '이름:                              (서명)']] }]] },
  { id: 'lesson', group: '학교', name: '수업 계획안', desc: '단계마다 활동과 자료', body: [
    ['t', '수업 계획안'], ['n'],
    ['tb', { w: [25, 60, 25, 60], h: 9, side: [0, 2], rows: [['교과', '[[교과]]', '단원', '[[단원]]'], ['대상', '[[학년과 반]]', '날짜', '[[날짜와 교시]]'], ['배움 목표', '[[목표]]', '준비물', '[[자료]]']] }], ['n'],
    ['tb', { w: [22, 104, 16, 28], h: [9, 38, 78, 34], head: true, rows: [['단계', '배움 활동', '시간', '자료·도움말'], ['열기', '[[생각 열기]]', '5분', ''], ['펼치기', '[[활동]]', '30분', ''], ['닫기', '[[정리와 다음 차시]]', '5분', '']] }], ['n'],
    ['h', '평가'], ['p', '[[평가 기준과 방법]]']] },
  { id: 'roster', group: '학교', name: '명렬표', desc: '번호·이름과 빈 칸 다섯', body: [
    ['t', '[[학년과 반]] 명렬표'], ['tb', { w: [14, 36, 24, 24, 24, 24, 24], h: 7.4, head: true, center: true, rows: [['번호', '이름', '', '', '', '', ''], ...nums(30, 7)] }]] },
  { id: 'award', group: '학교', name: '상장', desc: '가운데에 크게', body: [
    ['n'], ['p', '제      호'], ['n'], ['n'], ['t', '상  장', 40], ['n'], ['n'], ['r', '[[학년 반]]', 16], ['r', '[[이름]]', 20], ['n'], ['n'],
    ['p', '[[무엇을 잘했는지]]', 20], ['p', '위와 같이 다른 친구들에게 본보기가 되었으므로 이 상장을 주어 칭찬합니다.', 20], ['n'], ['n'], ['n'], ['c', D, 16], ['n'], ['n'], ['c', '[[학교 이름]]장', 22]] },
  { id: 'minutes', group: '업무', name: '회의록', desc: '안건·결정·할 일', body: [
    ['t', '회의록'], ['n'],
    ['tb', { w: [25, 60, 25, 60], h: 9, side: [0, 2], rows: [['회의 이름', '[[회의 이름]]', '때', '[[날짜와 시간]]'], ['곳', '[[장소]]', '적은 사람', '[[이름]]'], ['참석', '[[참석한 사람]]', '불참', '[[못 온 사람]]']] }], ['n'],
    ['h', '1. 안건'], ['p', '[[이야기한 것]]'], ['n'], ['h', '2. 결정한 것'], ['p', '[[결정한 것]]'], ['n'], ['h', '3. 할 일'],
    ['tb', { w: [80, 35, 30, 25], h: 9, head: true, rows: [['할 일', '맡은 사람', '마감', '확인'], ...blank(5, ['', '', '', ''])] }]] },
  { id: 'plan', group: '업무', name: '계획서', desc: '목적·내용·예산', body: [
    ['t', '[[계획 이름]] 계획서'], ['r', D], ['n'], ['h', '1. 목적'], ['p', '[[왜 하는지]]'], ['n'], ['h', '2. 개요'],
    ['tb', { w: [30, 140], h: 9, side: true, rows: [['때', '[[기간]]'], ['곳', '[[장소]]'], ['대상', '[[대상과 인원]]'], ['맡은 사람', '[[이름]]']] }], ['n'], ['h', '3. 내용'],
    ['tb', { w: [35, 95, 40], h: 9, head: true, rows: [['때', '할 일', '맡은 사람'], ...blank(5, ['', '', ''])] }], ['n'], ['h', '4. 예산'],
    ['tb', { w: [45, 65, 35, 25], h: 9, head: true, rows: [['항목', '셈한 근거', '금액(원)', '비고'], ...blank(3, ['', '', '', '']), ['합계', '', '', '']] }], ['n'], ['h', '5. 기대하는 점'], ['p', '[[기대하는 점]]']] },
  { id: 'report', group: '업무', name: '보고서', desc: '요약·내용·제안', body: [
    ['t', '[[보고서 제목]]'], ['r', D], ['r', '[[부서와 이름]]'], ['n'], ['h', '요약'], ['tb', { w: [170], h: 24, rows: [['[[한두 문장으로 요약]]']] }], ['n'],
    ['h', '1. 배경'], ['p', '[[배경]]'], ['n'], ['h', '2. 내용'], ['p', '[[내용]]'], ['n'], ['h', '3. 살펴본 결과'], ['p', '[[결과]]'], ['n'], ['h', '4. 제안'], ['p', '[[제안]]']] },
  { id: 'todo', group: '생활', name: '주간 계획표', desc: '요일마다 할 일(가로)', wide: true, body: [
    ['t', '주간 계획표'], ['r', '[[기간]]'],
    ['tb', { w: [25, 33, 33, 33, 33, 33, 33, 33], h: [9, 28, 28, 28, 28], head: true, side: true, center: true, rows: [['', '월', '화', '수', '목', '금', '토', '일'], ...['오전', '오후', '저녁', '메모'].map((k) => [k, ...Array(7).fill('')])] }]] },
  { id: 'invite', group: '생활', name: '초대장', desc: '때와 곳을 알리는 글', body: [
    ['n'], ['n'], ['t', '초대합니다', 32], ['n'], ['n'], ['c', '[[모시는 말씀]]', 14], ['n'], ['n'], ['c', '때  [[날짜와 시간]]', 14], ['c', '곳  [[장소]]', 14], ['n'], ['n'], ['c', D, 12], ['c', '[[보내는 사람]] 드림', 16]] },
  { id: 'budget', group: '생활', name: '용돈 기입장', desc: '들어온 돈·나간 돈', body: [
    ['t', '용돈 기입장'], ['r', '이름: [[이름]]'], ['tb', { w: [25, 55, 30, 30, 30], h: 8.4, head: true, center: true, rows: [['날짜', '내용', '들어온 돈', '나간 돈', '남은 돈'], ...blank(23, ['', '', '', '', '']), ['', '합계', '', '', '']] }]] },
];

const LOOK = { t: [22, 'center', true], s: [13, 'center'], h: [13, 'left', true], p: [11, 'justify'], c: [11, 'center'], r: [11, 'right'], n: [11, 'justify'], tb: [4, 'justify'] };

/** 문단의 글자 크기. 빈 문단은 글자를 하나 넣었다 지워 크기를 남긴다 */
function dress(ops, p, text, props) {
  const end = ops.insert(p, text || ' ');
  ops.applyChar(p, end, props);
  if (!text) ops.deleteRange(p, end);
}
/** 적어 둔 [[안내말]]을 누름틀로. 문단을 나누기 전에 넣으면 누름틀이 다음 문단으로 딸려 가므로 맨 끝에 한다 */
function toFields(ops) {
  const hits = [];
  for (const { p } of walk(ops)) for (const m of ops.text(p).matchAll(/\[\[(.+?)\]\]/g)) hits.push([at(p, p.para, m.index), m[0].length, m[1]]);
  for (const [p, n, guide] of hits.reverse()) {
    const shape = ops.charShape(p);
    ops.deleteRange(p, at(p, p.para, p.off + n));
    if (!ops.len(p)) { const end = ops.insert(p, ' '); ops.applyCharShape(p, end, shape); ops.deleteRange(p, end); } // 빈 문단에도 글자 크기를 남긴다
    addField(ops, p, { guide });
  }
}
function table(ops, p, { w, h, head, side, center, rows }) {
  const first = ops.table(p, rows.length, w.length);
  ops.layoutChanged();
  const t = new TableOps(ops), cells = t.cells(first), path = JSON.stringify(first.cell.path), high = (r) => (Array.isArray(h) ? h[r] : h);
  const isHead = (c) => (head && c.row === 0) || (side === true ? c.col === 0 : Array.isArray(side) && side.includes(c.col));
  ops.doc.resizeTableCellsByPath(first.sec, first.cell.ppi, path, JSON.stringify(cells.map((c) => { const now = t.props(first, c.cellIdx); return { cellIdx: c.cellIdx, widthDelta: mm(w[c.col]) - now.width, heightDelta: mm(high(c.row)) - now.height }; })));
  t.setProps(first, { cells }, { verticalAlign: 1 });
  t.setProps(first, { cells: cells.filter(isHead) }, { fillType: 'solid', fillColor: '#e8f1ef', patternType: -1 });
  for (const c of cells) {
    const a = ops.cellStart(first, c.cellIdx);
    dress(ops, a, rows[c.row][c.col], { fontSize: 1100, bold: !!isHead(c) });
    if (isHead(c) || center) ops.applyPara(a, a, { alignment: 'center' });
  }
}
/** 앱에 보이는 서식. 새로 다듬은 것만 `ready: true`를 단다. 하나도 없으면 홈의 단추도 감추고, 창에는 담은 서식만 보인다 */
export const READY = TEMPLATES.filter((t) => t.ready);
/** 서식을 문서로 → HWPX 바이트. empty: 빈 문서 바이트 */
export function buildTemplate(HwpDocument, spec, empty) {
  const doc = new HwpDocument(empty);
  try {
    const ops = new DocOps(doc);
    setPage(ops, 0, { width: mm(210), height: mm(297), landscape: !!spec.wide, marginLeft: mm(20), marginRight: mm(20), marginTop: mm(15), marginBottom: mm(15), marginHeader: mm(5), marginFooter: mm(5) });
    let p = { sec: 0, para: 0, off: 0, cell: null };
    spec.body.forEach(([kind, value, size], i) => {
      if (i) { // 앞 줄 뒤에 새 줄
        const last = doc.getParagraphCount(0) - 1, end = at(p, last, 0);
        p = ops.split(at(end, last, ops.len(end)));
      }
      const [pt, align, bold] = LOOK[kind] || LOOK.p, a = at(p, p.para, 0);
      ops.applyPara(a, a, { alignment: align });
      dress(ops, a, kind === 'tb' ? '' : value, { fontSize: (size || pt) * 100, bold: !!bold });
      if (kind === 'tb') table(ops, a, value);
    });
    toFields(ops);
    return doc.exportHwpx();
  } finally { doc.free(); }
}
