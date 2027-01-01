// 쪽을 이어 보여 주는 공통 뷰어. 창에 들어가면 여러 쪽을 나란히 놓는다. 보이는 쪽만 그려서 큰 문서도 빨리 연다.
// adapter: { pageCount(), pageSize(i) -> {width,height} (100% 기준 px),
//            renderPage(i, el, scale) -> Promise, vector: bool (true면 확대해도 다시 그리지 않음) }

import { sayPage } from './page-say.js';
import { CANVAS, capped, dots, release } from './page-canvas.js';

const GAP = 14, SIDE = 12; // 쪽 사이, 양옆 여백(style.css의 #pages와 같음)
const SMALLEST = 0.25; // 이보다 작으면 쪽을 알아볼 수 없다. 한 쪽이 화면보다 커서 더 줄여야 하는 문서만 예외
const ratio = () => window.devicePixelRatio || 1, onScreen = (n) => { const d = ratio(); return dots(n * d) / d; }; // 쪽의 크기를 화면 화소에 맞춘다(배율 125%·150%인 화면에서 글자가 뭉개지지 않게)
const LEAST = 0.01; // 사진으로 만든 PDF는 한 쪽이 수천 px이라 10%보다 작아야 화면에 들어온다

export class PageViewer {
  constructor(scrollEl, pagesEl, { onPageChange } = {}) {
    this.scrollEl = scrollEl;
    this.pagesEl = pagesEl;
    this.onPageChange = onPageChange || (() => {});
    this.zoom = 1;
    this.fit = false; // false | 'width'(폭 맞춤) | 'page'(쪽 맞춤)
    this.current = 0;
    this.animate = true; // 설정 '쪽 이동 애니메이션'
    this.trim = false; // 쪽 윤곽을 끔: 위아래 여백을 접고 본문만
    this.columns = 1; // 쪽 배열: 'auto'(배율에 따라 들어가는 만큼) | 1 | 2
    this.cols = 1; // 지금 한 줄에 놓인 쪽 수
    this.pad = 48; // 폭·쪽 맞춤에서 양옆에 비워 둘 폭. 화면을 돌릴 때 달라지면 함수로 준다(휴대폰)
    this.skim = false; // 옆의 막대를 잡고 빠르게 넘기는 중: 멈출 때까지 쪽을 그리지 않는다
    this.queue = []; // 많은 쪽이 한꺼번에 보일 때 나누어 그릴 차례
    this.adapter = null;
    this.pageEls = [];
    this.rendered = new Map(); // index -> scale rendered at
    this.renderToken = 0;
    this.io = new IntersectionObserver((entries) => this.#onIntersect(entries), {
      root: scrollEl, rootMargin: '600px 0px',
    });
    this.visible = new Set();
    scrollEl.addEventListener('scroll', () => this.#trackCurrent(), { passive: true });
    this.steady = null; // 휴대폰·태블릿: () => 가장 작은 배율. 자판이 오르내려 높이만 바뀌면 가만히 있고, 돌리면 보던 곳을 지킨다
    window.addEventListener('resize', () => { if (!this.adapter) return; if (this.steady) this.#turned(); else if (this.fit) this.setZoom(this.fit === 'page' ? 'page' : 'fit'); });
    // 창이나 옆 칸의 폭이 바뀌면 나란히 놓을 쪽 수도 바뀐다
    new ResizeObserver(() => {
      if (!this.adapter) return;
      if (this.columns === 'auto' && this.#fitting() !== this.cols) { const at = this.current; this.#applySizes(); this.goTo(at, false); return; }
      if (this.fit && !this.#swinging()) this.#turned(); // 눈금자나 옆 칸이 나타나 폭이 바뀌었다
    }).observe(scrollEl);
  }

  open(adapter) {
    this.adapter = adapter;
    this.rebuild();
    this.scrollEl.scrollTop = 0;
    this.current = 0;
    this.onPageChange(0);
  }

  close() {
    this.io.disconnect();
    this.pagesEl.innerHTML = '';
    this.pageEls = [];
    this.adapter = null;
  }

  /** 쪽 수·크기·순서가 바뀌었을 때(PDF 쪽 편집, 바꾸기 뒤) 다시 만든다. */
  rebuild() {
    this.io.disconnect();
    this.renderToken++;
    this.pagesEl.innerHTML = '';
    this.rendered.clear();
    this.visible.clear();
    this.pageEls = [];
    this.#fill();
    this.#applySizes();
  }

  /** 쪽 수만큼 쪽 자리를 더하거나 뺀다 */
  #fill() {
    const n = this.adapter.pageCount();
    for (let i = this.pageEls.length; i < n; i++) {
      const el = document.createElement('div');
      el.className = 'page';
      el.dataset.index = i;
      el.innerHTML = `<div class="ph">${i + 1}쪽</div>`;
      this.pagesEl.appendChild(el);
      this.pageEls.push(el);
      this.io.observe(el);
    }
    for (const el of this.pageEls.splice(n)) {
      const i = Number(el.dataset.index);
      this.io.unobserve(el); el.remove();
      this.visible.delete(i); this.rendered.delete(i);
    }
  }

  /** 고치는 동안 쪽 수나 크기가 바뀌었을 때. 쪽을 비우지 않고 지금 그림 위에 새 그림을 바꿔 넣어 화면이 하얘지지 않는다. only: 바뀐 쪽만. first: 바로 그릴 쪽(다른 쪽은 손을 멈춘 뒤에) */
  resync(only = null, first = null) {
    const { scrollTop: top, scrollLeft: left } = this.scrollEl;
    this.#fill();
    if (!only) this.rendered.clear(); else for (const i of only) this.rendered.delete(i);
    this.#applySizes(first);
    this.scrollEl.scrollTop = top; this.scrollEl.scrollLeft = left;
    this.invalidate(only || [], first);
    if (this.current >= this.pageEls.length) this.#trackCurrent();
  }

  /** 쪽 배열. 'auto' | 1 | 2 */
  setColumns(v) {
    this.columns = v === 'auto' ? 'auto' : Number(v) === 2 ? 2 : 1;
    if (this.adapter) this.setZoom(this.fit === 'page' ? 'page' : this.fit ? 'fit' : this.zoom);
  }

  setTrim(on) {
    this.trim = on;
    if (this.adapter) { const at = this.current; this.#applySizes(); this.goTo(at, false); }
  }

  /** 폭에 맞추면 스크롤 막대가 사라지고, 그래서 넓어지면 다시 생기는 쪽이 있다. 방금 전의 폭으로 돌아온 것이면 멈춘다 */
  #swinging() {
    const w = this.scrollEl.clientWidth, now = performance.now(), back = w === this.widthBefore && now - this.turnedAt < 400;
    if (w !== this.lastWidth && !back) { this.widthBefore = this.lastWidth; this.turnedAt = now; }
    return back;
  }

  #turned() {
    const v = this.scrollEl, b = v.getBoundingClientRect();
    if (v.clientWidth === this.lastWidth) return;
    this.setZoom(this.fit ? (this.fit === 'page' ? 'page' : 'fit') : Math.max(this.steady(), this.zoom), { x: b.left + v.clientWidth / 2, y: b.top + v.clientHeight * 0.35 });
  }

  /** 가장 넓은 쪽(100% px). 큰 문서는 앞의 50쪽만 본다 */
  #widest() {
    let w = 0;
    for (let i = 0; i < Math.min(this.adapter.pageCount(), 50); i++) w = Math.max(w, this.adapter.pageSize(i).width);
    return w;
  }

  /** 가장 긴 쪽(100% px) */
  #tallest() {
    let h = 0;
    for (let i = 0; i < Math.min(this.adapter.pageCount(), 50); i++) h = Math.max(h, this.adapter.pageSize(i).height);
    return h;
  }

