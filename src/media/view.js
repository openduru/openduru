// 사진·영상·소리 보기. 윈도우 앱의 탭과 안드로이드 화면이 함께 쓴다. 기기마다 다른 일은 host(src/media/host.js)가 맡는다.
import { canTurn } from '../photo/turn.js';
import './view.css';
import { sizeText } from '../platform.js';
import { applyIcons, icon } from '../ui/icons.js';
import { setupDeck } from './deck.js';
import { codecs, explain, mediaKind, mediaOf } from './formats.js';
import { fitted, loose, pinch, settle, sized, toggle, zoomTo } from './zoom.js';

const CMDS = ['prev', 'next', 'edit', 'fit'];
const KEEP = 'openduru.media', BIG = 300 * 1048576;
const kept = () => { try { return JSON.parse(localStorage.getItem(KEEP) || '{}') || {}; } catch { return {}; } };
const keep = (v) => { try { localStorage.setItem(KEEP, JSON.stringify({ ...kept(), ...v })); } catch { /* 기억하지 못해도 된다 */ } };
const el = (tag, cls = '', props = {}) => Object.assign(document.createElement(tag), { className: cls, ...props });
const button = (act, art, text, title = text) => `<button type="button" data-a="${act}" data-icon="${art}" title="${title}" aria-label="${title}"><span>${text}</span></button>`;

const BAR = `<div class="omv-info"><b></b><span></span></div>
  <div class="omv-go">${button('prev', 'prev', '이전')}<output aria-live="polite"></output>${button('next', 'next', '다음')}</div>
  <div class="omv-set omv-pic"><button type="button" data-a="out" data-icon="zoomout" title="작게 (-)" aria-label="작게"></button><output class="omv-k"></output><button type="button" data-a="in" data-icon="zoomin" title="크게 (+)" aria-label="크게"></button>
    ${button('fit', 'fitpage', '맞춤', '화면에 맞춤 (0)')}${button('left', 'rotl', '왼쪽', '왼쪽으로 돌리기 (Shift+R)')}${button('right', 'rotr', '돌리기', '오른쪽으로 돌리기 (R)')}</div>
  <div class="omv-set omv-av"><label>빠르기 <select data-s="rate">${[0.5, 0.75, 1, 1.25, 1.5, 2].map((r) => `<option value="${r}"${r === 1 ? ' selected' : ''}>${r === 1 ? '보통' : `${r}배`}</option>`).join('')}</select></label>
    <label>반복 <select data-s="again"><option value="">없음</option><option value="one">이 파일</option><option value="all">차례로 모두</option></select></label></div>
  <div class="omv-set omv-end">${button('tool', 'photofix', '사진 고치기')}${button('full', 'fullscreen', '전체 화면', '전체 화면 (F)')}</div>`;

/**
 * box: 보기가 들어갈 칸. host:
 *   on 'windows'|'mac'|'android'|'web' · touch 손가락으로 쓰는 기기인지 · fullscreen: false면 화면 가득을 wide(on)로만 한다
 *   url(item) → 바로 읽을 주소(없으면 null) · read(item, most) → 바이트 · peek(item) → [앞 토막, 뒤 토막]
 *   photo(name, bytes, item) → ImageBitmap(HEIC) · beside(item) → 같은 폴더의 목록 · outside(item), folder(item): 없으면 단추를 숨긴다
 *   mpv(item, { volume, muted }) → <video>처럼 쓰는 칸(mpv-player.js). 쓸 수 없으면 null
 *   sound(name) → <audio>처럼 쓰는 재생기. 없으면 브라우저의 것 · onstep(±1): 알림창에서 앞뒤 파일을 눌렀을 때
 *   keepTurn(item, 바이트) → 돌린 사진을 그 파일에 썼으면 true
 *   tool(id, items): 사진 고치기·소리 자르기, tools(item) → 쓸 수 있는 도구 { id, label, icon } | null · changed(session) 이름이나 재생이 바뀜 · wide(on) 화면 가득 · closed(list) 보기를 닫음
 *   deck: 컴퓨터의 영상 재생 막대(deck.js)를 쓴다. 그때 더 쓰는 것: menu(항목들, x, y), openDialog(), pick({ exts, multiple }), subs(item) → 이름이 같은 자막, save(바이트, 이름), pin(항상 위인지), listWindow(떼어 낸 재생 목록 창), notify(글)
 * item: { name, size?, path? | file? | read?() }
 */
