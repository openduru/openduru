// 한글 사용자에게 익숙한 배치의 색판: 테마 색과 밝기 단계, 기본 색, 최근 색, 스펙트럼, 색 뽑기.
// 글자 색·형광펜·표 테두리와 배경이 함께 쓴다.
import './color-pop.css';

const THEME = ['#ffffff', '#000000', '#faf3db', '#3a3c84', '#6182d6', '#ff843a', '#b2b2b2', '#ffd700', '#289b6e', '#9d5cbb'];
const SHADES = [
  ['#f2f2f2', '#808080', '#f4e5b2', '#d3d3eb', '#dfe6f7', '#ffe7d8', '#f0f0f0', '#fff7cc', '#cdf2e4', '#ebdef1'],
  ['#d9d9d9', '#595959', '#ecd174', '#a6a7d8', '#c0cdef', '#ffceb0', '#e0e0e0', '#ffef99', '#9be5c8', '#d8bee4'],
  ['#bfbfbf', '#404040', '#cea61d', '#7a7cc4', '#a0b4e6', '#ffb689', '#d1d1d1', '#ffe766', '#69d8ad', '#c49dd6'],
  ['#a6a6a6', '#262626', '#67530e', '#2b2d63', '#3057b9', '#eb5800', '#858585', '#bfa100', '#1e7452', '#783e94'],
  ['#808080', '#0d0d0d', '#292106', '#1d1e42', '#203a7b', '#9c3b00', '#595959', '#806b00', '#144e37', '#502962'],
];
const BASIC = ['#000000', '#ff0000', '#ff6600', '#ffff00', '#baff1a', '#008000', '#42c7f1', '#0000ff', '#1b1760', '#800080'];
const NAMES = { '#ffffff': '흰색', '#000000': '검정', '#ff0000': '빨강', '#ff6600': '주황', '#ffff00': '노랑', '#baff1a': '연두', '#008000': '초록', '#42c7f1': '하늘', '#0000ff': '파랑', '#1b1760': '남색', '#800080': '보라' };
const KEY = 'openduru.colors';
const HEX = /^#[0-9a-f]{6}$/i;

function recent() {
  try { return JSON.parse(localStorage.getItem(KEY) || '[]').filter((c) => HEX.test(c)).slice(0, 10); } catch { return []; }
}
function remember(c) {
  try { localStorage.setItem(KEY, JSON.stringify([c, ...recent().filter((x) => x !== c)].slice(0, 10))); } catch { /* 저장소를 못 쓰는 곳 */ }
}

