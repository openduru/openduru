// 보기 탭의 화면 표시: 문서 보기 색, 격자, 안내선, 한자 발음, 그림 감추기. 화면에만 보이고 저장·인쇄·PDF에는 들어가지 않는다(한자 발음만 고르면 인쇄와 PDF에 넣는다).
import './view-tools.css';

const MM = 96 / 25.4, HAN = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
/** 문서 보기 색 [이름, 글자 색, 바탕 색]. 색이 없으면 그대로(컬러)나 회색조 */
export const VIEW_COLORS = {
  color: ['컬러'], gray: ['회색조'], contrast: ['고대비', '#ffffff', '#000000'], dark: ['어둡게', '#e4e7eb', '#1f2630'], light: ['밝게', '#23282f', '#f7f4ea'], blue: ['파란 화면', '#f2f6ff', '#12357a'], own: ['사용자 색'],
};
const BASE = {
  color: 'color', fg: '#ffff00', bg: '#000000', pics: true,
  grid: { style: 'dot', front: true, mode: 'snap', w: 5, h: 5, base: 'paper', dx: 0, dy: 0, reach: 1.5 },
  guides: { on: false, x: 0, y: 0 },
  move: { on: true, dash: true, others: true, base: 'paper', magnet: true, place: true, size: true },
  sound: { on: false, under: false, size: 6, color: '#0f766e', many: true, font: '', print: false },
  memo: { on: true, line: true },
};
export const viewOf = (saved = {}) => Object.fromEntries(Object.entries(BASE).map(([k, v]) => [k, v && typeof v === 'object' ? { ...v, ...saved[k] } : saved[k] ?? v]));

/** 격자에 맞춘 자리. from: 격자가 시작하는 곳(문서 px), step: 간격(px) */
export function toGrid(v, from, step, mode, reach) {
  const n = from + Math.round((v - from) / step) * step;
  return mode === 'snap' || (mode === 'magnet' && Math.abs(n - v) <= reach) ? n : v;
}
/**
 * 옮기는 개체와 줄이 맞는 자리. box·others: { x, y, w, h }, lines: { x: [...], y: [...] } 더 맞출 줄, reach: 끌어당기는 거리(px)
 * → { x, y, on: { x: [맞은 줄], y: [...] } }. 자석을 끄면 자리는 그대로이고 0.5px 안으로 맞은 줄만 알려 준다
 */
export function lineUp(box, others, lines, reach, magnet) {
  const out = { x: box.x, y: box.y, on: { x: [], y: [] } };
  for (const [k, w] of [['x', 'w'], ['y', 'h']]) {
    const spots = [...(lines[k] || []), ...others.flatMap((o) => [o[k], o[k] + o[w] / 2, o[k] + o[w]])], own = [0, box[w] / 2, box[w]];
    if (magnet) {
      let best = null;
      for (const s of spots) for (const d of own) { const gap = s - (box[k] + d); if (Math.abs(gap) <= reach && (best === null || Math.abs(gap) < Math.abs(best))) best = gap; }
      if (best !== null) out[k] += best;
    }
    out.on[k] = [...new Set(spots.filter((s) => own.some((d) => Math.abs(s - (out[k] + d)) < 0.5)).map((s) => Math.round(s * 10) / 10))];
  }
  return out;
}

/**
 * saved(): 저장된 값, keep(값): 저장하기, viewers(): 화면들, adapter(): 지금 문서, isHwp(), gridOn(), dialog, dict(): 한자 사전, boxes(쪽): 그 쪽의 개체들
 */
