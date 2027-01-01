// 보기(view.js)가 기기에 부탁하는 일: 윈도우 앱과 웹. 안드로이드는 같은 이름의 함수들을 src/mobile에서 따로 준다.
import { isApp, readPath, saveBytes, writeOver } from '../platform.js';
import { openMenu } from '../ui/menu.js';
import { isMedia, mediaKind, neighbours } from './formats.js';
import { WHERE } from './list.js';

let noMpv = false; // 재생기 DLL을 읽지 못한 설치본. 한 번 알면 브라우저의 재생기를 쓴다
const call = (cmd, args) => window.__TAURI__.core.invoke(cmd, args);
/** 앱: 이 파일을 바로 읽어도 된다고 알린다. 없거나 보기가 여는 형식이 아니면 오류 */
export const allow = (path) => call('media_open', { path });
const allowed = new Set();
/** 이 파일에 쓸 수 있는 도구 { id, label, icon } | null */
export function mediaTool(item) {
  const kind = mediaKind(item.name);
  if (kind === 'picture') return /\.(jpe?g|png|webp|gif|bmp|heic|heif|avif)$/i.test(item.name) ? { id: 'photo-hide', label: '사진 고치기', icon: 'photofix' } : null;
  return /\.(avi|wmv|asf|flv|mpe?g|m2?ts|amr|3gp)$/i.test(item.name) ? null : { id: 'sound', label: kind === 'audio' ? '자르기·잇기' : '소리 꺼내기', icon: 'sound' };
}

/** 파일 고르기 → [{ name, path | file, read() }]. 큰 영상이 있어 고를 때 읽지 않는다 */
async function pick({ exts, label, title, multiple = false }) {
  if (isApp()) return [await window.__TAURI__.dialog.open({ multiple, title, filters: [{ name: label, extensions: exts }] }) || []].flat().map((path) => ({ name: path.split(/[\\/]/).pop(), path, read: subBytes(path) }));
  return new Promise((ok) => {
    const x = Object.assign(document.createElement('input'), { type: 'file', multiple, accept: exts.map((e) => `.${e}`).join() });
    x.onchange = () => ok([...x.files].map((file) => ({ name: file.name, file, read: async () => new Uint8Array(await file.arrayBuffer()) }))); x.oncancel = () => ok([]); x.click();
  });
}
/** 앱: 자막 파일을 읽는 함수 */
export const subBytes = (path) => async () => new Uint8Array(await call('media_sub', { path }));

/** 떼어 낸 재생 목록 창(list-window.js). open(듣기), send(목록), close() */
function listWindow() {
  const W = window.__TAURI__, name = `list-${W.webviewWindow.getCurrentWebviewWindow().label}`; let hear = null, up = false, timer = 0;
  W.webviewWindow.getCurrentWebviewWindow().listen('media-list', ({ payload }) => { if (payload.do === 'closed') up = false; hear?.(payload); });
  const show = (on, at) => call('list_window', { on, at }).catch((e) => { up = false; console.warn('재생 목록 창', e); });
  return {
    open(fn) { clearTimeout(timer); hear = fn; if (up) return; up = true; let at = null; try { at = JSON.parse(localStorage.getItem(WHERE)); } catch { /* 처음 자리에 */ } show(true, Array.isArray(at) && at.length === 4 ? at : null); },
    send(m) { if (up) W.event.emitTo(name, 'media-list', m); },
    close() { clearTimeout(timer); if (up) timer = setTimeout(() => { up = false; hear = null; show(false, null); }, 600); }, // 다음 영상으로 갈아 끼우는 동안 닫았다 열지 않게
  };
}

export function pcHost({ runTool, changed, notify, openDialog }) {
  const app = isApp(), mac = app && /Mac/.test(navigator.platform), touch = !!window.matchMedia?.('(pointer: coarse)').matches;
  return {
    on: mac ? 'mac' : app ? 'windows' : 'web', touch, changed, notify, openDialog, deck: !touch, menu: openMenu,
    // 윈도우 앱의 영상과 소리 재생기. 쓸 수 없으면 null
    mpv: app && !mac && !touch ? async (item, o) => {
      if (noMpv || !item.path) return null;
      try { return await (await import('./mpv-player.js')).mpvPlayer(item.path, { call, Channel: window.__TAURI__.core.Channel, music: mediaKind(item.name) === 'audio', ...o }); } catch (e) { if (e === 'none') throw new Error('파일이 없습니다.'); console.warn('mpv', e); noMpv = true; return null; }
    } : null,
    pick: async (o) => (await pick(o)).map((f) => (isMedia(f.name) ? { name: f.name, ...(f.path ? { path: f.path } : { file: f.file }) } : f)),
    subs: app ? async (item) => (item.path ? (await call('media_subs', { path: item.path })).map((f) => ({ name: f.name, read: subBytes(f.path) })) : []) : null,
    save: (bytes, name) => saveBytes(bytes, name),
    // 웹뷰의 전체 화면은 창 안에서만 커진다. 앱에서는 창을 전체 화면으로 바꾼다
    fullscreen: !app, wide: app ? (on) => window.__TAURI__.window.getCurrentWindow().setFullscreen(on).catch((e) => console.warn('전체 화면', e)) : undefined,
    pin: app ? (on) => window.__TAURI__.window.getCurrentWindow().setAlwaysOnTop(on) : null,
    listWindow: app && !touch ? listWindow() : null,
    drag: app ? () => window.__TAURI__.window.getCurrentWindow().startDragging().catch((e) => console.warn('창 옮기기', e)) : null,
    shape: app && !touch ? (shape) => call('media_shape', { shape }).catch((e) => console.warn('창 모양', e)) : null,
    async url(item) {
      if (!item.path || !app) return null;
      if (!allowed.has(item.path)) { try { item.size = await allow(item.path); } catch { throw new Error('파일이 없습니다.'); } allowed.add(item.path); }
      return window.__TAURI__.core.convertFileSrc(item.path);
    },
    read: (item, most) => (item.read ? item.read() : item.bytes ? item.bytes : readPath(item.path, most)),
    keepTurn: app ? async (item, bytes) => { if (!item.path) return false; await writeOver(item.path, bytes); return true; } : null,
    async peek(item) { const b = new Uint8Array(await call('media_peek', { path: item.path })), half = b.length >> 1; return [b.subarray(0, half), b.subarray(half)]; },
    photo: async (name, bytes) => (await (await import('../photo/files.js')).openPhoto({ name }, bytes)).bmp,
    beside: app ? async (item) => neighbours(await call('media_beside', { path: item.path }), item.name) : null,
    outside: app ? (item) => call('media_outside', { path: item.path }).then((ok) => { if (!ok) notify('다른 앱으로 열지 못했습니다.'); }) : null,
    folder: app ? (item) => call('show_folder', { path: item.path.replace(/[\\/][^\\/]*$/, '') || item.path }) : null,
    tools: mediaTool,
    /** start: 도구를 열 때 고를 것('crop', 'faces' …) */
    async tool(id, items, start) {
      const files = await Promise.all(items.map(async (x) => (x.path || x.file ? x : { ...x, bytes: x.bytes || await x.read() })));
      runTool(id, files.map((f) => ({ id: `m${Math.random()}`, name: f.name, size: f.size ?? f.bytes?.length ?? f.file?.size ?? 0, ...(f.path ? { path: f.path } : f.file ? { file: f.file } : { bytes: f.bytes }) })), start);
    },
  };
}
