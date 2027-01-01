// 사진·영상·소리 보기(src/media/view.js)가 안드로이드에 부탁하는 일. 휴대폰과 태블릿이 함께 쓴다.
// 파일은 사본을 만들지 않고 앱이 원본에서 필요한 만큼만 읽어 준다(src-tauri/android/DuruMedia.kt).
import { mediaKind, mediaOf } from '../media/formats.js';
import { mediaTool } from '../media/host.js';
import { hear, putCopy, fromBase64, saveOver } from './native.js';
import { soundPlayer } from './sound.js';

const bridge = () => window.DuruAndroid || window.DuruApple;
// iOS는 표 대신 Tauri의 asset:// 주소를 준다(src-tauri/ios/DuruBridge.swift)
const ASSET = 'asset://localhost/';
const at = (item) => (item.media.startsWith(ASSET) ? item.media : `/duru-media/${item.media}`);
/** iOS: CSP의 connect-src가 asset:을 막으므로(tests/media.test.mjs) 바이트는 fetch 대신 스위프트가 토막으로 읽어 준다 */
const pathOf = (item) => item?.media?.startsWith(ASSET) && decodeURIComponent(item.media.slice(ASSET.length));
async function fromApp(path, from, n) {
  const out = new Uint8Array(n);
  for (let i = 0; i < n;) {
    const part = fromBase64(await bridge().read(path, from + i, n - i));
    if (!part.length) throw new Error('파일을 읽지 못했습니다. 옮겼거나 지웠을 수 있습니다.');
    out.set(part, i); i += part.length;
  }
  return out;
}
/** 올려 둔 것을 모두 읽는다 */
const bytesOf = async (item) => (pathOf(item) ? fromApp(pathOf(item), 0, item.size) : new Uint8Array(await (await get(at(item))).arrayBuffer()));
const mime = (item) => mediaOf(item.name)?.mime || 'application/octet-stream';
async function get(url, range) {
  const r = await fetch(url, range ? { headers: { Range: range } } : undefined);
  if (!r.ok) throw new Error('파일을 읽지 못했습니다. 옮겼거나 지웠을 수 있습니다.');
  return r;
}

/** 앱이 건넨 것 → 보기에 줄 것 { name, size, path, media, keep }. keep: 나중에 다시 열 수 있다(최근 문서에 남긴다) */
export const mediaItem = (f) => ({ name: f.name, size: f.size, path: f.uri || `once:${f.media}`, media: f.media, keep: !!f.uri });

/** HEIC 사진을 기기의 풀개로 연다 → ImageBitmap. 보기와 사진 도구(src/photo/files.js)가 함께 쓴다 */
export async function heicPhoto(name, bytes, item) {
  if (window.DuruApple) return createImageBitmap(new Blob([bytes || await bytesOf(item)], { type: 'image/heic' })); // iOS 17부터 웹뷰가 HEIC를 스스로 푼다(앱의 최소 버전)
  const id = item?.media || await bridge().shelveCopy(await putCopy(bytes, name));
  try { return await createImageBitmap(await (await get(`/duru-media/${id}?as=jpeg`)).blob()); } finally { if (id !== item?.media) bridge().unshelve(id); }
}

/** changed(보기): 이름이나 재생이 바뀜. runTool(도구, 파일들). onWide(화면 가득인지) */
export function androidHost({ changed = () => {}, runTool, notify, onWide = () => {} }) {
  const host = {
    on: 'android', touch: true, fullscreen: false,
    url: async (item) => (item.media ? at(item) : null),
    async read(item, most) {
      if (item.read) return item.read();
      if (item.size > most) throw new Error('파일이 너무 큽니다.');
      return bytesOf(item);
    },
    keepTurn: bridge()?.shelfOver ? async (item, bytes) => { const uri = item.media && bridge().shelfOver(item.media); if (!uri) return false; await saveOver(bytes, uri); return true; } : null,
    async peek(item) {
      const n = Math.min(1048576, item.size), cut = async (a, b) => (pathOf(item) ? fromApp(pathOf(item), a, b - a + 1) : new Uint8Array(await (await get(at(item), `bytes=${a}-${b}`)).arrayBuffer()));
      return [await cut(0, n - 1), await cut(item.size - n, item.size - 1)];
    },
    /** HEIC: 기기의 풀개로 푼다. 압축 파일 안의 것은 잠깐 써 두고 푼다 */
    photo: heicPhoto,
    sound: bridge()?.soundLoad ? (name) => soundPlayer(name) : null,
    async outside(item) { if (!item.media || !(await bridge().openOutside(item.media, mime(item)))) notify('다른 앱으로 열지 못했습니다.'); },
    tools: mediaTool,
    async tool(id, items, start) { runTool(id, await Promise.all(items.map(async (x) => { const bytes = await host.read(x, 1073741824); return { id: `m${Math.random()}`, name: x.name, size: bytes.length, bytes }; })), start); },
    changed(s) { small(); bridge()?.awake(s.playing && mediaKind(s.name) === 'video'); changed(s); },
    wide(on) {
      const v = document.querySelector('.omv.wide video');
      bridge()?.immersive(on, !!v && v.videoWidth > v.videoHeight); onWide(on);
    },
    closed(list) { for (const x of list) if (x.media) bridge()?.unshelve(x.media); bridge()?.awake(false); bridge()?.small?.(0, 0, false); armed = false; },
  };
  /** 영상이 재생되는 동안에는 앱을 나가면 작은 창으로 이어진다(MainActivity.kt) */
  let armed = false;
  const shown = () => [...document.querySelectorAll('.omv video')].find((v) => v.getClientRects().length);
  const small = () => { const v = shown(); armed = !!v && !v.paused && !!bridge()?.small; bridge()?.small?.(v?.videoWidth || 0, v?.videoHeight || 0, armed); };
  hear.pip = ({ on, act }) => {
    if (on != null) document.body.classList.toggle('duru-pip', on);
    const v = shown(); if (act && v) { if (v.paused) v.play(); else v.pause(); }
  };
  // 앱을 나가면 영상은 멈추고 소리는 이어진다. 작은 창이 될 때는 안드로이드가 화면을 잠깐 멈췄다 다시 돌리므로 조금 기다려 본다
  const stop = () => { if (document.hidden) for (const v of document.querySelectorAll('.omv video')) v.pause(); };
  document.addEventListener('visibilitychange', () => { if (armed) setTimeout(stop, 700); else stop(); });
  return host;
}

/** 보고 있는 것을 다른 앱으로 보낸다 */
export async function shareMedia(item, native) {
  if (item.media && await bridge()?.shareMedia(item.media, mime(item))) return;
  await native.share(item.read ? await item.read() : await bytesOf(item), item.name);
}