  /** 지금 배율로 한 줄에 놓을 쪽 수 */
  #fitting(s = this.scale) {
    const n = this.adapter.pageCount();
    if (this.columns !== 'auto') return Math.min(this.columns, Math.max(1, n));
    if (this.fit === 'width') return 1; // 폭 맞춤은 한 쪽이 기준이다
    const w = onScreen(this.#widest() * s);
    return w ? Math.max(1, Math.min(n, Math.floor((this.scrollEl.clientWidth - 2 * SIDE + GAP) / (w + GAP)))) : 1;
  }

  get scale() {
    if (!this.fit || !this.adapter) return this.zoom;
    const cols = this.columns === 2 && this.adapter.pageCount() > 1 ? 2 : 1;
    const avail = (this.scrollEl.clientWidth - this.side - (cols - 1) * GAP) / cols;
    if (this.fit === 'page') { // 지금 쪽 하나가 화면에 다 들어오게
      const p = this.adapter.pageSize(Math.min(this.current, this.adapter.pageCount() - 1)) || { width: 0, height: 0 };
      const availH = this.scrollEl.clientHeight - 32;
      return p.width && p.height ? Math.max(LEAST, Math.min(avail / p.width, availH / p.height)) : 1;
    }
    const maxW = this.#widest();
    return maxW ? Math.max(LEAST, avail / maxW) : 1;
  }

