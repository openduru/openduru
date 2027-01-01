// 가로·세로 눈금자. 0은 본문 왼쪽·위이고, 흰 곳이 글이 들어가는 자리다. 여백·들여쓰기·탭을 끌어서 바꾼다.
const CM = 96 / 2.54, SIZE = 20, HU = 75; // 문서 1px = 75/7200인치
const TABS = ['왼쪽 탭', '오른쪽 탭', '가운데 탭', '소수점 탭'];
function tabShape(g, x, type) {
  const y = SIZE - 4, t = SIZE - 11;
  g.moveTo(x, t); g.lineTo(x, y);
  if (type === 0) g.lineTo(x + 5, y); else if (type === 1) g.lineTo(x - 5, y); else { g.moveTo(x - 4, y); g.lineTo(x + 4, y); }
  if (type === 3) { g.moveTo(x + 3, t + 1); g.lineTo(x + 3, t + 2.5); }
}

/** viewer: PageViewer, $: id로 찾기, info(쪽): { width, height, left, right, top, bottom, columns:[{x,width}] }(문서 px) 또는 null, spot(): 커서 { page, x, para } 또는 null(para의 길이는 1/100pt)
 * change(무엇, 값): 끌어 놓았을 때. margin:{left|right|top|bottom: 옮긴 px} · para:{indent,marginLeft,marginRight} · tabs:[...], say(글, x, y): 끄는 동안의 값, menu(항목들, x, y)
 */
