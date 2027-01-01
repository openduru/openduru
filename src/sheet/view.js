// 엑셀 탭: 값과 모양을 보고, 고르고, 찾고, 복사한다. 고치는 화면은 edit-ui.js, 파일을 바꾸는 일은 editor.js가 한다.
import './view.css';
import { askPassword, esc } from '../tools/tools-panel.js';
import { cellName, Sheet } from './model.js';
import { isHtmlTable, readHtmlTable } from './html-table.js';
import { Painter } from './paint.js';
import { sheetPages } from './print.js';
import { PART, SheetEditor } from './editor.js';
import { icon } from '../ui/icons.js';
import { listZip } from '../tools/zip.js';
import { setupEdit, toolsHtml } from './edit-ui.js';

const WHY = {
  'old-password': '암호가 걸린 XLS 파일은 열 수 없습니다. 엑셀에서 암호를 풀거나 XLSX로 저장하십시오.', old: '엑셀 4.0 이전 파일은 열 수 없습니다.',
  unknown: '엑셀 파일이 아닙니다.', damaged: '깨진 파일입니다.', crash: '파일이 너무 크거나 깨져서 열지 못했습니다.',
};

/** 일꾼 하나가 파일 하나를 맡는다 */
class Reader {
  #w; #id = 0; #wait = new Map();
  ask(op, data = {}, move = []) {
    if (!this.#w) { this.#w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }); this.#w.onmessage = ({ data: d }) => { const p = this.#wait.get(d.id); this.#wait.delete(d.id); if (d.error) p[1](Object.assign(new Error(d.error.message), { code: d.error.code })); else p[0](d.ok); if (d.dead) this.close(); }; this.#w.onerror = (e) => { e.preventDefault?.(); this.close(); }; }
    return new Promise((ok, no) => { const id = ++this.#id; this.#wait.set(id, [ok, no]); this.#w.postMessage({ id, op, ...data }, move); });
  }
  close() { this.#w?.terminate(); this.#w = null; for (const p of this.#wait.values()) p[1](Object.assign(new Error('멈춤'), { code: 'crash' })); this.#wait.clear(); }
}

/** 엑셀 파일을 연다. 암호가 있으면 묻고, 그만두면 null */
/** signal: 끊으면 일꾼을 끝낸다 */
export async function openSheet({ bytes, name, path, busy, signal }) {
  const me = { name, path, list: [], sheets: new Map(), at: 0, zoom: 1, whyNot: '보기만 할 수 있는 형식입니다. XLSX로 저장한 뒤 고치십시오.', close() { this.editor?.dispose(); this.reader?.close(); for (const s of this.sheets.values()) for (const b of s.painter?.pics?.values() || []) b?.close?.(); } };
  if (isHtmlTable(bytes)) {
    const raw = readHtmlTable(bytes); if (!raw) throw new Error(WHY.unknown);
    me.list = [{ at: 0, name: raw.name, hidden: false, grid: true, tab: null }]; me.sheets.set(0, new Sheet(raw)); me.web = true; return me;
  }
  if (bytes[0] === 0x50) me.file = bytes; me.reader = new Reader(); signal?.addEventListener('abort', () => me.close());
  for (let pw = null, wrong = false; ;) {
    try {
      const r = await me.reader.ask('open', { bytes, password: pw }); listSheets(me, r);
      if (!me.list.length) throw Object.assign(new Error(), { code: 'damaged' }); me.at = me.list.some((s) => s.at === r.active) ? r.active : me.list[0].at; await loadSheet(me, me.at); if (pw != null) me.whyNot = '암호가 걸린 파일은 보기만 할 수 있습니다.'; else await edits(me, bytes, name); return me;
    } catch (e) {
      if (e.code !== 'password' && e.code !== 'wrong-password') { me.close(); throw new Error(WHY[e.code] || e.message); }
      wrong = e.code === 'wrong-password'; busy(false); pw = await askPassword(name, wrong); if (pw == null) { me.close(); return null; } busy(true, `${name} 여는 중`);
    }
  }
}
function listSheets(me, r) { const all = r.sheets.filter((s) => s.grid); me.names = r.sheets.map((s) => s.name); me.list = all.filter((s) => !s.hidden); if (!me.list.length) me.list = all; me.hidden = all.length - me.list.length; }
/** XLSX·XLSM은 고칠 수 있게 한다. 엔진은 처음 고칠 때 뜬다 */
async function edits(me, bytes, name) {
  const ext = /\.(xlsx|xlsm)$/i.exec(name)?.[1].toLowerCase(); if (!ext || bytes[0] !== 0x50 || bytes[1] !== 0x4b) return;
  const part = await partly(me, bytes); if (part) { me.whyNot = part; return; }
  me.editor = new SheetEditor({
    file: bytes, ext, names: me.names, sheetOf: (at) => me.sheets.get(at) || null, onChange: () => me.onChange?.(), onBad: (m) => me.onBad?.(m),
    fit: (cells, typed) => {
      const out = [], by = new Map(); for (const [s, r, c] of cells) { if (!by.has(s)) by.set(s, []); by.get(s).push([r, c]); }
      for (const [s, list] of by) { const m = me.sheets.get(s); if (!m?.painter) continue; const { rows, cols } = m.painter.touch(list, typed); for (const r of rows) out.push({ type: 'setRowHeight', sheet: s, row: r, height: null }); for (const [c, w] of cols) out.push({ type: 'setColWidth', sheet: s, col: c, width: w }); }
      for (const s of me.sheets.values()) for (const d of s.raw.draws) d.data = null; me.onTouch?.(); return out;
    },
    async reload(b) {
      const old = me.list.find((s) => s.at === me.at)?.name, kept = new Map([...me.sheets].map(([at, s]) => [me.names[at], { pick: s.pick, scroll: s.scroll }]));
      const r = await me.reader.ask('open', { bytes: b }); for (const s of me.sheets.values()) for (const x of s.painter?.pics?.values() || []) x?.close?.();
      listSheets(me, r); me.editor.names = me.names; me.sheets = new Map(); me.kept = kept; const now = me.list.find((s) => s.name === old) || me.list.find((s) => s.at === me.at) || me.list.at(-1); me.at = now.at; await loadSheet(me, me.at); me.editor.part = await partly(me, b); await me.onReload?.();
    },
  });
}
/**
 * 다 읽지 못했으면 고칠 수 없는 까닭, 다 읽었으면 null. 엔진은 읽은 칸이 한도(시트마다 200만)를 넘으면 more로 알리지만, 풀어서 256MB를 넘는 부품은 알리지 않고 비워 둔다.
 * 안 보고 있는 시트와 숨긴 시트도 본다. 한도를 넘는 시트는 칸마다 <c><v>1</v></c>만 적어도 30MB라, 그보다 작은 파일은 묻지 않는다. 확인하지 못하면 고치지 않는다
 */
async function partly(me, bytes) {
  let part = !!me.sheets.get(me.at).raw.more;
  try {
    const parts = listZip(bytes).filter((f) => /\.xml$/i.test(f.name)); part ||= parts.reduce((n, f) => n + f.size, 0) > 256 * 1048576;
    if (!part && parts.some((f) => f.size > 30e6)) part = await me.reader.ask('partial');
  } catch (e) { console.warn('엑셀 확인', e); if (e.code === 'crash') await me.reader.ask('open', { bytes }).catch(() => {}); me.part = false; return '파일을 끝까지 읽었는지 확인하지 못해 고칠 수 없습니다.'; }
  me.part = part; return part ? PART : null;
}
async function loadSheet(book, at) { let s = book.sheets.get(at); if (!s) { const raw = await book.reader.ask('sheet', { at }); if (!raw) throw new Error(WHY.damaged); s = new Sheet(raw); Object.assign(s, book.kept?.get(book.names?.[at])); book.sheets.set(at, s); } return s; }

export function setupSheetPage({ box, status, notify, openUrl, busy, onEdit = () => {}, onZoom = () => {}, findButton = false }) {
  box.innerHTML = `<div class="osh">${toolsHtml()}<div class="osh-top"><span class="osh-at" aria-label="고른 칸"></span><textarea class="osh-val" rows="1" spellcheck="false" aria-label="칸의 내용"></textarea><span class="osh-more"></span>${findButton ? `<button class="osh-look" title="찾기" aria-label="찾기">${icon('find', 20)}</button>` : ''}<span class="osh-find" hidden><input type="search" placeholder="이 시트에서 찾기" aria-label="이 시트에서 찾기"><button data-f="-1" title="이전 (Shift+Enter)" aria-label="이전">↑</button><button data-f="1" title="다음 (Enter)" aria-label="다음">↓</button><span aria-live="polite"></span><button class="osh-unfind" title="닫기 (Esc)" aria-label="찾기 닫기">✕</button></span></div>
    <div class="osh-main"><div class="osh-scroll" tabindex="0" role="grid" aria-label="시트"><canvas></canvas><i></i></div><div class="osh-note" hidden></div><div class="osh-part" role="status" hidden></div></div>
    <div class="osh-bottom"><div class="osh-tabs" role="tablist" aria-label="시트"></div><button class="osh-add" title="시트 넣기" aria-label="시트 넣기" hidden>+</button><span class="osh-sum"></span><span class="osh-zoom"><button data-z="-1" aria-label="작게">−</button><output></output><button data-z="1" aria-label="크게">+</button></span></div></div>`;
  const $ = (s) => box.querySelector(s), roll = $('.osh-scroll'), canvas = $('canvas'), g = canvas.getContext('2d'), room = $('.osh-scroll > i'), tip = $('.osh-note');
  let book = null, sheet = null, p = null, anchor = [0, 0], tip0 = null, drawing = 0, pull = null, turn = 0;
  const k = () => book.zoom, pick = () => sheet.pick;

  function paint() {
    drawing = 0; if (!p || box.hidden) return;
    const w = roll.clientWidth, h = roll.clientHeight, dpr = window.devicePixelRatio || 1; if (!w || !h) return;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); canvas.style.width = `${w}px`; canvas.style.height = `${h}px`; }
    p.paint(g, { w, h, k: k(), dpr, x: roll.scrollLeft / k(), y: roll.scrollTop / scale() / k(), pick: pick(), heads: sheet.raw.heads, ...edit.overlay() }); edit.place();
  }
  const soon = () => { drawing ||= requestAnimationFrame(paint); };
  /** 아주 긴 시트는 브라우저가 굴릴 수 있는 높이를 넘어, 굴림막대를 줄여 쓴다 */
  const LONG = 15e6, tall = () => p.rows.total * k() + 40, scale = () => Math.min(1, LONG / tall());
  function size() { room.style.transform = `translate(${p.cols.total * k() + 40}px, ${Math.min(LONG, tall())}px)`; }
  function info() {
    const { r1, c1, r2, c2 } = pick(), c = sheet.cell(anchor[0], anchor[1]), m = sheet.merge(anchor[0], anchor[1]), one = (r1 === r2 && c1 === c2) || (m && m[0] === r1 && m[1] === c1 && m[2] === r2 && m[3] === c2);
    $('.osh-at').textContent = one ? cellName(r1, c1) : `${r2 - r1 + 1}줄 × ${c2 - c1 + 1}열`;
    if (!edit.busyTyping()) $('.osh-val').value = c?.f ? `=${c.f.replace(/^=/, '')}` : c?.kind === 'n' && c.g ? String(c.v) : c?.t || '';
    $('.osh-more').innerHTML = `${c?.f ? `<small>→ ${esc(c.t)}</small>` : ''}${c?.l ? `<a href="#" data-link title="${esc(c.l)}">${esc(c.l)}</a>` : ''}`; edit.sync();
    const s = one ? null : sheet.sum(pick()), n = (v) => Number(v.toPrecision(12)).toLocaleString('ko-KR', { maximumFractionDigits: 10 }); $('.osh-sum').textContent = s?.count ? `개수 ${s.count.toLocaleString('ko-KR')}${s.nums ? ` · 합계 ${n(s.sum)} · 평균 ${n(s.sum / s.nums)}` : ''}` : '';
  }
  function choose(r, c, far = null) { // far: 끌어 고르는 다른 쪽 끝
    const [r0, c0] = far || [r, c]; let a = { r1: Math.min(r, r0), c1: Math.min(c, c0), r2: Math.max(r, r0), c2: Math.max(c, c0) };
    for (let again = true, n = 0; again && n < 50; n++) { again = false; for (const [x1, y1, x2, y2] of sheet.merges) if (x1 <= a.r2 && x2 >= a.r1 && y1 <= a.c2 && y2 >= a.c1 && (x1 < a.r1 || y1 < a.c1 || x2 > a.r2 || y2 > a.c2)) { a = { r1: Math.min(a.r1, x1), c1: Math.min(a.c1, y1), r2: Math.max(a.r2, x2), c2: Math.max(a.c2, y2) }; again = true; } }
    if (!far) { const m = sheet.merge(r, c); anchor = m ? [m[0], m[1]] : [r, c]; } sheet.pick = a; sheet.far = far ? [r, c] : anchor; info(); soon();
  }
  function reveal(r, c) {
    const [fr, fc] = p.freeze, [W, H] = p.head || [40, 22], z = k(), w = roll.clientWidth / z - W / z, h = roll.clientHeight / z - H / z, fx = p.cols.at[fc], fy = p.rows.at[fr]; let x = roll.scrollLeft / z, y = roll.scrollTop / scale() / z;
    if (c >= fc) { if (p.cols.at[c] - x < fx) x = p.cols.at[c] - fx; else if (p.cols.at[c + 1] - x > w - 4) x = Math.min(p.cols.at[c] - fx, p.cols.at[c + 1] - w + 4); }
    if (r >= fr) { if (p.rows.at[r] - y < fy) y = p.rows.at[r] - fy; else if (p.rows.at[r + 1] - y > h - 4) y = Math.min(p.rows.at[r] - fy, p.rows.at[r + 1] - h + 4); }
    roll.scrollLeft = x * z; roll.scrollTop = y * z * scale();
  }
  function zoom(z, at = null) {
    const old = k(), next = Math.min(4, Math.max(0.25, Math.round(z * 100) / 100)); if (next === old) return; const x = roll.scrollLeft / old, y = roll.scrollTop / scale() / old, [ax, ay] = at || [0, 0];
    book.zoom = next; size(); roll.scrollLeft = (x + ax / old - ax / next) * next; roll.scrollTop = (y + ay / old - ay / next) * next * scale(); $('output').textContent = `${Math.round(next * 100)}%`; soon(); onZoom(next);
  }
  function tabs() { $('.osh-tabs').innerHTML = book.list.map((s) => `<button role="tab" data-at="${s.at}" aria-selected="${s.at === book.at}"${s.tab ? ` style="border-top-color:${s.tab}"` : ''}>${esc(s.name)}</button>`).join(''); $('.osh-tabs [aria-selected=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
  const keep = () => { if (sheet) sheet.scroll = [roll.scrollLeft, roll.scrollTop]; };
  function painterOf(mine, at, s, print = false) {
    if (print) { const p = painterOf(mine, at, s), q = new Painter(s, p.sheetOf, g, true); q.pics = p.pics; q.loading = p.loading; q.needPicture = p.needPicture; return q; }
    if (s.painter) return s.painter; const p = s.painter = new Painter(s, (n) => { const f = mine.list.find((x) => x.name === n); if (!f) return null; const got = mine.sheets.get(f.at); if (!got) loadSheet(mine, f.at).then(() => { for (const d of s.raw.draws) d.data = null; soon(); }, () => {}); return got; }, g); p.loading = new Map();
    p.needPicture = (i) => { p.loading.set(i, (async () => { try { const b = await mine.reader.ask('image', { sheet: at, at: i }); if (b) { p.pics.set(i, await createImageBitmap(new Blob([b.bytes], { type: b.mime }))); s.painter === p && soon(); } } catch (e) { console.warn('시트 그림', e); } })()); };
    return p;
  }
  async function go(at) {
    const mine = book, my = ++turn; if (sheet && mine.at !== at) keep();
    let s = mine.sheets.get(at); if (!s) { busy(true, '시트 여는 중'); try { if (mine.editor?.edits) { const n = mine.names[at]; mine.quiet = true; try { await mine.editor.sync(); } finally { mine.quiet = false; } at = Math.max(0, mine.names.indexOf(n)); } s = await loadSheet(mine, at); } catch (e) { notify(`시트를 열지 못했습니다.\n${WHY[e.code] || e.message}`); return; } finally { busy(false); } } if (my !== turn || mine !== book) return;
    mine.at = at; sheet = s; const first = !s.painter;
    p = painterOf(mine, at, s);
    if (first && s.raw.zoom && !mine.zoomed) { mine.zoom = Math.min(2, Math.max(0.5, s.raw.zoom / 100)); } mine.zoomed = true;
    const part = $('.osh-part'), none = !s.raw.cells.length; part.hidden = !(mine.part || s.raw.more); part.classList.toggle('all', none); part.textContent = none ? '칸이 너무 많은 파일이라 이 시트는 표시할 수 없습니다.' : mine.whyNot === PART || mine.editor ? PART : '칸이 너무 많아 일부만 표시합니다.';
    size(); tabs(); $('output').textContent = `${Math.round(k() * 100)}%`; onZoom(k()); $('.osh-find span').textContent = ''; tip.hidden = true;
    s.pick ||= { r1: 0, c1: 0, r2: 0, c2: 0 }; anchor = [s.pick.r1, s.pick.c1]; if (first && !mine.kept) choose(0, 0); else info();
    paint(); const [sx, sy] = s.scroll || [0, 0]; roll.scrollLeft = sx; roll.scrollTop = sy; paint(); edit.focus();
    judge(mine, at, first && !mine.kept);
  }
  /** 식으로 된 조건부 서식은 고치기 엔진이 뒤에서 셈하고, 끝나면 덧그린다 */
  async function judge(mine, at, tell = false) {
    const s = mine.sheets.get(at); if (!s) return; if (s.asks && mine.editor) { await mine.editor.conds(at); if (mine === book && s === sheet) soon(); }
    if (tell && s.skipped && mine === book && s === sheet) notify(`식으로 된 조건부 서식 ${s.skipped}개는 표시하지 못했습니다.`);
  }
  let judging = 0; const judgeSoon = (b) => { clearTimeout(judging); judging = setTimeout(() => { if (b === book && sheet?.asks) judge(b, b.at); }, 120); };
  function openFind(on = $('.osh-find').hidden) { const f = $('.osh-find'); f.hidden = !on; if (on) $('.osh-find input').select(); else edit.focus(); }
  function find(way) {
    const w = $('.osh-find input').value, say = $('.osh-find span'), hit = sheet.find(w, anchor, way < 0); say.textContent = hit ? `${hit.at}/${hit.of}` : w.trim() ? '없음' : ''; if (!hit) return; choose(hit[0], hit[1]); reveal(hit[0], hit[1]);
  }
  async function copy(cut = false) {
    const { r1, c1, r2, c2 } = pick(); if ((Math.min(r2, sheet.lastRow) - r1 + 1) * (Math.min(c2, sheet.lastCol) - c1 + 1) > 500000) { notify('한 번에 50만 칸까지 복사할 수 있습니다.'); return; }
    try { const text = sheet.text(pick(), p.hidden); await navigator.clipboard.writeText(text); edit.took(text, cut); status(cut ? '붙일 칸을 고르고 붙이면 옮겨집니다' : '고른 칸을 복사했습니다'); } catch { notify('복사하지 못했습니다.'); }
  }

  roll.addEventListener('scroll', () => { tip.hidden = true; soon(); }, { passive: true });
  new ResizeObserver(() => { if (!box.hidden) soon(); }).observe(roll);
  roll.addEventListener('wheel', (e) => { if (!e.ctrlKey) return; e.preventDefault(); const r = roll.getBoundingClientRect(); zoom(k() * (e.deltaY < 0 ? 1.1 : 1 / 1.1), [e.clientX - r.left - (p.head?.[0] || 0), e.clientY - r.top - (p.head?.[1] || 0)]); }, { passive: false });
  const spot = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button || !p) return; const [x, y] = spot(e), [r, c] = p.cellAt(x, y), [W, H] = p.head; if (edit.down(e, x, y)) { canvas.setPointerCapture(e.pointerId); e.preventDefault(); return; } e.preventDefault(); edit.focus();
    if (x < W && y < H) { anchor = [0, 0]; choose(Math.max(0, sheet.lastRow), Math.max(0, sheet.lastCol), [0, 0]); return; }
    if (e.pointerType === 'touch') { choose(r, c); const n = sheet.notes.get(anchor.join()); tip.hidden = !n; if (n) hint(n, ...anchor); return; } // 손가락은 끌어서 굴린다
    canvas.setPointerCapture(e.pointerId); pull = x < W ? 'row' : y < H ? 'col' : 'cell'; if (!e.shiftKey) anchor = pull === 'row' ? [r, 0] : pull === 'col' ? [0, c] : [r, c]; drag(x, y, !e.shiftKey && pull === 'cell');
  });
  const drag = (x, y, one = false) => { const [r, c] = p.cellAt(x, y); if (one) choose(r, c); else if (pull === 'row') choose(r, p.cols.n - 1, [anchor[0], 0]); else if (pull === 'col') choose(p.rows.n - 1, c, [0, anchor[1]]); else choose(r, c, anchor); };
  canvas.addEventListener('pointermove', (e) => {
    if (!p) return; const [x, y] = spot(e); if (!pull && edit.move(e, x, y)) return; if (pull) { drag(x, y); const w = roll.clientWidth, h = roll.clientHeight; if (x > w - 12) roll.scrollLeft += 24; if (x < p.head[0]) roll.scrollLeft -= 24; if (y > h - 12) roll.scrollTop += 24 * scale(); if (y < p.head[1]) roll.scrollTop -= 24 * scale(); return; }
    const [r, c] = p.cellAt(x, y), n = x > p.head[0] && y > p.head[1] ? sheet.notes.get(`${r},${c}`) : null, key = n ? `${r},${c}` : null; canvas.style.cursor = n || !(sheet.cell(r, c)?.l) ? 'cell' : 'pointer'; if (key === tip0) return; tip0 = key; tip.hidden = !n; if (!n) return;
    hint(n, r, c);
  });
  const hint = (n, r, c) => {
    tip.innerHTML = `${n.who ? `<b>${esc(n.who)}</b>` : ''}${esc(n.text)}`; const [X, Y] = p.toScreen(c, r); tip.style.left = `${Math.min(X + p.cols.size(c) * k() + 6, roll.clientWidth - 290)}px`; tip.style.top = `${Math.max(4, Y)}px`;
  };
  const up = () => { edit.up(); pull = null; }; canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up); canvas.addEventListener('pointerleave', () => { tip.hidden = true; tip0 = null; });
  /** 고른 칸을 한 칸 옮긴다(치고 Enter·Tab·화살표) */
  function move(dr, dc) { const m = sheet.merge(...anchor), go1 = (ax, i, d) => { let n = i + d; while (n > 0 && n < ax.n - 1 && ax.size(n) === 0) n += d; return Math.min(ax.n - 1, Math.max(0, n)); }; let [r, c] = anchor; if (m) { if (dr > 0) r = m[2]; if (dc > 0) c = m[3]; } if (dr) r = go1(p.rows, r, dr); if (dc) c = go1(p.cols, c, dc); choose(r, c); reveal(r, c); }
  roll.addEventListener('keydown', (e) => { if (e.target === roll && !edit.onKey(e)) keys(e); });
  function keys(e) {
    if (!sheet || e.altKey) return; const ctrl = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
    if (ctrl && key === 'c') { copy(); e.preventDefault(); return; }
    if (ctrl && key === 'a') { anchor = [0, 0]; choose(Math.max(0, sheet.lastRow), Math.max(0, sheet.lastCol), [0, 0]); e.preventDefault(); return; }
    if (ctrl && (e.key === 'PageDown' || e.key === 'PageUp')) { const i = book.list.findIndex((s) => s.at === book.at) + (e.key === 'PageDown' ? 1 : -1); if (book.list[i]) go(book.list[i].at); e.preventDefault(); e.stopPropagation(); return; }
    let [r, c] = e.shiftKey && sheet.far ? sheet.far : anchor; const m = !e.shiftKey && sheet.merge(r, c), step = (ax, i, d, edge) => { let n = i; do n += d; while (n > 0 && n < ax.n - 1 && ax.size(n) === 0); return Math.min(edge, Math.max(0, n)); }, page = Math.max(1, Math.floor((roll.clientHeight / k() - 60) / 22));
    const lastR = p.rows.n - 1, lastC = p.cols.n - 1, jump = (dr, dc) => { // Ctrl+화살표: 글이 있는 끝까지
      const on = (y, x) => !!sheet.cell(y, x)?.t, end = (y, x) => y < 0 || x < 0 || y > sheet.lastRow || x > sheet.lastCol; let y = r + dr, x = c + dc; if (end(y, x)) return; const solid = on(r, c) && on(y, x); while (!end(y + dr, x + dc) && (solid ? on(y + dr, x + dc) : !on(y, x))) { y += dr; x += dc; } r = y; c = x; };
    const way = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], Enter: [e.shiftKey ? -1 : 1, 0], Tab: [0, e.shiftKey ? -1 : 1] }[e.key];
    if (way) { if (ctrl) jump(...way); else { if (m) { if (way[0] > 0) r = m[2]; if (way[1] > 0) c = m[3]; } if (way[0]) r = step(p.rows, r, way[0], lastR); if (way[1]) c = step(p.cols, c, way[1], lastC); } } else if (e.key === 'PageDown') r = Math.min(lastR, r + page); else if (e.key === 'PageUp') r = Math.max(0, r - page); else if (e.key === 'Home') { c = 0; if (ctrl) r = 0; } else if (e.key === 'End') { c = Math.max(0, sheet.lastCol); if (ctrl) r = Math.max(0, sheet.lastRow); } else return;
    e.preventDefault(); if (e.key === 'Tab' && !book) return; if (e.shiftKey && !['Enter', 'Tab'].includes(e.key)) choose(r, c, anchor); else choose(r, c); reveal(r, c);
  }
  document.addEventListener('keydown', (e) => { // 이 탭이 보일 때의 찾기와 배율
    if (box.hidden || !(e.ctrlKey || e.metaKey) || e.altKey || document.querySelector('.odc-backdrop')) return; const key = e.key.toLowerCase();
    if (key === 'f') openFind(true); else if (key === '=' || key === '+') zoom(k() + 0.1); else if (key === '-') zoom(k() - 0.1); else if (key === '0') zoom(1); else return; e.preventDefault(); e.stopPropagation();
  }, true);
  $('.osh-find input').addEventListener('keydown', (e) => { if (e.key === 'Enter') { find(e.shiftKey ? -1 : 1); e.preventDefault(); } if (e.key === 'Escape') { openFind(false); e.stopPropagation(); } });
  box.addEventListener('click', (e) => {
    const at = e.target.closest('[data-at]')?.dataset.at, z = e.target.closest('[data-z]')?.dataset.z, f = e.target.closest('[data-f]')?.dataset.f;
    if (at != null && Number(at) !== book.at) go(Number(at)); if (z) zoom(k() + Number(z) * 0.1); if (f) find(Number(f)); if (e.target.closest('.osh-look')) openFind(); if (e.target.closest('.osh-unfind')) openFind(false); if (e.target.closest('[data-link]')) { e.preventDefault(); const l = sheet.cell(...anchor)?.l; if (/^(https?|mailto):/i.test(l || '')) openUrl(l); else notify('웹 주소만 열 수 있습니다.'); }
  });
  const edit = setupEdit({
    box, roll, canvas, notify, status, busy, choose, reveal, soon, info, go, tabs, copy, key: keys, step: move, k, pick, anchor: () => anchor,
    get book() { return book; }, get p() { return p; }, sheet: () => sheet,
  });
  $('.osh-add').onclick = () => edit.addSheet();
  return {
    show(b) { if (book && book !== b) keep(); book = b; b.onChange = () => { onEdit(b); judgeSoon(b); }; b.onBad = notify; b.onTouch = () => { if (book === b) size(); }; b.onReload = async () => { if (book !== b || b.quiet) return; const at = b.sheets.get(b.at); if (at) at.scroll = [roll.scrollLeft, roll.scrollTop]; sheet = null; await go(b.at); }; $('.osh-add').hidden = !b.editor; go(b.at); if (b.hidden) status(`숨긴 시트: ${b.hidden}개`); },
    find: () => openFind(), zoom: (z) => zoom(z), stepZoom: (n) => zoom(k() + n * 0.1),
    leave() { edit.commit(); keep(); tip.hidden = true; },
    /** 저장하기 전에: 치던 칸을 넣는다 */
    async settle() { const ok = await edit.commit(); await book?.editor?.idle(); return ok; },
    typing: () => edit.busyTyping(),
    /** 인쇄와 PDF: 모든 시트를 쪽으로 나눈다. now는 지금 시트의 [첫 쪽, 끝 쪽] */
    async pages(b, tell) {
      if (book === b) { await edit.commit(); await b.editor?.idle(); } const made = b.editor?.edits ? await b.editor.export() : b.file; if (b.editor?.edits) await b.editor.sync(); // 안 본 시트도 고친 뒤의 것으로
      for (const x of b.list) { await loadSheet(b, x.at); await b.editor?.conds(x.at); } // 차트가 다른 시트의 값을 쓴다
      return sheetPages({ list: b.list, now: b.at, name: b.name, bytes: made, painter: async (at) => painterOf(b, at, await loadSheet(b, at), true), tell });
    },
  };
}