  get side() { return typeof this.pad === 'function' ? this.pad() : this.pad; }
  /** 쪽 하나의 폭이 화면에 꽉 차는 배율. 휴대폰은 이보다 작게 줄이지 않는다 */
  get widthScale() { const w = this.adapter && this.#widest(); return w ? Math.max(LEAST, (this.scrollEl.clientWidth - this.side) / w) : 1; }
  /** 쪽 하나가 폭도 높이도 화면에 다 들어오는 배율 */
  get wholeScale() { const h = this.adapter && this.#tallest(); return h ? Math.max(LEAST, Math.min(this.widthScale, (this.scrollEl.clientHeight - 2 * SIDE) / h)) : 1; }

  /** 줄일 수 있는 끝 */
  get smallest() { return this.adapter ? Math.min(SMALLEST, this.wholeScale * 0.8) : SMALLEST; }

  /** 가장 넓은 쪽이 지금 화면에서 차지하는 폭 */
  get pageWidth() { return this.adapter ? this.#widest() * this.scale : 0; }

  /** at: 배율을 바꿔도 그대로 있을 화면 자리 { x, y }(마우스가 있는 곳). 없으면 화면 가운데. toX, toY가 있으면 그 자리로 옮겨 놓는다(두 손가락) */
  setZoom(z, at = null) {
    const anchor = this.current, keep = (typeof z === 'number' || at) && this.#hold(at);
    if (z === 'fit') this.fit = 'width';
    else if (z === 'page') this.fit = 'page';
    else { this.fit = false; this.zoom = Math.min(5, Math.max(this.smallest, z)); }
    this.#applySizes();
    if (keep) keep(); else this.goTo(anchor, false);
    this.#sharpSoon();
  }

  /** 화면의 한 자리에 있는 쪽의 한 곳을 기억했다가, 돌려준 함수를 부르면 그곳을 같은 화면 자리로 */
  #hold(at) {
    const v = this.scrollEl, b = v.getBoundingClientRect(), x = at?.x ?? b.left + v.clientWidth / 2, y = at?.y ?? b.top + v.clientHeight / 2;
    let el = null, near = Infinity;
    for (const i of this.visible?.size ? this.visible : this.pageEls.keys()) {
      const e = this.pageEls[i], r = e?.getBoundingClientRect();
      if (!r) continue;
      const d = Math.max(r.top - y, y - r.bottom, 0) + Math.max(r.left - x, x - r.right, 0);
      if (d < near) { near = d; el = e; }
    }
    if (!el) return null;
    const r = el.getBoundingClientRect(), fx = (x - r.left) / r.width, fy = (y - r.top) / r.height;
    return () => { const n = el.getBoundingClientRect(); v.scrollTo({ left: v.scrollLeft + n.left + fx * n.width - (at?.toX ?? x), top: v.scrollTop + n.top + fy * n.height - (at?.toY ?? y), behavior: 'auto' }); };
  }

  #applySizes(first = null) {
    const s = this.shown = this.scale; // 쪽 상자의 배율. 그림도 이 배율로 그려야 커서와 글이 어긋나지 않는다
    this.lastWidth = this.scrollEl.clientWidth;
    this.pagesEl.style.setProperty('--px', s); // 문서 1px의 화면 크기(격자가 쓴다)
    this.cols = this.#fitting(s);
    this.pagesEl.classList.toggle('multi', this.cols > 1);
    this.pagesEl.style.width = this.cols > 1 ? `${Math.ceil(this.cols * (onScreen(this.#widest() * s) + GAP) - GAP + 2 * SIDE)}px` : '';
    let most = 0;
    this.pageEls.forEach((el, i) => {
      const { width, height } = this.adapter.pageSize(i); most = Math.max(most, onScreen(width * s));
      el.style.width = `${onScreen(width * s)}px`;
      el.style.height = `${onScreen(height * s)}px`;
      const b = this.trim && this.adapter.layout?.(i), up = b ? Math.round(Math.max(0, b.top - 6) * s) : 0, down = b ? Math.round(Math.max(0, height - b.bottom - 6) * s) : 0;
      el.classList.toggle('trim', !!b);
      el.style.clipPath = b ? `inset(${up}px 0 ${down}px)` : '';
      el.style.margin = b ? `${-up}px 0 ${-down}px` : '';
    });
    const snug = this.cols === 1 && most <= this.scrollEl.clientWidth; // 쪽이 화면보다 좁다: 휴대폰과 태블릿은 옆으로 움직이지 않는다(zoom.css)
    this.scrollEl.classList.toggle('snug', snug); if (snug) this.scrollEl.scrollLeft = 0;
    // 벡터(SVG) 쪽은 크기만 바꾸면 끝. 그림(canvas) 쪽은 보이는 것만 다시 그린다.
    if (!this.adapter.vector || this.adapter.rerenderOnZoom) for (const i of this.visible) if (!first || first.includes(i)) this.#render(i);
  }

  #onIntersect(entries) {
    for (const e of entries) {
      const i = Number(e.target.dataset.index);
      if (e.isIntersecting) { this.visible.add(i); if (this.skim) continue; if (this.cols < 3) this.#render(i); else this.#later(i); }
      else this.visible.delete(i);
    }
  }

  /** 여러 쪽이 한꺼번에 들어오면 화면에 보이는 쪽부터, 화면이 멈추지 않게 나누어 그린다 */
  #later(i) {
    this.queue.push(i);
    if (this.queueFrame) return;
    const step = () => {
      this.queueFrame = 0;
      if (!this.adapter) { this.queue = []; return; }
      const mid = this.scrollEl.scrollTop + this.scrollEl.clientHeight / 2, far = (k) => Math.abs((this.pageEls[k]?.offsetTop ?? 1e9) - mid);
      this.queue = [...new Set(this.queue)].filter((k) => this.visible.has(k)).sort((a, b) => far(b) - far(a));
      const until = performance.now() + 24;
      while (this.queue.length && performance.now() < until) this.#render(this.queue.pop());
      if (this.queue.length) this.queueFrame = requestAnimationFrame(step);
    };
    this.queueFrame = requestAnimationFrame(step);
  }

