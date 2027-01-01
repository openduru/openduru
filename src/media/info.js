// 재생 정보: 영상 위에 겹쳐 보이는 표. mpv가 준 값(src-tauri/src/mpv.rs의 INFO)이나 브라우저가 아는 것을 줄로 바꾼다. 화면을 모른다.
import { clockText } from './subs.js';

const CODEC = { hevc: 'HEVC(H.265)', h264: 'H.264', av1: 'AV1', vp9: 'VP9', vp8: 'VP8', mpeg4: 'MPEG-4', mpeg2video: 'MPEG-2', mpeg1video: 'MPEG-1', wmv3: 'WMV9', vc1: 'VC-1', aac: 'AAC', ac3: '돌비(AC-3)', eac3: '돌비(E-AC-3)', dts: 'DTS', truehd: '돌비 TrueHD', mp3: 'MP3', opus: 'Opus', vorbis: 'Vorbis', flac: 'FLAC', alac: 'ALAC', wmav1: 'WMA', wmav2: 'WMA', wmapro: 'WMA Pro', wmalossless: 'WMA 무손실', amr_nb: 'AMR', amr_wb: 'AMR-WB', pcm: 'PCM' };
const COLOR = { 'bt.2020': 'BT.2020', 'bt.2020-ncl': 'BT.2020', 'bt.709': 'BT.709', 'bt.601': 'BT.601', 'bt.601-525': 'BT.601', 'bt.601-625': 'BT.601', 'display-p3': 'P3' }, HDR = { hlg: 'HDR(HLG)', pq: 'HDR(PQ)' };
const ROOM = { 1: '모노', 2: '스테레오', 6: '5.1', 8: '7.1' };
const n = (v) => { const x = Number(v); return v != null && v !== '' && Number.isFinite(x) ? x : null; };
const join = (...a) => a.filter(Boolean).join(' · '), codec = (s) => (s ? CODEC[s.replace(/^pcm_.*/, 'pcm')] || s.toUpperCase() : '');
const fps = (v) => (v ? `${+v.toFixed(2)}fps` : ''), rate = (v) => (!v ? '' : v >= 1e6 ? `${+(v / 1e6).toFixed(1)}Mbps` : `${Math.round(v / 1000)}kbps`);

/** 음악 창에 적는 한 줄: AAC · 256kbps · 48kHz · 스테레오 */
export function soundText(raw) {
  const r = raw || {}, hz = n(r['audio-params/samplerate']), ch = n(r['audio-params/channel-count']);
  return join(codec(r['audio-codec-name']), rate(n(r['audio-bitrate'])), hz ? `${+(hz / 1000).toFixed(1)}kHz` : '', ch ? ROOM[ch] || `${ch}채널` : '');
}
/** 재생 막대에 적는 짧은 표시: ['GPU', 'HEVC', 'HDR', 'AAC'] */
export function marks(raw) {
  const r = raw || {}, hw = r['hwdec-current'], short = (s) => codec(s).replace(/\(H\.265\)|^돌비\((.+)\)$/, '$1');
  return [hw && hw !== 'no' ? 'GPU' : '', short(r['video-format']), HDR[r['video-params/gamma']] ? 'HDR' : '', short(r['audio-codec-name'])].filter(Boolean);
}

/** raw: 이름 → 글. now: { name, at, length, w, h, seen, lost }(어느 재생기든 아는 것) → [[이름, 값, 눈여겨볼 것인지]] */
export function infoRows(raw, now) {
  const r = raw || {}, frame = n(r['estimated-frame-number']), all = n(r['estimated-frame-count']), w = n(r['video-params/w']) || now.w, h = n(r['video-params/h']) || now.h;
  const hw = r['hwdec-current'], hdr = HDR[r['video-params/gamma']], out = r['video-target-params/gamma'], bits = /(?:p0|p)(10|12|16)(?:le|be)?$/.exec(r['video-params/hw-pixelformat'] || r['video-params/pixelformat'] || '')?.[1];
  const late = n(r['frame-drop-count']), slow = n(r['decoder-frame-drop-count']), lost = raw ? (late || 0) + (slow || 0) : now.lost, sync = n(r.avsync), ch = n(r['audio-params/channel-count']), hz = n(r['audio-params/samplerate']);
  const real = n(r['estimated-vf-fps']), wide = n(r['osd-width']), high = n(r['osd-height']), show = n(r['display-fps']) || n(r['estimated-display-fps']);
  return [
    ['파일', now.name],
    ['재생', join(`${clockText(now.at)} / ${clockText(now.length)}${now.length ? ` (${Math.floor((now.at / now.length) * 100)}%)` : ''}`, frame != null && all ? `프레임 ${frame} / ${all}` : '')],
    ['영상', join(codec(r['video-format']), w && h ? `${w}×${h}` : '', fps(n(r['container-fps'])), rate(n(r['video-bitrate'])))],
    ['색', join(COLOR[r['video-params/primaries']] || '', bits ? `${bits}비트` : '', hdr ? (out && !HDR[out] ? `${hdr}를 SDR로 바꿈` : hdr) : '')],
    ['영상 풀기', raw ? (hw && hw !== 'no' ? `그래픽 장치(${hw.replace(/-copy$/, '').toUpperCase()})` : 'CPU') : ''],
    ['화면', join(wide && high ? `${wide}×${high}` : '', show ? `${Math.round(show)}Hz` : '', real ? `실제 ${fps(real)}` : '')],
    ['놓친 프레임', lost == null ? '' : raw && lost ? `${lost} (풀기 ${slow || 0} · 표시 ${late || 0})` : String(lost), lost > 0],
    ['소리', join(codec(r['audio-codec-name']), hz ? `${+(hz / 1000).toFixed(1)}kHz` : '', ch ? ROOM[ch] || `${ch}채널` : '', rate(n(r['audio-bitrate'])))],
    ['소리와 영상 차이', sync == null ? '' : `${Math.round(sync * 1000)}ms`, Math.abs(sync || 0) > 0.1],
  ].filter((x) => x[1]);
}
