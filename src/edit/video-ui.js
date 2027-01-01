// 동영상과 소리: 문서에 담아 넣고, 두 번 눌러 재생하고, 파일로 꺼낸다.
// 문서에는 대표 화면이 그림으로 놓인다. 종이와 PDF에는 그 그림이 나온다.
import { saveBytes } from '../platform.js';

export const TYPES = { mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4' };
const SOUND = /^(mp3|wav|m4a|wma|ogg)$/, BIG = '50MB보다 큰 파일은 담을 수 없습니다.';
/** 문서에 담는 가장 큰 크기. 이보다 크면 읽지도 않는다 */
export const MOST = 50 * 1024 * 1024;
export const extOf = (name) => (/\.(\w+)$/.exec(name || '')?.[1] || '').toLowerCase();
const args = (o) => [o.sec, o.para, o.path ? JSON.stringify(o.path) : '', o.ctrl];
const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const pngOf = (c) => new Promise((ok, no) => { c.toBlob(async (b) => (b ? ok(new Uint8Array(await b.arrayBuffer())) : no(new Error('대표 화면을 만들지 못했습니다'))), 'image/png'); });

/** 고른 개체가 동영상·소리면 { web, tag, extension } */
export function videoOf(ops, o) {
  if (o?.kind !== 'image') return null;
  try { return JSON.parse(ops.doc.pictureVideoInfo(...args(o))); } catch { return null; }
}
/** 가운데의 재생 표시 */
function mark(c, r) {
  const g = c.getContext('2d'), x = c.width / 2, y = c.height / 2;
  g.fillStyle = 'rgb(0 0 0 / .55)'; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  g.fillStyle = '#fff'; g.beginPath(); g.moveTo(x - r * 0.32, y - r * 0.5); g.lineTo(x + r * 0.55, y); g.lineTo(x - r * 0.32, y + r * 0.5); g.fill();
}
/** 소리의 대표 화면: 높낮이가 다른 막대 */
function soundCover() {
  const c = canvasOf(640, 160), g = c.getContext('2d');
  g.fillStyle = '#e8f3f1'; g.fillRect(0, 0, 640, 160); g.fillStyle = '#0d9488';
  for (let x = 24, i = 0; x < 620; x += 14, i++) { const h = 18 + 76 * Math.abs(Math.sin(i * 0.9) * Math.cos(i * 0.23)); g.fillRect(x, 80 - h / 2, 6, h); }
  mark(c, 38); return c;
}
/** 동영상의 앞쪽 한 장면. 이 PC가 읽지 못하는 파일이면 오류 */
async function videoCover(url) {
  const v = document.createElement('video'); v.muted = true; v.preload = 'auto';
  const wait = (name) => new Promise((ok, no) => { const t = setTimeout(() => no(new Error('시간이 너무 오래 걸립니다')), 15000); v.addEventListener(name, () => { clearTimeout(t); ok(); }, { once: true }); v.addEventListener('error', () => { clearTimeout(t); no(new Error('읽지 못하는 동영상')); }, { once: true }); });
  const ready = wait('loadeddata'); v.src = url; await ready;
  const at = Number.isFinite(v.duration) ? Math.min(1, v.duration / 4) : 0;
  if (at > 0.05) { const moved = wait('seeked'); v.currentTime = at; await moved; }
  if (!v.videoWidth) throw new Error('화면이 없는 동영상');
  const k = Math.min(1, 1280 / v.videoWidth), c = canvasOf(Math.round(v.videoWidth * k), Math.round(v.videoHeight * k));
  c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); mark(c, Math.max(14, Math.min(c.width, c.height) * 0.13));
  v.removeAttribute('src'); v.load(); return c;
}