  async #render(i) {
    if (!this.pageEls[i]) return;
    const s = this.adapter.vector && !this.adapter.rerenderOnZoom ? 1 : this.shown;
    if (this.rendered.get(i) === s) return;
    this.rendered.set(i, s);
    const token = this.renderToken;
    try {
      await this.adapter.renderPage(i, this.pageEls[i], s * (window.devicePixelRatio || 1), () => token !== this.renderToken);
      this.#sharpSoon(); this.#saySoon();
    } catch (err) {
      console.error('render page', i, err);
      if (token === this.renderToken && this.pageEls[i]) this.pageEls[i].innerHTML = `<div class="ph">${i + 1}쪽을 그리지 못했습니다</div>`;
    }
  }

  /** 넘기다 멈춘 곳의 쪽을 그린다 */
  settle() { if (this.adapter) for (const i of this.visible) if (!this.rendered.has(i)) this.#render(i); }

  /** 화면 읽기 프로그램이 읽을 글은 넘기다 멈춘 뒤에 보이는 쪽에만 넣는다 */
  #saySoon() { clearTimeout(this.sayTimer); this.sayTimer = setTimeout(() => { for (const i of this.visible) if (this.pageEls[i]) sayPage(this.pageEls[i], i); }, 500); }

  #sharpSoon() { if (!this.adapter?.drawArea) return; clearTimeout(this.sharpTimer); this.sharpTimer = setTimeout(() => this.#sharpen(), 140); }
  /** 한 캔버스에 담기에 너무 큰 쪽은 줄여 그려져 있다. 화면에 보이는 곳만 제 배율로 그려 위에 얹는다 */
  async #sharpen() {
    const a = this.adapter, s = this.scale, px = s * (window.devicePixelRatio || 1), view = this.scrollEl.getBoundingClientRect(); if (!a?.drawArea || this.skim || this.pagesEl.style.transform) return;
    for (const i of [...this.visible]) {
      const el = this.pageEls[i], base = el?.querySelector('canvas'); if (!base || base.classList.contains('sharp')) continue;
      const old = el.querySelector('canvas.sharp'), { width, height } = a.pageSize(i), r = el.getBoundingClientRect(), drop = () => { if (old) { old.remove(); release([old]); } };
      const x0 = Math.max(0, view.left - r.left) / s, y0 = Math.max(0, view.top - r.top) / s, x1 = Math.min(width, (view.right - r.left) / s), y1 = Math.min(height, (view.bottom - r.top) / s);
      if (a.baseScale(i, px) >= px * 0.99 || x1 <= x0 || y1 <= y0) { drop(); continue; }
      const was = old?.at; if (was && was.px === px && was.x <= x0 && was.y <= y0 && was.x + was.w >= x1 && was.y + was.h >= y1) continue;
      const pad = CANVAS.pixels > (x1 - x0) * (y1 - y0) * px * px * 2.6 ? 0.3 : 0, mx = (x1 - x0) * pad, my = (y1 - y0) * pad; // 조금 넘겨도 다시 그리지 않게 둘레까지
      const at = { px, x: Math.max(0, x0 - mx), y: Math.max(0, y0 - my) }; at.w = Math.min(width, x1 + mx) - at.x; at.h = Math.min(height, y1 + my) - at.y;
      const k = capped(at.w, at.h, px), X = Math.floor(at.x * k), Y = Math.floor(at.y * k), c = document.createElement('canvas'), turn = el.sharpTurn = (el.sharpTurn || 0) + 1;
      c.className = 'sharp'; c.at = at; c.width = Math.ceil((at.x + at.w) * k) - X; c.height = Math.ceil((at.y + at.h) * k) - Y;
      const bw = dots(width * k), bh = dots(height * k); c.style.cssText = `left:${(X / bw) * 100}%;top:${(Y / bh) * 100}%;width:${(c.width / bw) * 100}%;height:${(c.height / bh) * 100}%`;
      try { await a.drawArea(i, c, k, X, Y); } catch (e) { console.warn('쪽을 또렷하게', i, e); release([c]); continue; }
      if (a !== this.adapter || el.sharpTurn !== turn || this.scale !== s || base.parentNode !== el) { release([c]); continue; }
      drop(); base.after(c);
    }
  }

  /** 인쇄 전에 모든 쪽을 그린다. */
  async renderAll() {
    for (let i = 0; i < this.pageEls.length; i++) await this.#render(i);
  }

  /** 내용이 바뀐 뒤 다시 그린다. 화면에 보이는 쪽을 바로 그리고, 미리 그려 두는 바깥 쪽은 손을 멈춘 뒤에 그린다. only: 바뀐 쪽만. first: 보이는 쪽 가운데서도 바로 그릴 쪽 */
  invalidate(only = null, first = null) {
    if (only) for (const i of only) this.rendered.delete(i); else this.rendered.clear();
    const shown = (i) => { if (!this.pageEls[i]) return false; const view = this.scrollEl.getBoundingClientRect(), r = this.pageEls[i].getBoundingClientRect(); return r.bottom > view.top && r.top < view.bottom; };
    for (const i of this.visible) if (first ? first.includes(i) : shown(i)) this.#render(i);
    clearTimeout(this.lateTimer);
    this.lateTimer = setTimeout(() => { clearTimeout(this.nearTimer); this.nearTimer = 0; if (this.adapter) for (const i of this.visible) this.#later(i); }, 200); // 이미 그린 쪽은 건너뛴다
    // 쉬지 않고 치면 위의 일이 자꾸 밀린다. 나란히 보이는 쪽이 옛 내용으로 남지 않게 0.4초에 한 번은 그린다
    if (first) this.nearTimer ||= setTimeout(() => { this.nearTimer = 0; if (this.adapter) for (const i of this.visible) if (shown(i)) this.#later(i); }, 400);
  }

  #trackCurrent() {
    this.#sharpSoon();
    if (this.adapter && !this.skim) for (const i of this.visible) if (!this.rendered.has(i)) { if (this.cols < 3) this.#render(i); else this.#later(i); } // 뒤로 미룬 쪽이 화면에 들어오기 전에
    const top = this.scrollEl.scrollTop + this.scrollEl.clientHeight * 0.35;
    let cur = 0;
    for (let i = 0; i < this.pageEls.length; i++) {
      if (this.pageEls[i].offsetTop <= top) cur = i; else break;
    }
    if (this.cols > 1 && this.pageEls.length) { // 나란히 놓인 쪽은 줄의 첫 쪽. 그 줄의 다른 쪽으로 간 것이면 그 쪽
      const y = this.pageEls[cur].offsetTop;
      if (this.pageEls[this.target]?.offsetTop === y) cur = this.target;
      else while (cur > 0 && this.pageEls[cur - 1].offsetTop === y) cur--;
    }
    if (cur !== this.current) { this.current = cur; this.onPageChange(cur); }
  }

  goTo(i, smooth = true) {
    if (!this.pageEls.length) return;
    i = Math.max(0, Math.min(this.pageEls.length - 1, i));
    const el = this.pageEls[i], v = this.scrollEl, to = { top: el.offsetTop - 12 - (parseInt(el.style.marginTop, 10) || 0), behavior: smooth && this.animate ? 'smooth' : 'auto' };
    // 나란히 놓은 쪽이 옆으로 화면을 벗어나 있으면 그 쪽이 보이게
    if (this.cols > 1 && (el.offsetLeft < v.scrollLeft || el.offsetLeft + el.offsetWidth > v.scrollLeft + v.clientWidth)) to.left = Math.max(0, el.offsetLeft - SIDE);
    v.scrollTo(to);
    this.current = this.target = i;
    this.onPageChange(i);
  }

  /** 쪽 안의 한 곳(문서 px 사각형)이 화면 위쪽 1/3쯤 오도록 옮긴다. 찾기 결과로 갈 때 쓴다. */
  goToRect(i, rect, smooth = true) {
    if (!rect || !this.pageEls[i]) { this.goTo(i, smooth); return; }
    const s = this.scale;
    const el = this.pageEls[i];
    const top = el.offsetTop + rect.y * s - this.scrollEl.clientHeight * 0.33;
    const left = el.offsetLeft + (rect.x + rect.width / 2) * s - this.scrollEl.clientWidth / 2;
    const behavior = smooth && this.animate ? 'smooth' : 'auto';
    this.scrollEl.scrollTo({ top: Math.max(0, top), left: Math.max(0, left), behavior });
    this.current = this.target = i;
    this.onPageChange(i);
  }
}
