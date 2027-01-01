// 테두리 고르기: 선 종류·굵기·색과 미리 보기. 셀·문단·글자·쪽 테두리가 함께 쓴다.
// 변마다 다른 선을 넣을 수 있고, 바꾼 변만 marks에 남는다.
import { LINE_TYPES, LINE_WIDTHS, lineArt, lineType, lineWidth } from '../ui/line-pick.js';
import { group, check, color } from './hwp-dialog.js';

const SIDE = { left: '왼쪽', innerV: '안쪽 세로', right: '오른쪽', top: '위', innerH: '안쪽 가로', bottom: '아래' };
export const EDGES = { left: 'Left', right: 'Right', top: 'Top', bottom: 'Bottom' };
const ICON = (k) => {
  const all = { left: 'M5 5v14', innerV: 'M12 5v14', right: 'M19 5v14', top: 'M5 5h14', innerH: 'M5 12h14', bottom: 'M5 19h14' };
  const on = k === 'all' ? Object.keys(all) : k === 'outer' ? ['left', 'right', 'top', 'bottom'] : k === 'inner' ? ['innerV', 'innerH'] : [k];
  return `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor">${Object.entries(all).map(([n, d]) => `<path d="${d}" ${on.includes(n) ? 'stroke-width="2.25"' : 'stroke-width="1" stroke-dasharray="1.5 2.5" opacity=".55"'}/>`).join('')}</svg>`;
};
const AT = { left: [30, 20, 30, 120], right: [190, 20, 190, 120], top: [30, 20, 190, 20], bottom: [30, 120, 190, 120], innerH: [30, 70, 190, 70], innerV: [110, 20, 110, 120] };
export const NO_LINE = { type: 0, width: 0, color: '#000000' };
const same = (a, b) => (!a?.type && !b?.type) || (a?.type === b?.type && a.width === b.width && a.color === b.color);

/**
 * now: 지금 네 변의 선 { left, right, top, bottom }
 * many: 셀을 여러 칸 골랐을 때의 안쪽 선 { innerH, innerV }. 주면 '바꿀 자리 고르기'로 움직이고(다시 누르면 그만둠),
 *       없으면 '넣고 빼기'로 움직인다(같은 선을 다시 누르면 빠짐).
 * pre: 칸 이름의 앞말. 여러 묶음이 한 창에 있을 때
 */
