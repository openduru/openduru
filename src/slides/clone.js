// 도형 복사와 찾아 바꾸기의 셈. 엔진에 도형 복제가 없어, 같은 도형을 새로 만들고 그려진 모양이 똑같은지 견준다. 화면(DOM)을 모른다.
import { isLine } from './shapes.js';
const HEX = /^#[0-9a-f]{6}$/i;
const styleOf = (s = {}) => { const out = { bold: !!s.bold, italic: !!s.italic }; for (const k of ['fontSizePt', 'color', 'fontFamily', 'underline', 'strike', 'spacingPt', 'baselinePct']) if (s[k] != null) out[k] = s[k]; return out; };
const lineOf = (s) => ({ ...(s.drawnLine || { color: '#000000', widthPt: 0.75 }), ...(s.outline?.style ? { dash: s.outline.style } : {}) });
/** 만들 수 있는 도형인가(표·차트·묶음은 엔진이 새로 만들지 못한다) */
export const canClone = (s) => !s.graphic && !s.children?.length && (s.kind !== 'picture' || !!s.mediaPartPath);

/** 도형 하나를 만드는 첫 일. media: 그림의 { type, base64 } */
export function make(s, slide, media, rect = { x: s.x, y: s.y, width: s.width, height: s.height }) {
  if (s.kind === 'picture') return ['addPicture', { slide, draft: { name: s.name, rect, contentType: media.type, mediaBase64: media.base64 } }];
  if (isLine(s)) { const o = s.outline || {}, [a, b] = s.flipV ? [rect.y + rect.height, rect.y] : [rect.y, rect.y + rect.height], [l, r] = s.flipH ? [rect.x + rect.width, rect.x] : [rect.x, rect.x + rect.width]; return ['addLine', { slide, draft: { name: s.name, from: { x: l, y: a }, to: { x: r, y: b }, stroke: { ...lineOf(s), ...(o.headEnd ? { headEnd: o.headEnd } : {}), ...(o.tailEnd ? { tailEnd: o.tailEnd } : {}) } } }]; }
  const fill = HEX.test(s.resolvedFillColor || '') ? s.resolvedFillColor : null;
  return s.geometry === 'rect' && !fill && !s.textAnchor && s.textStories?.length ? ['addText', { slide, draft: { name: s.name, rect, text: '', style: {} } }] : ['addShape', { slide, draft: { name: s.name, geometry: s.geometry, rect, fill, text: '', style: {}, ...(s.textAnchor ? { textAnchor: s.textAnchor } : {}) } }];
}
/** 만든 도형에 입힐 것들: 선, 돌림, 글과 맞춤, 글머리표(문단의 list: 엔진의 lists가 준 것) */
export function dress(s, slide, shape) {
  const out = []; if (!isLine(s) && s.drawnLine) out.push(['stroke', { slide, shape, stroke: lineOf(s) }]);
  if (s.rotationDeg) out.push(['rotate', { slide, shape, degrees: s.rotationDeg }]);
  const old = s.textStories?.[0], story = `story:${shape}:0`; if (!old || old.length <= 1) return out;
  if (old.paragraphs.length > 1) out.push(['type', { story, from: 0, to: 0, text: '\n'.repeat(old.paragraphs.length - 1) }]);
  let at = 0; for (const p of old.paragraphs) { const from = at; for (const r of p.runs) { if (!r.text) continue; const style = styleOf(r.style); out.push(['type', { story, from: at, to: at, text: r.text.replace(/\n/g, '\u000b'), style, like: style }]); at += r.text.length; } if (p.alignment) out.push(['align', { story, from, to: at, align: p.alignment }]); if (p.list && (p.list.bullet || p.list.level || p.list.hang.marginLeft || p.list.hang.indent)) out.push(['putList', { story, from, to: at, look: p.list }]); at++; }
  return out;
}
/** 그려진 선 { color, widthPt } | null. 굵기나 색을 적지 않은 도형은 테마를 따르므로 그려진 값을 쓴다 */
export function strokeOf(list, id) { let got = null; (function look(items) { for (const p of items || []) { if (p.shapeId === id && p.kind === 'shape' && p.stroke) got ||= p.stroke; if (p.primitives) look(p.primitives); } })(list.primitives); return got && HEX.test(got.color || '') ? { color: got.color, widthPt: got.width * 0.75 } : null; }
/** 그려진 목록에서 그 도형의 것만, 이름표와 눈에 안 띄는 차이(모서리 이음)를 떼고 */
export function drawnAs(list, id) {
  const out = []; (function look(items) { for (const p of items || []) if (p.shapeId === id) out.push(p); else if (p.primitives) look(p.primitives); })(list.primitives);
  return JSON.stringify(out, (k, v) => (/^(objectId|fontId|join|shapeId|storyId|paragraphId|name|assetId|mediaPartPath|partPath|src|path|z|zIndex|order|sourceId)$/.test(k) && typeof v !== 'object' ? undefined : k === 'rotationDeg' ? ((Math.round(v * 50) / 50) % 360 + 360) % 360 : typeof v === 'number' ? Math.round(v * 50) / 50 : k === 'geometry' && v === 'straightConnector1' ? 'line' : v));
}

/** 한 글(문단들)에서 바꿀 자리들 [[from, to], …]. 문단을 넘는 글은 찾지 않는다 */
export function hits(paragraphs, word, exact = false) {
  const out = [], w = exact ? word : word.toLowerCase(); let at = 0; if (!word) return out;
  for (const p of paragraphs) { const text = p.runs.map((r) => r.text).join(''), t = exact ? text : text.toLowerCase(); if (t.length === text.length) for (let i = t.indexOf(w); i >= 0; i = t.indexOf(w, i + w.length)) out.push([at + i, at + i + w.length]); at += text.length + 1; } return out;
}
/** 슬라이드의 모든 글의 이름: 도형, 묶음 속, 표의 칸 */
export function stories(slide) { const out = []; (function look(shapes) { for (const s of shapes || []) { for (const t of s.textStories || []) out.push(t.id); (s.graphic?.rows || []).forEach((r, y) => r.cells.forEach((_, x) => out.push(`story:${s.id}:table:${y}:${x}`))); look(s.children); } })(slide.shapes); return [...new Set(out)]; }