export function setupMediaPage({ box, host }) {
  const native = () => host.fullscreen !== false && document.fullscreenEnabled;
  let now = null, sounding = null; // 소리는 한 번에 하나만 난다
  const page = {
    /** 목록의 at번째를 여는 보기를 만든다. 첫 것을 열 때까지 기다리지 않는다 */
    open(list, at = 0) { const s = session(list, at); box.append(s.el); s.el.hidden = true; return s; },
    show(s) { if (now && now !== s) now.leave(); now = s; for (const c of box.children) c.hidden = c !== s.el; s.enter(); },
    /** 다른 탭으로 간다. 영상은 멈추고 소리는 계속 들린다 */
    leave() { now?.leave(); now = null; },
  };

  function session(list, at) {
    const root = el('div', 'omv', { tabIndex: 0 }), stage = el('div', 'omv-stage'), bar = el('div', 'omv-bar', { innerHTML: BAR }), $ = (s) => bar.querySelector(s);
    root.setAttribute('role', 'group'); root.append(stage, bar); applyIcons(bar);
    const me = { el: root, list, at, get item() { return list[me.at]; }, get name() { return me.item.name; }, get path() { return me.item.path || null; }, get kind() { return mediaOf(me.item.name).kind; }, playing: false };
    let turn = 0, stop = null, frees = [], pic = null, v = null, tiff = null, leaf = 0, av = null, wide = false, said = '', idle = 0, over = false, still = null, deck = null;
    const room = () => ({ w: stage.clientWidth, h: stage.clientHeight }), dpr = () => window.devicePixelRatio || 1;
    const top = () => (host.touch ? 3 : 1 / dpr()); // 손가락 기기에서는 작은 사진도 화면 폭까지, 컴퓨터에서는 실제 크기까지만 맞춘다
    const free = () => { for (const f of frees) f(); frees = []; };
    const say = (title, text, acts = []) => {
      const p = el('div', 'omv-say'); p.setAttribute('role', 'alert'); p.append(el('b', '', { textContent: title }), el('p', '', { textContent: text }));
      if (acts.length) { const r = el('div'); for (const [t, run, first] of acts) r.append(el('button', first ? 'primary' : '', { type: 'button', textContent: t, onclick: run })); p.append(r); }
      return p;
    };
    const ways = () => [...(host.outside && me.item.path && mediaOf(me.name).kind !== 'picture' ? [['다른 앱에서 열기', () => host.outside(me.item), true]] : []), ...(host.folder && me.item.path ? [['폴더 열기', () => host.folder(me.item)]] : [])];

    /** 브라우저가 읽을 주소. 바이트로만 읽을 수 있는 것(압축 파일 안)은 메모리에 담는다 */
    async function address(item) {
      await turnLine; const direct = await host.url(item); if (direct) return item.edition ? `${direct}?v=${item.edition}` : direct;
      const mime = mediaOf(item.name).mime, body = item.file || await host.read(item, BIG * 3), u = URL.createObjectURL(new Blob([body], { type: mime }));
      frees.push(() => URL.revokeObjectURL(u)); return u;
    }

    function clear() {
      deck?.detach(); root.classList.remove('deck');
      stop?.abort(); stop = new AbortController(); if (av && sounding === av) sounding = null; av?.pause(); if (av) { av.onpause = null; av.removeAttribute('src'); av.load(); } still?.close?.(); still = null;
      free(); av = pic = v = tiff = null; leaf = 0; stage.replaceChildren(); stage.className = 'omv-stage'; me.playing = false;
    }
    async function open(play = true) {
      turnNow(); const my = ++turn, item = me.item, f = mediaOf(item.name); clear();
      root.dataset.kind = f.kind; root.setAttribute('aria-label', `${f.label} 보기`); bars(); host.changed?.(me); reshape();
      const wait = setTimeout(() => { if (my === turn) stage.append(el('div', 'omv-wait', { textContent: '여는 중' })); }, 250), late = () => my !== turn || over;
      try {
        if (f.kind === 'picture') await picture(item, f, late);
        else if (f.how === 'no' && !(host.mpv && item.path)) fail(explain({ name: item.name, on: host.on }));
        else await player(item, f, late, play);
      } catch (e) {
        if (late()) return; console.warn('보기', e);
        const x = explain({ name: item.name, on: host.on }); fail(/[가-힣]/.test(e?.message || '') ? { title: x.title, text: e.message } : x);
      } finally { clearTimeout(wait); if (!late()) stage.querySelector('.omv-wait')?.remove(); }
    }
    const fail = ({ title, text }) => { deck?.detach(); root.classList.remove('deck'); stage.classList.add('bad'); stage.replaceChildren(say(title, text, ways())); bars(); };

    // ---------------- 사진 ----------------
    async function picture(item, f, late) {
      let shown;
      if (f.how === 'browser') {
        const img = el('img', 'omv-img', { alt: item.name, draggable: false }), u = await address(item); if (late()) return;
        await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error('image')); img.src = u; });
        await img.decode?.().catch(() => {}); if (late()) return;
        // 크기를 적지 않은 SVG는 넉넉하게 본다
        const w = img.naturalWidth || 800, h = img.naturalHeight || 600; pic = { w, h }; shown = img;
      } else {
        const bytes = item.file ? new Uint8Array(await item.file.arrayBuffer()) : await host.read(item, BIG); if (late()) return;
        item.size ??= bytes.length;
        if (f.how === 'tiff') { const m = await import('./tiff.js'); if (late()) return; tiff = m.openTiff(bytes); shown = leafOf(0); }
        else { const b = await host.photo(item.name, bytes, item); if (late()) { b.close?.(); return; } still = b; shown = canvas(b.width, b.height, (g) => g.drawImage(b, 0, 0)); b.close?.(); still = null; }
      }
      put(shown); ahead();
    }
    function canvas(w, h, draw) { const c = el('canvas', 'omv-img', { width: w, height: h }); c.setAttribute('role', 'img'); c.setAttribute('aria-label', me.name); draw(c.getContext('2d')); pic = { w, h }; return c; }
    function leafOf(i) { const d = tiff.page(i); leaf = i; return canvas(d.width, d.height, (g) => g.putImageData(new ImageData(d.data, d.width, d.height), 0, 0)); }
    function put(x) { stage.replaceChildren(x); v = fitted(pic, room(), 0, top()); paint(); bars(); }
    /** 다음 사진을 미리 읽어 둔다(주소로 바로 읽는 것만) */
    async function ahead() { const n = list[me.at + 1], f = n && mediaOf(n.name); if (f?.kind !== 'picture' || f.how !== 'browser' || n.file || n.read) return; const u = await host.url(n).catch(() => null); if (u) new Image().src = n.edition ? `${u}?v=${n.edition}` : u; }
    function paint() {
      const x = stage.firstElementChild; if (!v || !x) return;
      x.style.width = `${pic.w * v.k}px`; x.style.height = `${pic.h * v.k}px`;
      x.style.transform = `translate(-50%, -50%) translate(${v.x}px, ${v.y}px) rotate(${v.turn}deg)`;
      stage.classList.toggle('loose', loose(v, pic, room())); $('.omv-k').textContent = `${Math.round(v.k * dpr() * 100)}%`;
    }
    const zoom = (r, px = 0, py = 0) => { if (v) { v = zoomTo(v, v.k * r, px, py, pic, room(), top()); paint(); } };
    const fit = () => { if (v) { v = fitted(pic, room(), v.turn, top()); paint(); } };
    const rotate = (d) => { if (v) { const t = (v.turn + d + 360) % 360; v = v.fit ? fitted(pic, room(), t, top()) : settle({ ...v, turn: t }, pic, room()); paint(); turnSoon(d); } };
    // 돌린 사진은 묻지 않고 그 파일에 저장한다. 잇달아 돌리면 모아서 한 번만 쓴다. 저장할 수 없는 것은 화면에서만 돌아간다
    let owed = null, turnLine = Promise.resolve();
    function turnSoon(d) {
      const item = me.item; if (owed && owed.item !== item) turnNow(); owed ||= { item, deg: 0 }; owed.deg += d;
      clearTimeout(owed.timer); owed.timer = setTimeout(turnNow, 250);
    }
    /** 아직 쓰지 않은 것을 지금 쓴다. 쓰고 나서 이어 할 일이 기다린다 */
    function turnNow() {
      const o = owed; owed = null; if (!o) return turnLine; clearTimeout(o.timer); const deg = ((o.deg % 360) + 360) % 360; if (!deg) return turnLine;
      return turnLine = turnLine.then(async () => {
        const ok = host.keepTurn && canTurn(o.item.name) ? await keepTurned(o.item, deg).catch((e) => { console.warn('돌린 사진 저장', e); return false; }) : false;
        o.item.seenTurn = ok ? '돌려서 저장함' : '화면에서만 돌림'; if (!over && me.item === o.item) bars();
      });
    }
    async function keepTurned(item, deg) {
      const bytes = await host.read(item, BIG), w = new Worker(new URL('../photo/turn-worker.js', import.meta.url), { type: 'module' });
      try {
        const out = await new Promise((ok, no) => { w.onmessage = (e) => ok(e.data); w.onerror = no; w.postMessage({ name: item.name, bytes, deg }); });
        if (!out || !(await host.keepTurn(item, out))) return false;
        item.size = out.length; item.edition = (item.edition || 0) + 1; return true; // edition: 같은 주소의 옛 그림이 다시 나오지 않게
      } finally { w.terminate(); }
    }
    const size = new ResizeObserver(() => { if (v && stage.clientWidth) { v = v.fit ? fitted(pic, room(), v.turn, top()) : settle(v, pic, room()); paint(); } }); size.observe(stage);

    // 손가락과 마우스: 하나로 옮기기(맞춰 본 것은 옆으로 밀어 넘기기), 둘로 넓히기, 두 번 눌러 크게
    const downs = new Map(); let from = null, tap = null, swipe = 0;
    const spot = (e) => { const r = stage.getBoundingClientRect(); return [e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2]; };
    const restart = () => { from = { v, at: [...downs.values()] }; };
    stage.addEventListener('pointerdown', (e) => {
      if (!v || e.button || e.target.closest('button')) return; try { stage.setPointerCapture(e.pointerId); } catch { /* 이미 뗀 손가락 */ }
      downs.set(e.pointerId, spot(e)); if (downs.size === 1) tap = { at: spot(e), moved: false }; else if (tap) tap.moved = true; restart();
    });
    stage.addEventListener('pointermove', (e) => {
      wake(); if (!v || !downs.has(e.pointerId)) return;
      downs.set(e.pointerId, spot(e)); const at = [...downs.values()], [x, y] = at[0], [x0, y0] = from.at[0];
      if (tap && Math.hypot(x - tap.at[0], y - tap.at[1]) > 8) tap.moved = true;
      if (at.length >= 2) { swipe = 0; v = pinch(from.v, from.at, at, pic, room(), top()); paint(); return; }
      if (loose(from.v, pic, room())) { v = settle({ ...from.v, x: from.v.x + x - x0, y: from.v.y + y - y0 }, pic, room()); paint(); return; }
      if (e.pointerType !== 'mouse' && more(Math.sign(x0 - x))) { swipe = x - x0; stage.firstElementChild.style.translate = `${swipe}px 0`; }
    });
    let last = { t: 0, at: [0, 0] };
    const up = (e) => {
      if (!downs.delete(e.pointerId)) return; const x = stage.firstElementChild; if (x) x.style.translate = '';
      if (downs.size) { restart(); return; }
      const s = swipe; swipe = 0; if (e.type === 'pointercancel') return;
      if (Math.abs(s) > Math.min(90, room().w / 5)) { step(s < 0 ? 1 : -1); return; }
      if (!tap || tap.moved || !v) return;
      const at = spot(e), t = e.timeStamp;
      if (t - last.t < 350 && Math.hypot(at[0] - last.at[0], at[1] - last.at[1]) < 30) { last.t = 0; v = toggle(v, at[0], at[1], pic, room(), dpr(), top()); paint(); } else last = { t, at };
    };
    stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
    stage.addEventListener('wheel', (e) => { if (!v) return; e.preventDefault(); const [x, y] = spot(e); zoom(Math.exp(-Math.max(-60, Math.min(60, e.deltaMode ? e.deltaY * 20 : e.deltaY)) / 300), x, y); }, { passive: false });

    // ---------------- 영상과 소리 ----------------
    async function player(item, f, late, play) {
      const set = { volume: kept().volume ?? 1, muted: !!kept().muted }, own = host.mpv ? await host.mpv(item, set).catch((e) => { if (late()) return null; throw e; }) : null; if (late()) { own?.load(); return; }
      if (!own && f.how === 'no') { fail(explain({ name: item.name, on: host.on })); return; }
      const u = own ? own.src : await address(item).catch((e) => { if (late()) return null; throw e; }); if (late()) return;
      const m = av = own || (f.kind === 'audio' && host.sound ? host.sound(item.name) : el(f.kind === 'audio' ? 'audio' : 'video', 'omv-play', { controls: !host.deck, preload: 'metadata', ...set }));
      m.setAttribute('controlslist', `nodownload noremoteplayback${native() ? '' : ' nofullscreen'}`); m.disableRemotePlayback = true; m.playsInline = true;
      const card = f.kind === 'audio' ? (host.deck ? tune(item, m) : face(item)) : null; if (card) { stage.append(card); (own ? card : stage).append(m); } else stage.append(m); own?.show(now === me);
      if (host.deck) { m.crossOrigin = 'anonymous'; deck ||= newDeck(); root.classList.add('deck'); deck.seen(now === me); deck.attach(m, item, card); } // crossOrigin: 화면 캡처가 그림을 읽을 수 있게
      const mine = () => av === m && !late(); let warned = false, tried = false;
      m.onstep = (d) => { if (mine() && more(d)) step(d); };
      m.onvolumechange = () => { if (mine()) keep({ volume: m.volume, muted: m.muted }); };
      m.onplay = m.onpause = () => {
        if (!m.paused) { if (sounding !== m) sounding?.pause(); sounding = m; }
        if (mine() && me.playing !== !m.paused) { me.playing = !m.paused; host.changed?.(me); }
      };
      m.onratechange = () => { if (mine()) $('[data-s="rate"]').value = String(m.playbackRate); };
      m.onended = () => { if (mine() && $('[data-s="again"]').value === 'all') { if (deck) deck.onward(); else if (more(1)) step(1); else if (list.length > 1) go(0); else { m.currentTime = 0; m.play().catch(() => {}); } } };
      m.onloadedmetadata = () => { if (!mine()) return; bars(); if (f.kind === 'video' && !m.videoWidth) warn('picture'); };
      // 소리 줄기는 있는데 풀지 못하면 브라우저는 알리지 않고 소리 없이 재생한다
      m.ontimeupdate = () => { if (mine() && !warned && f.kind === 'video' && m.videoWidth && m.currentTime > 1 && m.webkitAudioDecodedByteCount === 0) warn('sound'); };
      const why = async () => { try { return codecs(...(await peek(item))); } catch { return { video: '', sound: '' }; } }, outside = () => !!host.outside && !!item.path;
      async function warn(what) {
        warned = true; const c = await why(); if (!mine() || (what === 'sound' && !c.sound)) return; // 소리가 없는 영상일 수도 있다
        const x = explain({ name: item.name, what, ...c, on: host.on }), p = say(x.title, x.text, ways()); p.classList.add('small');
        p.append(el('button', 'omv-x', { type: 'button', textContent: '✕', title: '안내 닫기', ariaLabel: '안내 닫기', onclick: () => p.remove() })); stage.append(p);
      }
      m.onerror = async () => {
        if (!mine() || !m.getAttribute('src')) return;
        if (f.kind === 'audio' && !tried && !own) { // 앱의 소리 엔진으로 한 번 더
          tried = true; const note = el('div', 'omv-wait', { textContent: '소리를 푸는 중' }); stage.append(note);
          try {
            const bytes = item.file ? new Uint8Array(await item.file.arrayBuffer()) : await host.read(item, BIG); if (!mine()) return;
            const { asWav } = await import('./as-wav.js'), wav = await asWav(bytes, item.name, (at) => { note.textContent = `소리를 푸는 중 ${Math.round(at * 100)}%`; }, stop.signal); if (!mine()) return;
            const w = URL.createObjectURL(new Blob([wav], { type: 'audio/wav' })); frees.push(() => URL.revokeObjectURL(w)); m.src = w; if (play) m.play().catch(() => {}); return;
          } catch (e) { if (!mine()) return; console.warn('소리 풀기', e); if (/너무 (길|커|큽)|까지 재생/.test(e?.message)) { fail({ title: '소리를 재생하지 못했습니다', text: e.message }); return; } } finally { note.remove(); }
        }
        const c = await why(); if (mine()) fail(explain({ name: item.name, ...c, on: host.on, mpv: !!own }));
      };
      m.src = u; again(); m.playbackRate = Number($('[data-s="rate"]').value); if (play) m.play().catch(() => {}); // 저절로 재생하지 못하게 한 기기에서는 단추를 누른다
    }
    async function peek(item) {
      if (item.file) return [new Uint8Array(await item.file.slice(0, 1048576).arrayBuffer()), new Uint8Array(await item.file.slice(-1048576).arrayBuffer())];
      if (item.path && host.peek) return host.peek(item);
      const b = await host.read(item, BIG); return [b.subarray(0, 1048576), b.subarray(-1048576)];
    }
    /** 컴퓨터의 음악 화면: 커버, 제목, 가수와 앨범, 형식. 단추와 목록은 재생 막대(deck.js)가 맡는다 */
    function tune(item, m) {
      const x = el('div', 'omm'), art = el('div', 'omm-art', { innerHTML: icon('sound', 44) }), title = el('b', '', { textContent: item.name.replace(/\.[^.]+$/, '') }), who = el('p'), kind = el('p', 'omm-kind'), words = el('div', 'omm-words'); title.title = item.name; words.append(title, who, kind); x.append(art, words);
      m.addEventListener('loadedmetadata', () => {
        const t = m.tags || {}; if (t.title) title.textContent = t.title; who.textContent = [t.artist, t.album].filter(Boolean).join(' · '); stage.classList.toggle('bars', !!m.bars);
        if (m.cover) { const u = URL.createObjectURL(m.cover); frees.push(() => URL.revokeObjectURL(u)); art.replaceChildren(el('img', '', { src: u, alt: '', draggable: false })); }
      }, { once: true });
      return x;
    }
    /** 창을 지금 보는 것에 맞춘다: 음악이면 작은 창, 영상과 사진이면 원래 크기 */
    const reshape = () => { if (now === me && !over) host.shape?.(me.kind !== 'audio' ? 'wide' : kept().list && !(host.listWindow && kept().listOut) ? 'listed' : 'music'); };
    /** 소리: 볼 것이 없으므로 그림과 이름, 함께 있는 소리의 목록을 둔다 */
    function face(item) {
      const box2 = el('div', 'omv-face'), art = el('div', 'omv-art', { innerHTML: icon('sound', 72) }); box2.append(art, el('b', '', { textContent: item.name }));
      if (list.length > 1) {
        const ol = el('ol'); ol.setAttribute('aria-label', '함께 있는 소리');
        const from = Math.max(0, Math.min(me.at - 100, list.length - 300));
        list.slice(from, from + 300).forEach((x, i) => { const n = from + i, b = el('button', '', { type: 'button', textContent: x.name, onclick: () => go(n) }); if (n === me.at) b.setAttribute('aria-current', 'true'); const li = el('li'); li.append(b); ol.append(li); });
        box2.append(ol); setTimeout(() => ol.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' }), 0);
      }
      return box2;
    }
    const again = () => { if (av) av.loop = $('[data-s="again"]').value === 'one'; };
    const seek = (d) => { if (av && Number.isFinite(av.duration)) av.currentTime = Math.max(0, Math.min(av.duration, av.currentTime + d)); };
    const louder = (d) => { if (av) { av.muted = false; av.volume = Math.max(0, Math.min(1, Math.round((av.volume + d) * 20) / 20)); } };

    // ---------------- 넘기기, 단추, 글쇠 ----------------
    const more = (d) => (d ? !!list[me.at + d] || (!!tiff && leaf + d >= 0 && leaf + d < tiff.pages) : false);
    function go(n) { if (!list[n] || n === me.at) return; me.at = n; open(); if (!root.contains(document.activeElement) || document.activeElement === document.body) root.focus({ preventScroll: true }); }
    function step(d) {
      if (tiff && leaf + d >= 0 && leaf + d < tiff.pages) { try { put(leafOf(leaf + d)); } catch (e) { fail({ title: '이 쪽을 열지 못했습니다', text: e.message }); } return; }
      go(me.at + d);
    }
    function bars() {
      const item = me.item, f = mediaOf(item.name), t = host.tools?.(item), bytes = item.size ?? item.file?.size;
      const w = f.kind === 'picture' ? pic?.w : av?.videoWidth, h = f.kind === 'picture' ? pic?.h : av?.videoHeight;
      $('.omv-info b').textContent = item.name; $('.omv-info b').title = item.path || item.name;
      $('.omv-info span').textContent = [w && h ? `${w}×${h}` : '', bytes ? sizeText(bytes) : '', v?.turn ? item.seenTurn : ''].filter(Boolean).join(' · ');
      $('.omv-go output').textContent = [tiff?.pages > 1 ? `${leaf + 1}/${tiff.pages}쪽` : '', list.length > 1 ? `${me.at + 1} / ${list.length}` : ''].filter(Boolean).join(' · ');
      $('.omv-go').hidden = list.length < 2 && !(tiff?.pages > 1);
      $('[data-a="prev"]').disabled = !more(-1); $('[data-a="next"]').disabled = !more(1); av?.nearby?.(more(-1), more(1));
      $('.omv-pic').hidden = f.kind !== 'picture' || !v; $('.omv-av').hidden = f.kind === 'picture' || !av || stage.classList.contains('bad');
      $('[data-a="full"]').hidden = f.kind === 'audio' || stage.classList.contains('bad');
      const b = $('[data-a="tool"]'); b.hidden = !t; if (t) { b.querySelector('span').textContent = t.label; b.title = b.ariaLabel = t.label; b.dataset.icon = t.icon; b.querySelector('svg')?.remove(); applyIcons(bar); }
      const s = CMDS.map((c) => me.can(c)).join(); if (s !== said) { said = s; host.changed?.(me); }
    }
    async function full(on = !wide) {
      if (deck?.on && on && native()) { try { await document.documentElement.requestFullscreen(); } catch { /* 칸만 넓힌다 */ } setWide(true); return; } // 메뉴와 재생 목록이 함께 보이게 화면 전체를
      if (av && on && native()) { try { await av.requestFullscreen(); return; } catch { /* 아래로 */ } }
      if (on && native()) try { await root.requestFullscreen(); } catch { /* 칸만 넓힌다 */ }
      if (!on && document.fullscreenElement) await document.exitFullscreen().catch(() => {});
      setWide(on);
    }
    function setWide(on) { if (wide === on) return; wide = on; root.classList.toggle('wide', on); host.wide?.(on); wake(); }
    const onFull = () => { if (!document.fullscreenElement) setWide(false); };
    document.addEventListener('fullscreenchange', onFull);
    /** 화면 가득 볼 때는 움직이지 않으면 단추를 숨긴다 */
    function wake() { root.classList.remove('idle'); clearTimeout(idle); if (wide) idle = setTimeout(() => root.classList.add('idle'), 2500); }
    const ACT = { prev: () => step(-1), next: () => step(1), in: () => zoom(1.25), out: () => zoom(0.8), fit, left: () => rotate(-90), right: () => rotate(90), full: () => full(), tool: async () => { av?.pause(); await turnNow(); const t = host.tools(me.item); host.tool(t.id, [me.item]); } };
    bar.addEventListener('click', (e) => { const a = e.target.closest('[data-a]')?.dataset.a; if (a) ACT[a](); });
    bar.addEventListener('change', (e) => { const s = e.target.dataset.s; if (s === 'rate' && av) av.playbackRate = Number(e.target.value); if (s === 'again') again(); });
    /** 도구 모음('사진')에서 부른다. edit: 고치기 창의 도구, tool: 다른 도구 창 */
    me.can = (cmd) => (cmd === 'prev' ? more(-1) : cmd === 'next' ? more(1) : cmd === 'edit' || cmd === 'tool' ? !!host.tools?.(me.item) : !!v);
    me.run = (cmd, what) => { if (!me.can(cmd)) return; if (cmd === 'edit') turnNow().then(() => host.tool(host.tools(me.item).id, [me.item], what)); else if (cmd === 'tool') turnNow().then(() => host.tool(what, [me.item])); else { ACT[cmd](); if (cmd !== 'full') root.focus({ preventScroll: true }); } };
    function newDeck() {
      const d = setupDeck({ root, stage, host, list: () => list, at: () => me.at, go, full: () => full(), wide: () => wide, kept, keep,
        again: (x) => { const s = $('[data-s="again"]'); if (x != null) { s.value = x; again(); } return s.value; },
        add: (items) => { list = me.list = [...list, ...items.filter((x) => !x.path || !list.some((y) => y.path?.toLowerCase() === x.path.toLowerCase()))]; bars(); },
        remove: (n) => { list = me.list = list.filter((_, i) => i !== n); if (n < me.at) me.at--; bars(); },
        more: extras, reshape });
      root.append(d.side, d.bar); return d;
    }
    /** 오른쪽 단추 메뉴의 끝: 파일로 할 수 있는 일 */
    function extras() {
      const t = host.tools?.(me.item), x = [...(t ? [[ACT.tool, `${t.label}…`, '', t.icon]] : []), ...(host.outside && me.item.path && me.kind !== 'picture' ? [[() => host.outside(me.item), '다른 앱에서 열기']] : []), ...(host.folder && me.item.path ? [[() => host.folder(me.item), '폴더 열기', '', 'foldertree']] : [])];
      return x.length ? [null, ...x] : [];
    }
    function menu() {
      const file = host.openDialog ? [[host.openDialog, '열기…', 'F3', 'open']] : [], go2 = [[() => step(-1), '이전', 'PgUp', 'prev', !more(-1)], [() => step(1), '다음', 'PgDn', 'next', !more(1)]];
      if (v) return [...file, ...go2, null, [() => zoom(1.25), '크게', '+', 'zoomin'], [() => zoom(0.8), '작게', '-', 'zoomout'], [fit, '화면에 맞춤', '0', 'fitpage'], [() => rotate(90), '오른쪽으로 돌리기', 'R', 'rotr'], [() => rotate(-90), '왼쪽으로 돌리기', 'Shift+R', 'rotl'], null, [() => full(), wide ? '✓전체 화면' : '전체 화면', 'Enter', 'fullscreen'], ...extras()];
      if (av) return [...file, [AV[' '], av.paused ? '재생' : '일시 정지', 'Space', av.paused ? 'play' : 'pause'], ...go2, ...extras()];
      return [...file, ...go2, ...extras()];
    }
    root.addEventListener('contextmenu', (e) => {
      if (!host.menu || e.target.closest('input')) return; e.preventDefault(); e.stopPropagation();
      const r = root.getBoundingClientRect(), [x, y] = e.clientX || e.clientY ? [e.clientX, e.clientY] : [r.left + r.width / 2, r.top + r.height / 2];
      host.menu(deck?.on ? deck.menu() : menu(), x, y, { back: () => root.focus({ preventScroll: true }) });
    });
    const KEYS = { PageUp: () => step(-1), PageDown: () => step(1), f: () => full(), F: () => full() };
    const PIC = { ArrowLeft: () => step(-1), ArrowRight: () => step(1), Backspace: () => step(-1), ' ': () => step(1), '+': () => zoom(1.25), '=': () => zoom(1.25), '-': () => zoom(0.8), 0: fit, 1: () => { if (v) { v = zoomTo(v, 1 / dpr(), 0, 0, pic, room(), top()); paint(); } }, r: () => rotate(90), R: () => rotate(-90), Home: () => go(0), End: () => go(list.length - 1) };
    const AV = { ' ': () => { if (av.paused) av.play().catch(() => {}); else av.pause(); }, ArrowLeft: () => seek(-5), ArrowRight: () => seek(5), ArrowUp: () => louder(0.05), ArrowDown: () => louder(-0.05), Home: () => seek(-1e9), End: () => seek(1e9), m: () => { av.muted = !av.muted; } };
    let tabbed = false; root.addEventListener('keyup', (e) => { if (e.key === 'Tab' && !tabbed && document.activeElement === root) root.classList.add('key'); if (e.key === 'Tab') tabbed = false; }); root.addEventListener('blur', () => root.classList.remove('key')); // 초점 테두리는 Tab으로 왔을 때만. 파일을 막 열었을 때 사진 둘레에 줄이 생기지 않게
    root.addEventListener('keydown', (e) => {
      wake(); if (e.key === 'Escape' && wide) { e.preventDefault(); e.stopPropagation(); full(false); return; }
      if (deck?.on && deck.listKey(e)) { e.preventDefault(); e.stopPropagation(); return; }
      const mod = e.ctrlKey || e.metaKey, on = e.target;
      // 영상에 초점이 있을 때의 Tab은 재생 정보. Tab으로 들어온 사람(테두리가 보인다)은 그대로 단추로 넘어간다
      if (deck?.on && e.key === 'Tab' && on === root && !mod && !e.shiftKey && !e.altKey && (tabbed || !root.classList.contains('key'))) { e.preventDefault(); e.stopPropagation(); if (!e.repeat) deck.showInfo(); tabbed = true; return; }
      if (e.altKey || e.isComposing || on.tagName === 'SELECT' || (on.tagName === 'BUTTON' && (e.key === ' ' || e.key === 'Enter'))) return;
      if (on.type === 'range' && /^(Arrow|Home|End|Page)/.test(e.key)) return;
      if (host.menu && !mod && !e.shiftKey && e.key === 'F3' && host.openDialog) { e.preventDefault(); e.stopPropagation(); host.openDialog(); return; }
      if (host.menu && !mod && !e.shiftKey && e.key === 'Enter' && (v || (deck?.on && me.kind === 'video'))) { e.preventDefault(); e.stopPropagation(); full(); return; }
      const d = deck?.on && deck.key(e); if (d) { e.preventDefault(); e.stopPropagation(); d(); return; }
      const run = mod ? (v && { '+': PIC['+'], '=': PIC['='], '-': PIC['-'], 0: PIC[0] }[e.key]) : KEYS[e.key] || (v ? PIC[e.key] : av ? AV[e.key] : null) || (!v && !av ? { ArrowLeft: PIC.ArrowLeft, ArrowRight: PIC.ArrowRight }[e.key] : null);
      if (run) { e.preventDefault(); e.stopPropagation(); run(); }
    }, true);
    root.addEventListener('pointermove', () => { if (wide) wake(); });
    // iOS는 뒤로 단추가 없다. 화면 가득에서 손가락으로 누르면 단추 줄(전체 화면 끄기)을 다시 보인다
    if (globalThis.DuruApple) root.addEventListener('pointerdown', () => { if (wide) wake(); }, true);

    /** 넘겨 볼 이웃을 채운다. 지금 보는 것은 그대로다 */
    me.neighbours = (all) => {
      if (over || list.length > 1) return; const i = all.findIndex((x) => x.path === me.item.path); if (i < 0 || all.length < 2) return;
      all[i] = me.item; list = me.list = all; me.at = i; bars();
      if (av?.localName === 'audio' && !deck?.on) stage.querySelector('.omv-face')?.replaceWith(face(me.item)); if (v) ahead(); deck?.listed();
    };
    me.enter = () => { reshape(); av?.show?.(true); deck?.seen(true); bars(); root.focus({ preventScroll: true }); };
    me.leave = () => { turnNow(); if (av && me.kind === 'video') av.pause(); av?.show?.(false); deck?.seen(false); if (document.fullscreenElement && (wide || root.contains(document.fullscreenElement))) document.exitFullscreen().catch(() => {}); setWide(false); };
    /** 끌어다 놓은 자막. 영상을 보고 있지 않으면 false */
    me.subtitle = (f) => { if (!deck?.on) return false; deck.subFile(f).catch(() => host.notify(`${f.name}\n자막을 읽지 못했습니다.`)); return true; };
    /** 재생 목록 위에 끌어다 놓은 영상. 목록 위가 아니면 false */
    me.enqueue = (files) => { const l = files.filter((f) => /^(video|audio)$/.test(mediaKind(f.name))); if (!deck?.on || !l.length) return false; deck.append(l); return true; };
    me.queue = (files, x, y) => { if (!deck?.on || !document.elementFromPoint(x, y)?.closest('.omd-list')) return false; return me.enqueue(files); };
    me.full = full; me.step = step;
    me.settle = turnNow; // 창을 닫기 전에 기다릴 것
    const asleep = () => { if (document.hidden) turnNow(); }; document.addEventListener('visibilitychange', asleep); // 휴대폰은 뒤로 간 앱을 말없이 끈다
    me.close = () => { if (over) return; turnNow(); over = true; deck?.seen(false); turn++; clear(); stop.abort(); clearTimeout(idle); size.disconnect(); document.removeEventListener('fullscreenchange', onFull); document.removeEventListener('visibilitychange', asleep); if (wide) setWide(false); if (now === me) now = null; root.remove(); host.closed?.(list); };
    open();
    if (host.beside && me.item.path && list.length === 1) host.beside(me.item).then(me.neighbours).catch((e) => console.warn('같은 폴더', e));
    return me;
  }
  return page;
}
