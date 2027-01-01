// 문서에 든 차트의 모양을 읽고 바꾼다: 값 축의 범위, 계열 색, 추세선, 글자, 입체 각도.
// 차트 원문(OOXML)에서 바꿀 곳만 고치고 나머지는 적힌 그대로 둔다. 화면(DOM)을 모른다.
export const TRENDS = [['', '없음'], ['linear', '선형'], ['log', '로그'], ['poly', '다항식'], ['power', '거듭제곱'], ['exp', '지수'], ['movingAvg', '이동 평균']];
const HEX = /^#[0-9a-f]{6}$/i;
const fill = (hex) => `<a:solidFill><a:srgbClr val="${hex.slice(1).toUpperCase()}"/></a:solidFill>`;
/** 처음 나오는 <c:tag …>…</c:tag> 또는 <c:tag …/>의 [처음, 끝]. 같은 이름이 겹쳐 든 일은 없는 태그에만 쓴다 */
function span(s, tag, from = 0) {
  const m = new RegExp(`<${tag}(?=[\\s/>])[^>]*>`, 'g'); m.lastIndex = from;
  const a = m.exec(s); if (!a) return null;
  if (a[0].endsWith('/>')) return [a.index, m.lastIndex];
  const e = s.indexOf(`</${tag}>`, m.lastIndex); return e < 0 ? null : [a.index, e + tag.length + 3];
}
const val = (s, tag) => new RegExp(`<${tag}\\s[^>]*?val="([^"]*)"`).exec(s)?.[1];
const cut = (s, tag) => { const p = span(s, tag); return p ? s.slice(0, p[0]) + s.slice(p[1]) : s; };
/** 태그들 가운데 먼저 나오는 것 앞에 넣는다. 없으면 end 앞 */
function before(s, tags, end, add) {
  const at = tags.map((t) => s.search(new RegExp(`<${t}(?=[\\s/>])`))).filter((i) => i >= 0), i = at.length ? Math.min(...at) : s.lastIndexOf(end);
  return i < 0 ? s : s.slice(0, i) + add + s.slice(i);
}
/** s 안의 tag 토막마다 fn(토막, 차례)으로 바꾼다 */
function each(s, tag, fn) {
  let out = '', at = 0, i = 0;
  for (let p; (p = span(s, tag, at)); at = p[1]) out += s.slice(at, p[0]) + fn(s.slice(...p), i++);
  return out + s.slice(at);
}
const list = (s, tag) => { const out = []; each(s, tag, (x) => { out.push(x); return x; }); return out; };
const kindOf = (s) => /<c:(bar|line|pie|area|radar|doughnut|scatter|bubble|stock|ofPie|surface)(3D)?Chart[\s>]/.exec(s) || [];
/** 계열 머리의 spPr(이름표·점·추세선 것 말고) */
const headPr = (ser) => { const stop = ser.search(/<c:(?:marker|dPt|dLbls|trendline|errBars|cat|val|xVal|yVal|invertIfNegative|explosion|smooth)[\s/>]/), p = span(ser, 'c:spPr'); return p && (stop < 0 || p[0] < stop) ? p : null; };
const colorIn = (pr, line) => { const ln = span(pr, 'a:ln'), part = line ? (ln ? pr.slice(...ln) : '') : ln ? pr.slice(0, ln[0]) : pr, c = /<a:srgbClr\s+val="([0-9a-f]{6})"/i.exec(part)?.[1]; return c ? `#${c.toLowerCase()}` : ''; };