export function hsvToHex(h, s, v) {
  const f = (n) => { const k = (n + h / 60) % 6; return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)))); };
  return `#${[f(5), f(3), f(1)].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
}
export function hexToHsv(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const v = Math.max(r, g, b), d = v - Math.min(r, g, b);
  const h = !d ? 0 : v === r ? ((g - b) / d + 6) % 6 : v === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, v ? d / v : 0, v];
}

let close = null;
export const closeColorPop = () => close?.();

/**
 * anchor 아래에 색판을 연다. 이미 그 단추의 색판이면 닫는다.
 * value: 지금 색, none: '색 없음' 단추 이름(없으면 안 보임), onPick(색 또는 null), onClose(): 고르지 않고 닫힘
 */
export function openColorPop(anchor, { value = '#000000', none = '', onPick, onClose = () => {} }) {
  const again = close?.anchor === anchor;
  close?.();
  if (again) return;
  let cur = HEX.test(value || '') ? value.toLowerCase() : '#000000';
  let [h, s, v] = hexToHsv(cur);
  const el = document.createElement('div');
  el.className = 'color-pop';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', '색 고르기');
  const chip = (c) => `<button type="button" class="cp-chip${c === cur ? ' on' : ''}" data-c="${c}" style="--c:${c}" title="${NAMES[c] ? `${NAMES[c]} ` : ''}${c}" aria-label="${NAMES[c] || c}"></button>`;
  const rec = recent();
  el.innerHTML = `
    <div class="cp-tabs" role="tablist">
      <button type="button" role="tab" data-tab="pal" aria-selected="true">색상표</button><button type="button" role="tab" data-tab="spec" aria-selected="false">스펙트럼</button>
      ${window.EyeDropper ? '<button type="button" class="cp-pick" data-a="pick" title="화면에서 색 뽑기" aria-label="화면에서 색 뽑기"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="m13 7 4 4M11.5 8.5 4 16v4h4l7.5-7.5M14.5 5.5a2.5 2.5 0 0 1 4 4L16 12l-4-4Z"/></svg></button>' : ''}
    </div>
    <div data-pane="pal">
      ${none ? `<button type="button" class="cp-none" data-a="none">${none}</button>` : ''}
      <div class="cp-grid">${THEME.map(chip).join('')}</div>
      <div class="cp-grid cp-shades">${SHADES.flat().map(chip).join('')}</div>
      <hr /><div class="cp-grid">${BASIC.map(chip).join('')}</div>
      ${rec.length ? `<hr /><div class="cp-grid" aria-label="최근 쓴 색">${rec.map(chip).join('')}</div>` : ''}
    </div>
    <div data-pane="spec" hidden>
      <div class="cp-sv" tabindex="0" role="slider" aria-label="진하기와 밝기" aria-valuetext=""><i></i></div>
      <input class="cp-hue" type="range" min="0" max="360" aria-label="색조" />
      <div class="cp-hexrow"><span class="cp-now"></span><input class="cp-hex" maxlength="7" spellcheck="false" aria-label="색 값(#빨강초록파랑)" /><button type="button" class="primary" data-a="ok">확인</button></div>
    </div>`;
  document.body.appendChild(el);
  const q = (x) => el.querySelector(x);
  const sv = q('.cp-sv'), hue = q('.cp-hue'), hex = q('.cp-hex');
  const show = (skipHex) => {
    cur = hsvToHex(h, s, v);
    sv.style.setProperty('--h', hsvToHex(h, 1, 1));
    sv.setAttribute('aria-valuetext', cur);
    Object.assign(q('.cp-sv i').style, { left: `${s * 100}%`, top: `${(1 - v) * 100}%` });
    q('.cp-now').style.background = cur;
    hue.value = String(Math.round(h));
    if (!skipHex) hex.value = cur;
  };
  const place = () => {
    const a = anchor.getBoundingClientRect(), b = el.getBoundingClientRect();
    el.style.left = `${Math.max(8, Math.min(a.left, innerWidth - b.width - 8))}px`;
    el.style.top = `${a.bottom + b.height + 8 > innerHeight && a.top - b.height - 4 > 8 ? a.top - b.height - 4 : a.bottom + 4}px`;
  };
  const outside = (e) => { if (!el.contains(e.target) && !anchor.contains(e.target)) end(); };
  const end = (picked) => {
    document.removeEventListener('pointerdown', outside, true);
    removeEventListener('resize', end);
    el.remove(); close = null;
    if (picked !== true) onClose();
  };
  const pick = (c) => { if (c) remember(c); end(true); onPick(c); };
  close = end; close.anchor = anchor;
  document.addEventListener('pointerdown', outside, true);
  addEventListener('resize', end);
  const dragSv = (e) => {
    const r = sv.getBoundingClientRect();
    s = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); v = 1 - Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
    show();
  };
  sv.addEventListener('pointerdown', (e) => { sv.setPointerCapture(e.pointerId); dragSv(e); });
  sv.addEventListener('pointermove', (e) => { if (sv.hasPointerCapture(e.pointerId)) dragSv(e); });
  hue.addEventListener('input', () => { h = Number(hue.value) % 360; show(); });
  hex.addEventListener('input', () => { const t = hex.value.startsWith('#') ? hex.value : `#${hex.value}`; if (HEX.test(t)) { [h, s, v] = hexToHsv(t); show(true); } });
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.c) pick(b.dataset.c);
    else if (b.dataset.a === 'none') pick(null);
    else if (b.dataset.a === 'ok') pick(cur);
    else if (b.dataset.a === 'pick') { try { const r = await new window.EyeDropper().open(); pick(r.sRGBHex.toLowerCase()); } catch { /* 그만둠 */ } } else if (b.dataset.tab) {
      for (const t of el.querySelectorAll('[data-tab]')) t.setAttribute('aria-selected', String(t === b));
      for (const p of el.querySelectorAll('[data-pane]')) p.hidden = p.dataset.pane !== b.dataset.tab;
      show(); place();
    }
  });
  el.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); end(); anchor.focus(); return; }
    if (e.key === 'Enter' && e.target === hex) { e.preventDefault(); pick(cur); return; }
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!d) return;
    if (e.target === sv) { e.preventDefault(); s = Math.max(0, Math.min(1, s + d[0] * 0.02)); v = Math.max(0, Math.min(1, v - d[1] * 0.02)); show(); return; }
    if (!e.target.classList.contains('cp-chip')) return;
    e.preventDefault();
    const all = [...el.querySelectorAll('.cp-chip')];
    all[all.indexOf(e.target) + d[0] + d[1] * 10]?.focus();
  });
  show(); place();
  (q('.cp-chip.on') || q('.cp-chip')).focus();
}
