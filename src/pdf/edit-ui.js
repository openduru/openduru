// PDF에 있는 글 고치기 화면: 문단을 누르면 그 자리에서 고치고, 끌면 옮긴다.
const FONT = { serif: '"od-pdf-serif", Batang, serif', sans: '"Pretendard Variable", sans-serif' };

export function setupPdfText({ viewer, current, notify, status, repaint, place }) {
  const load = () => { load.done ??= new FontFace('od-pdf-serif', 'url(fonts/subst/OpenDuruMyeongjo08-Regular.woff2)').load().then((f) => document.fonts.add(f)).catch(() => {}); }; // 고치는 칸의 글자 모양
  let hot = null, live = null, open = null, known = new Map(); // known: 쪽 → 문단들(지금 도구를 켠 동안)
  const apply = (t, x, y) => [t[0] * x + t[2] * y + t[4], t[1] * x + t[3] * y + t[5]];
  const has = (b, x, y) => { const a = x * b.cos + y * b.sin, h = -x * b.sin + y * b.cos, top = b.lines[0].b + b.size, low = b.lines[b.lines.length - 1].b - 0.35 * b.size; return a > b.left - 3 && a < b.right + 3 && h > low && h < top; };
  async function blocks(i, loud = false) {
    const a = current(), e = a.entries[i], got = known.get(i); if (got?.e === e && got.a === a) return got.list;
    let list = []; try { list = await a.blocks(i); } catch (x) { console.warn('글 자리', x); if (loud) notify('고칠 수 없는 쪽입니다.'); return null; }
    known.set(i, { a, e, list }); return list;
  }
  const outline = (el, b, i, cls) => {
    const v = current().view(i, (96 / 72) * (el.clientWidth / current().pageSize(i).width)), q = b.quad, p = [0, 2, 4, 6].map((k) => apply(v.t, q[k], q[k + 1])), d = document.createElement('div'), w = Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1]), h = Math.hypot(p[2][0] - p[0][0], p[2][1] - p[0][1]), turn = Math.atan2(p[1][1] - p[0][1], p[1][0] - p[0][0]);
    d.className = cls; d.style.cssText = `left:${p[0][0]}px;top:${p[0][1]}px;width:${w}px;height:${h}px;transform:rotate(${turn}rad)`; el.append(d); return { d, w, h, x: p[0][0], y: p[0][1], turn, k: v.vp.scale };
  };
  function cool() { hot?.d.remove(); hot = null; }
  async function hover(e) {
    if (live || open) return; const p = place(e); if (!p) { cool(); return; }
    const list = await blocks(p.page); if (!list || live || open) return; const b = list.find((x) => has(x, p.x, p.y)); if (b && hot?.b === b && hot.d.isConnected) return; cool(); if (b) hot = { b, ...outline(p.el, b, p.page, 'pdf-block') };
  }
  /** 누름. 끌면 옮기고, 제자리에서 떼면 고치는 칸을 연다 */
  async function down(e) {
    if (e.target.closest('.pdf-retext')) return; e.preventDefault(); await close(); const p = place(e); if (!p) return; const mine = live = { p, id: e.pointerId, cx: e.clientX, cy: e.clientY };
    const list = await blocks(p.page, true); if (live !== mine) { if (mine.up && list) act(mine, list); return; } if (!list) { live = null; return; }
    mine.at = list.findIndex((x) => has(x, p.x, p.y)); mine.list = list;
    if (mine.at < 0) { live = null; if (!list.length) notify('고칠 수 있는 글이 없는 쪽입니다.'); else status('고칠 글을 누르십시오'); }
  }
  function act(l, list) { const at = list.findIndex((x) => has(x, l.p.x, l.p.y)); if (at >= 0) edit(l.p.page, at, list[at]); else if (!list.length) notify('고칠 수 있는 글이 없는 쪽입니다.'); }
  function move(e) {
    if (!live) { hover(e); return; } if (live.at == null || live.at < 0 || (!live.box && Math.hypot(e.clientX - live.cx, e.clientY - live.cy) < 5)) return;
    if (!live.box) { cool(); live.box = outline(live.p.el, live.list[live.at], live.p.page, 'pdf-block moving'); } const dx = e.clientX - live.cx, dy = e.clientY - live.cy; live.box.d.style.translate = `${dx}px ${dy}px`; live.to = place(e, live.p.page);
  }
  async function up(e) {
    const l = live; if (!l || e.pointerId !== l.id) return; live = null; l.up = true; l.box?.d.remove(); if (e.type === 'pointercancel' || l.at == null || l.at < 0) return;
    if (!l.box) { edit(l.p.page, l.at, l.list[l.at]); return; } if (l.to) await commit(l.p.page, l.at, l.list[l.at].text, [l.to.x - l.p.x, l.to.y - l.p.y]);
  }
  async function commit(i, at, text, shift = null) {
    const a = current(); if (!a) return;
    try {
      const r = await a.retext(i, at, text, shift); if (!r) return; known.delete(i); repaint([i]);
      status(shift ? '글을 옮겼습니다' : text.trim() ? '글을 고쳤습니다' : '글을 지웠습니다');
      const say = []; if (r.other.length) say.push(`이 PDF의 글꼴에 ${r.other.slice(0, 8).map((c) => `‘${c}’`).join(', ')}${r.other.length > 8 ? ' 등' : ''} 글자가 없어 비슷한 글꼴로 적었습니다.`); if (r.over) say.push(r.over === 'page' ? '글이 쪽을 벗어났습니다.' : '글이 다른 글과 겹쳤습니다.'); if (say.length) notify(say.join('\n'));
    } catch (x) { console.warn(x); notify(`글을 고치지 못했습니다.\n${x.message}`); }
  }
  function edit(i, at, b) {
    load(); cool(); const host = viewer.pageEls[i], a = current(); if (!host || !a) return;
    const o = outline(host, b, i, 'pdf-retext'), ta = document.createElement('textarea'), many = b.lines.length > 1, line = b.pitch * o.k; ta.value = b.text; ta.spellcheck = false; ta.setAttribute('aria-label', '글 고치기 (마치기 Enter, 취소 Esc)');
    ta.style.cssText = `font:${/b$/.test(b.kind) ? 700 : 400} ${b.size * o.k}px/${many ? line : b.size * o.k * 1.25}px ${FONT[b.kind.replace(/b$/, '')]};white-space:${many ? 'pre-wrap' : 'pre'}`;
    o.d.style.height = 'auto'; if (many) o.d.style.width = `${o.w + 6}px`; o.d.append(ta); open = { d: o.d, ta, i, at, b, a, e: a.entries[i] };
    const fit = () => { if (!many) { ta.style.width = '10px'; ta.style.width = `${Math.max(o.w, ta.scrollWidth) + 8}px`; } ta.style.height = '0'; ta.style.height = `${ta.scrollHeight}px`; };
    ta.oninput = fit; fit(); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
    ta.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Escape') { e.preventDefault(); close(false); } else if (e.key === 'Enter') { e.preventDefault(); close(); } });
    ta.addEventListener('blur', () => { if (open?.ta === ta) close(); });
  }
  async function close(save = true) { if (!open) return; const o = open; open = null; const text = o.ta.value; o.d.remove(); if (save && current() === o.a && o.a.entries[o.i] === o.e && text.replace(/\s*\n\s*/g, ' ').trimEnd() !== o.b.text) await commit(o.i, o.at, text); }
  return { down, move, up, close, stop() { close(); cool(); live = null; known = new Map(); } };
}
