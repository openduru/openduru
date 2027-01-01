// 소리 도구의 셈: 시각 읽기, 조용한 곳 찾기, 조각 나누기, 만들 소리의 꼴
export const SOUND = /\.(mp3|wav|m4a|aac|ogg|oga|opus|flac|wma|aiff?|mka|weba)$/i;
/** 소리만 뽑아 쓸 수 있는 동영상까지 */
export const SOUND_EXTS = ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'flac', 'aif', 'aiff', 'mka', 'weba', 'wma', 'mp4', 'm4v', 'mov', 'webm', 'mkv'];
export const canSound = (name) => SOUND_EXTS.includes((/\.([^.]+)$/.exec(name)?.[1] || '').toLowerCase());
const PEAKS = 100; // 엔진이 1초에 주는 물결 수
export const LEAST = 0.05, LEVEL = -16;

/** 83.4 → '1:23.4', 3723 → '1:02:03.0' */
export function clock(s, tenth = true) {
  const n = Math.max(0, tenth ? Math.round(s * 10) / 10 : Math.round(s)), h = Math.floor(n / 3600), m = Math.floor(n / 60) % 60, x = n - h * 3600 - m * 60;
  const sec = tenth ? x.toFixed(1).padStart(4, '0') : String(Math.round(x)).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}
