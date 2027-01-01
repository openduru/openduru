// 쪽 고르기: 쪽 그림을 옆으로 넘기며 고르는 칸, 모두 펼쳐 보는 창, 한 쪽을 크게 보는 창. 셋이 고른 것을 함께 쓴다.
// 누르는 자리: 그림은 크게 보기, 그림 아래의 칸은 고르기. 화면에 보이는 쪽만 그려 수백 쪽이어도 가볍다.
// 지금은 휴대폰과 태블릿이 쓴다. 안드로이드에 기대는 것이 없어 PC 화면에도 그대로 넣을 수 있다.
import './page-pick.css';
import { icon } from './icons.js';

const make = (tag, cls, html = '') => { const e = document.createElement(tag); e.className = cls; e.innerHTML = html; return e; };

/** 보이는 것만 그리고, 멀어지면 비운다 */
function lazy(root, src, wide, margin) {
  const io = new IntersectionObserver((list) => {
    for (const { target: c, isIntersecting: on } of list) {
      if (!on) { if (c.dataset.on) { delete c.dataset.on; c.width = c.height = 0; } continue; }
      if (c.dataset.on) continue;
      c.dataset.on = '1'; const i = Number(c.dataset.i);
      Promise.resolve(src.draw(i, c, wide())).catch((e) => { console.warn('쪽 그림', i, e); delete c.dataset.on; });
    }
  }, { root, rootMargin: margin });
  return io;
}
const canvas = (src, i) => { const c = document.createElement('canvas'), { width, height } = src.size(i); c.dataset.i = i; c.width = c.height = 0; c.style.aspectRatio = `${width} / ${height}`; return c; };

/**
 * src: { count, size(i) → { width, height }, draw(i, canvas, width) → Promise }
 * picked: 고른 쪽(0부터) Set. onChange(picked)
 * → { el, refresh(src?), full(opts), dispose() }
 */
