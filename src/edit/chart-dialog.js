// 차트 창: 종류와 값을 묻는다. 문서는 고치지 않는다
import { either } from '../i18n/index.js';
import { group, select, field, mm, num, fromMm, check, color, colorField } from './hwp-dialog.js';
import { CHARTS, LEGENDS, PALETTES, isRound, noAxisTitle, number } from './chart-ops.js';
import { TRENDS } from './chart-look.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const MAX = { rows: 60, cols: 12 };
const PIC = {
  column: '<path d="M3 21h22M6 21V11h4v10M12 21V5h4v16M18 21v-7h4v7"/>', 'column-stack': '<path d="M3 21h22M6 21V9h5v12M6 15h5M16 21V4h5v17M16 12h5"/>', 'column-full': '<path d="M3 21h22M6 21V4h5v17M6 15h5M6 9h5M16 21V4h5v17M16 17h5M16 11h5"/>',
  bar: '<path d="M4 3v20M4 5h10v4H4M4 11h17v4H4M4 17h7v4H4"/>', 'bar-stack': '<path d="M4 3v20M4 5h13v5H4M10 5v5M4 15h18v5H4M14 15v5"/>', 'bar-full': '<path d="M4 3v20M4 5h19v5H4M10 5v5M16 5v5M4 15h19v5H4M8 15v5M14 15v5"/>',
  line: '<path d="M3 21h22M4 17l6-7 5 4 8-9"/>', 'line-mark': '<path d="M3 21h22M5 17l6-7 5 4 7-8"/><g fill="currentColor"><circle cx="5" cy="17" r="1.6"/><circle cx="11" cy="10" r="1.6"/><circle cx="16" cy="14" r="1.6"/><circle cx="23" cy="6" r="1.6"/></g>', 'line-stack': '<path d="M3 21h22M4 18l7-3 5 1 8-4M4 11l7-5 5 2 8-5"/>',
  area: '<path d="M3 21h22"/><path d="M4 21v-5l6-7 5 4 8-8v16z" fill="currentColor" fill-opacity=".25"/>', 'area-stack': '<path d="M3 21h22M4 21v-4l7-3 5 1 7-4v10z"/><path d="M4 17v-6l7-5 5 2 7-4v7l-7 4-5-1z" fill="currentColor" fill-opacity=".25"/>',
  pie: '<circle cx="14" cy="13" r="9"/><path d="M14 13V4M14 13l8 4"/>', doughnut: '<circle cx="14" cy="13" r="9"/><circle cx="14" cy="13" r="4"/><path d="M14 4v5M17.5 15l4.5 2"/>', radar: '<path d="M14 3l10 7-4 12H8L4 10z"/><path d="M14 8l5 3-2 6h-5l-4-5z" fill="currentColor" fill-opacity=".25"/>',
  'column-3d': '<path d="M3 22h22M6 22V11h5v11M6 11l3-3h5v11l-3 3M11 11l3-3M17 22v-7h4v7M17 15l2-2h4v7l-2 2M21 15l2-2"/>', 'bar-3d': '<path d="M4 3v20M4 8h12v5H4M4 8l3-3h12v5l-3 3M16 8l3-3M4 18h7v4H4M4 18l2-2h7v4l-2 2M11 18l2-2"/>', 'pie-3d': '<ellipse cx="14" cy="11" rx="10" ry="6"/><path d="M4 11v4c0 3.3 4.5 6 10 6s10-2.7 10-6v-4M14 11V5M14 11l7 4"/>',
};
/**
 * now: { labels, series } 처음 값. edit이면 있는 차트의 값을 고친다(모양까지 새로 정하면 again). draw(고른 것) → 미리 보기 SVG
 * → { type, title, legend, x, y, grid, values, palette, back, w, h, labels, series, again } | null
 */