export function borderBox({ line, now, many = null, types = LINE_TYPES, pre = '' }) {
  const N = pre ? { type: `${pre}Type`, width: `${pre}Width`, color: `${pre}Color`, live: `${pre}Live` } : { type: 'type', width: 'width', color: 'color', live: 'live' };
  const marks = new Map(), sides = Object.keys(AT).filter((k) => !k.startsWith('inner') || many?.[k]);
  const at = (k) => marks.get(k) || now[k];
  let draw = () => {};
  /** 바꾼 것을 문서에 적었다: 이제 그것이 지금 모습이다 */
  const settle = () => { for (const [k, v] of marks) now[k] = v; marks.clear(); draw(); };
  const side = (k) => (many || !k.startsWith('inner') ? `<button type="button" class="hd-side-b" data-side="${k}" title="${SIDE[k]}" aria-label="${SIDE[k]}" ${sides.includes(k) ? '' : 'disabled'}>${ICON(k)}</button>` : '');
  const set = (k, n, off) => `<button type="button" data-set="${k}" ${off ? 'disabled' : ''}>${ICON(k)}<span>${n}</span></button>`;
  const html = `<div class="hd-two">${group('테두리', `${lineType(N.type, '종류', types, line.type)}${lineWidth(N.width, '굵기', line.width)}${color(N.color, '색', line.color)}${check(N.live, '선 모양 바로 적용', true)}`)}
    ${group('미리 보기', `<div class="hd-preview"><div class="hd-top">${side('left')}${side('innerV')}${side('right')}</div>
      <svg viewBox="0 0 220 140" role="img" aria-label="바뀔 테두리">${sides.map((k) => { const p = AT[k]; return `<g data-side="${k}"><line class="hit" x1="${p[0]}" y1="${p[1]}" x2="${p[2]}" y2="${p[3]}"/><g class="ln"></g></g>`; }).join('')}</svg>
      <div class="hd-right">${side('top')}${side('innerH')}${side('bottom')}</div></div>
      <div class="hd-sets">${many ? `${set('all', '모두')}${set('outer', '바깥쪽')}${set('inner', '안쪽', !many.innerH && !many.innerV)}` : `${set('all', '모두')}<button type="button" data-set="none"><span>모두 빼기</span></button>`}</div>`)}</div>`;

  function bind(form) {
    const f = form.elements, lineOf = () => ({ type: Number(f[N.type].value), width: Number(f[N.width].value), color: f[N.color].value });
    const root = f[N.type].closest('.hd-two');
    draw = () => {
      for (const s of root.querySelectorAll('svg [data-side]')) {
        const k = s.dataset.side, v = at(k) || (k.startsWith('inner') ? { type: 1, width: 0, color: '#b8c2cc' } : NO_LINE), p = AT[k];
        s.querySelector('.ln').innerHTML = v.type ? lineArt(v.type, Math.max(1, LINE_WIDTHS[v.width || 0] * 3.8), p, v.color) : `<path d="M${p[0]} ${p[1]}L${p[2]} ${p[3]}" stroke="#d5dce3" stroke-dasharray="1 5"/>`;
      }
      for (const b of root.querySelectorAll('button[data-side]')) b.setAttribute('aria-pressed', String(many ? marks.has(b.dataset.side) : !!at(b.dataset.side)?.type));
    };
    const put = (keys) => {
      const v = lineOf(), again = keys.every((k) => (many ? marks.has(k) && same(marks.get(k), v) : same(at(k), v)));
      for (const k of keys) if (!again) marks.set(k, v); else if (many) marks.delete(k); else marks.set(k, { ...NO_LINE });
      draw();
    };
    root.addEventListener('click', (e) => {
      const s = e.target.closest('[data-side]'), b = e.target.closest('[data-set]')?.dataset.set;
      if (s && !s.disabled) put([s.dataset.side]);
      if (b === 'none') { for (const k of sides) marks.set(k, { ...NO_LINE }); draw(); } else if (b) put(sides.filter((k) => b === 'all' || (b === 'inner') === k.startsWith('inner')));
    });
    // 켜 두었으면 고른 변(아직 고르지 않았으면 선이 있는 변)이 새 종류·굵기·색을 바로 따른다
    root.addEventListener('change', (e) => {
      if (![N.type, N.width, N.color].some((n) => f[n] === e.target || f[n] === e.target.querySelector?.('input')) || !f[N.live].checked) return;
      const mine = [...marks.keys()].filter((k) => many || marks.get(k).type);
      for (const k of many || mine.length ? mine : sides.filter((x) => at(x)?.type)) marks.set(k, lineOf());
      draw();
    });
    draw();
  }
  return { html, bind, marks, at, settle };
}

/** 엔진의 borderLeft… → { left… } */
export const edgesOf = (C) => Object.fromEntries(Object.entries(EDGES).map(([k, K]) => [k, C[`border${K}`]]));
/** 처음 보일 선: 이미 있는 선, 없으면 def */
export const firstLine = (C, def = { type: 1, width: 1, color: '#000000' }) => { const l = Object.values(edgesOf(C)).find((x) => x?.type) || def; return { ...l, color: /^#[0-9a-f]{6}$/i.test(l.color || '') ? l.color : '#000000' }; };

export const PATTERN = [[-1, '없음'], [0, '가로줄'], [1, '세로줄'], [2, '내려가는 빗금'], [3, '올라가는 빗금'], [4, '격자'], [5, '빗금 격자']];