export function pagePick({ src, picked = new Set(), onChange = () => {} }) {
  const dpr = Math.min(3, globalThis.devicePixelRatio || 1), views = new Set();
  const say = () => (picked.size ? `${picked.size}쪽 고름` : '고른 쪽 없음');
  const paint = () => {
    for (const v of views) {
      for (const b of v.querySelectorAll('.pp-check')) { const on = picked.has(Number(b.dataset.i)); if ((b.getAttribute('aria-checked') === 'true') !== on) { b.setAttribute('aria-checked', String(on)); b.closest('.pp-item, .pp-one')?.classList.toggle('on', on); } }
      for (const n of v.querySelectorAll('.pp-n')) n.textContent = say();
      for (const a of v.querySelectorAll('.pp-all')) { a.setAttribute('aria-checked', String(picked.size === src.count)); }
    }
  };
  const changed = () => { paint(); onChange(picked); };
  const toggle = (i) => { if (picked.has(i)) picked.delete(i); else picked.add(i); changed(); };
  const all = () => { if (picked.size === src.count) picked.clear(); else for (let i = 0; i < src.count; i++) picked.add(i); changed(); };
  const BOX = '<i class="pp-box" aria-hidden="true"></i>';
  const head = () => `<button type="button" class="pp-all" role="checkbox" aria-checked="false">${BOX}모두</button><b class="pp-n"></b>`;

  /** 쪽 그림의 줄(옆으로 넘기기)이나 표(펼치기) */
  function items(list, root, wide, margin) {
    const io = lazy(root, src, wide, margin);
    for (let i = 0; i < src.count; i++) {
      const li = make('li', 'pp-item'), pic = make('button', 'pp-pic'), check = make('button', 'pp-check', `${BOX}<span>${i + 1}</span>`), c = canvas(src, i);
      pic.type = check.type = 'button'; pic.dataset.i = check.dataset.i = i; pic.setAttribute('aria-label', `${i + 1}쪽 크게 보기`); pic.append(c);
      check.setAttribute('role', 'checkbox'); check.setAttribute('aria-checked', 'false'); check.setAttribute('aria-label', `${i + 1}쪽`);
      li.append(pic, check); list.append(li); io.observe(c);
    }
    return io;
  }
  function press(e, at) {
    const b = e.target.closest('button'); if (!b) return false;
    if (b.matches('.pp-check')) toggle(Number(b.dataset.i)); else if (b.matches('.pp-all')) all(); else if (b.matches('.pp-pic')) one(Number(b.dataset.i)); else return at?.(b) || false;
    return true;
  }
  /** 화면을 덮는 창. 닫기 단추가 있어 안드로이드의 뒤로 가기로도 닫힌다(src/mobile/back.js) */
  function over(cls, title, foot = '') {
    const back = make('div', `odc-backdrop pp-over ${cls}`, `<div class="pp-win" role="dialog" aria-modal="true" aria-label="${title}" tabindex="-1"><header><button type="button" class="pp-x" data-act="close" aria-label="닫기">${icon('prev', 24)}</button></header></div>`);
    const win = back.firstChild, bar = win.firstChild, was = document.activeElement; let io = null, tell = null;
    const close = () => { io?.disconnect(); views.delete(win); back.remove(); was?.focus?.({ preventScroll: true }); tell?.(); };
    back.addEventListener('click', (e) => { if (e.target.closest('[data-act="close"]')) close(); });
    back.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
    document.body.append(back); views.add(win); win.focus();
    return { win, bar, close, watch: (x) => { io = x; }, onclose: (f) => { tell = f; }, foot };
  }

  /** 한 쪽을 크게. 옆으로 넘기고, 한 번 더 누르면 글을 읽을 만큼 커진다 */
  function one(at) {
    const o = over('pp-single', '쪽 크게 보기'), rail = make('div', 'pp-rail'), foot = make('footer', 'pp-one', `<button type="button" class="pp-check" role="checkbox" aria-checked="false">${BOX}<span></span></button>`), check = foot.firstChild;
    const where = make('b', 'pp-at'); o.bar.append(where, make('b', 'pp-n')); o.win.append(rail, foot);
    const io = lazy(rail, src, () => Math.min(2400, Math.round(rail.clientWidth * dpr * (rail.classList.contains('near') ? 2 : 1))), '0px 100%');
    for (let i = 0; i < src.count; i++) { const s = make('div', 'pp-slide'), c = canvas(src, i), z = src.size(i); s.style.setProperty('--r', z.width / z.height); s.append(c); rail.append(s); io.observe(c); }
    o.watch(io);
    let now = -1;
    const set = (i) => { if (i === now) return; now = i; where.textContent = `${i + 1} / ${src.count}`; check.dataset.i = i; check.querySelector('span').textContent = `${i + 1}쪽`; check.setAttribute('aria-label', `${i + 1}쪽`); check.setAttribute('aria-checked', String(picked.has(i))); foot.classList.toggle('on', picked.has(i)); };
    rail.addEventListener('scroll', () => { if (rail.clientWidth) set(Math.max(0, Math.min(src.count - 1, Math.round(rail.scrollLeft / rail.clientWidth)))); }, { passive: true });
    rail.addEventListener('click', (e) => {
      const s = e.target.closest('.pp-slide'); if (!s || !e.target.matches('canvas')) return;
      const c = e.target, b = c.getBoundingClientRect(), fx = (e.clientX - b.left) / (b.width || 1), fy = (e.clientY - b.top) / (b.height || 1), on = s.classList.toggle('near');
      rail.classList.toggle('near', on);
      if (on) { s.scrollLeft = fx * c.offsetWidth - s.clientWidth / 2; s.scrollTop = fy * c.offsetHeight - s.clientHeight / 2; }
      src.draw(Number(c.dataset.i), c, Math.min(2400, Math.round(c.offsetWidth * dpr))).catch(() => {});
    });
    check.addEventListener('click', () => toggle(now));
    set(at); paint();
    requestAnimationFrame(() => { rail.scrollLeft = at * rail.clientWidth; });
    return o;
  }

  /** 모두 펼치기. acts: [{ label, icon, danger, off(picked), run(sorted) }]가 있으면 고른 쪽으로 할 일을 아래에 놓는다. again(): 쪽이 바뀐 뒤 다시 그린다 */
  function full({ title = '쪽 고르기', acts = null } = {}) {
    const o = over('pp-full', title), list = make('ul', 'pp-grid'), foot = make('footer', acts ? 'pp-acts' : '');
    o.bar.insertAdjacentHTML('beforeend', `<h2>${title}</h2>${head()}`); o.win.append(list, foot);
    const cell = () => Math.round((list.querySelector('.pp-pic')?.clientWidth || 160) * dpr), fill = () => { o.io?.disconnect(); list.replaceChildren(); o.io = items(list, list, cell, '300px 0px'); o.watch(o.io); };
    fill();
    const buttons = acts ? acts.map((a) => { const b = make('button', a.danger ? 'danger' : '', `${icon(a.icon, 24)}<span>${a.label}</span>`); b.type = 'button'; b.onclick = async () => { const s = [...picked].sort((x, y) => x - y); await a.run(s); }; foot.append(b); return b; }) : [];
    if (!acts) { const b = make('button', 'primary', '확인'); b.type = 'button'; b.dataset.act = 'close'; foot.append(b); }
    const able = () => buttons.forEach((b, n) => { b.disabled = acts[n].off ? acts[n].off(picked) : !picked.size; });
    o.win.addEventListener('click', (e) => { if (press(e)) able(); });
    const old = onChange; onChange = (p) => { old(p); able(); };
    o.again = (next) => { if (next) src = next; const y = list.scrollTop; fill(); list.scrollTop = y; paint(); able(); };
    paint(); able();
    return o;
  }

  const el = make('div', 'pp', `<div class="pp-head">${head()}<button type="button" class="pp-big" >${icon('expand', 20)}<span>펼치기</span></button></div><ul class="pp-strip" aria-label="쪽"></ul>`);
  el.setAttribute('role', 'group'); el.setAttribute('aria-label', '쪽 고르기');
  let io = null; const strip = el.lastChild;
  const refresh = (next = null) => { if (next) src = next; io?.disconnect(); strip.replaceChildren(); io = items(strip, strip, () => Math.round((strip.querySelector('.pp-pic')?.clientWidth || 120) * dpr), '0px 400px'); paint(); };
  el.addEventListener('click', (e) => { press(e, (b) => { if (b.matches('.pp-big')) full(); return true; }); });
  views.add(el); refresh();
  return { el, picked, refresh, full, one, dispose: () => { io?.disconnect(); views.clear(); } };
}

