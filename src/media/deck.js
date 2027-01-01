// 컴퓨터의 영상·음악 재생 막대: 자막, 이어 보기, 구간 반복, 화면 비율, 화면 캡처, 항상 위, 재생 목록, 오른쪽 단추 메뉴.
// 손가락 기기는 브라우저의 재생 막대를 쓴다(view.js).
import { esc } from '../ui/dialog.js';
import { applyIcons } from '../ui/icons.js';
import { mediaExts, mediaKind } from './formats.js';
import { infoRows, marks, soundText } from './info.js';
import { setupList } from './list.js';
import { mixed } from './mix.js';
import { clockText, cuesAt, parseSubs, SUB_EXTS } from './subs.js';
import { LONG, watch, watched } from './resume.js';

export const RATES = [0.5, 0.75, 1, 1.25, 1.5, 2];
const RATIOS = [['', '원래 비율'], [4 / 3, '4:3'], [16 / 9, '16:9'], [2.35, '2.35:1'], ['cover', '잘라서 채우기'], ['fill', '늘려서 채우기']];
const STRIDES = [3, 5, 10, 15]; // ← →로 옮기는 초
const rateText = (r) => (r === 1 ? '보통' : `${r}배`);
const el = (tag, cls = '', props = {}) => Object.assign(document.createElement(tag), { className: cls, ...props });
const btn = (act, art, title, more = '') => `<button type="button" data-d="${act}" data-icon="${art}" title="${title}" aria-label="${title}" ${more}></button>`;
const PINS = [['on', '항상 위'], ['play', '재생 시에만 항상 위'], ['', '끔']];
const AGAIN = [['', '반복 없음', 'repeat'], ['all', '차례로 모두 재생', 'repeat'], ['one', '이 파일 반복', 'repeatone']];
const plays = (x) => /^(video|audio)$/.test(mediaKind(x.name)); // 재생 목록에 드는 것. 사진은 건너뛴다
let pinned = '', held = false, turns = Promise.resolve(), ratio = '', infoOn = false; // 앱을 켜 둔 동안 다음 영상에도 이어진다. held: 지금 창이 위에 있는지
let ids = 0; const idOf = ((m) => (x) => m.get(x) ?? (m.set(x, ++ids), ids))(new WeakMap()); // 목록의 것마다 바뀌지 않는 번호

