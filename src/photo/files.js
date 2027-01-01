// 사진 도구들이 함께 쓰는 것: 사진 고르기, 열기(HEIC 포함), 만든 파일을 폴더에 쓰기.
import { fingerprint, isApp, readPath, saveBytes, sizeText, writeNew } from '../platform.js';
import { writeZip } from '../tools/zip.js';
import { photoInfo, photoSize } from './exif.js';
import { freeName } from './model.js';

const tauri = () => window.__TAURI__;
export const PHOTO = /\.(jpe?g|png|webp|gif|bmp|heic|heif|avif)$/i, HEIC = /\.(heic|heif)$/i;
export const PHOTO_EXTS = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'heic', 'heif', 'avif'];
const HEIC_HELP = {
  codec: 'HEIC 사진을 열려면 마이크로소프트 스토어의 \'HEIF 이미지 확장\'과 \'HEVC 비디오 확장\'을 설치하십시오.',
  os: 'HEIC 사진은 윈도우 앱에서만 열 수 있습니다.',
};
const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', avif: 'image/avif' };
let seq = 0;

/** 사진과 폴더를 고른다 → [{ id, name, size, path? | file? }] (폴더 안의 사진까지) */
export async function pickPhotos(folder = false) {
  if (isApp()) {
    const r = await tauri().dialog.open({ multiple: true, directory: folder, title: folder ? '사진이 든 폴더 고르기' : '사진 고르기', ...(folder ? {} : { filters: [{ name: '사진', extensions: PHOTO_EXTS }] }) });
    return r ? fromPaths([].concat(r)) : [];
  }
  return new Promise((ok) => {
    const inp = Object.assign(document.createElement('input'), { type: 'file', multiple: true, accept: PHOTO_EXTS.map((e) => `.${e}`).join(',') });
    inp.onchange = () => ok(fromFiles(inp.files)); inp.oncancel = () => ok([]); inp.click();
  });
}
export async function fromPaths(paths) {
  const r = await tauri().core.invoke('pack_list', { paths });
  return r.items.filter((x) => !x.dir && PHOTO.test(x.name)).map((x) => ({ id: ++seq, name: x.name.split('/').pop(), size: x.size, path: x.path }));
}
export const fromFiles = (list) => [...list].filter((f) => PHOTO.test(f.name)).map((f) => ({ id: ++seq, name: f.name, size: f.size, file: f }));
const MOST = 300 * 1048576, MOST_PX = 268435456; // 그림판(canvas)이 다룰 수 있는 가장 큰 넓이. 2억 화소 휴대폰 사진까지 든다
export async function readPhoto(f) {
  if (f.bytes) return f.bytes; if (!f.file) return readPath(f.path, MOST);
  if (f.file.size > MOST) throw new Error(`파일이 너무 큽니다(${sizeText(f.file.size)}). ${sizeText(MOST)}까지 읽을 수 있습니다.`);
  return new Uint8Array(await f.file.arrayBuffer());
}

/** 사진 내용의 지문. 고치는 동안 원본이 바뀌었는지 볼 때 쓴다 */
export const stampOf = fingerprint;

/** 사진을 연다 → { bmp, info }. 방향 표시를 따라 바로 세운다 */
export async function openPhoto(f, bytes = null) {
  bytes ||= await readPhoto(f);
  const info = photoInfo(bytes), px = photoSize(bytes); // 풀면 화소마다 4바이트라, 다 풀기 전에 머리글로 크기를 본다
  if (px && px[0] * px[1] > MOST_PX) throw new Error(`사진이 너무 큽니다(${px[0]}×${px[1]}).`);
  if (!HEIC.test(f.name)) {
    try { return { bmp: await createImageBitmap(new Blob([bytes], { type: MIME[f.name.split('.').pop().toLowerCase()] || '' })), info }; } catch { throw new Error('깨졌거나 읽을 수 없는 사진입니다.'); }
  }
  if (window.DuruAndroid || window.DuruApple) {
    try { return { bmp: await (await import('../mobile/media.js')).heicPhoto(f.name, bytes), info }; } catch (e) { console.warn('HEIC', e); throw new Error('HEIC 사진을 열지 못했습니다.'); }
  }
  if (isApp() && /Mac/.test(navigator.platform)) { // 맥의 웹뷰(WebKit)는 HEIC를 스스로 푼다
    try { return { bmp: await createImageBitmap(new Blob([bytes], { type: 'image/heic' })), info }; } catch { throw new Error('HEIC 사진을 열지 못했습니다.'); }
  }
  if (!isApp()) throw new Error(HEIC_HELP.os);
  let raw; try { raw = new Uint8Array(await window.__TAURI_INTERNALS__.invoke('photo_pixels', bytes)); } catch (e) { throw new Error(HEIC_HELP[e] || `HEIC 사진을 열지 못했습니다. ${e?.message || e}`); }
  const v = new DataView(raw.buffer, raw.byteOffset), w = v.getUint32(0, true), h = v.getUint32(4, true);
  return { bmp: await createImageBitmap(new ImageData(new Uint8ClampedArray(raw.buffer, raw.byteOffset + 8, w * h * 4), w, h)), info };
}

