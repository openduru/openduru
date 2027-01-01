// 안드로이드의 소리 재생기. 재생은 앱(src-tauri/android/DuruSound.kt)이 하고, 여기는 <audio>처럼 생긴 칸과 단추만 둔다.
// 보기(src/media/view.js)가 <audio>와 똑같이 쓸 수 있게 같은 이름의 속성과 알림을 낸다.
import { icon } from '../ui/icons.js';
import { hear, putCopy } from './native.js';

let turns = 0, now = null; // now: 지금 앱이 재생하는 칸
hear.sound = (v) => { if (now && v.turn === now.turn) now.hear(v); };

/** 1/1000초 → 3:05, 1:02:03 */
export const clock = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)), p = (n) => String(n).padStart(2, '0'), h = Math.floor(s / 3600); return h ? `${h}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}` : `${Math.floor(s / 60)}:${p(s % 60)}`; };

export function soundPlayer(name, bridge = window.DuruAndroid) {
  const el = document.createElement('div'); el.className = 'omv-play omv-own'; el.setAttribute('role', 'group'); el.setAttribute('aria-label', '소리 조절');
  el.innerHTML = `<input type="range" min="0" max="1000" value="0" aria-label="재생 자리" disabled><div class="omv-time"><span>0:00</span><span>0:00</span></div>
    <div class="omv-keys"><button type="button" data-k="back" aria-label="10초 되감기">${icon('rewind', 28)}<span>10초</span></button><button type="button" class="primary" data-k="play" aria-label="재생">${icon('play', 32)}</button><button type="button" data-k="on" aria-label="10초 건너뛰기">${icon('skip', 28)}<span>10초</span></button></div>`;
  const bar = el.querySelector('input'), [here, whole] = el.querySelectorAll('.omv-time span'), key = el.querySelector('[data-k=play]');
  let id = null, mine = false, length = 0, paused = true, want = false, rate = 1, loop = false, near = [false, false], at = 0, timer = 0, held = false;
  const fire = (type) => el.dispatchEvent(new Event(type)), own = () => now === el;
  const set = () => { if (own() && id) bridge.soundSet(rate, loop, ...near); };
  const paint = () => { if (!held) { bar.value = String(length ? Math.round((at / length) * 1000) : 0); here.textContent = clock(at); } whole.textContent = clock(length); };
  const look = () => { key.innerHTML = icon(paused ? 'play' : 'pause', 32); key.setAttribute('aria-label', paused ? '재생' : '멈춤'); clearInterval(timer); if (!paused) timer = setInterval(() => { if (!el.isConnected) { clearInterval(timer); return; } at = bridge.soundAt(); paint(); fire('timeupdate'); }, 500); };
  const still = (on) => { if (paused === on) return; paused = on; look(); fire(on ? 'pause' : 'play'); };
  const unload = () => { if (own()) { now = null; bridge.soundDo('unload'); } if (mine && id) bridge.unshelve(id); id = null; mine = false; length = at = 0; clearInterval(timer); paused = true; };
  /** 앱이 올려 둔 것은 표로, 메모리에 있는 것(압축 파일 안, 우리 엔진이 푼 WAV)은 앱의 임시 폴더에 써서 넘긴다 */
  async function load(url) {
    unload(); const turn = el.turn = ++turns; now = el;
    try {
      let to = /\/duru-media\/([^/?]+)$/.exec(url)?.[1];
      if (!to) { const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer()); if (el.turn !== turn) return; to = bridge.shelveCopy(await putCopy(bytes, 'sound', bridge)); if (el.turn !== turn) { bridge.unshelve(to); return; } mine = true; }
      id = to; bridge.soundLoad(turn, id, name, want); set();
    } catch (e) { console.warn('소리', e); if (el.turn === turn) fire('error'); }
  }
  el.hear = ({ what, length: n }) => {
    if (n) length = n;
    if (what === 'ready') { bar.disabled = false; at = 0; paint(); fire('loadedmetadata'); }
    if (what === 'play') still(false);
    if (what === 'pause') { at = bridge.soundAt(); paint(); still(true); want = false; }
    if (what === 'ended') { at = length; paint(); want = false; still(true); fire('ended'); }
    if (what === 'error') { id = null; length = 0; still(true); fire('error'); }
    if (what === 'next') el.onstep?.(1); if (what === 'prev') el.onstep?.(-1);
  };
  bar.addEventListener('input', () => { held = true; here.textContent = clock((Number(bar.value) / 1000) * length); });
  bar.addEventListener('change', () => { held = false; el.currentTime = (Number(bar.value) / 1000) * (length / 1000); });
  el.addEventListener('click', (e) => { const k = e.target.closest('[data-k]')?.dataset.k; if (k === 'play') { if (paused) el.play(); else el.pause(); } else if (k) { el.currentTime = Math.max(0, Math.min(length / 1000, bridge.soundAt() / 1000 + (k === 'back' ? -10 : 10))); } });
  const prop = (k, get, put) => Object.defineProperty(el, k, { get, set: put, configurable: true });
  prop('localName', () => 'audio'); prop('paused', () => paused); prop('duration', () => (length ? length / 1000 : NaN)); prop('readyState', () => (length ? 4 : 0));
  prop('currentTime', () => (own() ? bridge.soundAt() : at) / 1000, (s) => { at = Math.round(s * 1000); if (own() && length) bridge.soundSeek(at); paint(); });
  prop('playbackRate', () => rate, (v) => { rate = v; set(); fire('ratechange'); }); prop('loop', () => loop, (v) => { loop = !!v; set(); });
  prop('volume', () => 1, () => {}); prop('muted', () => false, () => {}); // 크기는 기기의 단추로
  prop('src', () => el.getAttribute('src') || '', (u) => { el.setAttribute('src', u); load(u); });
  el.play = async () => { want = true; if (!length) return; if (at >= length - 200) el.currentTime = 0; bridge.soundDo('play'); };
  el.pause = () => { want = false; if (own() && id) bridge.soundDo('pause'); if (!paused) still(true); };
  el.load = () => { if (!el.hasAttribute('src')) { el.turn = ++turns; unload(); } };
  el.nearby = (before, after) => { if (near[0] === before && near[1] === after) return; near = [before, after]; set(); };
  return el;
}
