// 차트: 넣을 차트의 내용(OOXML)을 만들고, 문서에 든 차트의 값을 읽고 고친다. 화면(DOM)을 모른다.
import { at } from './doc-ops.js';

const parse = (s) => (typeof s === 'string' ? JSON.parse(s) : s);
const esc = (s) => String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// 우리 화면이 정품과 같은 모습으로 그리는 것만 둔다
export const CHARTS = [
  ['column', '세로 막대'], ['column-stack', '쌓은 세로 막대'], ['column-full', '100% 세로 막대'], ['bar', '가로 막대'], ['bar-stack', '쌓은 가로 막대'], ['bar-full', '100% 가로 막대'],
  ['line', '꺾은선'], ['line-mark', '점을 찍은 꺾은선'], ['line-stack', '쌓은 꺾은선'], ['area', '영역'], ['area-stack', '쌓은 영역'], ['pie', '원'], ['doughnut', '도넛'], ['radar', '방사형'],
  ['column-3d', '입체 세로 막대'], ['bar-3d', '입체 가로 막대'], ['pie-3d', '입체 원'],
];
export const LEGENDS = [['r', '오른쪽'], ['b', '아래'], ['l', '왼쪽'], ['t', '위'], ['', '없음']];
const col = (i) => (i < 26 ? '' : String.fromCharCode(64 + Math.floor(i / 26))) + String.fromCharCode(65 + (i % 26));
const pts = (list) => `<c:ptCount val="${list.length}"/>${list.map((x, k) => `<c:pt idx="${k}"><c:v>${esc(x)}</c:v></c:pt>`).join('')}`;
const text = (ref, list) => `<c:strRef><c:f>${ref}</c:f><c:strCache>${pts(list)}</c:strCache></c:strRef>`;
const axis = (tag, id, other, pos, more) => `<c:${tag}><c:axId val="${id}"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="${pos}"/>${more}<c:majorTickMark val="out"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:crossAx val="${other}"/><c:crosses val="autoZero"/></c:${tag}>`;

/** 미리 만든 색 묶음. 첫 묶음은 정품이 스스로 고르는 색(적지 않는다) */
export const PALETTES = [
  ['기본', null], ['청록', ['#0f766e', '#f59e0b', '#475569', '#14b8a6', '#b45309', '#94a3b8']], ['또렷하게', ['#1d4ed8', '#dc2626', '#16a34a', '#f59e0b', '#7c3aed', '#0891b2']],
  ['차분하게', ['#4e6e8e', '#8ea9a3', '#c79a6b', '#7d6b91', '#9aa66f', '#b0757c']], ['한 색으로', ['#134e4a', '#0f766e', '#2a9d8f', '#6bbdb2', '#a3d5ce', '#d3ebe7']], ['회색', ['#212529', '#495057', '#868e96', '#adb5bd', '#ced4da', '#e9ecef']],
];
const KIND = { column: ['bar', 'col', 'clustered'], 'column-stack': ['bar', 'col', 'stacked'], 'column-full': ['bar', 'col', 'percentStacked'], bar: ['bar', 'bar', 'clustered'], 'bar-stack': ['bar', 'bar', 'stacked'], 'bar-full': ['bar', 'bar', 'percentStacked'],
  line: ['line', '', 'standard'], 'line-mark': ['line', 'mark', 'standard'], 'line-stack': ['line', '', 'stacked'], area: ['area', '', 'standard'], 'area-stack': ['area', '', 'stacked'], pie: ['pie'], doughnut: ['doughnut'], radar: ['radar'],
  'column-3d': ['bar3D', 'col', 'clustered'], 'bar-3d': ['bar3D', 'bar', 'clustered'], 'pie-3d': ['pie3D'] };
export const isRound = (type) => /^(pie|doughnut)/.test(type), noAxisTitle = (type) => isRound(type) || type === 'radar';
const rich = (t, turn = '') => `<c:title><c:tx><c:rich><a:bodyPr${turn}/><a:lstStyle/><a:p><a:r><a:rPr lang="ko-KR" b="0"/><a:t>${esc(t)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>`;
const paint = (hex) => `<a:solidFill><a:srgbClr val="${hex.slice(1).toUpperCase()}"/></a:solidFill>`;

