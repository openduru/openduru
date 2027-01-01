// 사진·영상·소리 보기가 여는 형식의 목록. 화면(DOM)을 모른다. 형식을 켜고 끄거나 파일에 연결하는 곳도 이 목록을 쓴다.
// how: 'browser' 브라우저 엔진이 연다 · 'photo' 운영체제의 풀개로 연다(HEIC) · 'tiff' 앱에 든 풀개로 연다
//      'sound' 소리 엔진(src/sound)이 WAV로 바꿔 들려준다 · 'no' 재생하지 못한다(까닭과 다른 길을 알려 준다)
const F = (ext, name, how = 'browser', mime = '') => ({ ext, name, how, mime });
export const MEDIA = [
  { id: 'picture', label: '사진', icon: 'picture', formats: [
    F('jpg', 'JPG', 'browser', 'image/jpeg'), F('jpeg', 'JPG', 'browser', 'image/jpeg'), F('jfif', 'JPG', 'browser', 'image/jpeg'), F('png', 'PNG', 'browser', 'image/png'),
    F('gif', 'GIF', 'browser', 'image/gif'), F('webp', 'WEBP', 'browser', 'image/webp'), F('avif', 'AVIF', 'browser', 'image/avif'), F('bmp', 'BMP', 'browser', 'image/bmp'),
    F('svg', 'SVG', 'browser', 'image/svg+xml'), F('ico', 'ICO', 'browser', 'image/x-icon'), F('heic', 'HEIC', 'photo'), F('heif', 'HEIC', 'photo'), F('tif', 'TIFF', 'tiff'), F('tiff', 'TIFF', 'tiff'),
  ] },
  { id: 'video', label: '영상', icon: 'video', formats: [
    F('mp4', 'MP4', 'browser', 'video/mp4'), F('m4v', 'MP4', 'browser', 'video/mp4'), F('mov', 'MOV', 'browser', 'video/mp4'), F('webm', 'WEBM', 'browser', 'video/webm'), F('mkv', 'MKV', 'browser', 'video/webm'), F('3gp', '3GP', 'browser', 'video/mp4'),
    F('avi', 'AVI', 'no'), F('wmv', 'WMV', 'no'), F('asf', 'WMV', 'no'), F('flv', 'FLV', 'no'), F('mpg', 'MPEG', 'no'), F('mpeg', 'MPEG', 'no'), F('mts', 'MTS', 'no'), F('m2ts', 'MTS', 'no'),
  ] },
  { id: 'audio', label: '소리', icon: 'sound', formats: [
    F('mp3', 'MP3', 'browser', 'audio/mpeg'), F('m4a', 'M4A', 'browser', 'audio/mp4'), F('aac', 'AAC', 'browser', 'audio/aac'), F('wav', 'WAV', 'browser', 'audio/wav'), F('ogg', 'OGG', 'browser', 'audio/ogg'), F('oga', 'OGG', 'browser', 'audio/ogg'),
    F('opus', 'OPUS', 'browser', 'audio/ogg'), F('flac', 'FLAC', 'browser', 'audio/flac'), F('weba', 'WEBA', 'browser', 'audio/webm'), F('mka', 'MKA', 'browser', 'audio/webm'), F('aif', 'AIFF', 'sound'), F('aiff', 'AIFF', 'sound'),
    F('wma', 'WMA', 'no'), F('amr', 'AMR', 'no'),
  ] },
];
const BY = new Map(MEDIA.flatMap((g) => g.formats.map((f) => [f.ext, { ...f, kind: g.id, icon: g.icon, label: g.label }])));
const extOf = (name) => (/\.([^.\\/]+)$/.exec(name || '')?.[1] || '').toLowerCase();
/** 이름 → { ext, name, how, mime, kind, icon, label }. 보기에서 다루지 않는 파일이면 null */
export const mediaOf = (name) => BY.get(extOf(name)) || null;
/** 'picture' | 'video' | 'audio' | null */
export const mediaKind = (name) => mediaOf(name)?.kind || null;
export const isMedia = (name) => BY.has(extOf(name));
/** 그 갈래의 확장자. 열기 창과 파일 연결에 쓴다. all이 아니면 재생하지 못하는 것은 뺀다 */
export const mediaExts = (kind = null, all = true) => MEDIA.filter((g) => !kind || g.id === kind).flatMap((g) => g.formats.filter((f) => all || f.how !== 'no').map((f) => f.ext));

const names = new Intl.Collator('ko', { numeric: true, sensitivity: 'base' });
/** 함께 넘겨 볼 것: 사진과 영상은 한 줄에, 소리는 소리끼리. 이름 차례로 놓는다 */
export function neighbours(list, name) {
  const audio = mediaKind(name) === 'audio';
  return list.filter((x) => isMedia(x.name) && (mediaKind(x.name) === 'audio') === audio).sort((a, b) => names.compare(a.name, b.name));
}