/** view: { root, stage, host, list(), at(), item(), go(n), full(), wide(), again(v?), kept(), keep(v), reshape() 창을 음악이나 영상에 맞춘다 } */
export function setupDeck(view) {
  const { root, stage, host, kept, keep } = view;
  const bar = el('div', 'omd', { innerHTML: `<div class="omd-seek"><time>0:00</time><div class="omd-track"><input type="range" min="0" max="1000" step="any" value="0" aria-label="재생 위치"><i class="omd-ab" hidden></i><output hidden></output></div><time>0:00</time></div>
    <div class="omd-row">${btn('play', 'play', '재생 (Space)')}${btn('stop', 'stop', '정지')}${btn('prev', 'playprev', '이전 (Page Up)')}${btn('next', 'playnext', '다음 (Page Down)')}${btn('mute', 'volume', '소리 끄기 (M)', 'class="omd-gap"')}<input class="omd-vol" type="range" min="0" max="1" step="0.01" aria-label="소리 크기"><b class="omd-name"></b><span class="omd-marks"></span>
    ${btn('again', 'repeat', '반복', 'class="omd-tune"')}${btn('mix', 'shuffle', '섞어 재생', 'class="omd-tune"')}${btn('subs', 'subtitle', '자막', 'class="omd-film"')}${btn('ab', 'repeatpart', '구간 반복 ([ 와 ])')}${host.save ? btn('shot', 'capture', '화면 캡처 (Ctrl+E)', 'class="omd-x omd-film"') : ''}${host.pin ? btn('pin', 'pin', '항상 위', 'class="omd-x"') : ''}${btn('list', 'playlist', '재생 목록 (F6)')}${btn('more', 'more', '메뉴')}${btn('full', 'fullscreen', '전체 화면 (Enter)', 'class="omd-film"')}</div>` });
  const side = el('aside', 'omd-list', { hidden: true }), $ = (s) => bar.querySelector(s), D = (a) => bar.querySelector(`[data-d="${a}"]`);
  side.setAttribute('aria-label', '재생 목록'); applyIcons(bar);
  const seekBar = $('.omd-track input'), vol = $('.omd-vol'), tip = $('output'), times = bar.querySelectorAll('time');
  let order = null, markTimer = 0, face = null; const again = { video: '', audio: kept().musicAgain ?? 'all' }, music = () => !!item && mediaKind(item.name) === 'audio';
  let v = null, item = null, subs = null, osd = null, info = null, infoTimer = 0, here = false, osdTimer = 0, tracks = [], track = -1, auto = false, shift = 0, drawn = '', a = null, b = null, dragging = false, saved = 0, turn = 0, off = null;

  const look = (act, art, title) => { const x = D(act); if (x.dataset.icon === art && x.title === title) return; x.dataset.icon = art; x.title = x.ariaLabel = title; x.querySelector('svg')?.remove(); applyIcons(bar); };
  const press = (act, on) => D(act)?.setAttribute('aria-pressed', String(!!on));
  /** 화면 왼쪽 위에 잠깐 알린다 */
  function say(text, act = null) {
    if (!osd) return; clearTimeout(osdTimer); osd.replaceChildren(text); osd.hidden = false;
    if (act) osd.append(el('button', '', { type: 'button', textContent: act[0], onclick: () => { act[1](); osd.hidden = true; root.focus({ preventScroll: true }); } }));
    osdTimer = setTimeout(() => { osd.hidden = true; }, act ? 6000 : 1200);
  }

  // ---------------- 재생 ----------------
  const toggle = () => { if (v) { if (v.paused) v.play().catch(() => {}); else v.pause(); } };
  const to = (t) => { if (v && Number.isFinite(v.duration)) { v.currentTime = Math.max(0, Math.min(v.duration, t)); time(); } };
  const stride = () => (STRIDES.includes(kept().stride) ? kept().stride : 5);
  const seek = (d) => { if (v) { to(v.currentTime + d); say(`${clockText(v.currentTime)} / ${clockText(v.duration)}`); } };
  const louder = (d) => { if (v) { v.muted = false; v.volume = Math.max(0, Math.min(1, Math.round((v.volume + d) * 20) / 20)); say(`소리 ${Math.round(v.volume * 100)}%`); } };
  const mute = () => { if (v) { v.muted = !v.muted; say(v.muted ? '소리 끔' : '소리 켬'); } };
  const rate = (r) => { if (v) { v.playbackRate = r; say(`빠르기 ${rateText(r)}`); } };
  const faster = (d) => { if (v) { const i = RATES.findIndex((r) => r >= v.playbackRate - 0.01); rate(RATES[Math.max(0, Math.min(RATES.length - 1, i + d))]); } };
  /** 멈추고 처음으로 돌아간다 */
  const stop = () => { if (v) { v.pause(); to(0); } };
  /** 목록에서 d만큼 떨어진 다음 영상이나 소리의 차례. 사진은 건너뛴다. 없으면 -1 */
  const near = (d) => { const l = view.list(); if (kept().mix && item) { order = mixed(order, l.filter(plays).map(idOf), idOf(item)); return indexOf(order[order.indexOf(idOf(item)) + d]); } for (let i = view.at() + d; l[i]; i += d) if (plays(l[i])) return i; return -1; };
  const mix = () => { const yes = !kept().mix; order = null; keep({ mix: yes }); buttons(); say(yes ? '섞어 재생' : '차례대로 재생'); };
  /** 영상과 음악의 반복은 따로 기억한다 */
  const repeat = (k) => { again[music() ? 'audio' : 'video'] = k; if (music()) keep({ musicAgain: k }); view.again(k); buttons(); say(AGAIN.find((x) => x[0] === k)[1]); };
  /** 모두 반복이면 목록의 끝과 처음이 이어진다 */
  const beside = (d) => { const i = near(d); if (i >= 0 || view.again() !== 'all') return i; const l = view.list().filter(plays), ids = kept().mix && order ? order : l.map(idOf), j = indexOf(ids.at(d > 0 ? 0 : -1)); return j === view.at() ? -1 : j; };
  const step = (d) => { const i = beside(d); if (i >= 0) view.go(i); };

  function time() {
    if (!v) return; const t = v.currentTime, n = v.duration || 0;
    if (!dragging) { seekBar.value = n ? (t / n) * 1000 : 0; paintSeek(); }
    times[0].textContent = clockText(t); times[1].textContent = clockText(n); seekBar.setAttribute('aria-valuetext', `${clockText(t)} / ${clockText(n)}`);
  }
  const paintSeek = () => seekBar.style.setProperty('--at', `${seekBar.value / 10}%`);
  const remember = () => { if (v && item?.path && kept().resume !== false && v.readyState) watch(item.path, v.ended ? 0 : v.currentTime, v.duration); };
  function tick() { // 화면을 그릴 때마다: 자막과 구간 반복은 0.25초마다 오는 알림으로는 늦다
    if (!v) return; if (!v.paused) requestAnimationFrame(tick);
    if (a != null && b != null && v.currentTime >= b) v.currentTime = a;
    drawSubs();
  }

  // ---------------- 구간 반복 ----------------
  function mark(which) {
    if (!v || !v.duration) return; const t = v.currentTime;
    if (which === 'a') { a = t; if (b != null && b <= a) b = null; say(`반복 시작 ${clockText(a)}`); } else if (which === 'b') { if (t - (a ?? 0) < 0.3) return; a ??= 0; b = t; say(`구간 반복 ${clockText(a)} ~ ${clockText(b)}`); tick(); } else { a = b = null; say('구간 반복 끔'); }
    drawAb();
  }
  function drawAb() {
    const x = $('.omd-ab'), n = v?.duration || 0; x.hidden = a == null || !n; press('ab', a != null); if (x.hidden) return;
    x.style.left = `${(a / n) * 100}%`; x.style.right = `${b == null ? 100 - (a / n) * 100 : 100 - (b / n) * 100}%`; x.classList.toggle('open', b == null);
  }

  // ---------------- 자막 ----------------
  function drawSubs() {
    if (!subs) return; const list = track >= 0 && kept().subs !== false ? cuesAt(tracks[track].cues, v.currentTime - shift) : [], key = list.map((c) => c.a).join() + track;
    if (key === drawn) return; drawn = key;
    subs.replaceChildren(...list.flatMap((c) => c.lines.map((l) => { const p = el('p'); for (const s of l) { const x = el('span', '', { textContent: s.t }); if (s.b) x.style.fontWeight = '800'; if (s.i) x.style.fontStyle = 'italic'; if (s.u) x.style.textDecoration = 'underline'; if (s.color) x.style.color = s.color; p.append(x); } return p; })));
  }
  const redraw = () => { drawn = null; if (v) { drawSubs(); v.inner?.(track >= 0 && kept().subs !== false ? tracks[track].inner ?? null : null, shift, (kept().subSize || 100) / 100); } press('subs', track >= 0 && kept().subs !== false); };
  const subSize = (d) => { const s = Math.max(60, Math.min(200, (kept().subSize || 100) + d)); keep({ subSize: s }); subs?.style.setProperty('--sub', s / 100); redraw(); say(`자막 크기 ${s}%`); };
  const subShift = (d) => { if (track < 0) { say('자막이 없습니다'); return; } shift = d ? Math.round((shift + d) * 10) / 10 : 0; redraw(); say(shift ? `자막 ${Math.abs(shift)}초 ${shift > 0 ? '늦게' : '빠르게'}` : '자막 맞춤 처음으로'); };
  const subsOn = (on) => { keep({ subs: on }); redraw(); say(on ? '자막 켬' : '자막 끔'); };
  /** 자막 파일 하나를 더한다 → 읽은 수 */
  function addSubs(bytes, name) {
    const got = parseSubs(bytes, name); tracks.push(...got.map((t) => ({ ...t, label: [name, t.label].filter(Boolean).join(' · ') }))); return got.length;
  }
  async function subFile(f) {
    const my = turn, bytes = await f.read(); if (my !== turn) return;
    if (!addSubs(bytes, f.name)) { host.notify(`${f.name}\n읽을 자막이 없습니다.`); return; }
    track = tracks.findIndex((t) => t.label.startsWith(f.name)); auto = false; shift = 0; keep({ subs: true }); redraw(); say(`자막 ${f.name}`);
  }
  const pickSub = async () => { const [f] = await host.pick({ exts: SUB_EXTS, label: '자막', title: '자막 고르기' }); if (f) await subFile(f).catch(() => host.notify(`${f.name}\n자막을 읽지 못했습니다.`)); };
  async function besideSubs() {
    const my = turn, all = await host.subs?.(item).catch(() => []) || [];
    for (const f of all) { try { const bytes = await f.read(); if (my !== turn) return; addSubs(bytes, f.name); } catch (e) { console.warn('자막', e); } }
    if (my === turn) choose();
  }
  /** 고른 자막이 없으면 하나 고른다. 자막 파일이 있으면 안에 든 것보다 먼저, 그 가운데서는 한국어를 먼저 */
  function choose() {
    if (!tracks.length || (track >= 0 && !auto)) return; const files = tracks.filter((t) => t.inner == null), from = files.length ? files : tracks;
    track = tracks.indexOf(from.find((t) => t.ko || /한국어|\.ko(r)?\./i.test(t.label)) || from[0]); auto = true; redraw();
  }

  // ---------------- 화면 ----------------
  function shape() {
    if (!v || music()) return; if (v.look) { v.look(ratio); return; } const s = v.style, w = stage.clientWidth, h = stage.clientHeight; s.width = s.height = '';
    s.objectFit = ratio === 'cover' ? 'cover' : ratio ? 'fill' : 'contain';
    if (typeof ratio === 'number' && w && h) { const k = Math.min(w, h * ratio); s.width = `${k}px`; s.height = `${k / ratio}px`; }
  }
  const setRatio = (r, name) => { ratio = r; shape(); say(name); };
  async function shot() {
    if (!v?.videoWidth) return; const at = v.currentTime, c = el('canvas', '', { width: v.videoWidth, height: v.videoHeight }), was = !v.paused;
    try {
      v.pause(); if (!v.shot) c.getContext('2d').drawImage(v, 0, 0);
      const bytes = v.shot ? await v.shot() : await new Promise((ok, no) => c.toBlob((x) => (x ? ok(x) : no(new Error('blob'))), 'image/png')).then(async (x) => new Uint8Array(await x.arrayBuffer()));
      const name = `${item.name.replace(/\.[^.]+$/, '')} ${clockText(at).replaceAll(':', '-')}.png`;
      if (await host.save(bytes, name)) say('화면을 저장했습니다');
    } catch (e) { console.warn('캡처', e); host.notify('화면을 저장하지 못했습니다.'); } finally { if (was) v?.play().catch(() => {}); root.focus({ preventScroll: true }); }
  }
  /** 고른 것과 지금 재생하는지에 맞춰 창을 위에 두거나 내린다 */
  function hold() {
    const want = here && (pinned === 'on' || (pinned === 'play' && !!v && !v.paused)); if (!host.pin || want === held) return;
    held = want; turns = turns.then(() => host.pin(want)).catch((e) => console.warn('항상 위', e));
  }
  const pin = (how) => { pinned = how; hold(); press('pin', how); say({ on: '항상 위', play: '재생 시에만 항상 위' }[how] || '항상 위 끔'); };
  const pinMenu = () => PINS.map(([k, t]) => [() => pin(k), on(pinned === k, t)]);

  // ---------------- 재생 정보 ----------------
  async function drawInfo() {
    clearTimeout(infoTimer); if (!info) return; const my = turn, box = info; stage.classList.toggle('told', infoOn); box.hidden = !infoOn; if (!infoOn) return;
    const raw = await v.info?.().catch(() => null), q = v?.getVideoPlaybackQuality?.(); if (my !== turn || !v || !infoOn) return;
    box.replaceChildren(...infoRows(raw, { name: item.name, at: v.currentTime, length: v.duration, w: v.videoWidth, h: v.videoHeight, lost: q?.droppedVideoFrames }).flatMap(([k, t, bad]) => [el('dt', '', { textContent: k }), el('dd', bad ? 'bad' : '', { textContent: t })]));
    clearTimeout(infoTimer); infoTimer = setTimeout(drawInfo, 500);
  }
  /** 형식 표시: 영상은 막대에, 음악은 제목 아래에. 재생을 시작해야 아는 값이 있어 한 번 더 읽는다 */
  async function drawMarks(more = 2) {
    clearTimeout(markTimer); const my = turn, raw = await v?.info?.().catch(() => null); if (my !== turn || !v) return;
    if (music()) { const line = face?.querySelector('.omm-kind'); if (line) line.textContent = soundText(raw); } else $('.omd-marks').replaceChildren(...marks(raw).map((t) => el('i', '', { textContent: t })));
    if (raw && more) markTimer = setTimeout(() => drawMarks(more - 1), 1500);
  }
  const showInfo = () => { infoOn = !infoOn; drawInfo(); };

  // ---------------- 재생 목록 ----------------
  const wins = host.listWindow, out = () => !!wins && !!kept().listOut, shown = () => !!kept().list, indexOf = (id) => view.list().findIndex((x) => idOf(x) === id);
  const move = () => { const to = !out(); if (!to) wins.close(); keep({ listOut: to }); showList(true); view.reshape(); };
  const doing = {
    go: (id, byKey) => { const n = indexOf(id); if (n >= 0) { if (n !== view.at()) view.go(n); if (!byKey) root.focus({ preventScroll: true }); } }, add: () => add(), toggle, hide: () => showList(false), ...(wins ? { move } : {}),
    drop: (gone) => { for (const id of gone) { const n = indexOf(id); if (n >= 0 && n !== view.at()) view.remove(n); } drawList(); buttons(); },
  };
  const ui = setupList(side, doing);
  function drawList() {
    if (!shown()) return; const items = view.list().filter(plays).map((x) => ({ id: idOf(x), name: x.name })), now = item ? idOf(item) : null;
    if (out()) wins.send({ items, now }); else ui.draw(items, now);
  }
  /** 떼어 낸 창에서 온 것 */
  function heard(m) {
    if (m.do === 'ready') drawList(); else if (m.do === 'closed' || m.do === 'hide') showList(false); else if (m.do === 'key') key(m)?.();
    else if (m.do === 'files') append(m.paths.map((path) => ({ name: path.split(/[\\/]/).pop(), path })).filter(plays)); else if (m.do === 'go') doing.go(m.id, true); else if (m.do === 'drop') doing.drop(m.ids); else doing[m.do]?.();
  }
  /** 목록을 고른 자리(창 안이나 떼어 낸 창)에 보인다 */
  function place() { const yes = shown(); side.hidden = !yes || out(); press('list', yes); if (yes && out() && here) wins.open(heard); else wins?.close(); drawList(); }
  const showList = (yes = !shown()) => { keep({ list: yes }); place(); view.reshape(); if (!yes) root.focus({ preventScroll: true }); };
  const append = (got) => { const n = view.list().length; view.add(got); drawList(); buttons(); if (view.list().length > n) say(`목록에 ${view.list().length - n}개를 더했습니다`); };
  async function add() { const got = await host.pick({ exts: [...mediaExts('video'), ...mediaExts('audio')], label: '영상과 음악', title: '재생 목록에 추가', multiple: true }); if (got.length) append(got); }

  // ---------------- 메뉴 ----------------
  const on = (yes, name) => `${yes ? '✓' : ''}${esc(name)}`; // 자막과 소리의 이름은 파일에서 온 글이다
  function subMenu() {
    return [[() => subsOn(kept().subs === false), on(track >= 0 && kept().subs !== false, '자막 표시'), '', '', track < 0], ...(tracks.length > 1 ? [null, ...tracks.map((t, i) => [() => { track = i; auto = false; keep({ subs: true }); redraw(); }, on(i === track, t.label)])] : []), null,
      ...(host.pick ? [[pickSub, '자막 파일 열기…', '', 'open']] : []), [() => subShift(-0.5), '0.5초 빠르게', ',', '', track < 0], [() => subShift(0.5), '0.5초 늦게', '.', '', track < 0], [() => subShift(0), '맞춤 처음으로', '/', '', !shift], null, [() => subSize(10), '글자 크게'], [() => subSize(-10), '글자 작게']];
  }
  const abMenu = () => [[() => mark('a'), '여기를 시작으로', '['], [() => mark('b'), '여기를 끝으로', ']'], [() => mark(), '구간 반복 끄기', '\\', '', a == null]];
  function menu() {
    const r = v?.playbackRate || 1, now = view.again(), film = !music(), resume = kept().resume !== false;
    return [...(host.openDialog ? [[host.openDialog, '열기…', 'F3', 'open']] : []), [toggle, v?.paused ? '재생' : '일시 정지', 'Space', v?.paused ? 'play' : 'pause'], [stop, '정지', '', 'stop'], [() => step(-1), '이전', 'PgUp', 'playprev', near(-1) < 0], [() => step(1), '다음', 'PgDn', 'playnext', near(1) < 0], null,
      ...(film ? [['', '자막', '', 'subtitle', false, subMenu()]] : []),
      ...(v?.sounds?.length > 1 ? [['', '소리 언어', '', 'volume', false, v.sounds.map((s) => [() => { v.sound(s.id); say(`소리 ${s.label}`); }, on(s.on, s.label)])]] : []),
      ['', '재생', '', 'repeatpart', false, [...RATES.map((x) => [() => rate(x), on(x === r, `빠르기 ${rateText(x)}`), x === 1 ? 'Z' : '']), null, ...abMenu(), null, ...AGAIN.map(([k, t]) => [() => repeat(k), on(now === k, t)]), [mix, on(!!kept().mix, '섞어 재생')], null, [() => { keep({ resume: !resume }); say(resume ? '이어 보기 끔' : '이어 보기 켬'); }, on(resume, '이어 보기')]]],
      ['', '← → 옮기기', '', 'playnext', false, STRIDES.map((n) => [() => { keep({ stride: n }); say(`← → ${n}초`); }, on(n === stride(), `${n}초`)])],
      ...(film ? [['', '화면 비율', '', 'fitpage', false, RATIOS.map(([k, t]) => [() => setRatio(k, t), on(k === ratio, t)])]] : []), null,
      ...(host.save && film ? [[shot, '화면 캡처…', 'Ctrl+E', 'capture']] : []), ...(host.pin ? [['', '항상 위', '', 'pin', false, pinMenu()]] : []), [() => showList(), on(shown(), '재생 목록'), 'F6', 'playlist'], ...(wins ? [[move, on(out(), '재생 목록을 창으로 떼기'), '', 'popout']] : []), [showInfo, on(infoOn, '재생 정보'), 'Tab', 'info'], ...(film ? [[() => view.full(), on(view.wide(), '전체 화면'), 'Enter', 'fullscreen']] : []), ...view.more()];
  }
  const open = (list, x, y, owner) => host.menu?.(list, x, y, { back: () => root.focus({ preventScroll: true }), owner });
  const under = (act, list) => { const r = D(act).getBoundingClientRect(); open(list, r.left, r.top, D(act)); };

  // ---------------- 단추와 글쇠 ----------------
  const ACT = { play: toggle, stop, mix, again: () => repeat(AGAIN[(AGAIN.findIndex((x) => x[0] === view.again()) + 1) % AGAIN.length][0]), prev: () => step(-1), next: () => step(1), mute, subs: () => under('subs', subMenu()), ab: () => under('ab', abMenu()), shot, pin: () => under('pin', pinMenu()), list: () => showList(), more: () => under('more', menu()), full: () => view.full() };
  bar.addEventListener('click', (e) => { const x = e.target.closest('[data-d]'); if (x) { ACT[x.dataset.d](); if (e.detail && !document.querySelector('.od-menu')) root.focus({ preventScroll: true }); } });
  seekBar.addEventListener('pointerdown', () => { dragging = true; }); seekBar.addEventListener('input', () => { if (v?.duration) { v.currentTime = (seekBar.value / 1000) * v.duration; paintSeek(); } });
  for (const n of ['change', 'pointerup', 'pointercancel']) seekBar.addEventListener(n, () => { dragging = false; });
  for (const x of [seekBar, vol]) x.addEventListener('pointerup', () => root.focus({ preventScroll: true }));
  $('.omd-track').addEventListener('pointermove', (e) => { const r = seekBar.getBoundingClientRect(), k = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); tip.hidden = !v?.duration; tip.textContent = clockText(k * (v?.duration || 0)); tip.style.left = `${k * 100}%`; });
  $('.omd-track').addEventListener('pointerleave', () => { tip.hidden = true; });
  vol.addEventListener('input', () => { if (v) { v.muted = false; v.volume = +vol.value; } });
  const CODE = { KeyM: mute, KeyZ: () => rate(1), KeyX: () => faster(-1), KeyC: () => faster(1), BracketLeft: () => mark('a'), BracketRight: () => mark('b'), Backslash: () => mark(), Comma: () => subShift(-0.5), Period: () => subShift(0.5), Slash: () => subShift(0) };
  const KEY = { ' ': toggle, ArrowUp: () => louder(0.05), ArrowDown: () => louder(-0.05), Home: () => to(0), End: () => to(1e9), PageUp: () => step(-1), PageDown: () => step(1), F6: () => showList() };
  /** 이 글쇠가 하는 일. 없으면 null */
  function key(e) {
    if (e.ctrlKey || e.metaKey || e.shiftKey) {
      const far = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0; if (far) return () => seek(far * (e.shiftKey ? 60 : 30));
      return !e.shiftKey && e.code === 'KeyE' && host.save && !music() ? shot : null;
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') return () => seek((e.key === 'ArrowLeft' ? -1 : 1) * stride());
    return KEY[e.key] || CODE[e.code] || null; // 한글 입력 상태에서도 글쇠 자리로
  }
  /** 화면의 빈 곳을 잡고 끌면 창이 옮겨진다. 조금 움직인 뒤에 시작해야 두 번 누르기가 산다 */
  function grab(s) {
    let from = null;
    stage.addEventListener('pointerdown', (e) => { from = e.button || e.pointerType === 'touch' || view.wide() || e.target.closest('button, input, a, .omv-say') ? null : [e.clientX, e.clientY]; }, s);
    stage.addEventListener('pointermove', (e) => { if (from && !(e.buttons & 1)) from = null; if (from && Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 5) { from = null; host.drag(); } }, s);
    for (const n of ['pointerup', 'pointercancel']) stage.addEventListener(n, () => { from = null; }, s);
  }
  const buttons = () => { D('prev').disabled = beside(-1) < 0; D('next').disabled = beside(1) < 0; const x = AGAIN.find((y) => y[0] === view.again()); look('again', x[2], `반복: ${x[1]}`); press('again', x[0]); press('mix', kept().mix); };

  return {
    /** 영상이 붙어 있다 */
    get on() { return !!v; },
    bar, side, key, listKey: ui.key, menu, open, subFile, append, showInfo,
    /** 다음 영상으로. 마지막이면 첫 영상으로 돌아간다 */
    onward() { const n = near(1), first = kept().mix && order ? indexOf(order[0]) : view.list().findIndex(plays); if (n >= 0) view.go(n); else if (first !== view.at()) view.go(first); else { to(0); v?.play().catch(() => {}); } },
    /** 새 영상이나 소리를 붙인다. card: 음악의 제목과 커버를 보이는 칸 */
    attach(video, it, card = null) {
      this.detach(); const my = ++turn; v = video; item = it; face = card; $('.omd-marks').replaceChildren(); view.again(again[music() ? 'audio' : 'video']); tracks = []; track = -1; auto = false; shift = 0; a = b = null; drawn = '';
      subs = el('div', 'omd-subs'); subs.setAttribute('aria-live', 'off'); subs.style.setProperty('--sub', (kept().subSize || 100) / 100); osd = el('div', 'omd-osd', { hidden: true }); osd.setAttribute('role', 'status'); info = el('dl', 'omd-info', { hidden: true }); stage.append(subs, info, osd);
      off = new AbortController(); const s = { signal: off.signal }, onv = (n, f) => v.addEventListener(n, f, s);
      onv('mediakey', (e) => ({ play: () => { if (v.paused) toggle(); }, pause: () => v.pause(), stop, next: () => step(1), prev: () => step(-1) })[e.detail]?.());
      onv('timeupdate', () => { time(); drawSubs(); if (Math.abs(v.currentTime - saved) > 5) { saved = v.currentTime; remember(); } });
      onv('play', () => { look('play', 'pause', '일시 정지 (Space)'); requestAnimationFrame(tick); hold(); }); onv('pause', () => { look('play', 'play', '재생 (Space)'); remember(); hold(); });
      const loud = () => { vol.value = v.muted ? 0 : v.volume; vol.style.setProperty('--at', `${vol.value * 100}%`); look('mute', v.muted || !v.volume ? 'mute' : 'volume', v.muted ? '소리 켜기 (M)' : '소리 끄기 (M)'); }; onv('volumechange', loud); loud();
      onv('durationchange', () => { time(); drawAb(); }); onv('seeked', () => { time(); drawSubs(); });
      onv('loadedmetadata', () => {
        drawMarks();
        if (v.subs?.length) { tracks.push(...v.subs.map((s) => ({ inner: s.id, label: s.label, ko: s.ko, cues: [] }))); choose(); }
        if (ratio) shape();
        const t = kept().resume !== false && v.duration >= LONG ? watched(it.path) : 0;
        if (t && t < v.duration) { v.currentTime = t; say(`${clockText(t)}부터 이어서 재생`, ['처음부터', () => to(0)]); }
      });
      // 한 번 눌러도 멈추지 않는다(2027-01-01 주인이 정함). 두 번 누르면 전체 화면
      onv('click', () => root.focus({ preventScroll: true })); onv('dblclick', () => { if (!music()) view.full(); });
      if (host.drag) grab(s);
      stage.addEventListener('wheel', (e) => { e.preventDefault(); if (e.deltaY) louder(e.deltaY < 0 ? 0.05 : -0.05); }, { ...s, passive: false });
      const ro = new ResizeObserver(() => { if (my !== turn) return; root.classList.toggle('narrow', music() && root.clientWidth <= 640); shape(); }); ro.observe(stage); s.signal.addEventListener('abort', () => ro.disconnect());
      $('.omd-name').textContent = $('.omd-name').title = it.name; look('play', 'play', '재생 (Space)'); press('pin', pinned); press('ab', false); redraw(); drawAb(); time(); buttons(); shape(); hold(); place(); drawInfo(); if (!music()) besideSubs();
    },
    /** 목록이 바뀌었다(같은 폴더의 것을 읽었다) */
    listed() { drawList(); buttons(); },
    detach() { if (!v) return; remember(); off.abort(); turn++; clearTimeout(osdTimer); clearTimeout(infoTimer); clearTimeout(markTimer); face = null; stage.classList.remove('told'); subs.remove(); osd.remove(); info.remove(); v = subs = osd = info = item = null; if (pinned === 'play') hold(); },
    /** 이 영상을 보고 있는지. 창을 다른 일에 쓰는 동안은 항상 위를 풀고 떼어 낸 목록을 닫는다 */
    seen(yes) { if (here === yes) return; here = yes; hold(); if (yes && v) place(); else if (!yes) wins?.close(); },
  };
}