/** 지금 모양: { kind, solid, round, trendable, min, max, step, font, ink, rotX, rotY, series: [{ color, trend, n }] }. 빈 글은 '저절로' */
export function lookOf(xml) {
  const [, kind = '', three] = kindOf(xml), round = ['pie', 'doughnut', 'ofPie'].includes(kind), solid = !!three, line = kind === 'line' || kind === 'radar' || kind === 'scatter';
  const ax = list(xml, 'c:valAx')[0] || '', scale = list(ax, 'c:scaling')[0] || '', end = xml.slice(xml.indexOf('</c:chart>')), tx = list(end, 'c:txPr')[0] || '', grouping = val(xml, 'c:grouping') || '';
  const view = list(xml, 'c:view3D')[0] || '', sers = list(xml, 'c:ser');
  const series = round ? Array.from({ length: Number(val(list(sers[0] || '', 'c:cat')[0] || list(sers[0] || '', 'c:val')[0] || '', 'c:ptCount') || 0) }, (_, i) => ({ color: colorIn(list(sers[0], 'c:dPt').find((d) => Number(val(d, 'c:idx')) === i) || ''), trend: '', n: 2 }))
    : sers.map((s) => { const p = headPr(s), t = list(s, 'c:trendline')[0] || ''; return { color: p ? colorIn(s.slice(...p), line) : '', trend: t && (val(t, 'c:trendlineType') || 'linear'), n: Number(val(t, 'c:order') || val(t, 'c:period') || 2) }; });
  return { kind, solid, round, axis: !!ax && kind !== 'radar', trendable: !solid && ['bar', 'line', 'scatter'].includes(kind) && !['stacked', 'percentStacked'].includes(grouping) && (xml.match(/<c:\w+Chart[\s>]/g) || []).length === 1,
    min: val(scale, 'c:min') || '', max: val(scale, 'c:max') || '', step: val(ax, 'c:majorUnit') || '', font: tx ? String(Number(/<a:defRPr[^>]*\ssz="(\d+)"/.exec(tx)?.[1] || 0) / 100 || '') : '', ink: tx ? colorIn(tx) : '', rotX: val(view, 'c:rotX') || '', rotY: val(view, 'c:rotY') || '', series };
}