/** PDF 파일의 쪽. 다 쓰면 close() */
export async function pdfPages(bytes) {
  const { pdfjs } = await import('../pdfjs.js'), doc = await pdfjs.getDocument({ data: bytes.slice() }).promise, sizes = [], got = new Map();
  const page = (i) => { if (!got.has(i)) got.set(i, doc.getPage(i + 1)); return got.get(i); };
  // 크기는 앞의 것만 먼저 읽는다. 나머지는 첫 쪽과 같다고 보고, 그릴 때 바로잡는다
  for (let i = 0; i < Math.min(doc.numPages, 12); i++) { const v = (await page(i)).getViewport({ scale: 1 }); sizes[i] = { width: v.width, height: v.height }; }
  return {
    count: doc.numPages, size: (i) => sizes[i] || sizes[0],
    async draw(i, canvas, width) {
      const p = await page(i), v1 = p.getViewport({ scale: 1 }), v = p.getViewport({ scale: Math.max(0.05, width / v1.width) });
      const work = document.createElement('canvas'); work.width = Math.round(v.width); work.height = Math.round(v.height);
      await p.render({ canvasContext: work.getContext('2d'), canvas: work, viewport: v }).promise;
      sizes[i] = { width: v1.width, height: v1.height }; canvas.style.aspectRatio = `${v1.width} / ${v1.height}`;
      canvas.width = work.width; canvas.height = work.height; canvas.getContext('2d').drawImage(work, 0, 0); work.width = 0;
      p.cleanup?.();
    },
    close: () => { doc.loadingTask.destroy(); },
  };
}