export function setupViewTools({ saved, keep, viewers, adapter, isHwp, gridOn, openDialog, dict, fontNames, boxes, notify, onMemo }) {
  let V = viewOf(saved()), words = null;
  const pageEls = () => viewers().flatMap((v) => (v ? v.pageEls.map((el, i) => [i, el]) : []));
  const save = (part, v) => { V = { ...V, [part]: typeof v === 'object' ? { ...V[part], ...v } : v }; keep(V); };

  // ---------------- 문서 보기 색 ----------------
  document.body.insertAdjacentHTML('beforeend', '<svg width="0" height="0" class="vw-defs" aria-hidden="true"><filter id="view-duo" color-interpolation-filters="sRGB" x="0" y="0" width="1" height="1"><feColorMatrix type="matrix" values=".299 .587 .114 0 0 .299 .587 .114 0 0 .299 .587 .114 0 0 0 0 0 1 0"/><feComponentTransfer><feFuncR type="table"/><feFuncG type="table"/><feFuncB type="table"/></feComponentTransfer></filter></svg>');
  function paintColor() {
    const [, fg, bg] = V.color === 'own' ? [0, V.fg, V.bg] : VIEW_COLORS[V.color] || VIEW_COLORS.color, b = document.body;
    if (fg) ['R', 'G', 'B'].forEach((c, i) => { const n = (s) => (parseInt(s.slice(1 + i * 2, 3 + i * 2), 16) / 255).toFixed(4); document.querySelector(`#view-duo feFunc${c}`).setAttribute('tableValues', `${n(fg)} ${n(bg)}`); });
    b.classList.toggle('view-duo', !!fg); b.classList.toggle('view-gray', V.color === 'gray');
    if (fg) { b.style.setProperty('--view-fg', fg); b.style.setProperty('--view-bg', bg); }
  }
  async function ownColor() {
    const { group, color } = await import('../edit/hwp-dialog.js');
    const fd = await openDialog('사용자 색 설정', `${group('구성 요소별 색', `<div class="hd-grid">${color('fg', '글자 색', V.fg)}${color('bg', '문서 배경 색', V.bg)}</div>`)}
      <div class="vw-try"><b>글자와 배경 미리 보기</b> <span></span></div>`, { width: 470, onOpen: (form) => {
      const show = () => { const f = form.elements.fg.value, b = form.elements.bg.value, box = form.querySelector('.vw-try'), r = contrast(f, b); box.style.cssText = `color:${f};background:${b}`; box.querySelector('span').textContent = `명도 대비 ${r.toFixed(1)}:1${r < 4.5 ? '  (낮음)' : ''}`; };
      form.addEventListener('input', show); form.addEventListener('change', show); show();
    } });
    if (!fd) return;
    save('fg', fd.get('fg')); save('bg', fd.get('bg')); setColor('own');
  }
  const setColor = (k) => { save('color', k); paintColor(); };

  // ---------------- 격자 ----------------
  const origin = (i) => { const l = V.grid.base === 'page' && adapter()?.layout?.(i); return { x: (l ? l.left : 0) + V.grid.dx * MM, y: (l ? l.top : 0) + V.grid.dy * MM }; };
  function gridVars(i, el) { const o = origin(i); el.style.setProperty('--gx', o.x); el.style.setProperty('--gy', o.y); }
  function paintGrid() {
    const b = document.body, g = V.grid;
    b.classList.toggle('grid-on', gridOn());
    for (const k of ['dot', 'both', 'h', 'v']) b.classList.toggle(`grid-${k}`, g.style === k);
    b.classList.toggle('grid-back', !g.front);
    b.style.setProperty('--gw', g.w * MM); b.style.setProperty('--gh', g.h * MM);
    if (gridOn() && isHwp()) for (const [i, el] of pageEls()) gridVars(i, el);
  }
  /** 그리거나 옮기는 자리를 격자에 맞춘다 */
  function snap(v, axis, page) {
    const g = V.grid;
    if (!gridOn() || g.mode === 'free') return v;
    return toGrid(v, origin(page)[axis], (axis === 'x' ? g.w : g.h) * MM, g.mode, g.reach * MM);
  }
  async function gridDialog() {
    const { group, check, radio, select, mm } = await import('../edit/hwp-dialog.js'), g = V.grid, hu = (v) => Math.round(v * 7200 / 25.4), r = (n, v, t) => radio(n, v, t, String(g[n]) === v);
    const fd = await openDialog('격자 설정', `
      ${group('격자 보기', `${check('on', '격자 보기', gridOn())}<div class="hd-line">${r('style', 'dot', '점 격자')}${r('style', 'both', '선 격자(가로/세로)')}</div><div class="hd-line">${r('style', 'h', '가로 선')}${r('style', 'v', '세로 선')}</div>`)}
      ${group('격자 위치', `<div class="hd-line">${r('front', 'false', '글 뒤')}${r('front', 'true', '글 앞')}</div>`)}
      ${group('격자 방식', `<div class="hd-col">${r('mode', 'free', '격자에 상관없이')}<div class="hd-line">${r('mode', 'magnet', '격자 자석 효과')}${mm('reach', '자석 범위', hu(g.reach), { min: 0.5, max: 10 })}</div>${r('mode', 'snap', '격자에만 붙이기')}</div>`)}
      ${group('격자 간격', `<div class="hd-grid">${mm('w', '가로', hu(g.w), { min: 1, max: 25 })}${mm('h', '세로', hu(g.h), { min: 1, max: 25 })}</div>`)}
      ${group('격자 기준 위치', `<div class="hd-grid">${select('base', '기준', [['paper', '종이'], ['page', '쪽']], g.base)}<span></span>${mm('dx', '가로', hu(g.dx), { min: -557.99, max: 557.99 })}${mm('dy', '세로', hu(g.dy), { min: -557.99, max: 557.99 })}</div>`)}`,
    { width: 520, onOpen: (form) => { const f = form.elements, show = () => { f.reach.disabled = f.mode.value !== 'magnet'; }; form.addEventListener('change', show); show(); } });
    if (!fd) return null;
    const num = (k) => { const v = parseFloat(fd.get(k)); return Number.isFinite(v) ? v : g[k]; }, lim = (v, a, b) => Math.min(b, Math.max(a, v));
    save('grid', { style: fd.get('style'), front: fd.get('front') === 'true', mode: fd.get('mode'), base: fd.get('base'), w: lim(num('w'), 1, 25), h: lim(num('h'), 1, 25), dx: num('dx'), dy: num('dy'), reach: fd.get('reach') == null ? g.reach : lim(num('reach'), 0.5, 10) });
    return fd.has('on');
  }

  // ---------------- 그리기 안내선: 쪽 가운데의 가로·세로 줄. 끌어서 옮긴다 ----------------
  const guideAt = (i, k) => { const s = adapter().pageSize(i); return Math.max(0, Math.min(k === 'x' ? s.width : s.height, (k === 'x' ? s.width : s.height) / 2 + V.guides[k])); };
  function guides(i, el) {
    el.querySelectorAll('.vw-guide').forEach((x) => x.remove());
    if (!V.guides.on || !isHwp()) return;
    for (const k of ['x', 'y']) {
      const g = document.createElement('i'), size = adapter().pageSize(i), full = k === 'x' ? size.width : size.height, put = (v) => { g.style[k === 'x' ? 'left' : 'top'] = `${(v / full) * 100}%`; };
      g.className = `vw-guide ${k}`; put(guideAt(i, k));
      g.addEventListener('pointerdown', (e) => {
        if (e.button) return;
        e.stopPropagation(); e.preventDefault(); g.setPointerCapture(e.pointerId);
        const move = (m) => { const r = el.getBoundingClientRect(), v = Math.max(0, Math.min(full, ((k === 'x' ? m.clientX - r.left : m.clientY - r.top) / (k === 'x' ? r.width : r.height)) * full)); V.guides[k] = v - full / 2; put(v); tip(m.clientX, m.clientY, `${(v / MM).toFixed(1)}mm`); };
        const end = () => { g.removeEventListener('pointermove', move); tip(); save('guides', {}); all(guides); };
        g.addEventListener('pointermove', move); g.addEventListener('pointerup', end, { once: true }); g.addEventListener('pointercancel', end, { once: true });
      });
      el.append(g);
    }
  }

  // ---------------- 개체 이동 안내선 ----------------
  let bubble = null;
  /** 마우스 옆의 작은 글. 글이 없으면 감춘다 */
  function tip(x, y, text) {
    if (text == null) { bubble?.remove(); bubble = null; return; }
    if (!bubble) { bubble = document.createElement('div'); bubble.className = 'vw-tip'; document.body.append(bubble); }
    bubble.textContent = text;
    Object.assign(bubble.style, { left: `${Math.min(x + 16, innerWidth - 150)}px`, top: `${Math.min(y + 20, innerHeight - 34)}px` });
  }
  const wipe = () => { document.querySelectorAll('.vw-line').forEach((x) => x.remove()); };
  const M = {
    /** 옮기는 동안: 맞춘 자리 { x, y }를 돌려주고 안내선을 그린다. skip: 함께 옮기는 개체들 */
    move(e, o, page, x, y, skip = []) {
      const m = V.move, v = viewers()[0], el = v.pageEls[page], size = adapter().pageSize(page), l = adapter().layout?.(page);
      wipe();
      if (m.on && el) {
        let on = { x: [x, x + o.w], y: [y, y + o.h] };
        if (m.others) {
          const same = (a) => [o, ...skip].some((b) => a.sec === b.sec && a.para === b.para && a.ctrl === b.ctrl && JSON.stringify(a.path) === JSON.stringify(b.path));
          const lines = { x: l ? [l.left, (l.left + l.right) / 2, l.right] : [], y: l ? [l.top, l.bottom] : [] };
          if (V.guides.on) for (const k of ['x', 'y']) lines[k].push(guideAt(page, k));
          const r = lineUp({ x, y, w: o.w, h: o.h }, boxes(page).filter((b) => !same(b)), lines, 5 / v.scale, m.magnet && !e.altKey && !(gridOn() && V.grid.mode === 'snap')); // '격자에만 붙이기'면 다른 개체에 다시 붙어 격자를 벗어나지 않는다
          ({ x, y, on } = r);
        }
        for (const k of ['x', 'y']) for (const at of on[k]) { const i = document.createElement('i'); i.className = `vw-line ${k}${m.dash ? ' dash' : ''}`; i.style[k === 'x' ? 'left' : 'top'] = `${(at / (k === 'x' ? size.width : size.height)) * 100}%`; el.append(i); }
      }
      if (m.on && m.place) { const from = m.base === 'page' && l ? { x: l.left, y: l.top } : { x: 0, y: 0 }; tip(e.clientX, e.clientY, `가로 ${((x - from.x) / MM).toFixed(1)}mm, 세로 ${((y - from.y) / MM).toFixed(1)}mm`); }
      return { x, y };
    },
    size(e, b) { if (V.move.size && b) tip(e.clientX, e.clientY, `${(b.w / MM).toFixed(1)} × ${(b.h / MM).toFixed(1)}mm`); },
    end() { wipe(); tip(); },
  };
  async function moveDialog() {
    const { group, check, radio } = await import('../edit/hwp-dialog.js'), m = V.move, r = (n, v, t) => radio(n, v, t, String(m[n]) === v);
    const fd = await openDialog('개체 이동 안내선 설정', `
      ${group('개체 이동 안내선 보기', `<div class="hd-line">${check('on', '개체 이동 안내선 보기', m.on)}${r('dash', 'false', '실선')}${r('dash', 'true', '점선')}</div>`)}
      ${group('안내선 방식', `<div class="hd-col">${r('others', 'false', '선택 개체에 맞춰 이동')}${r('others', 'true', '선택 개체를 다른 개체에 맞춰 이동')}</div>`)}
      ${group('안내선 기준 위치', `<div class="hd-line">${r('base', 'page', '쪽')}${r('base', 'paper', '종이')}</div>`)}
      ${group('선택 사항', `<div class="hd-col">${check('magnet', '이동 안내선에 자석 효과', m.magnet)}${check('place', '위치 정보 풍선 도움말 표시', m.place)}${check('size', '크기 정보 풍선 도움말 표시', m.size)}</div>`)}`, { width: 420 });
    if (fd) save('move', { on: fd.has('on'), dash: fd.get('dash') === 'true', others: fd.get('others') === 'true', base: fd.get('base'), magnet: fd.has('magnet'), place: fd.has('place'), size: fd.has('size') });
  }

  // ---------------- 한자 발음 ----------------
  function sounds(i, el) {
    el.querySelectorAll('.vw-sounds').forEach((x) => x.remove());
    if (!V.sound.on || !isHwp()) return;
    if (!words) { if (words === null) { words = undefined; dict().then((d) => { words = d; all(sounds); }).catch((e) => { console.error(e); words = null; notify('한자 사전을 읽지 못했습니다.'); }); } return; }
    const svg = el.querySelector(':scope > svg:not(.od-sel)');
    if (!svg) return;
    const marks = soundMarks(svg);
    const box = document.createElement('div'), w = parseFloat(svg.getAttribute('width')) || svg.clientWidth, h = parseFloat(svg.getAttribute('height')) || svg.clientHeight;
    if (!marks.length) return;
    box.className = `vw-sounds${V.sound.under ? ' under' : ''}`;
    Object.assign(box.style, { color: V.sound.color, fontSize: `calc(${(V.sound.size * 96) / 72}px * var(--px, 1))`, fontFamily: V.sound.font ? `"${V.sound.font.replace(/["\\]/g, '')}", inherit` : '' });
    for (const { x, y, text } of marks) { const s = document.createElement('span'); s.textContent = text; Object.assign(s.style, { left: `${(x / w) * 100}%`, top: `${(y / h) * 100}%` }); box.append(s); }
    el.append(box);
  }
  /** 쪽 그림에서 한자마다 달 발음 [{ x, y, text }]. 자리는 그림의 화면 크기로 잰 px */
  function soundMarks(svg) {
    const marks = [], chars = [];
    for (const t of svg.querySelectorAll('text')) { const s = t.textContent; for (let k = 0; k < s.length; k++) chars.push([s[k], t, k]); }
    for (let a = 0; a < chars.length; a++) {
      if (!HAN.test(chars[a][0])) continue;
      let b = a; while (b < chars.length && HAN.test(chars[b][0])) b++;
      const run = chars.slice(a, b).map((c) => c[0]).join(''), said = words.toHangul(run);
      if (said.length === run.length) for (let k = a; k < b; k++) if (said[k - a] !== run[k - a]) marks.push([chars[k], said[k - a]]);
      a = b;
    }
    const out = [];
    for (const [[c, t, k], said] of marks) {
      let r, m; try { r = t.getExtentOfChar(k); m = t.getCTM(); } catch { continue; }
      out.push({ x: (r.x + r.width / 2) * m.a + m.e, y: (V.sound.under ? r.y + r.height : r.y) * m.d + m.f, text: said + (V.sound.many && words.sounds(c).length > 1 ? '+' : '') });
    }
    return out;
  }
  /** 인쇄·PDF의 쪽에 발음을 글자로 넣는다. 아직 붙지 않은 쪽이라 사본을 잠깐 붙여 자리를 잰다 */
  async function printSounds(a, i, el) {
    const s = V.sound, svg = el.querySelector(':scope > svg'); if (!s.on || !s.print || !svg) return;
    if (!words) try { words = await dict(); } catch { notify('한자 사전을 읽지 못해 한자 발음 없이 인쇄합니다.'); return; }
    if (!words || !HAN.test(svg.textContent)) return;
    const { width, height } = a.pageSize(i), host = document.createElement('div'), copy = svg.cloneNode(true);
    host.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;overflow:hidden;visibility:hidden'; copy.setAttribute('width', width); copy.setAttribute('height', height); copy.setAttribute('viewBox', `0 0 ${width} ${height}`); host.append(copy); document.body.append(host);
    let marks; try { marks = soundMarks(copy); } finally { host.remove(); }
    const px = (s.size * 96) / 72, g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.setAttribute('fill', s.color); g.setAttribute('font-size', px); g.setAttribute('text-anchor', 'middle'); g.setAttribute('font-family', s.font ? `"${s.font.replace(/["\\]/g, '')}", sans-serif` : getComputedStyle(document.body).fontFamily);
    for (const m of marks) { const t = document.createElementNS('http://www.w3.org/2000/svg', 'text'); t.setAttribute('x', m.x.toFixed(2)); t.setAttribute('y', (m.y + (s.under ? px * 0.62 : px * 0.08)).toFixed(2)); t.textContent = m.text; g.append(t); }
    svg.append(g);
  }
  async function soundDialog() {
    const { group, check, radio, num, color, field } = await import('../edit/hwp-dialog.js'), s = V.sound;
    const fd = await openDialog('한자 발음 표시 설정', `${group('표시 위치', `<div class="hd-line">${radio('under', 'false', '위', !s.under)}${radio('under', 'true', '아래', s.under)}</div>`)}
      ${group('글꼴 속성', `<div class="hd-grid">${num('size', '글자 크기', s.size, { min: 3, max: 30, unit: 'pt' })}${color('color', '글자 색', s.color)}</div><div class="hd-line">${field('font', '글꼴', s.font, 'placeholder="비우면 화면 글꼴" list="vw-fonts"')}<datalist id="vw-fonts">${(fontNames?.() || []).map((n) => `<option value="${String(n).replace(/[&"<]/g, (c) => `&#${c.charCodeAt(0)};`)}">`).join('')}</datalist></div>`)}${group('동자이음', check('many', '소리가 둘 이상인 한자에 + 표시', s.many))}${group('인쇄', check('print', '인쇄와 PDF에도 넣기', s.print))}`, { width: 470 });
    if (!fd) return;
    save('sound', { on: true, under: fd.get('under') === 'true', size: Math.min(30, Math.max(3, parseFloat(fd.get('size')) || s.size)), color: fd.get('color'), many: fd.has('many'), font: String(fd.get('font') || '').trim().slice(0, 60), print: fd.has('print') }); all(sounds);
  }

  // ---------------- 그림 감추기 ----------------
  function pics(i, el) {
    el.querySelectorAll('.vw-pic').forEach((x) => x.remove());
    if (V.pics) return;
    for (const m of el.querySelectorAll(':scope > svg:not(.od-sel) image')) {
      const r = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      for (const k of ['x', 'y', 'width', 'height', 'transform']) if (m.hasAttribute(k)) r.setAttribute(k, m.getAttribute(k));
      r.setAttribute('class', 'vw-pic'); m.after(r);
    }
  }

  function paint(i, el) { if (gridOn()) gridVars(i, el); guides(i, el); sounds(i, el); pics(i, el); }
  function all(fn) { for (const [i, el] of pageEls()) if (el.querySelector(':scope > svg')) fn(i, el); }
  function apply() { document.body.classList.toggle('no-pics', !V.pics); paintColor(); paintGrid(); }
  const flip = (part, key, fn) => { save(part, { [key]: !V[part][key] }); fn && all(fn); };
  apply();
  return {
    paint, printSounds, apply, snap, tip: (text, x, y) => tip(x, y, text ?? undefined), moving: M, setColor, gridDialog, get now() { return V; },
    /** 보기 탭 단추의 목록 [이름이나 함수, 글, 글쇠, 그림, 흐리게] */
    menu(k) {
      const tick = (on, t) => `${on ? '✓' : ''}${t}`, hwp = !isHwp();
      if (k === 'color') return [...Object.entries(VIEW_COLORS).map(([id, [t]]) => [() => setColor(id), tick(V.color === id, t)]), null, [ownColor, '사용자 색 설정(U)…']];
      if (k === 'guides') return [[() => flip('guides', 'on', guides), tick(V.guides.on, '그리기 안내선 보기(G)'), '', '', hwp], [() => { V.guides.x = V.guides.y = 0; save('guides', { on: true }); all(guides); }, '안내선을 가운데로(C)', '', '', hwp || !V.guides.on], null, [() => flip('move', 'on'), tick(V.move.on, '개체 이동 안내선 보기(M)'), '', '', hwp], [moveDialog, '개체 이동 안내선 설정(S)…', '', '', hwp]];
      if (k === 'sound') return [[() => flip('sound', 'on', sounds), tick(V.sound.on, '한자 발음 표시(P)'), '', '', hwp], [soundDialog, '한자 발음 표시 설정(S)…', '', '', hwp]];
      if (k === 'memo') return [[() => { flip('memo', 'on'); onMemo(); }, tick(V.memo.on, '모든 메모 표시(A)'), '', '', hwp], [() => { flip('memo', 'line'); onMemo(); }, tick(V.memo.line, '메모 안내선 표시(L)'), '', '', hwp || !V.memo.on]];
      return [];
    },
    togglePics() { save('pics', !V.pics); document.body.classList.toggle('no-pics', !V.pics); all(pics); return V.pics; },
  };
}
/** 두 색의 명도 대비(WCAG) */
export function contrast(a, b) {
  const l = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
  const [x, y] = [l(a), l(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