export async function chartDialog(dialog, now, { edit = false, kind = false, plot = '', size = null, draw: picture = null } = {}) {
  const chips = (colors) => `<span class="hd-chips">${(colors || ['#6183d7', '#fe813b', '#b0b0b0', '#fcd801', '#27a172', '#a35cc2']).map((c) => `<i style="background:${c}"></i>`).join('')}</span>`;
  let grid = [['', ...now.series.map((s) => s.name)], ...now.labels.map((t, r) => [t, ...now.series.map((s) => s.values[r] ?? '0')])];
  const table = () => `<table class="hd-sheet"><tbody>${grid.map((row, r) => `<tr>${row.map((v, c) => (r || c ? `<td><input type="text" data-r="${r}" data-c="${c}" value="${esc(v)}" autocomplete="off" spellcheck="false" aria-label="${!r ? `계열 ${c} 이름` : !c ? `항목 ${r} 이름` : `${esc(grid[r][0])} ${esc(grid[0][c])}`}"/></td>` : '<th aria-hidden="true"></th>')).join('')}</tr>`).join('')}</tbody></table>`;
  let got = null;
  /** 지금 창에 적힌 것. plain이면 있는 차트의 종류만 본떠 보인다 */
  const read = (form, plain) => {
    const e = form.elements, on = (k) => e[k].checked && !e[k].disabled;
    const data = { labels: grid.slice(1).map((l) => l[0]), series: grid[0].slice(1).map((name, i) => ({ name: name.trim() || `계열 ${i + 1}`, values: grid.slice(1).map((l) => number(l[i + 1]) ?? '0') })) };
    got = plain ? { type: plot || 'column', ...data } : { type: e.type.value, title: e.title.value.trim(), legend: e.legend.value, x: e.x.value.trim(), y: e.y.value.trim(), grid: e.grid.checked, values: on('values'), palette: Number(e.palette.value), back: e.fill.checked ? e.back.value : '', again: edit, ...data };
    return got;
  };
  const fd = await dialog(edit ? (kind ? '차트 종류 바꾸기' : '차트 값 고치기') : '차트 넣기', `
    ${edit ? `<div class="hd-line">${check('again', '차트 종류와 모양도 바꾸기', kind)}</div>` : ''}
    <div data-style ${edit && !kind ? 'hidden' : ''}>${group('종류', `<div class="hd-cards charts" role="radiogroup" aria-label="차트 종류">${CHARTS.map(([v, t], i) => `<label title="${t}"><input type="radio" name="type" value="${v}" ${(plot ? v === plot : !i) ? 'checked' : ''}/><span><svg viewBox="0 0 28 26" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">${PIC[v]}</svg></span></label>`).join('')}</div>`)}</div>
    ${group('값', `<div class="hd-sheet-box"></div><div class="hd-line"><button type="button" data-sheet="row">항목 늘리기</button><button type="button" data-sheet="row-">마지막 항목 지우기</button><button type="button" data-sheet="col">계열 늘리기</button><button type="button" data-sheet="col-">마지막 계열 지우기</button><button type="button" data-sheet="swap">줄과 칸 바꾸기</button></div>`)}
    <p class="hint"><span data-pie>원 차트는 첫 계열만 그립니다.</span></p>
    <div data-style ${edit && !kind ? 'hidden' : ''}>${group('모양', `<div class="hd-grid">${field('title', '제목', '', 'maxlength="80"')}${select('legend', '범례', LEGENDS, 'r')}${field('x', '항목 축 제목', '', 'maxlength="40"')}${field('y', '값 축 제목', '', 'maxlength="40"')}${mm('w', '너비', size?.w || 34016, { min: 20 })}${mm('h', '높이', size?.h || 19843, { min: 20 })}</div>
      <div class="hd-line">${check('grid', '눈금선', true)}${check('values', '값 이름표', false)}${check('fill', '배경색', false)}${color('back', '배경색', '#fff7e6')}</div>
      <div class="hd-palettes" role="radiogroup" aria-label="차트 색">${PALETTES.map(([t, c], i) => `<label title="${t}"><input type="radio" name="palette" value="${i}" ${i ? '' : 'checked'}/><span>${chips(c)}${t}</span></label>`).join('')}</div>`)}</div>
    <p class="hint" data-bad role="alert" hidden></p>`, { okLabel: edit ? '고치기' : '넣기', width: picture ? 900 : 640, side: picture ? '<div class="hd-chartsee" data-see></div>' : undefined, onOpen: (form) => {
    const box = form.querySelector('.hd-sheet-box'), bad = form.querySelector('[data-bad]');
    const again = () => !edit || form.elements.again.checked;
    let wait = 0;
    const see = () => {
      clearTimeout(wait);
      wait = setTimeout(() => { const at = form.querySelector('[data-see]'); if (at && picture) at.innerHTML = picture(read(form, !again())) || '<p class="hint">미리 보기를 그리지 못했습니다.</p>'; }, 120);
    };
    const verify = () => {
      let wrong = null;
      for (const i of box.querySelectorAll('input')) { const w = i.dataset.r > 0 && i.dataset.c > 0 && number(i.value) == null; i.toggleAttribute('aria-invalid', w); if (w && !wrong) wrong = i; }
      bad.hidden = !wrong; bad.textContent = wrong ? '붉은 칸에 수를 넣으십시오.' : '';
      form.querySelector('.hd-ok').disabled = !!wrong;
      const kind = again() ? form.elements.type.value : plot;
      form.querySelector('[data-pie]').hidden = !/^pie/.test(kind);
      for (const b of form.querySelectorAll('[data-style]')) b.hidden = !again();
      for (const k of ['x', 'y']) form.elements[k].disabled = noAxisTitle(kind);
      form.elements.grid.disabled = isRound(kind); form.elements.values.disabled = /3d$/.test(kind);
      if (!wrong) see();
      const n = grid.length, m = grid[0].length;
      for (const [k, off] of [['row', n > MAX.rows], ['row-', n < 3], ['col', m > MAX.cols], ['col-', m < 3]]) form.querySelector(`[data-sheet="${k}"]`).disabled = off;
    };
    const draw = (r = null, c = null) => { box.innerHTML = table(); verify(); if (r != null) box.querySelector(`[data-r="${r}"][data-c="${c}"]`)?.select(); };
    box.addEventListener('input', (e) => { const { r, c } = e.target.dataset; grid[r][c] = e.target.value; verify(); });
    box.addEventListener('paste', (e) => {
      const t = e.clipboardData?.getData('text/plain') || '', rows = t.replace(/\r/g, '').replace(/\n$/, '').split('\n').map((l) => l.split('\t'));
      if (rows.length < 2 && rows[0].length < 2) return;
      e.preventDefault();
      const r0 = Number(e.target.dataset.r), c0 = Number(e.target.dataset.c), h = Math.min(MAX.rows + 1, Math.max(grid.length, r0 + rows.length)), w = Math.min(MAX.cols + 1, Math.max(grid[0].length, c0 + Math.max(...rows.map((l) => l.length))));
      grid = Array.from({ length: h }, (_, r) => Array.from({ length: w }, (_, c) => rows[r - r0]?.[c - c0]?.trim() ?? grid[r]?.[c] ?? (r && c ? '0' : r ? `항목 ${r}` : c ? `계열 ${c}` : '')));
      draw(r0, c0);
    });
    // 화살표와 Enter로 칸을 옮긴다. Enter가 창을 닫지 않게
    box.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      const d = { Enter: 1, ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (!d) return;
      e.preventDefault(); e.stopPropagation();
      box.querySelector(`[data-r="${Number(e.target.dataset.r) + d}"][data-c="${e.target.dataset.c}"]`)?.select();
    });
    form.addEventListener('click', (e) => {
      const k = e.target.closest('[data-sheet]')?.dataset.sheet;
      if (!k) return;
      if (k === 'row') grid.push([`항목 ${grid.length}`, ...grid[0].slice(1).map(() => '0')]);
      if (k === 'row-') grid.pop();
      if (k === 'col') grid.forEach((l, r) => l.push(r ? '0' : `계열 ${l.length}`));
      if (k === 'col-') grid.forEach((l) => l.pop());
      if (k === 'swap') { grid = grid[0].map((_, c) => grid.map((l) => l[c])).slice(0, MAX.rows + 1).map((l) => l.slice(0, MAX.cols + 1)); }
      draw(k === 'row' ? grid.length - 1 : 0, k === 'row' ? 0 : grid[0].length - 1);
    });
    form.addEventListener('input', (e) => { if (!box.contains(e.target)) verify(); });
    form.addEventListener('change', verify);
    draw(0, 1);
    form.addEventListener('submit', () => read(form, !again()), true);
  } });
  return fd && { ...got, w: fromMm(fd.get('w')), h: fromMm(fd.get('h')) };
}
/**
 * 있는 차트의 모양. now: lookOf의 답, names: 계열(원 차트는 조각) 이름, draw(고른 모양) → 미리 보기 SVG
 * → { min, max, step, font, ink, rotX, rotY, series } | null
 */