// ---------------- 못 여는 까닭 ----------------
const HAS = (b, word) => { // 바이트 묶음에 글이 들었는지
  const w = [...word].map((c) => c.charCodeAt(0));
  for (let i = b.indexOf(w[0]); i >= 0; i = b.indexOf(w[0], i + 1)) if (w.every((c, k) => b[i + k] === c)) return true;
  return false;
};
const VIDEO = [['HEVC(H.265)', 'hvc1', 'hev1', 'V_MPEGH/ISO/HEVC'], ['MPEG-4 Part 2(DivX)', 'mp4v', 'V_MPEG4/ISO/ASP', 'V_MS/VFW/FOURCC'], ['ProRes', 'apch', 'apcn', 'apcs', 'apco', 'ap4h', 'V_PRORES'], ['MPEG-2', 'V_MPEG2']];
const SOUND = [['돌비(AC-3)', 'ac-3', 'A_AC3'], ['돌비(E-AC-3)', 'ec-3', 'A_EAC3'], ['돌비(AC-4)', 'ac-4'], ['DTS', 'dtsc', 'dtse', 'dtsh', 'dtsl', 'A_DTS'], ['돌비 TrueHD', 'A_TRUEHD'], ['AMR', 'samr', 'sawb']];
/** MP4의 줄기마다 적힌 형식 이름(네 글자) */
function sampleTypes(b) {
  const out = [];
  for (let i = b.indexOf(0x73); i >= 0; i = b.indexOf(0x73, i + 1)) if (b[i + 1] === 0x74 && b[i + 2] === 0x73 && b[i + 3] === 0x64 && !b[i + 4] && i + 20 <= b.length) { const t = String.fromCharCode(...b.subarray(i + 16, i + 20)); if (/^[\w .-]{4}$/.test(t)) out.push(t); }
  return out;
}
/** 파일의 앞뒤 토막에서 영상과 소리를 무엇으로 담았는지 짐작한다. 흔히 재생되는 것이면 '' */
export function codecs(...parts) {
  // MP4·M4A는 줄기마다 형식을 적어 둔 자리(stsd)가 있다. 그 자리를 찾으면 그것만 믿는다. 내용에 우연히 같은 네 글자가 들 수 있다
  const types = parts.flatMap(sampleTypes), find = (list) => list.find(([, ...ids]) => ids.some((id) => (types.length ? types.includes(id) : parts.some((p) => HAS(p, id)))))?.[0] || '';
  return { video: find(VIDEO), sound: find(SOUND) };
}

/**
 * 열지 못한 까닭과 할 일. what: 'none' 아무것도 · 'picture' 그림만 안 나옴 · 'sound' 소리만 안 나옴.
 * on: 'windows' | 'mac' | 'android' | 'web', outside: 다른 앱으로 넘길 수 있는지 → { title, text }
 */
export function explain({ name, what = 'none', video = '', sound = '', on = 'web', mpv = false }) {
  const f = mediaOf(name);
  const hevc = video.startsWith('HEVC') && on === 'windows' ? " 마이크로소프트 스토어의 'HEVC 비디오 확장'을 설치하십시오." : '';
  if (what === 'picture') return { title: '영상의 그림을 표시하지 못했습니다', text: `${video ? `${video}는 ` : ''}지원하지 않는 영상 형식입니다.${hevc}` };
  if (what === 'sound') return { title: '영상의 소리를 재생하지 못했습니다', text: `${sound ? `${sound}는 ` : ''}지원하지 않는 소리 형식입니다.` };
  if (f?.kind === 'picture') return { title: '사진을 열지 못했습니다', text: '깨졌거나 덜 받은 파일입니다.' };
  const thing = f?.kind === 'audio' ? '소리' : '영상';
  // 맥의 웹뷰(WebKit)는 MKV·MKA 담개를 열지 못한다
  if ((f?.how === 'no' && !mpv) || (on === 'mac' && /^mk[va]$/.test(f?.ext))) return { title: `${f.name} 파일을 재생할 수 없습니다`, text: `${f.kind === 'audio' ? 'MP3나 M4A' : 'MP4'}로 바꾼 뒤 여십시오.` };
  if (video || sound) return { title: `${thing}을 재생할 수 없습니다`.replace('소리을', '소리를'), text: `${video || sound}는 지원하지 않는 형식입니다.${hevc}` };
  return { title: `${thing}을 재생하지 못했습니다`.replace('소리을', '소리를'), text: `깨졌거나 덜 받은 파일입니다.` };
}
