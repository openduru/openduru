// 새 표 넣기. 엔진은 있는 표의 줄과 칸만 다루어, PPTX 속의 그 슬라이드에 표를 적는다. 나머지 부품은 그대로 둔다. 화면(DOM)을 모른다.
import { readZip, writeZip } from '../tools/zip.js';

const no = (m = '이 문서에서는 할 수 없는 작업입니다.') => { throw Object.assign(new Error(m), { code: 'refused' }); };
const P = 'http://schemas.openxmlformats.org/presentationml/2006/main', A = 'http://schemas.openxmlformats.org/drawingml/2006/main', TABLE = 'http://schemas.openxmlformats.org/drawingml/2006/table';
const STYLE = '{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}', ROW = 370840; // 새 표의 기본 스타일(강조 1)과 18pt 글 한 줄의 높이
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`), pick = (tag, name) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
const join = (base, to) => { if (to.startsWith('/')) return to.slice(1); const out = base.split('/').slice(0, -1); for (const x of to.split('/')) if (x === '..') out.pop(); else if (x !== '.') out.push(x); return out.join('/'); };

/** at번째 슬라이드의 맨 앞에 줄 rows, 칸 cols의 빈 표를 가운데에 넣는다 → 새 PPTX 바이트 */
export async function addTable(bytes, at, { rows, cols, name = '표' }) {
  const files = await readZip(bytes), text = (p) => { const f = files.find((x) => x.name === p); return f ? new TextDecoder().decode(f.data) : ''; };
  const main = join('', pick([...text('_rels/.rels').matchAll(/<Relationship\b[^>]*>/g)].map((m) => m[0]).find((r) => /\/officeDocument"/.test(r)) || '', 'Target') || no()), deck = text(main), rels = text(main.replace(/([^/]+)$/, '_rels/$1.rels'));
  const id = [...deck.matchAll(/<p:sldId\b[^>]*>/g)].map((m) => pick(m[0], 'r:id'))[at], rel = [...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => m[0]).find((r) => pick(r, 'Id') === id), part = rel && join(main, pick(rel, 'Target')), file = files.find((f) => f.name === part); if (!id || !file) no();
  const xml = text(part), size = /<p:sldSz\b[^>]*>/.exec(deck)?.[0] || '', W = Number(pick(size, 'cx')) || 9144000, H = Number(pick(size, 'cy')) || 6858000;
  if (!xml.slice(0, 4000).includes(`xmlns:p="${P}"`)) no(); // 다른 이름 공간(엄격한 OOXML)은 다루지 않는다
  const end = xml.lastIndexOf('</p:spTree>'); if (end < 0) no();
  // 묶음 밖, 나무의 끝(확장 목록이 있으면 그 앞)
  const tail = /<p:extLst\b(?:(?!<\/p:extLst>)[\s\S])*<\/p:extLst>\s*$/.exec(xml.slice(0, end)), spot = tail ? tail.index : end;
  const next = Math.max(1, ...[...xml.matchAll(/<p:cNvPr\b[^>]*>/g)].map((m) => Number(pick(m[0], 'id')) || 0)) + 1;
  const col = Math.floor((W * 2) / 3 / cols), row = Math.min(ROW, Math.floor((H * 0.9) / rows)), w = col * cols, h = row * rows;
  const cell = '<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="ko-KR"/></a:p></a:txBody><a:tcPr/></a:tc>';
  let x = Math.round((W - w) / 2), y = Math.round((H - h) / 2); while (new RegExp(`<a:off\\b[^>]* x="${x}" y="${y}"`).test(xml)) { x += 152400; y += 152400; } // 같은 자리에 표가 있으면 비켜 놓는다
  const frame = `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${next}" name="${esc(name)}"/><p:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="${A}" noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>`
    + `<p:xfrm><a:off xmlns:a="${A}" x="${x}" y="${y}"/><a:ext xmlns:a="${A}" cx="${w}" cy="${h}"/></p:xfrm><a:graphic xmlns:a="${A}"><a:graphicData uri="${TABLE}"><a:tbl><a:tblPr firstRow="1" bandRow="1"><a:tableStyleId>${STYLE}</a:tableStyleId></a:tblPr>`
    + `<a:tblGrid>${`<a:gridCol w="${col}"/>`.repeat(cols)}</a:tblGrid>${`<a:tr h="${row}">${cell.repeat(cols)}</a:tr>`.repeat(rows)}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
  return writeZip(files.map((f) => (f === file ? { ...f, data: new TextEncoder().encode(xml.slice(0, spot) + frame + xml.slice(spot)) } : f)));
}