/** '1:23.4', '83.4', '1분 23초' → 83.4. 읽을 수 없으면 null */
export function seconds(text) {
  const t = String(text).trim().replace(/\s+/g, ''), k = /^(?:(\d+)시간)?(?:(\d+)분)?(?:(\d+(?:\.\d+)?)초?)?$/.exec(t);
  if (k && t && !t.includes(':')) return Number(k[1] || 0) * 3600 + Number(k[2] || 0) * 60 + Number(k[3] || 0);
  if (!/^\d+(:\d{1,2}){1,2}(\.\d+)?$/.test(t)) return null;
  return t.split(':').reduce((n, x) => n * 60 + Number(x), 0);
}
/** 앞뒤의 조용한 곳을 뺀 자리 → [처음, 끝]. 모두 조용하면 null */
export function loudPart(peaks, from, to) {
  const a = Math.floor(from * PEAKS), b = Math.min(peaks.length, Math.ceil(to * PEAKS)); let top = 0;
  for (let i = a; i < b; i++) top = Math.max(top, peaks[i]);
  const least = Math.max(3, top * 0.04); // 가장 큰 소리보다 28dB쯤 작으면 조용한 것으로 본다
  let i = a, j = b - 1; if (top <= 3) return null;
  while (i < j && peaks[i] < least) i++;
  while (j > i && peaks[j] < least) j--;
  return [Math.max(from, i / PEAKS - 0.1), Math.min(to, (j + 1) / PEAKS + 0.2)]; // 첫소리와 여운이 잘리지 않게 조금 남긴다
}
/** 물결 그림에 쓸 값: 폭 n칸에 한 칸씩 가장 큰 소리(0~1) */
export function columns(peaks, n) {
  const out = new Float32Array(n), k = peaks.length / n;
  for (let i = 0; i < n; i++) { let t = 0; for (let j = Math.floor(i * k), e = Math.max(j + 1, Math.floor((i + 1) * k)); j < e; j++) t = Math.max(t, peaks[j] || 0); out[i] = t / 255; }
  return out;
}
/** 조각을 at초(파일 안의 자리)에서 둘로. 너무 짧아지면 null */
export function split(clip, at) {
  if (at - clip.from < LEAST || clip.to - at < LEAST) return null;
  return [{ ...clip, to: at, fadeOut: 0 }, { ...clip, from: at, fadeIn: 0 }];
}
/** 자르는 자리를 바꾼다. 서로 지나치지 않고 파일 밖으로 나가지 않게 */
export function trim(clip, side, t) {
  if (side === 'from') clip.from = Math.min(Math.max(0, t), clip.to - LEAST); else clip.to = Math.max(Math.min(clip.src.seconds, t), clip.from + LEAST);
  return clip;
}
/** 크기 맞추기까지 셈한 dB */
export const gainOf = (clip, even) => Math.max(-30, Math.min(30, (clip.gain || 0) + (even && clip.src.loud != null ? Math.max(-20, Math.min(20, LEVEL - clip.src.loud)) : 0)));
/** 만들 소리의 빠르기와 줄 수. 모두 같으면 그대로 두어 바꾸는 일이 없게 한다 */
export function shape(clips, mp3) {
  const rates = clips.map((c) => c.src.rate), top = Math.max(...rates), ok = [8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000];
  const rate = rates.every((r) => r === top) && (!mp3 || ok.includes(top)) && top <= 192000 ? top : top >= 48000 ? 48000 : 44100;
  return { rate, channels: clips.some((c) => c.src.channels > 1) ? 2 : 1 };
}
/** 파일에서 읽지 못한 부분이 있는지. 파일 끝의 몇 백분의 일 초는 멀쩡한 파일에서도 어긋난다 */
export const hurt = (src) => !!src.broken || (src.missing || 0) >= 0.2;
export const hurtText = (src) => (!hurt(src) ? '' : src.missing >= 0.2 ? `읽지 못한 부분 ${clock(src.missing)}` : '중간까지만 읽음');
/** 저장하기 전에 알릴 것 → 줄마다 하나. 없으면 빈 배열. clips: 목록에 있는 모두 */
export function lossOf(clips) {
  const seen = new Set(), out = [];
  for (const c of clips) {
    if (c.bad) out.push(`${c.src.name}: 저장에서 제외`);
    else if (hurt(c.src) && !seen.has(c.src)) { seen.add(c.src); out.push(`${c.src.name}: ${hurtText(c.src)}`); }
  }
  return out;
}
/** 엔진에 넘길 일감 */
export function job(clips, { even = false, kbps = 192, gap = 0, start = 0 } = {}) {
  const pieces = clips.map((c) => ({ key: c.src.key, from: c.from, to: c.to, gain: gainOf(c, even), fadeIn: c.fadeIn || 0, fadeOut: c.fadeOut || 0 }));
  return { pieces, ...shape(clips, kbps > 1), kbps, gap, start };
}
/** 만든 소리의 길이(초). 엔진과 같은 셈 */
export function total(clips, gap) {
  const len = clips.map((c) => c.to - c.from);
  return len.reduce((n, l, i) => n + l + (i ? (gap >= 0 ? gap : -Math.min(-gap, len[i - 1] / 2, l / 2)) : 0), 0);
}
/** WAV로 만들 때의 크기(바이트). 만들기 전에 안다 */
export const wavSize = (clips, gap) => { const s = shape(clips, false); return 44 + Math.ceil(total(clips, gap) * s.rate) * s.channels * 2; };
/** 만든 WAV는 메모리에 한 번 다 담는다. 여기까지만 만든다(형식의 끝은 4GB) */
export const WAV_MOST = 2 * 1073741824 - 65536;
/** 조각을 하나씩 저장할 이름. 같은 이름에는 번호를 붙인다 */
export function outNames(clips, ext) {
  const base = clips.map((c) => c.src.name.replace(/\.[^.]+$/, '')), seen = new Map();
  return base.map((b) => { const same = base.filter((x) => x === b).length > 1, n = (seen.get(b) || 0) + 1; seen.set(b, n); return `${b}${same ? ` ${n}` : ''}.${ext}`; });
}
/** 브라우저가 풀어 준 소리를 엔진이 읽을 WAV(f32)로 */
export function floatWav(chans, rate) {
  const n = chans.length, len = chans[0].length, out = new ArrayBuffer(44 + len * n * 4), v = new DataView(out), put = (at, s) => { for (let i = 0; i < 4; i++) v.setUint8(at + i, s.charCodeAt(i)); };
  put(0, 'RIFF'); v.setUint32(4, out.byteLength - 8, true); put(8, 'WAVE'); put(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 3, true); v.setUint16(22, n, true); v.setUint32(24, rate, true); v.setUint32(28, rate * n * 4, true); v.setUint16(32, n * 4, true); v.setUint16(34, 32, true); put(36, 'data'); v.setUint32(40, len * n * 4, true);
  const f = new Float32Array(out, 44); for (let c = 0; c < n; c++) { const s = chans[c]; for (let i = 0; i < len; i++) f[i * n + c] = s[i]; }
  return new Uint8Array(out);
}