export function setupVideo({ editor, notify, dialog, pickFiles, openUrl }) {
  async function insert() {
    if (!editor.onlyBody('동영상이나 소리를 넣을')) return;
    if (editor.caret?.cell) { notify('동영상과 소리는 본문에만 넣을 수 있습니다.'); return; }
    let f; try { [f] = await pickFiles({ exts: Object.keys(TYPES), multiple: false, title: '동영상·소리 고르기', label: '동영상과 소리', most: MOST }); } catch (e) { if (!e.tooBig) throw e; notify(BIG); return; }
    if (f) await put(f);
  }
  /** 파일 하나를 커서 자리에 넣는다. f: { name, bytes } */
  async function put(f) {
    if (!editor.onlyBody('동영상이나 소리를 넣을')) return;
    if (editor.caret?.cell) { notify('동영상과 소리는 본문에만 넣을 수 있습니다.'); return; }
    const ext = extOf(f.name);
    if (!TYPES[ext]) { notify('MP4·WebM·MP3·WAV·M4A 파일을 넣을 수 있습니다.'); return; }
    if (f.bytes.length > MOST) { notify(BIG); return; }
    let cover;
    if (SOUND.test(ext)) cover = soundCover();
    else { const url = URL.createObjectURL(new Blob([f.bytes], { type: TYPES[ext] })); try { cover = await videoCover(url); } catch (e) { console.warn('동영상', e); notify('재생할 수 없는 동영상입니다. MP4(H.264)로 바꾼 뒤 넣으십시오.'); return; } finally { URL.revokeObjectURL(url); } }
    await editor.insertPicture(await pngOf(cover), 'cover.png', (doc, p, ctrl) => { doc.setPictureVideo(p.sec, p.para, '', ctrl, f.bytes, ext); doc.setPictureProperties(p.sec, p.para, ctrl, JSON.stringify({ description: SOUND.test(ext) ? '소리입니다.' : '동영상입니다.' })); });
    notify(`문서에 담았습니다(${f.bytes.length < 1048576 ? `${Math.ceil(f.bytes.length / 1024)}KB` : `${(f.bytes.length / 1048576).toFixed(1)}MB`}).`);
  }
  const chosen = () => { const o = editor.objects.sel, v = videoOf(editor.ops, o); if (!v) notify('동영상이나 소리를 고르십시오.'); return v && { ...v, o }; };
  const bytesOf = (v) => editor.ops.doc.pictureVideoData(...args(v.o));

  async function play() {
    const v = chosen(); if (!v) return;
    if (v.web) {
      const to = /\bsrc\s*=\s*["']?((?:https?:)?\/\/[^"'\s>]+)/i.exec(v.tag)?.[1] || /https?:\/\/[^"'\s<>]+/i.exec(v.tag)?.[0];
      if (to) await openUrl(to.replace(/^\/\//, 'https://')); else notify('웹 동영상의 주소가 없습니다.');
      return;
    }
    const ext = v.extension.toLowerCase(), sound = SOUND.test(ext), url = URL.createObjectURL(new Blob([bytesOf(v)], { type: TYPES[ext] || '' }));
    try {
      await dialog(sound ? '소리' : '동영상', `<${sound ? 'audio' : 'video'} class="od-play" controls src="${url}"></${sound ? 'audio' : 'video'}><p class="hd-bad" role="alert" data-bad hidden>재생할 수 없는 형식입니다.</p>`, { okLabel: '닫기', cancel: false, width: sound ? 460 : 860, onOpen: (form) => {
        const m = form.querySelector('.od-play'); m.onerror = () => { form.querySelector('[data-bad]').hidden = false; }; m.play()?.catch(() => { /* 단추로 재생 */ });
      } });
    } finally { URL.revokeObjectURL(url); }
  }
  async function take() {
    const v = chosen(); if (!v) return;
    if (v.web) { notify('웹 동영상은 꺼낼 수 없습니다.'); return; }
    if (await saveBytes(bytesOf(v), `문서에서 꺼낸 ${SOUND.test(v.extension.toLowerCase()) ? '소리' : '동영상'}.${v.extension.toLowerCase()}`)) notify('파일로 꺼냈습니다.');
  }
  const RUN = { video: insert, 'video-play': play, 'video-save': take };
  return { put, command: async (cmd) => {
    if (!Object.hasOwn(RUN, cmd)) return false;
    try { await RUN[cmd](); } catch (e) { console.error(e); notify(`실행하지 못했습니다. ${String(e?.message || e).slice(0, 200)}`); }
    return true;
  } };
}
