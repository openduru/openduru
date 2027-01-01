// 윈도우 앱의 영상과 소리 재생기(mpv). <video>처럼 쓰는 칸을 만든다: 재생 막대(deck.js)와 보기(view.js)는 어느 재생기인지 거의 몰라도 된다.
// 그림은 앱 창의 맨 아래에 그려지고(src-tauri/src/mpv.rs), 이 칸의 자리만 비쳐 보인다.
const LANG = { ko: '한국어', kor: '한국어', en: '영어', eng: '영어', ja: '일본어', jpn: '일본어', zh: '중국어', chi: '중국어', zho: '중국어', fr: '프랑스어', fre: '프랑스어', fra: '프랑스어', de: '독일어', ger: '독일어', deu: '독일어', es: '스페인어', spa: '스페인어' };
/** 줄기 목록 → 메뉴에 보일 것 [{ id, label, ko, on }] */
export function trackNames(list, type) {
  return (list || []).filter((t) => t.type === type).map((t, i) => {
    const lang = LANG[(t.lang || '').toLowerCase().split('-')[0]] || t.lang || '', label = [lang, t.title].filter(Boolean).join(' · ') || `${type === 'sub' ? '자막' : '소리'} ${i + 1}`;
    return { id: t.id, label, ko: lang === '한국어' || /한국|한글|korean/i.test(t.title || ''), on: !!t.selected };
  });
}

/** 이 창에서 비치는 칸. 하나뿐이다 */
let clear = null;
const glass = (el, on) => { if (on) clear = el; else if (clear === el) clear = null; document.documentElement.classList.toggle('glass', !!clear); };

/** 소리 막대의 색을 #rrggbb로. 움직임을 줄이라고 한 기기에서는 그리지 않는다(null) */
function barColors() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return null;
  const s = getComputedStyle(document.documentElement), g = document.createElement('canvas').getContext('2d'), hex = (n) => { g.fillStyle = '#000000'; g.fillStyle = s.getPropertyValue(n).trim(); return g.fillStyle; };
  return { bar: hex('--accent'), back: hex('--bg') };
}

