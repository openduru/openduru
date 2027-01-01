// 맞춤법 검사의 화면: 쓰는 중의 빨간 줄, 오른쪽 단추 메뉴, F8 창, 빠른 교정. 한글과 워드 문서가 함께 쓴다.
import './spell.css';
import { SpellClient } from './client.js';
import { HwpSource, WordSource } from './source.js';
import { official } from './official.js';
import { pairs, typed } from '../type-fix.js';

export const KINDS = { space: '띄어쓰기', spell: '틀린 표기', word: '헷갈리는 말', punct: '문장 부호', loan: '외래어 표기', repeat: '겹친 낱말', refine: '다듬은 말', official: '공문서' };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const PAUSE = 700; // 치기를 멈추고 이만큼 지나면 다시 검사한다
const rest = () => new Promise((r) => setTimeout(r, 0));

/** get(이름)·set(이름, 값): 설정. getModel(): 받아 둔 큰 모드 파일(ArrayBuffer) 또는 null */
export function setupSpell({ editor, word, notify, get, set, getModel, head = null, client = new SpellClient() }) {
  let src = null, marks = new Map(), marksAt = -1, list = [], timer = 0, job = 0, near = null, panel = null, broken = false;
  const once = new Set(); // 이번만 넘기기: 문서마다가 아니라 앱을 켜 둔 동안
  client.user = get('spell.words') || [];

  const opts = (unsure) => ({ kinds: Object.fromEntries(Object.keys(KINDS).map((k) => [k, get(`spell.${k}`)])), unsure });
  const live = () => get('spell.live') !== false;
  const skip = (h) => once.has(h.word) || once.has(`${h.word}→${h.alts[0]}`);

  // ---------------- 모드 ----------------
  let modeJob = null;
  async function useMode() {
    const want = get('spell.mode') === 'big' ? 'big' : 'light';
    if (client.mode === want) return;
    return (modeJob ||= (async () => {
      try {
        if (want === 'light') await client.useLight();
        else { const m = await getModel(); if (m) await client.useModel(m); }
      } catch (e) {
        console.warn('맞춤법 큰 모드', e);
        client.stop();
        if (e.message === 'BAD_MODEL') { set('spell.mode', 'light'); notify('큰 모드 파일이 깨져 가벼운 모드로 검사합니다. 설정에서 다시 받으십시오.'); } else { set('spell.mode', 'light'); notify('큰 모드를 켜지 못해 가벼운 모드로 검사합니다.'); }
      } finally { modeJob = null; }
    })());
  }

  // ---------------- 빨간 줄 ----------------
  function clear() { marks = new Map(); marksAt = -1; list = []; for (const v of [editor.viewer]) v.pagesEl.querySelectorAll('.od-spell').forEach((x) => x.remove()); }
  /** 문서를 열거나 떠날 때 */
  function attach() {
    clearTimeout(timer); timer = 0; job++;
    clear(); closePanel();
    src = word.enabled ? new WordSource(word) : editor.enabled && editor.ops ? new HwpSource(editor) : null;
    if (src) later(300);
  }
  function later(ms = PAUSE) { clearTimeout(timer); timer = 0; if (src && live() && !broken) timer = setTimeout(() => { timer = 0; scan(); }, ms); }
  /** 문서가 바뀌었다 */
  function changed() { if (!src?.alive) { attach(); return; } job++; quick(); later(); if (panel) panel.stale(); }

  async function scan() {
    const s = src, me = ++job, stop = () => me !== job || !s.alive;
    if (!s?.alive || !live()) return;
    if (s.busy) { later(); return; }
    try {
      await useMode();
      const at = s.version, all = await s.list();
      if (stop()) return;
      const o = opts(false), start = s.viewer ? await firstShown(s, all) : 0, order = [...all.slice(start), ...all.slice(0, start)];
      const next = new Map(), found = [];
      let t = performance.now();
      for (let i = 0; i < order.length;) {
        const part = order.slice(i, i += 40), got = await client.check(part.map((x) => x.text), o, stop);
        if (stop() || s.version !== at) { if (s.version !== at) later(); return; }
        for (let k = 0; k < part.length; k++) for (const h of got[k]) {
          if (!h.sure || skip(h)) continue;
          const m = { item: part[k], h };
          found.push(m);
          if (s.rects) { for (const r of s.rects(part[k], h.from, h.to)) { if (!next.has(r.page)) next.set(r.page, []); next.get(r.page).push({ ...m, r }); } if (performance.now() - t > 12) { await rest(); if (stop() || s.version !== at) return; t = performance.now(); } }
        }
        if (i <= 40 || i % 400 === 0) { marks = next; list = found; marksAt = at; repaint(); } // 보이는 쪽부터 먼저
      }
      marks = next; list = found; marksAt = at; repaint();
    } catch (e) {
      if (stop()) return;
      console.warn('맞춤법 검사', e);
      broken = true; // 거듭 실패하면 쓰는 일을 막지 않게 빨간 줄만 그만둔다. F8을 누르면 다시 해 본다
    }
  }
  async function firstShown(s, all) {
    if (!(s instanceof HwpSource)) return 0;
    try { const r = JSON.parse(s.ops.doc.getPositionOfPage(s.viewer.current || 0)), sec = r.sec ?? r.sectionIndex, para = r.para ?? r.paraIndex; return Math.max(0, all.findIndex(({ p }) => p.sec > sec || (p.sec === sec && (p.cell ? p.cell.ppi : p.para) >= para))); } catch { return 0; }
  }
  function on(page) {
    if (!src?.alive || !live()) return [];
    const fresh = marksAt === src.version;
    if (!fresh && !timer) later(); // 알림 없이 배치만 달라졌다(머리말 보이기 등)
    if (src.rects) return (marks.get(page) || []).filter((m) => fresh || src.above(m.r));
    return list.filter((m) => fresh || src.known(m)).flatMap((m) => src.rectsOn(page, m.item, m.h.from, m.h.to).map((r) => ({ ...m, r })));
  }
  /** 쪽 위에 물결 줄을 얹는다. 화면에만 있고 인쇄와 저장에는 나오지 않는다 */
  function paint(page, el, size) {
    el.querySelectorAll('.od-spell').forEach((x) => x.remove());
    for (const m of on(page)) {
      const i = document.createElement('i'), { r } = m;
      i.className = 'od-spell'; i.mark = m;
      Object.assign(i.style, { left: `${(r.x / size.width) * 100}%`, top: `${(r.y / size.height) * 100}%`, width: `${(r.width / size.width) * 100}%`, height: `${(r.height / size.height) * 100}%` });
      el.append(i);
    }
  }
  function repaint() { const v = src?.viewer, a = editor.adapter || word.adapter; if (v && a) for (const i of v.visible) if (v.pageEls[i]) paint(i, v.pageEls[i], a.pageSize(i)); }

  // ---------------- 오른쪽 단추 ----------------
  /** 화면 자리에 있는 빨간 줄의 메뉴 항목들 */
  function menu(x, y) {
    near = null;
    for (const el of editor.viewer.pagesEl.querySelectorAll('.od-spell')) { const b = el.getBoundingClientRect(); if (x >= b.left - 1 && x <= b.right + 1 && y >= b.top - 1 && y <= b.bottom + 3) { near = el.mark; break; } }
    if (!near) return [];
    return [...near.h.alts.slice(0, 4).map((t, i) => [`spell-do:${i}`, `‘${t.trim() ? esc(t).replace(/ /g, ' ') : '빈칸'}’${roJosa(t)} 바꾸기`, '', i ? '' : 'spell']),
      ['spell-skip', '이번만 넘기기'], ['spell-add', '내 낱말에 넣기', '', '', !/^[가-힣]{2,}$/.test(wordOf(near))], ['spell', '맞춤법 검사…', 'F8'], null];
  }
  const roJosa = (t) => { const c = t.trim().charCodeAt(t.trim().length - 1) - 0xac00; return c >= 0 && c < 11172 && c % 28 && c % 28 !== 8 ? '으로' : '로'; };
  /** 고칠 곳이 든 어절 */
  function wordOf({ item, h }) { let a = h.from, b = h.to; const t = item.text; if (/\s/.test(h.word)) return h.word; while (a > 0 && /[가-힣]/.test(t[a - 1])) a--; while (b < t.length && /[가-힣]/.test(t[b])) b++; return h.kind === 'space' ? t.slice(a, b) : h.word.length > 1 ? h.word : t.slice(a, b); }
  async function fix(list0) { const s = src; await s.replace(list0.map(({ item, h, text }) => ({ item, from: h.from, to: h.to, text: text ?? h.alts[0] }))); }
  async function addWord(w) { const words = [...new Set([...(get('spell.words') || []), w])].sort(); set('spell.words', words); await words_(); }
  async function words_() { try { await client.setUser(get('spell.words') || []); } catch (e) { console.warn(e); } scan(); }

  async function command(cmd) {
    if (cmd === 'spell') { openPanel(); return; }
    const m = near; near = null;
    if (!m || !src?.alive) return;
    src.ed.focus();
    if (marksAt !== src.version || !src.same(m.item, m.item.text)) { notify('글이 바뀌었습니다. 다시 하십시오.'); return; }
    if (cmd.startsWith('spell-do:')) await fix([{ ...m, text: m.h.alts[Number(cmd.slice(9))] }]);
    else if (cmd === 'spell-skip') { once.add(m.h.word); scan(); } else if (cmd === 'spell-add') { await addWord(wordOf(m)); notify(`‘${wordOf(m)}’${/[가-힣]$/.test(wordOf(m)) && (wordOf(m).charCodeAt(wordOf(m).length - 1) - 0xac00) % 28 ? '을' : '를'} 내 낱말에 넣었습니다.`); }
  }

  // ---------------- 빠른 교정(처음에는 꺼 둔다) ----------------
  const kept = new Set(); let lastQuick = null;
  async function quick() {
    const mine = pairs(get('spell.pairs')), auto = get('type.auto') === true;
    if ((get('spell.quick') !== true && !mine.length && !auto) || !src?.alive) return;
    const s = src;
    await s.idle();
    const t = src === s && s.alive && s.typing();
    if (!t || s.undone) { if (lastQuick && s.undone) { kept.add(lastQuick); lastQuick = null; } return; } // 되돌린 말은 다시 고치지 않는다
    const d = (mine.length || auto) && typed(t.item.text.slice(0, t.off), { mine, auto }), id = d && (d.head || t.item.text.slice(d.from, d.to));
    if (d && !kept.has(id) && !(d.head && !head) && !s.busy) {
      if (d.head) { if (!(s instanceof HwpSource)) return; lastQuick = id; await s.replace([{ item: t.item, from: 0, to: d.to, text: '' }]); await head(d.head); } else { lastQuick = id; await s.replace([{ item: t.item, from: d.from, to: t.off, text: d.text + t.item.text.slice(d.to, t.off) }]); }
      return;
    }
    if (get('spell.quick') !== true) return;
    // 방금 띄운 자리의 앞 낱말. 빨리 치면 다음 낱말의 몇 글자까지 들어온 뒤일 수 있다
    const { item, off } = t, m = /([^\s]+)[\s.,!?]+[^\s.,!?]{0,6}$/.exec(item.text.slice(0, off));
    if (!m) return;
    const from = m.index, w = m[1].replace(/[.,!?]+$/, '');
    if (!/[가-힣]{2}/.test(w) || kept.has(w)) return;
    try {
      const at = s.version, [got] = await client.check([item.text.slice(0, from + w.length)], opts(false));
      const h = got.find((x) => x.sure && x.from >= from && x.kind === 'spell' && !skip(x));
      if (!h || !s.alive || s.version !== at || s.busy) return;
      lastQuick = w;
      await s.replace([{ item, from: h.from, to: off, text: h.alts[0] + item.text.slice(h.to, off) }]);
    } catch (e) { console.warn('빠른 교정', e); }
  }

  // ---------------- F8 창 ----------------
  function closePanel() { panel?.close(); }
  function openPanel() {
    if (!src?.alive) attach();
    if (!src) { notify('고칠 수 있는 한글·워드 문서에서만 쓸 수 있습니다.'); return; }
    broken = false;
    if (panel) { panel.next(true); return; }
    const s = src, box = document.createElement('form');
    box.className = 'od-spell-panel'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-labelledby', 'osp-t'); box.noValidate = true;
    box.innerHTML = `<header><h2 id="osp-t">맞춤법 검사</h2><button type="button" data-a="close" aria-label="닫기" title="닫기 (Esc)">✕</button></header>
      <div class="sp-main"><p class="sp-state" role="status" aria-live="polite">검사 중</p>
      <div class="sp-hit" hidden><p class="sp-line"></p><label>바꿀 말<input name="to" autocomplete="off" spellcheck="false" /></label><div class="sp-alts" role="listbox" aria-label="바꿀 말 고르기"></div><p class="sp-why"></p></div></div>
      <div class="sp-side"><button type="submit" class="primary" data-a="fix">바꾸기</button><button type="button" data-a="all" >모두 바꾸기</button><button type="button" data-a="skip">지나가기</button><button type="button" data-a="skipall" >모두 지나가기</button><button type="button" data-a="add">내 낱말에 넣기</button></div>
      <label class="sp-official"><input type="checkbox" name="official" />공문서 쓰는 법도 살피기</label>`;
    document.body.append(box);
    const q = (x) => box.querySelector(x), to = q('[name=to]');
    let hits = [], k = -1, at = -1, holds = null, total = 0, done = 0, busy = false, closed = false, resume = null;
    const say = (t) => { q('.sp-state').textContent = t; };
    const enable = (yes) => { for (const b of box.querySelectorAll('.sp-side button, .sp-hit input, .sp-hit button')) b.disabled = !yes; };
    const cur = () => hits[k];
    function draw() {
      const m = cur();
      q('.sp-hit').hidden = !m; enable(!!m);
      if (!m) {
        say(hits.length || done ? `검사를 마쳤습니다. ${done ? `${done}곳을 바꿨습니다.` : ''}` : holds ? '고른 글에 고칠 곳이 없습니다.' : '고칠 곳이 없습니다.');
        q('[data-a=close]').focus(); return;
      }
      const { item: { text }, h } = m, a = Math.max(0, h.from - 18), b = Math.min(text.length, h.to + 18), clean = (x) => esc(x.replace(/[\uFFFC\v\f]/g, ' '));
      say(`${KINDS[h.kind]} · ${h.sure ? '오류' : h.kind === 'official' ? '권장' : '확인 필요'} · ${k + 1}/${hits.length}`);
      q('.sp-line').innerHTML = `${a ? '…' : ''}${clean(text.slice(a, h.from))}<mark>${clean(h.word)}</mark>${clean(text.slice(h.to, b))}${b < text.length ? '…' : ''}`;
      to.value = h.alts[0]; q('.sp-why').textContent = h.why;
      q('.sp-alts').innerHTML = h.alts.length > 1 ? h.alts.map((x, i) => `<button type="button" role="option" data-alt="${i}" aria-selected="${!i}">${esc(x)}</button>`).join('') : '';
      q('[data-a=add]').disabled = !/^[가-힣]{2,}$/.test(wordOf(m));
      s.show(m.item, h.from, h.to);
      box.classList.remove('up'); requestAnimationFrame(dodge);
      to.focus(); to.select();
    }
    /** 고친 곳을 가리지 않게 창을 비킨다 */
    function dodge() { const c = editor.viewer.pagesEl.querySelector('.od-sel, .od-caret'), r = c && (c.querySelector('path') || c).getBoundingClientRect(), p = box.getBoundingClientRect(); if (r && r.bottom > p.top - 8 && r.top < p.bottom && r.right > p.left && r.left < p.right) box.classList.add('up'); }
    async function load(first = false) {
      busy = true; enable(false);
      if (first) say(get('spell.mode') === 'big' && client.mode !== 'big' ? '큰 모드 켜는 중' : '검사 중');
      try {
        await useMode();
        while (s.busy && s.alive) await new Promise((r) => setTimeout(r, 50));
        const all = await s.list(), v = s.version, place = resume || await s.caret(all);
        if (first) holds = place.holds || null;
        const o = opts(true), res = [];
        for (let i = 0; i < all.length && !closed; i += 200) { res.push(...await client.check(all.slice(i, i + 200).map((x) => x.text), o, () => closed)); if (first && all.length > 400) say(`검사 중 ${Math.min(100, Math.round(((i + 200) / all.length) * 100))}%`); }
        if (closed || !s.alive) { close(); return; }
        if (s.version !== v) { busy = false; return load(first); }
        if (get('spell.official') === true) official(all.map((x) => x.text), (i, j) => s.together(all[i], all[j])).forEach((l, n) => { if (l.length) res[n] = [...res[n], ...l.filter((h) => !res[n].some((x) => x.from < h.to && x.to > h.from))].sort((a, b) => a.from - b.from); });
        hits = all.flatMap((item, n) => res[n].filter((h) => !skip(h) && !skipOne.has(`${n}/${h.word}/${item.text}`) && (!holds || holds(item, h.from, h.to))).map((h) => ({ item, n, h })));
        at = v; total = hits.length;
        const i = place.next != null ? Math.min(place.next, hits.length) : holds ? 0 : hits.findIndex((m) => m.n > place.index || (m.n === place.index && m.h.to > place.off));
        k = hits.length ? (i < 0 ? 0 : i >= hits.length ? 0 : i) : -1;
        resume = null;
      } catch (e) { console.warn(e); say('검사하지 못했습니다.'); busy = false; return; }
      busy = false; draw();
    }
    const skipOne = new Set();
    async function act(a) {
      const m = cur();
      if (a === 'close') { close(); return; }
      if (busy || !m) return;
      if (s.version !== at) { await load(); return; }
      if (a === 'fix' || a === 'all') {
        const text = to.value, same = a === 'all' ? hits.filter((x) => x.h.word === m.h.word && x.h.alts[0] === m.h.alts[0]) : [m];
        busy = true; own = true;
        await fix(same.map((x) => ({ ...x, text }))); own = false; done += same.length;
        // 바꾼 뒤에는 자리가 밀리니 다시 검사해 다음 것으로 간다
        resume = { next: k - (a === 'all' ? same.filter((x) => hits.indexOf(x) < k).length : 0) };
        await load(); return;
      }
      if (a === 'skip') skipOne.add(`${m.n}/${m.h.word}/${m.item.text}`);
      if (a === 'skipall') { once.add(`${m.h.word}→${m.h.alts[0]}`); hits = hits.filter((x) => x === m || !skip(x.h)); k = hits.indexOf(m); }
      if (a === 'add') { await addWord(wordOf(m)); resume = { next: k }; await load(); return; }
      if (a === 'skip' || a === 'skipall') { hits.splice(k, 1); if (k >= hits.length) k = hits.length ? 0 : -1; draw(); if (a === 'skipall') later(50); }
    }
    let own = false;
    function close() { if (closed) return; closed = true; box.remove(); panel = null; if (s.alive) { s.ed.focus(); later(50); } }
    q('[name=official]').checked = get('spell.official') === true;
    q('[name=official]').addEventListener('change', async (e) => { set('spell.official', e.target.checked); while (busy) await rest(); resume = { index: 0, off: 0 }; load(); });
    box.addEventListener('submit', (e) => { e.preventDefault(); act('fix'); });
    box.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.alt) { to.value = cur().h.alts[b.dataset.alt]; for (const x of box.querySelectorAll('[data-alt]')) x.setAttribute('aria-selected', String(x === b)); to.focus(); } else if (b.dataset.a && b.type !== 'submit') act(b.dataset.a); });
    box.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.isComposing) return; if (e.key === 'Escape') { e.preventDefault(); close(); } else if (e.key === 'F8') { e.preventDefault(); act('skip'); } else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ' && document.activeElement !== to) { e.preventDefault(); s.ed.undo(); } });
    drag(box);
    panel = { close, next: () => to.focus(), stale: () => { if (!busy && !own) say('글이 바뀌었습니다. 다시 검사하십시오.'); } };
    load(true);
  }
  function drag(box) {
    const head = box.querySelector('header'); let from = null;
    head.addEventListener('pointerdown', (e) => { if (e.button || e.target.closest('button')) return; const r = box.getBoundingClientRect(); from = [e.clientX - r.left, e.clientY - r.top]; head.setPointerCapture(e.pointerId); });
    head.addEventListener('pointermove', (e) => { if (!from) return; Object.assign(box.style, { left: `${Math.max(0, Math.min(innerWidth - box.offsetWidth, e.clientX - from[0]))}px`, top: `${Math.max(0, Math.min(innerHeight - 40, e.clientY - from[1]))}px`, right: 'auto', bottom: 'auto' }); });
    for (const k of ['pointerup', 'pointercancel']) head.addEventListener(k, () => { from = null; });
  }

  return {
    attach, changed, paint, menu, command, client,
    /** 설정이 바뀌었다 */
    async settings(key) {
      broken = false;
      if (key === 'spell.words') { await words_(); return; }
      if (key === 'spell.mode') { job++; await useMode(); }
      if (!live()) { job++; clear(); return; }
      scan();
    },
  };
}