/** 고른 모양을 원문에 적는다. o에 든 것만 바꾸고, 빈 글은 '저절로'로 되돌린다 */
export function setLook(xml, o) {
  const now = lookOf(xml), num = (v) => (v !== '' && Number.isFinite(Number(v)) ? String(Number(v)) : '');
  if (o.min !== undefined || o.max !== undefined || o.step !== undefined) xml = each(xml, 'c:valAx', (ax, i) => {
    if (i || !now.axis) return ax;
    const { min, max, step } = { ...now, ...o };
    ax = each(ax, 'c:scaling', (s) => { s = cut(cut(s, 'c:max'), 'c:min').replace(/<c:scaling\/>/, '<c:scaling></c:scaling>'); return s.replace('</c:scaling>', `${num(max) ? `<c:max val="${num(max)}"/>` : ''}${num(min) ? `<c:min val="${num(min)}"/>` : ''}</c:scaling>`); });
    ax = cut(ax, 'c:majorUnit');
    return num(step) ? before(ax, ['c:minorUnit', 'c:dispUnits', 'c:extLst'], '</c:valAx>', `<c:majorUnit val="${num(step)}"/>`) : ax;
  });
  if (o.series) xml = each(xml, 'c:ser', (ser, i) => {
    if (now.round) return i ? ser : points(ser, o.series, now.series);
    const s = o.series[i], was = now.series[i]; if (!s) return ser;
    if (s.color !== undefined && s.color !== was.color) ser = paint(ser, s.color, now);
    if (now.trendable && s.trend !== undefined && (s.trend !== was.trend || Number(s.n) !== was.n)) {
      const old = list(ser, 'c:trendline')[0] || ''; ser = cut(ser, 'c:trendline');
      if (s.trend) { const look = list(old, 'c:spPr')[0] || `<c:spPr><a:ln w="19050">${fill('#404040')}</a:ln></c:spPr>`, more = s.trend === 'poly' ? `<c:order val="${Math.min(6, Math.max(2, s.n | 0 || 2))}"/>` : s.trend === 'movingAvg' ? `<c:period val="${Math.min(255, Math.max(2, s.n | 0 || 2))}"/>` : ''; ser = before(ser, ['c:trendline', 'c:errBars', 'c:cat', 'c:val', 'c:xVal', 'c:yVal'], '</c:ser>', `<c:trendline>${look}<c:trendlineType val="${s.trend}"/>${more}<c:dispRSqr val="0"/><c:dispEq val="0"/></c:trendline>`); }
    }
    return ser;
  });
  if (now.solid && (o.rotX !== undefined || o.rotY !== undefined)) xml = each(xml, 'c:view3D', (v) => {
    const turn = (s, tag, n, next) => (n === undefined || num(n) === '' ? s : before(cut(s.replace(/<c:view3D\/>/, '<c:view3D></c:view3D>'), tag), next, '</c:view3D>', `<${tag} val="${Math.round(Number(n))}"/>`));
    return turn(turn(v, 'c:rotX', o.rotX, ['c:hPercent', 'c:rotY', 'c:depthPercent', 'c:rAngAx', 'c:perspective']), 'c:rotY', o.rotY, ['c:depthPercent', 'c:rAngAx', 'c:perspective']);
  });
  if (o.font !== undefined || o.ink !== undefined) {
    const { font, ink } = { ...now, ...o }, i = xml.indexOf('</c:chart>') + 10, head = xml.slice(0, i); let tail = cut(xml.slice(i), 'c:txPr');
    const sz = Number(font) >= 1 ? ` sz="${Math.round(Number(font) * 100)}"` : '', in2 = HEX.test(ink || '') ? fill(ink) : '';
    if (sz || in2) tail = before(tail, ['c:externalData', 'c:printSettings', 'c:userShapes', 'c:extLst'], '</c:chartSpace>', `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr${sz}${in2 ? `>${in2}</a:defRPr>` : '/>'}</a:pPr><a:endParaRPr lang="ko-KR"/></a:p></c:txPr>`);
    xml = head + tail;
  }
  return xml;
}
function paint(ser, color, { kind }) {
  const line = kind === 'line' || kind === 'radar' || kind === 'scatter', p = headPr(ser);
  if (!HEX.test(color)) return p ? ser.slice(0, p[0]) + ser.slice(p[1]) : ser;
  const w = p && /<a:ln[^>]*\sw="(\d+)"/.exec(ser.slice(...p))?.[1], edge = !line && p ? (() => { const pr = ser.slice(...p), l = span(pr, 'a:ln'); return l ? pr.slice(...l) : ''; })() : '';
  const pr = line ? `<c:spPr><a:ln w="${w || 28575}">${fill(color)}</a:ln></c:spPr>` : `<c:spPr>${fill(color)}${edge}</c:spPr>`;
  if (p) ser = ser.slice(0, p[0]) + pr + ser.slice(p[1]);
  else { const t = span(ser, 'c:tx') || span(ser, 'c:order') || span(ser, 'c:idx'); ser = t ? ser.slice(0, t[1]) + pr + ser.slice(t[1]) : ser; }
  // 꺾은선의 점도 같은 색으로
  return line ? each(ser, 'c:marker', (m) => (val(m, 'c:symbol') === 'none' || m.endsWith('/>') ? m : cut(m, 'c:spPr').replace('</c:marker>', `<c:spPr>${fill(color)}</c:spPr></c:marker>`))) : ser;
}
function points(ser, to, was) {
  to.forEach((s, i) => {
    if (s.color === undefined || s.color === was[i]?.color) return;
    let done = false; const pr = HEX.test(s.color) ? `<c:spPr>${fill(s.color)}</c:spPr>` : '';
    ser = each(ser, 'c:dPt', (d) => { if (Number(val(d, 'c:idx')) !== i) return d; done = true; return cut(d, 'c:spPr').replace('</c:dPt>', `${pr}</c:dPt>`); });
    if (!done && pr) { // 차례를 지켜 넣는다
      const later = list(ser, 'c:dPt').find((d) => Number(val(d, 'c:idx')) > i), one = `<c:dPt><c:idx val="${i}"/>${pr}</c:dPt>`;
      ser = later ? ser.replace(later, () => one + later) : before(ser, ['c:dLbls', 'c:cat', 'c:val'], '</c:ser>', one);
    }
  });
  return ser;
}