/** call(명령, 값), Channel: Tauri의 것. music: 소리 파일(그림 자리에 막대를 그린다). 열지 못하면 던진다('none' 파일 없음, 'mpv' 재생기 없음) */
export async function mpvPlayer(path, { call, Channel, volume = 1, muted = false, music = false }) {
  const el = Object.assign(document.createElement('div'), { className: 'omv-play omv-mpv' });
  const st = { paused: true, muted, volume, rate: 1, loop: false, t: 0, at: 0, duration: NaN, ended: false, ready: 0, w: 0, h: 0, shown: true, closed: false };
  let id = null, seeking = null, next = null, place = '', timer = 0, early = [];
  const tell = (n) => queueMicrotask(() => { if (!st.closed) el.dispatchEvent(new Event(n)); });
  const set = (what, value) => { if (id != null && !st.closed) call('mpv_set', { id, what, value }).catch((e) => console.warn('mpv', what, e)); };
  const now = () => { if (seeking != null) return next ?? seeking; const t = st.paused || !st.ready ? st.t : st.t + Math.min(0.5, (performance.now() - st.at) / 1000 * st.rate); return st.duration ? Math.min(t, st.duration) : t; };
  const clock = (t) => { st.t = t; st.at = performance.now(); };
  function seek(t) { // 막대를 끌 때는 앞의 것이 끝난 뒤 마지막 자리로만 간다
    st.ended = false; clock(t); if (seeking != null) { next = t; return; } seeking = t; set('seek', t);
  }
  function heard([k, v]) {
    if (st.closed) return;
    if (k === 'time-pos') { if (seeking == null) { clock(v); tell('timeupdate'); } }
    else if (k === 'duration') { if (st.duration !== v) { st.duration = v; tell('durationchange'); } }
    else if (k === 'pause') { if (st.ready && st.paused !== v) { clock(now()); st.paused = v; tell(v ? 'pause' : 'play'); } }
    else if (k === 'eof-reached') { if (v && st.ready && !st.ended && seeking == null) { st.ended = true; clock(st.duration || st.t); if (!st.paused) { st.paused = true; tell('pause'); } tell('timeupdate'); tell('ended'); } }
    else if (k === 'seeked') { const more = next; next = null; seeking = null; if (more != null) seek(more); else { clock(v); tell('seeked'); } }
    else if (k === 'loaded') {
      const pic = v.tracks?.find((t) => t.type === 'video' && t.selected && !t.albumart); st.w = pic?.['demux-w'] || 0; st.h = pic?.['demux-h'] || 0; if (/^(90|270)$/.test(pic?.['demux-rotation'])) [st.w, st.h] = [st.h, st.w];
      st.duration = v.duration || NaN; el.subs = trackNames(v.tracks, 'sub'); el.sounds = trackNames(v.tracks, 'audio'); el.tags = v.tags || {}; if (music) tune(v.tracks); else begin();
    } else if (k === 'key') el.dispatchEvent(new CustomEvent('mediakey', { detail: v })); // 자판의 재생 단추, 윈도우 소리 조절 창
    else if (k === 'fail') { stop(); el.dispatchEvent(new Event('error')); }
  }
  function begin() { if (st.closed) return; st.ready = 4; put(); tell('loadedmetadata'); tell('durationchange'); }
  /** 소리: 커버를 먼저 꺼내고 막대를 켠 뒤에 재생한다. 막대를 켜면 커버 줄기는 쓸 수 없다 */
  async function tune(tracks) {
    if (tracks?.some((t) => t.albumart && t.selected)) for (let i = 0; i < 8 && !el.cover && !st.closed; i++) { try { el.cover = new Blob([await call('mpv_shot', { id })], { type: 'image/png' }); } catch { await new Promise((ok) => { setTimeout(ok, 60); }); } }
    if (st.closed) return; const c = barColors(); el.bars = !!c && !!(await call('mpv_set', { id, what: 'bars', value: c }).catch(() => false)); if (st.closed) return;
    clock(0); begin(); if (!st.paused) set('pause', false);
  }
  // 밝은 화면과 어두운 화면을 바꾸면 막대의 색도 따라간다
  const dress = music ? new MutationObserver(() => { const c = el.bars && st.ready && barColors(); if (c) set('bars', c); }) : null; dress?.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  /** 이 칸의 자리를 알린다. 영상이 준비되기 전과 다른 탭을 볼 때는 숨긴다 */
  function put() {
    if (id == null || st.closed) return; const r = el.getBoundingClientRect(), k = window.devicePixelRatio || 1, on = st.shown && st.ready > 0 && r.width > 0 && r.height > 0;
    const inset = [r.left, r.top, innerWidth - r.right, innerHeight - r.bottom].map((n) => Math.max(0, Math.round(n * k))), bar = on && el.closest('.omv.wide')?.querySelector('.omd')?.getBoundingClientRect(), under = bar && bar.top < r.bottom ? Math.round((r.bottom - bar.top) / r.height * 100) : 0, key = on ? [...inset, under].join() : ''; if (key === place) return; place = key;
    if (on) set('sub-pos', 100 - under); else glass(el, false); call('mpv_place', { id, inset, shown: on }).then(() => { if (on && place && !st.closed) glass(el, true); }, () => {});
  }
  const ro = new ResizeObserver(put); ro.observe(el); window.addEventListener('resize', put); timer = setInterval(put, 400); // 크기는 그대로인데 자리만 옮겨 간 것도 따라간다
  function stop() { if (st.closed) return; st.closed = true; ro.disconnect(); dress?.disconnect(); window.removeEventListener('resize', put); clearInterval(timer); glass(el, false); if (id != null) call('mpv_close', { id }).catch(() => {}); }

  const prop = (name, get, put2) => Object.defineProperty(el, name, { get, set: put2, configurable: true });
  prop('currentTime', now, seek); prop('duration', () => st.duration); prop('paused', () => st.paused); prop('ended', () => st.ended); prop('readyState', () => st.ready); prop('videoWidth', () => st.w); prop('videoHeight', () => st.h);
  prop('volume', () => st.volume, (v) => { st.volume = Math.max(0, Math.min(1, v)); set('volume', st.volume * 100); tell('volumechange'); });
  prop('muted', () => st.muted, (v) => { if (st.muted === !!v) return; st.muted = !!v; set('mute', st.muted); tell('volumechange'); });
  prop('playbackRate', () => st.rate, (v) => { if (v === st.rate) return; clock(now()); st.rate = v; set('speed', v); tell('ratechange'); });
  prop('loop', () => st.loop, (v) => { st.loop = !!v; set('loop', st.loop); });
  prop('src', () => path, () => {});
  Object.assign(el, {
    subs: [], sounds: [], tags: {}, cover: null, bars: false, getAttribute: (n) => (n === 'src' ? path : Element.prototype.getAttribute.call(el, n)),
    async play() { if (st.closed || !st.paused) return; if (st.ended) seek(0); clock(now()); st.paused = false; if (st.ready || !music) set('pause', false); tell('play'); },
    pause() { if (st.closed || st.paused) return; clock(now()); st.paused = true; set('pause', true); tell('pause'); },
    /** <video>는 주소를 지우고 load를 부르면 끝난다 */
    load: stop,
    /** 이 탭을 보고 있는지 */
    show(on) { st.shown = on; put(); },
    /** 화면 비율: ''(원래) · 수 · 'cover' · 'fill' */
    look(r) { set('aspect', typeof r === 'number' ? r : null); set('cover', r === 'cover'); set('fill', r === 'fill'); },
    /** 안에 든 자막 고르기. null이면 끈다 */
    inner(n, delay = 0, scale = 1) { set('sub', n); if (n != null) { set('sub-delay', delay); set('sub-scale', scale); } },
    sound(n) { for (const s of el.sounds) s.on = s.id === n; set('audio', n); },
    /** 재생 정보에 쓸 값들(이름 → 글) */
    info: () => call('mpv_info', { id }),
    shot: async () => new Uint8Array(await call('mpv_shot', { id })),
  });
  const on = new Channel(); on.onmessage = (m) => { if (early) early.push(m); else heard(m); };
  try { id = await call('mpv_open', { path, volume, muted, on }); } catch (e) { stop(); throw e; }
  setTimeout(() => { const l = early; early = null; l.forEach(heard); }); // 보기가 듣기 시작한 뒤에 알린다
  return el;
}