/** 다 그린 그림판을 파일로. JPG면 비치는 곳을 그 자리에서 희게 채운다(그림판을 하나 더 만들지 않는다) */
export async function toBytes(canvas, mime, quality) {
  if (mime === 'image/jpeg') { const g = canvas.getContext('2d'); g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'destination-over'; g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height); g.restore(); }
  const blob = await new Promise((r) => canvas.toBlob(r, mime, quality));
  if (!blob || blob.type !== mime) throw new Error('이 형식으로 만들지 못했습니다.');
  return new Uint8Array(await blob.arrayBuffer());
}
export const extOfMime = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
/** '원래대로'일 때 만들 형식. 브라우저가 만들지 못하는 것은 JPG로 */
export const sameMime = (name) => { const m = MIME[name.split('.').pop().toLowerCase()]; return extOfMime[m] ? m : m === 'image/gif' || m === 'image/bmp' ? 'image/png' : 'image/jpeg'; };

/**
 * 만든 파일을 둘 곳을 먼저 묻는다 → { put(name, bytes), done() → 어디에 두었는지 | null }. 그만두면 null.
 * 앱: 폴더에 하나씩 쓴다. 같은 이름이 있으면 번호를 붙여 있던 파일을 건드리지 않는다. 웹: ZIP 하나로 내려받는다
 */
export async function outFolder(zipName, near = null) {
  if (!isApp()) { const all = [], used = new Set(); return { put: async (name, data) => { all.push({ name: freeName(name, used), data, method: 0 }); }, done: async () => (all.length === 1 ? (await saveBytes(all[0].data, all[0].name)) && '내려받은 폴더' : all.length ? (await saveBytes(await writeZip(all), zipName)) && zipName : null) }; }
  const dir = await tauri().dialog.open({ directory: true, multiple: false, title: '저장할 폴더 고르기', ...(near ? { defaultPath: near } : {}) });
  if (!dir || typeof dir !== 'string') return null;
  const root = dir.replace(/[\\/]$/, ''), sep = dir.includes('\\') ? '\\' : '/';
  return {
    put: async (name, data) => { await writeNew(root + sep + name, data); },
    done: async () => root.split(sep).pop() || root,
  };
}
export const folderOf = (f) => (f?.path ? f.path.slice(0, f.path.length - f.name.length - 1) : null);