export function setupRuler({ viewer, $, info, spot, change = () => {}, say = () => {}, menu = () => {}, dialogs = {} }) {
  const cx = $('ruler-x'), cy = $('ruler-y'), box = viewer.scrollEl;
  let on = false, frame = 0, seen = null, drag = null, tabKind = 0; // seen: 마지막에 그린 자의 자리들, drag: 끌고 있는 것

  function sheet(canvas, w, h) {
    const k = window.devicePixelRatio || 1;
    canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
    canvas.width = Math.round(w * k); canvas.height = Math.round(h * k);
    const g = canvas.getContext('2d');
    g.scale(k, k);
    return g;
  }
  /** 한 방향의 자. len: 종이 길이, from~to: 본문, parts: 글이 들어가는 자리들, at: 종이 시작의 화면 자리, full: 자의 길이 */
  function draw(canvas, across, { len, from, parts, at, full, marks = [], tabs = [] }) {
    const s = viewer.scale, g = sheet(canvas, across ? full : SIZE, across ? SIZE : full), css = getComputedStyle(document.body);
    const color = (n) => css.getPropertyValue(n).trim();
    const bar = (a, b, fill) => { g.fillStyle = fill; if (across) g.fillRect(at + a * s, 3, (b - a) * s, SIZE - 6); else g.fillRect(3, at + a * s, SIZE - 6, (b - a) * s); };
    bar(0, len, color('--line'));
    for (const [a, b] of parts) bar(a, b, color('--surface'));
    g.strokeStyle = g.fillStyle = color('--muted');
    g.font = '9px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 1;
    const every = CM * s >= 18 ? 1 : CM * s >= 9 ? 2 : 5; // 숫자가 겹치지 않게
    g.beginPath();
    for (let n = Math.ceil(-from / (CM / 2)); n * (CM / 2) + from <= len; n++) {
      const v = at + (from + (n * CM) / 2) * s, whole = n % 2 === 0, cm = n / 2;
      if (v < 0 || v > full) continue;
      if (whole && cm % every === 0) {
        g.save();
        if (across) g.translate(v, SIZE / 2); else { g.translate(SIZE / 2, v); g.rotate(-Math.PI / 2); }
        g.fillText(String(Math.abs(cm)), 0, 0.5);
        g.restore();
      } else if (every === 1 || whole) {
        const d = Math.round(v) + 0.5;
        if (across) { g.moveTo(d, SIZE / 2 - 2); g.lineTo(d, SIZE / 2 + 2); } else { g.moveTo(SIZE / 2 - 2, d); g.lineTo(SIZE / 2 + 2, d); }
      }
    }
    g.stroke();
    g.fillStyle = color('--accent');
    for (const [v, low] of marks) { // 첫 줄은 위, 나머지 줄과 오른쪽은 아래에 세모
      const x = at + v * s, y = low ? SIZE : 0, d = low ? -6 : 6;
      g.beginPath(); g.moveTo(x - 4.5, y); g.lineTo(x + 4.5, y); g.lineTo(x, y + d); g.fill();
    }
    g.strokeStyle = color('--text'); g.lineWidth = 1.5;
    for (const t of tabs) { g.beginPath(); tabShape(g, at + t.v * s, t.type); g.stroke(); }
  }
  function paint() {
    frame = 0;
    const c = spot(), inView = (i) => { const r = viewer.pageEls[i]?.getBoundingClientRect(), v = box.getBoundingClientRect(); return !!r && r.bottom > v.top && r.top < v.bottom; };
    const i = c && inView(c.page) ? c.page : viewer.current, I = on && info(i), el = I && viewer.pageEls[i];
    if (document.body.classList.toggle('rulers', !!I) !== shown) { shown = !!I; update(); return; } // 자리가 생긴 뒤 다시 잰다
    if (!I) return;
    const v = box.getBoundingClientRect(), r = el.getBoundingClientRect(), m = box.parentElement.getBoundingClientRect();
    const x0 = v.left - m.left, y0 = v.top - m.top;
    Object.assign(cx.style, { left: `${x0}px`, top: `${y0 - SIZE}px` });
    Object.assign(cy.style, { left: `${x0 - SIZE}px`, top: `${y0}px` });
    const cols = I.columns.map((k) => [k.x, k.x + k.width]), col = (c?.page === i && cols.find(([a, b]) => c.x >= a - 1 && c.x <= b + 1)) || cols[0];
    const p = c?.page === i && c.para, D = drag?.v || {}, P = p && { ...p, ...D.para }, tabs = p ? D.tabs || p.tabStops || [] : [];
    const L = I.left + (D.left || 0), R = I.right + (D.right || 0), T = I.top + (D.top || 0), B = I.bottom + (D.bottom || 0);
    // 내어쓰기(음수)면 첫 줄이 왼쪽 여백에서 시작하고 나머지 줄이 그만큼 들어간다
    const marks = P ? [[col[0] + (P.marginLeft + Math.max(0, P.indent)) / HU, false], [col[0] + (P.marginLeft + Math.max(0, -P.indent)) / HU, true], [col[1] - P.marginRight / HU, true]] : [];
    const parts = D.left || D.right ? cols.map(([a, b], k) => [k ? a : a + (D.left || 0), k === cols.length - 1 ? b + (D.right || 0) : b]) : cols;
    seen = { i, I, L, R, T, B, col, marks, tabs: tabs.map((t) => ({ ...t, v: col[0] + t.position / HU })), p, x: r.left, y: r.top };
    draw(cx, true, { len: I.width, from: col[0], parts, at: r.left - v.left, full: box.clientWidth, marks, tabs: seen.tabs });
    draw(cy, false, { len: I.height, from: I.top, parts: [[T, B]], at: r.top - v.top, full: box.clientHeight });
    corner.hidden = !p; Object.assign(corner.style, { left: `${x0 - SIZE}px`, top: `${y0 - SIZE}px` });
  }
  // ---------------- 끌기 ----------------
  const corner = document.createElement('button');
  Object.assign(corner, { type: 'button', className: 'ruler ruler-tab', hidden: true }); cy.after(corner);
  const kind = () => { corner.title = `${TABS[tabKind]} `; corner.setAttribute('aria-label', `넣을 탭: ${TABS[tabKind]}`); corner.innerHTML = `<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M10 6v8${['h5', 'h-5', 'M6 14h8', 'M6 14h8M13.2 7v1.6'][tabKind]}"/></svg>`; };
  corner.onclick = () => { tabKind = [1, 2, 3, 0][tabKind]; kind(); }; kind();
  const near = (a, b) => Math.abs(a - b) * viewer.scale <= 6;
  /** 눈금자의 그 자리에 있는 것 */
  function what(e, across) {
    if (!seen) return null;
    const v = ((across ? e.clientX - seen.x : e.clientY - seen.y)) / viewer.scale, S = seen, up = !across || e.offsetY < SIZE / 2;
    if (!across) return near(v, S.T) ? { k: 'top', v } : near(v, S.B) ? { k: 'bottom', v } : null;
    const [first, rest, right] = S.marks;
    if (S.p) {
      if (up && near(v, first[0])) return { k: 'indent', v };
      if (!up && near(v, rest[0])) return { k: 'left', v };
      if (!up && near(v, right[0])) return { k: 'marginRight', v };
      const t = S.tabs.findIndex((x) => near(v, x.v)); if (t >= 0) return { k: 'tab', t, v };
    }
    if (near(v, S.L)) return { k: 'pageLeft', v };
    if (near(v, S.R)) return { k: 'pageRight', v };
    return S.p && v > S.col[0] && v < S.col[1] ? { k: 'space', v } : null;
  }
  const NAMES = { indent: '첫 줄 시작', left: '나머지 줄 시작(왼쪽 여백)', marginRight: '문단 오른쪽 여백', pageLeft: '편집 용지 왼쪽 여백', pageRight: '편집 용지 오른쪽 여백', top: '위쪽 여백', bottom: '아래쪽 여백', space: '' };
  const label = (h) => (h?.k === 'tab' ? `${TABS[seen.tabs[h.t].type] || '탭'}` : NAMES[h?.k] || '');
  const list = () => seen.p.tabStops || [], sorted = (l) => [...l].sort((a, b) => a.position - b.position);
  /** 1mm 눈금에 맞춘다. Alt를 누르면 맞추지 않는다 */
  const round = (px, e) => (e.altKey ? px : Math.round((px / CM) * 10) / 10 * CM);
  function follow(e) {
    const d = drag, S = d.from, v = (d.across ? e.clientX - S.x : e.clientY - S.y) / viewer.scale, wide = S.col[1] - S.col[0];
    let say1 = 0; d.v = {};
    const inner = (x) => Math.max(0, Math.min(wide - CM / 2, x));
    if (d.k === 'pageLeft') { const n = Math.max(0, Math.min(S.R - CM, round(v, e))); d.v.left = n - S.I.left; say1 = n; }
    else if (d.k === 'pageRight') { const n = Math.max(0, round(S.I.width - Math.max(S.L + CM, v), e)); d.v.right = S.I.width - n - S.I.right; say1 = n; }
    else if (d.k === 'top') { const n = Math.max(0, Math.min(S.B - CM, round(v, e))); d.v.top = n - S.I.top; say1 = n; }
    else if (d.k === 'bottom') { const n = Math.max(0, round(S.I.height - Math.max(S.T + CM, v), e)); d.v.bottom = S.I.height - n - S.I.bottom; say1 = n; }
    else if (d.k === 'marginRight') { const n = round(inner(S.col[1] - v), e); d.v.para = { marginRight: Math.round(n * HU) }; say1 = n; }
    else if (d.k === 'indent' || d.k === 'left') {
      // 첫 줄과 나머지 줄의 시작 자리 둘을 가지고 왼쪽 여백과 들여쓰기를 다시 정한다
      const n = round(inner(v - S.col[0]), e), a = d.k === 'indent' ? n * HU : S.p.marginLeft + Math.max(0, S.p.indent), b = d.k === 'left' ? n * HU : S.p.marginLeft + Math.max(0, -S.p.indent);
      const whole = d.k === 'left' && e.shiftKey; // Shift: 첫 줄도 함께
      d.v.para = whole ? { marginLeft: Math.round(n * HU) - Math.max(0, -S.p.indent) } : { marginLeft: Math.round(Math.min(a, b)), indent: Math.round(a - b) };
      if (d.v.para.marginLeft < 0) d.v.para.marginLeft = 0;
      say1 = n;
    } else if (d.k === 'tab') {
      const b = cx.getBoundingClientRect(), out = e.clientY > b.bottom + 24 || e.clientY < b.top - 24, n = round(inner(v - S.col[0]), e), l = list().map((t) => ({ ...t }));
      if (out) l.splice(d.t, 1); else l[d.t].position = Math.round(n * HU);
      d.v.tabs = l; d.out = out; say1 = n;
    }
    d.moved = true; say(d.out ? '탭 지우기' : `${(say1 / CM).toFixed(2)}cm`, e.clientX, e.clientY);
    update();
  }
  for (const [canvas, across] of [[cx, true], [cy, false]]) {
    canvas.addEventListener('pointermove', (e) => {
      if (drag) { if (drag.moved || Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 2) follow(e); return; }
      const h = what(e, across); canvas.style.cursor = !h ? '' : h.k === 'space' ? 'default' : across ? 'ew-resize' : 'ns-resize'; canvas.title = label(h);
    });
    canvas.addEventListener('pointerdown', (e) => {
      const h = !e.button && what(e, across);
      if (!h) return;
      e.preventDefault();
      if (h.k === 'space') { change('tabs', sorted([...list(), { position: Math.round(round(h.v - seen.col[0], e) * HU), type: tabKind, fill: 0 }])); return; }
      canvas.setPointerCapture(e.pointerId); drag = { ...h, across, x: e.clientX, y: e.clientY, from: seen, v: null };
    });
    const stop = (e) => {
      const d = drag; drag = null; say(null);
      if (!d?.v || e.type !== 'pointerup') { update(); return; }
      if (d.v.para) change('para', d.v.para); else if (d.v.tabs) change('tabs', sorted(d.v.tabs)); else change('margin', d.v);
      update();
    };
    canvas.addEventListener('pointerup', stop); canvas.addEventListener('pointercancel', stop);
    canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (!seen || !across || !seen.p) { dialogs.page && menu([[dialogs.page, '편집 용지(P)…']], e.clientX, e.clientY); return; }
      const h = what(e, true), at = Math.max(0, (e.clientX - seen.x) / viewer.scale - seen.col[0]), l = list();
      menu([...TABS.map((t, type) => [() => change('tabs', sorted([...l, { position: Math.round(round(at, e) * HU), type, fill: 0 }])), `${t} 넣기`]), null,
        ...(h?.k === 'tab' ? [[() => change('tabs', l.filter((_, k) => k !== h.t)), '이 탭 지우기(D)']] : []), [() => change('tabs', []), '모든 탭 지우기(A)', '', '', !l.length], null, [dialogs.tabs, '탭 설정(T)…'], [dialogs.para, '문단 모양(M)…'], [dialogs.page, '편집 용지(P)…']], e.clientX, e.clientY);
    });
  }

  let shown = false;
  const update = () => { if ((on || shown) && !frame) frame = requestAnimationFrame(paint); };
  box.addEventListener('scroll', update, { passive: true });
  new ResizeObserver(update).observe(box);
  new ResizeObserver(update).observe(viewer.pagesEl);
  return { update, show(v) { on = v; if (!frame) frame = requestAnimationFrame(paint); } };
}