export async function chartLookDialog(dialog, now, names, draw) {
  const AUTO = '자동', auto = (name, label, value, more = '') => field(name, label, value, `placeholder="${AUTO}" inputmode="decimal" maxlength="12" ${more}`);
  const read = (form) => {
    const e = form.elements, v = (k) => (e[k] ? e[k].value.trim() : now[k]);
    return { min: v('min'), max: v('max'), step: v('step'), font: v('font'), ink: v('ink'), rotX: v('rotX'), rotY: v('rotY'), series: now.series.map((s, i) => ({ color: v(`c${i}`) ?? s.color, trend: e[`t${i}`] ? e[`t${i}`].value : s.trend, n: Number(e[`n${i}`]?.value || s.n) })) };
  };
  let got = null;
  const fd = await dialog('차트 모양', `
    ${now.axis ? group('값 축', `<div class="hd-grid">${auto('min', '가장 작은 값', now.min)}${auto('max', '가장 큰 값', now.max)}${auto('step', '눈금 간격', now.step)}</div>`) : ''}
    ${group(now.round ? '조각 색' : now.trendable ? '계열 색과 추세선' : '계열 색', `<div class="hd-looks">${now.series.map((s, i) => `<div><span title="${esc(names[i])}">${esc(names[i])}</span>${colorField(`c${i}`, s.color, AUTO)}${now.trendable ? `${select(`t${i}`, '', TRENDS, s.trend)}${num(`n${i}`, '', s.n, { min: 2, max: 255 })}` : ''}</div>`).join('')}</div>`)}
    ${group('글자', `<div class="hd-grid">${auto('font', '크기(pt)', now.font)}<div class="hd-f"><span>색</span>${colorField('ink', now.ink, AUTO)}</div></div>`)}
    <p class="hint" data-bad role="alert" hidden></p>`, { okLabel: either('바꾸기', 'Apply'), width: 860, side: '<div class="hd-chartsee" data-see></div>', onOpen: (form) => {
    let wait = 0;
    now.series.forEach((_, i) => { form.elements[`t${i}`]?.setAttribute('aria-label', `${names[i]} 추세선`); form.elements[`n${i}`]?.setAttribute('aria-label', `${names[i]} 차수나 기간`); });
    const verify = () => {
      const o = read(form), n = (s) => Number(s), bad = (s) => s && !Number.isFinite(n(s));
      const why = [o.min, o.max, o.step, o.font].some(bad) ? '수만 넣을 수 있습니다.' : o.min && o.max && n(o.min) >= n(o.max) ? '가장 큰 값은 가장 작은 값보다 커야 합니다.' : o.step && n(o.step) <= 0 ? '눈금 간격은 0보다 커야 합니다.' : o.min && o.max && o.step && (n(o.max) - n(o.min)) / n(o.step) > 200 ? '눈금이 너무 많습니다.' : o.font && (n(o.font) < 1 || n(o.font) > 100) ? '글자 크기는 1~100pt만 넣을 수 있습니다.' : '';
      form.querySelector('[data-bad]').hidden = !why; form.querySelector('[data-bad]').textContent = why; form.querySelector('.hd-ok').disabled = !!why;
      o.series.forEach((s, i) => { const el = form.elements[`n${i}`]; if (el) { const on = s.trend === 'poly' || s.trend === 'movingAvg'; el.closest('.hd-f').style.visibility = on ? '' : 'hidden'; el.disabled = !on; el.max = s.trend === 'poly' ? 6 : 255; el.title = s.trend === 'poly' ? '차수(2~6)' : '몇 개씩 평균을 낼지'; } });
      clearTimeout(wait);
      if (!why) wait = setTimeout(() => { form.querySelector('[data-see]').innerHTML = draw(o) || '<p class="hint">미리 보기를 그리지 못했습니다.</p>'; }, 120);
    };
    form.addEventListener('input', verify); form.addEventListener('change', verify); verify();
    form.addEventListener('submit', () => { got = read(form); }, true);
  } });
  return fd && got;
}