/** 고른 사진 목록 칸. 자르기 전 작은 그림을 하나씩 만들어 보여 준다. row(f) → 이름 옆에 더 넣을 것(HTML) */
export function photoList(d, { row = () => '', onchange = () => {}, notify, order = true, most = 500 }) {
  const box = d.$('.oph-list'), esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  if (!isApp()) for (const b of d.box.querySelectorAll('.oph-app')) b.hidden = true;
  let items = [], making = false, over = false;
  const thumbs = async () => {
    if (making) return; making = true;
    for (let f; !over && (f = items.find((x) => !x.thumb && !x.bad));) {
      try {
        const { bmp, info } = await openPhoto(f), k = Math.min(1, 200 / Math.max(bmp.width, bmp.height));
        const c = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(bmp.width * k)), height: Math.max(1, Math.round(bmp.height * k)) }); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
        Object.assign(f, { info, w: bmp.width, h: bmp.height, thumb: c.toDataURL('image/jpeg', 0.8) }); bmp.close(); c.width = 0;
      } catch (e) { f.bad = e.message || String(e); }
      const li = box.querySelector(`[data-id="${f.id}"]`); if (li) { li.outerHTML = html(f, items.indexOf(f)); onchange(items); }
    }
    making = false;
  };
  const html = (f, i) => `<li data-id="${f.id}" class="${f.bad ? 'bad' : ''}"><span class="oph-th">${f.thumb ? `<img src="${f.thumb}" alt="" style="transform:rotate(${f.turn || 0}deg)">` : ''}</span><span class="oph-in"><b title="${esc(f.path || f.name)}">${esc(f.name)}</b><small>${f.bad ? esc(f.bad) : `${f.w ? `${f.w}×${f.h} · ` : ''}${sizeText(f.size)}${f.info?.place ? ' · <em>찍은 곳 정보</em>' : ''}`}</small>${f.bad ? '' : row(f, i)}</span><span class="odt-row-btns">${f.bad ? '' : '<button data-do="turn" title="오른쪽으로 돌리기" aria-label="오른쪽으로 돌리기">⟳</button>'}${order ? `<button data-do="up" title="위로" aria-label="위로" ${i ? '' : 'disabled'}>↑</button><button data-do="down" title="아래로" aria-label="아래로" ${i < items.length - 1 ? '' : 'disabled'}>↓</button>` : ''}<button data-do="del" title="빼기" aria-label="빼기">✕</button></span></li>`;
  const draw = () => {
    d.$('.oph-empty').hidden = items.length > 0; d.$('.oph-bar').hidden = !items.length; box.hidden = !items.length;
    box.innerHTML = items.map(html).join(''); d.$('.odc-count').textContent = `${items.length}장 · ${sizeText(items.reduce((n, f) => n + f.size, 0))}`;
    onchange(items);
  };
  const add = (list) => {
    const fresh = list.map((f) => (typeof f.id === 'number' ? f : { ...f, id: ++seq })).filter((f) => !items.some((x) => x.path && x.path === f.path));
    if (items.length + fresh.length > most) notify(`한 번에 ${most}장까지 넣을 수 있습니다.`);
    items = items.concat(fresh).slice(0, most); draw(); thumbs();
  };
  box.addEventListener('click', (e) => {
    const act = e.target.closest('[data-do]')?.dataset.do; if (!act || (d.busy && act !== 'del')) return; d.stop();
    const i = items.findIndex((f) => f.id === Number(e.target.closest('li').dataset.id)), f = items[i];
    if (act === 'turn') f.turn = ((f.turn || 0) + 90) % 360;
    if (act === 'del') items.splice(i, 1);
    if (act === 'up' || act === 'down') { const j = act === 'up' ? i - 1 : i + 1; [items[i], items[j]] = [items[j], items[i]]; }
    draw(); box.querySelector(`[data-id="${f.id}"] [data-do="${act}"]`)?.focus();
  });
  d.box.addEventListener('click', async (e) => { const a = e.target.closest('[data-pick]')?.dataset.pick; if (!a || (d.busy && a !== 'clear')) return; if (a === 'clear') { d.stop(); items = []; draw(); return; } try { const got = await pickPhotos(a === 'folder'); if (got.length) add(got); else if (a === 'folder') notify('폴더에 사진이 없습니다.'); } catch (x) { notify(`사진을 읽지 못했습니다.\n${x?.message || x}`); } });
  const dropped = (got) => { if (d.busy) return; if (got.length) add(got); else notify('사진 파일(JPG·PNG·HEIC·WEBP 등)만 넣을 수 있습니다.'); };
  d.dropPaths = async (paths) => dropped(await fromPaths(paths));
  d.back.addEventListener('dragover', (e) => e.preventDefault());
  d.back.addEventListener('drop', (e) => { e.preventDefault(); e.stopPropagation(); if (!isApp()) dropped(fromFiles(e.dataTransfer?.files || [])); });
  const close = d.onclose; d.onclose = () => { over = true; close?.(); };
  return { get items() { return items; }, add, draw };
}
export const LIST = (hint) => `<div class="oph-pick"><div class="oph-empty odc-list"><div class="odc-empty"><div class="odc-pick"><button class="odc-pickbtn" data-pick="files" data-icon="picture"><b>사진 고르기</b></button><span class="odc-pick-sep oph-app" aria-hidden="true"></span><button class="odc-pickbtn oph-app" data-pick="folder" data-icon="open"><b>폴더 고르기</b></button></div><span class="odc-empty-hint">${hint}</span></div></div>
  <ul class="oph-list" hidden></ul><div class="odc-listbar oph-bar" hidden><button data-pick="files" data-icon="picture">사진 추가</button><button data-pick="folder" class="oph-app" data-icon="folderadd">폴더 추가</button><button data-pick="clear" data-icon="clear">비우기</button><span class="grow"></span><span class="odc-count"></span></div></div>`;
export const FOOT = (go, pic = 'save') => `<footer><div class="odc-progress"><div class="odc-bar"><i></i></div><div class="odc-ptext"></div></div><button data-act="close">닫기</button><button class="primary" data-act="go" data-icon="${pic}">${go}</button></footer>`;