/** o: { type, title, legend: 'r' | 'b' | 'l' | 't' | '', labels, series: [{ name, values: 글로 적은 수 }], x·y: 축 제목, grid: 눈금선, values: 값 이름표, palette: PALETTES의 번호, back: 배경색 } */
export function chartXml({ type, title = '', legend = 'r', labels, series, x = '', y = '', grid = true, values = false, palette = 0, back = '' }) {
  const n = labels.length, [plotKind, way, grouping] = KIND[type] || KIND.column, round = isRound(type), side = way === 'bar', solid = /3D$/.test(plotKind), lines = plotKind === 'line' || plotKind === 'radar', colors = PALETTES[palette]?.[1];
  const colorOf = (k) => colors[k % colors.length], look = (k) => (!colors ? '' : lines ? `<c:spPr><a:ln w="28575">${paint(colorOf(k))}</a:ln></c:spPr>` : `<c:spPr>${paint(colorOf(k))}</c:spPr>`);
  const stack = ['stacked', 'percentStacked'].includes(grouping), spot = solid || round || plotKind === 'area' ? '' : lines ? 't' : stack ? 'ctr' : 'outEnd';
  const tag = values && !solid ? `<c:dLbls>${spot ? `<c:dLblPos val="${spot}"/>` : ''}<c:showLegendKey val="0"/><c:showVal val="1"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/></c:dLbls>` : '';
  const ser = (s, i) => {
    const c = col(i + 1), mark = !lines ? '' : way === 'mark' ? `<c:marker><c:symbol val="circle"/><c:size val="6"/>${look(i) && `<c:spPr>${paint(colorOf(i))}</c:spPr>`}</c:marker>` : '<c:marker><c:symbol val="none"/></c:marker>';
    const points = round && colors ? labels.map((_, k) => `<c:dPt><c:idx val="${k}"/>${look(k)}</c:dPt>`).join('') : '';
    return `<c:ser><c:idx val="${i}"/><c:order val="${i}"/><c:tx>${text(`Sheet1!$${c}$1`, [s.name])}</c:tx>${round ? '' : look(i)}${mark}${points}${tag}<c:cat>${text(`Sheet1!$A$2:$A$${n + 1}`, labels)}</c:cat><c:val><c:numRef><c:f>Sheet1!$${c}$2:$${c}$${n + 1}</c:f><c:numCache><c:formatCode>General</c:formatCode>${pts(s.values)}</c:numCache></c:numRef></c:val>${plotKind === 'line' ? '<c:smooth val="0"/>' : ''}</c:ser>`;
  };
  const all = series.map(ser).join(''), ids = '<c:axId val="111"/><c:axId val="112"/>', group = `<c:grouping val="${grouping}"/><c:varyColors val="0"/>`;
  const plot = plotKind === 'pie3D' ? `<c:pie3DChart><c:varyColors val="1"/>${all}</c:pie3DChart>`
    : plotKind === 'bar3D' ? `<c:bar3DChart><c:barDir val="${way}"/>${group}${all}<c:gapWidth val="150"/><c:shape val="box"/>${ids}<c:axId val="0"/></c:bar3DChart>`
      : plotKind === 'pie' ? `<c:pieChart><c:varyColors val="1"/>${all}<c:firstSliceAng val="0"/></c:pieChart>`
    : plotKind === 'doughnut' ? `<c:doughnutChart><c:varyColors val="1"/>${all}<c:firstSliceAng val="0"/><c:holeSize val="50"/></c:doughnutChart>`
      : plotKind === 'radar' ? `<c:radarChart><c:radarStyle val="marker"/><c:varyColors val="0"/>${all}${ids}</c:radarChart>`
        : plotKind === 'line' ? `<c:lineChart>${group}${all}${way === 'mark' ? '<c:marker val="1"/>' : ''}${ids}</c:lineChart>`
          : plotKind === 'area' ? `<c:areaChart>${group}${all}${ids}</c:areaChart>`
            : `<c:barChart><c:barDir val="${way}"/>${group}${all}<c:gapWidth val="${stack ? 100 : 150}"/>${stack ? '<c:overlap val="100"/>' : ''}${ids}</c:barChart>`;
  const format = grouping === 'percentStacked' ? '<c:numFmt formatCode="0%" sourceLinked="0"/>' : '<c:numFmt formatCode="General" sourceLinked="1"/>', turn = ' rot="-5400000" vert="horz"';
  if (noAxisTitle(type)) { x = ''; y = ''; }
  const axes = round ? '' : axis('catAx', 111, 112, side ? 'l' : 'b', x ? rich(x, side ? turn : '') : '') + axis('valAx', 112, 111, side ? 'b' : 'l', `${grid ? '<c:majorGridlines/>' : ''}${y ? rich(y, side ? '' : turn) : ''}${format}`);
  const head = title ? `${rich(title)}<c:autoTitleDeleted val="0"/>` : '<c:autoTitleDeleted val="1"/>';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes" ?><c:chartSpace xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:date1904 val="0"/><c:roundedCorners val="0"/><c:chart>${head}${!solid ? '' : round ? '<c:view3D><c:rotX val="30"/><c:rotY val="0"/><c:rAngAx val="0"/><c:perspective val="30"/></c:view3D>' : '<c:view3D><c:rotX val="15"/><c:rotY val="20"/><c:rAngAx val="1"/></c:view3D>'}<c:plotArea><c:layout/>${plot}${axes}</c:plotArea>${legend ? `<c:legend><c:legendPos val="${legend}"/><c:overlay val="0"/></c:legend>` : ''}<c:plotVisOnly val="1"/></c:chart>${back ? `<c:spPr>${paint(back)}</c:spPr>` : ''}</c:chartSpace>`;
}
/** 본문 자리 p에 글자처럼 넣는다. 크기는 HWPUNIT. 뒤 자리 */
export function addChart(ops, p, o, w, h) {
  const r = parse(ops.doc.insertChart(p.sec, p.para, p.off, w, h, chartXml(o)));
  if (r?.ok === false) throw new Error('차트를 넣지 못했습니다');
  return at(p, p.para, p.off + 1);
}
/** 창에 보일 미리 보기 그림(SVG 글). 빈 문서에 넣어 보고 그 조각만 돌려준다 */
export const chartPicture = (HwpDocument, o, w, h) => xmlPicture(HwpDocument, chartXml(o), w, h);
export function xmlPicture(HwpDocument, xml, w, h) {
  const d = HwpDocument.createEmpty();
  try {
    d.createBlankDocument();
    d.insertChart(0, 0, 0, w, h, xml);
    const g = /<g class="hwp-ooxml-chart">[\s\S]*?<\/g><\/g>\s*(?=<\/g>|<)/.exec(d.renderPageSvg(0)), box = g && /<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/.exec(g[0]);
    if (!box) return '';
    const [x, y, bw, bh] = box.slice(1).map(Number);
    return `<svg viewBox="${x - 1} ${y - 1} ${bw + 2} ${bh + 2}" role="img" aria-label="차트 미리 보기">${d.renderPageSvg(0).match(/<g class="hwp-ooxml-chart">[\s\S]*/)[0].replace(/<\/svg>[\s\S]*$/, '')}</svg>`;
  } catch { return ''; } finally { d.free(); }
}
export const charts = (ops) => { try { return parse(ops.doc.listCharts()) || []; } catch { return []; } };
// 엔진은 이름을 파일에 적힌 그대로(&amp; 따위) 주고, 새 이름에는 <, >, &를 받지 않는다
const plain = (s) => String(s ?? '').replace(/&(lt|gt|quot|apos|amp|#x[\da-f]+|#\d+);/gi, (_, k) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }[k.toLowerCase()] ?? String.fromCodePoint(/^#x/i.test(k) ? parseInt(k.slice(2), 16) : Number(k.slice(1)))));
const raw = (ops, o) => { try { const r = parse(ops.doc.getChartData(o.sec, o.para, o.ctrl)); return r.ok === false || r.axis !== 'category' ? null : r; } catch { return null; } };
/** 엔진의 plot은 세로·가로·쌓은 막대를 가르지 않는다. 우리 종류 이름으로 */
const kindOf = ({ plot, shape: g = {} }) => {
  const three = (k) => (g.is3d ? `${k}3D` : k), way = plot === 'bar' ? g.barDir || 'col' : plot === 'line' ? (g.marker ? 'mark' : '') : '';
  const hit = Object.entries(KIND).filter(([, [k]]) => k === three(plot)), same = hit.filter(([, [, w]]) => (w || '') === way), list = same.length ? same : hit;
  return (list.find(([, k]) => k[2] === g.grouping) || list[0])?.[0] || plot;
};
/** 본문에 놓인 차트의 값 { type, labels, series } | null(읽을 수 없는 차트) */
export function chartData(ops, o) {
  const r = raw(ops, o);
  return r && { ...r, plot: kindOf(r), labels: r.labels.map(plain), series: r.series.map((s) => ({ ...s, name: plain(s.name) })) };
}
/** 값·이름·개수를 고친다. 고치지 못하면 까닭을 던진다 */
export function setChartData(ops, o, { labels, series }) {
  const was = raw(ops, o), keep = (now, old) => (old != null && plain(old) === now ? old : now); // 바꾸지 않은 이름은 적힌 그대로 돌려준다
  const r = parse(ops.doc.setChartData(o.sec, o.para, o.ctrl, JSON.stringify({ structure: true, labels: labels.map((t, i) => keep(t, was?.labels[i])), series: series.map((s, i) => ({ name: keep(s.name, was?.series[i]?.name), values: s.values })) })));
  if (r.ok === false) throw new Error(WHY[r.invalid?.[0]?.reason] || '고칠 수 없는 차트입니다');
}
const WHY = {
  unsafeText: '차트의 새 이름에는 <, >, &를 쓸 수 없습니다',
  candleAnchorBroken: '주식 차트의 첫 줄과 끝 줄은 지우거나 늘릴 수 없습니다', multiLevelLabelsUnsupported: '항목 이름이 두 겹인 차트는 줄 수를 바꿀 수 없습니다',
  seriesNameNotPatchable: '계열 이름을 바꿀 수 없는 차트입니다', valueNotPatchable: '비어 있던 값은 채울 수 없는 차트입니다',
};
const number = (t) => { const s = String(t ?? '').replace(/[,\s%₩원]/g, ''); return s !== '' && Number.isFinite(Number(s)) ? String(Number(s)) : null; };
/** 글 표를 차트 값으로: 첫 줄은 계열 이름, 첫 칸은 항목 이름. 수가 아닌 칸은 0. 만들 수 없으면 null */
export function fromRows(rows) {
  if (rows.length < 2 || rows[0].length < 2) return null;
  const cell = (r, c) => String(rows[r]?.[c] ?? '').replace(/\s+/g, ' ').trim();
  const series = rows[0].slice(1).map((_, i) => ({ name: cell(0, i + 1) || `계열 ${i + 1}`, values: rows.slice(1).map((_, k) => number(cell(k + 1, i + 1)) ?? '0') }));
  return { labels: rows.slice(1).map((_, k) => cell(k + 1, 0) || String(k + 1)), series };
}
export { number };
/** 본문 차트의 원문(OOXML). 읽을 수 없으면 null */
export function chartSource(ops, o) { try { return ops.doc.getChartXml(o.sec, o.para, o.ctrl) || null; } catch { return null; } }
export function setChartSource(ops, o, xml) { ops.doc.setChartXml(o.sec, o.para, o.ctrl, xml); }
