// 예제 한글 문서 만들기 (rhwp 편집 API로 직접 만든다 — 외부 파일 없이).
import { APP_NAME } from './app-name.js';
export function buildSample(HwpDocument, name = APP_NAME) {
  const doc = HwpDocument.createEmpty();
  doc.createBlankDocument(); stampNew(doc);
  const lines = [
    `${name} 예제 문서`,
    `${name}는 광고 없는 무료 오픈소스 파일 오프너입니다. 이 문서는 앱 안에서 rhwp 엔진으로 직접 만든 한글(HWP) 문서입니다.`,
    `찾기(Ctrl+F)에서 "${name}"를 찾아보고, 바꾸기로 다른 말로 바꾼 뒤 HWP나 HWPX로 저장해 보십시오. 저장한 파일은 정품 한글에서도 열 수 있어야 합니다.`,
    '아래 표도 rhwp가 만든 것입니다.',
  ];
  let p = 0;
  doc.insertText(0, 0, 0, lines[0]);
  for (let i = 1; i < lines.length; i++) {
    const r = JSON.parse(doc.splitParagraph(0, p, doc.getParagraphLength(0, p)));
    p = r.paraIdx;
    doc.insertText(0, p, 0, lines[i]);
  }
  try { doc.applyCharFormat(0, 0, 0, lines[0].length, JSON.stringify({ bold: true, fontSize: 2000 })); } catch (e) { /* 서식은 선택 */ }
  const r = JSON.parse(doc.splitParagraph(0, p, doc.getParagraphLength(0, p)));
  p = r.paraIdx;
  doc.createTable(0, p, 0, 3, 3);
  // 쪽 넘김을 볼 수 있게 두 번째 쪽 내용
  let q = doc.getParagraphCount ? doc.getParagraphCount(0) - 1 : p + 1;
  const r2 = JSON.parse(doc.splitParagraph(0, q, doc.getParagraphLength(0, q)));
  q = r2.paraIdx;
  doc.insertPageBreak(0, q, 0);
  q = doc.getParagraphCount(0) - 1;
  doc.insertText(0, q, doc.getParagraphLength(0, q), '두 번째 쪽입니다. 왼쪽 쪽 목록이나 ◀ ▶ 단추로 넘겨 보십시오.');
  return doc;
}

const iso = (d) => d.toISOString().replace(/\.\d+Z$/, 'Z');
/** 새 문서의 문서 정보: 지금 만든 것으로 적고, 엔진의 빈 문서에 든 지은이는 지운다 */
export function stampNew(doc, now = new Date()) {
  const day = `${now.getFullYear()}년 ${now.getMonth() + 1}월 ${now.getDate()}일 ${'일월화수목금토'[now.getDay()]}요일 ${now.getHours() < 12 ? '오전' : '오후'} ${now.getHours() % 12 || 12}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
  doc.setDocumentSummary(JSON.stringify({ author: '', lastSavedBy: '', date: day, createdAt: iso(now), lastSavedAt: iso(now) }));
}
/** 빈 문서 파일의 바이트. ext: 'hwpx' | 'hwp', page: 편집 용지(HWPUNIT, 바꿀 값만) */
export function blankBytes(HwpDocument, ext, page = null) {
  const doc = HwpDocument.createEmpty();
  try { doc.createBlankDocument(); stampNew(doc); if (page) doc.setPageDef(0, JSON.stringify({ ...JSON.parse(doc.getPageDef(0)), ...page })); return ext === 'hwpx' ? doc.exportHwpx() : doc.exportHwp(); } finally { doc.free(); }
}
