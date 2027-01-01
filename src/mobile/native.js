// 안드로이드 앱과 화면 사이. 앱에서는 window.DuruAndroid(src-tauri/android/DuruBridge.kt)를 쓰고,
// iOS는 같은 이름의 함수를 가진 window.DuruApple을 쓴다(#372). iOS의 다리는 답을 나중에 주므로 값을 받는 자리는 await로 받는다.
// await는 값이 Promise가 아니면 그 값 그대로라 안드로이드는 그대로 돈다.
// 브라우저에서는(화면을 시험할 때) 파일 고르기와 내려받기로 대신한다.
const bridge = () => (typeof window !== 'undefined' ? window.DuruAndroid || window.DuruApple : undefined);
export const isAndroid = () => !!bridge();
/** 앱이 알리는 것 가운데 화면의 다른 곳이 듣는 것: back() 뒤로 가기, backing({ p, left }) 가장자리를 쓰는 중, sound(소식) 소리, pip 작은 창, make() 새 문서, dragging 파일을 끌어 옴 */
export const hear = { back: null, sound: null, backing: null, pip: null, make: null, dragging: (v) => document.body.classList.toggle('duru-drop', v.on) };
const PART = 3 * 512 * 1024; // 한 번에 옮기는 크기. 3의 배수라 base64를 이어 붙여도 어긋나지 않는다

export const toBase64 = (b) => {
  if (b.toBase64) return b.toBase64();
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
};
export const fromBase64 = (t) => (Uint8Array.fromBase64 ? Uint8Array.fromBase64(t) : Uint8Array.from(atob(t), (c) => c.charCodeAt(0)));

/** 안드로이드의 웹 화면은 클립보드를 읽지 못하게 막는다. 편집기의 붙이기와 복사가 되도록 앱을 거쳐 읽고 쓴다 */
export function bridgeClipboard(b = bridge(), clip = navigator.clipboard) {
  if (!b || !clip) return;
  const set = (name, value) => Object.defineProperty(clip, name, { value, configurable: true });
  set('read', undefined); set('readText', async () => b.clip()); set('writeText', async (t) => b.copyText(String(t)));
}

/** 앱이 임시로 둔 사본을 나눠 읽는다. 다 읽으면 사본을 지운다 */
export async function readCopy(path, size, onPart = () => {}, b = bridge()) {
  const out = new Uint8Array(size);
  try {
    for (let at = 0; at < size;) {
      const part = fromBase64(await b.read(path, at, PART));
      if (!part.length) throw new Error('파일을 끝까지 읽지 못했습니다.');
      out.set(part, at); at += part.length;
      onPart(at / size);
      await new Promise((r) => setTimeout(r, 0)); // 도는 표시가 멈추지 않게
    }
    return out;
  } finally { b.drop(path); }
}

/** 바이트를 앱의 임시 폴더에 나눠 쓴다 → 자리 */
export async function putCopy(bytes, name, b = bridge()) {
  const path = await b.begin(name);
  for (let at = 0; at < bytes.length; at += PART) { await b.write(path, toBase64(bytes.subarray(at, at + PART))); await new Promise((r) => setTimeout(r, 0)); }
  return path;
}

const MIME = {
  pdf: 'application/pdf', hwp: 'application/x-hwp', hwpx: 'application/hwp+zip', odt: 'application/vnd.oasis.opendocument.text', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  zip: 'application/zip', '7z': 'application/x-7z-compressed', mp3: 'audio/mpeg', wav: 'audio/x-wav', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif',
  txt: 'text/plain', md: 'text/markdown', html: 'text/html', epub: 'application/epub+zip',
};
export const mimeOf = (name) => MIME[name.split('.').pop().toLowerCase()] || 'application/octet-stream';
const IMAGES = ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp', 'svg', 'tif', 'tiff', 'heic', 'heif', 'avif', 'ico', 'image/*'], SOUNDS = ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'flac', 'wma', 'amr', '3gp', 'audio/*'];
/** 파일 고르기 칸의 accept → 안드로이드에 줄 종류. 사진만 받으면 사진만, 소리만 받으면 소리만 보인다. HWP처럼 안드로이드가 모르는 종류가 있으면 모두 보인다 */
export function pickMime(accept = '') {
  const want = accept.toLowerCase().split(',').map((x) => x.trim().replace(/^\./, '')).filter(Boolean);
  const all = (list) => want.length && want.every((w) => list.includes(w) || (w.includes('/') && list.at(-1).startsWith(`${w.split('/')[0]}/`)));
  if (all(IMAGES)) return 'image/*';
  if (all(SOUNDS)) return 'audio/*';
  return want.length && want.every((w) => w === 'pdf' || w === 'application/pdf') ? 'application/pdf' : '*/*';
}

export const NO_FOLDER = '폴더를 열 앱이 없습니다. 내 파일 앱에서 여십시오.';
const waiting = { saved: null, picked: null, folder: null }; // 안드로이드 창이 닫히기를 기다리는 것
/** 새 파일로 저장 → 저장한 자리 { uri, name, kept }, 그만두면 false */
export async function saveAs(bytes, name) {
  if (!isAndroid()) return download(bytes, name);
  const path = await putCopy(bytes, name);
  waiting.saved?.({ ok: false, cancelled: true });
  const r = await new Promise((done) => { waiting.saved = done; bridge().saveAs(path, name, mimeOf(name)); });
  if (!r.ok && !r.cancelled) throw new Error('이 폴더에 저장하지 못했습니다. 다른 폴더를 고르십시오.');
  return r.ok && { uri: r.uri || '', name: r.name || name, kept: !!r.kept };
}
/** 연 문서(uri)의 폴더에 묻지 않고 새 파일로 저장한다. 그 폴더에 처음 저장할 때만 안드로이드가 폴더의 허락을 받는다. 폴더를 알 수 없으면 다운로드에 둔다 → { uri, name, kept, where: 폴더 이름 } */
export async function saveBeside(bytes, name, uri) {
  const path = await putCopy(bytes, name);
  waiting.saved?.({ ok: false, cancelled: true });
  const r = await new Promise((done) => { waiting.saved = done; bridge().saveBeside(path, uri, name); });
  if (!r.ok) throw new Error('저장하지 못했습니다. 다른 이름으로 저장하십시오.');
  return { uri: r.uri, name: r.name || name, kept: !!r.kept, where: r.where || '' };
}
/** 연 뒤에 그 파일이 어떻게 되었나 → 'same' | 'changed' 다른 앱이 고침 | 'gone' 읽을 수 없음 */
export const lookAt = async (uri) => { try { return await bridge().lookAt(uri); } catch { return 'gone'; } }; // iOS의 다리에는 아직 없다
/** 연 파일의 자리에 바로 저장한다. 쓰다가 멈추면 안드로이드가 있던 내용으로 되돌린다 */
export async function saveOver(bytes, uri) {
  const path = await putCopy(bytes, 'over');
  waiting.saved?.({ ok: false, cancelled: true });
  const r = await new Promise((done) => { waiting.saved = done; bridge().saveOver(path, uri); });
  if (!r.ok) throw new Error(r.lost ? '파일에 다 쓰지 못했습니다. 다른 이름으로 저장하십시오.' : '원래 파일에 저장할 수 없습니다. 다른 이름으로 저장하십시오.');
  return { uri };
}
/** PDF를 기기의 인쇄 창으로 보낸다. w, h: 첫 쪽의 크기(mm) */
export async function printPdf(bytes, title, w, h) { const b = bridge(); b.print(await putCopy(bytes, `${title}.pdf`), title, w, h); }
/** 압축을 풀 폴더를 고른다 → 그 폴더에 하나씩 넣는 것 put(자리, 바이트) | 그만두면 null */
export async function pickFolder() {
  waiting.folder?.({ ok: false });
  const r = await new Promise((done) => { waiting.folder = done; bridge().pickFolder(); });
  if (!r.ok) return null;
  return async (to, bytes) => {
    const why = await bridge().putInFolder(await putCopy(bytes, 'part'), to);
    if (why) throw new Error('이 폴더에 저장하지 못했습니다.');
  };
}
/** 도구에 쓸 파일을 고른다 → File[] (그만두면 []) */
export async function pickFiles(accept, many) {
  waiting.picked?.({ files: [] });
  const r = await new Promise((done) => { waiting.picked = done; bridge().pickFiles(pickMime(accept), !!many); });
  const out = [];
  for (const f of r.files) out.push(Object.assign(new File([await readCopy(f.path, f.size)], f.name, { type: mimeOf(f.name) }), { folder: f.folder || '' })); // folder: 들어 있던 폴더(압축 파일의 이름)
  if (r.missed && !out.length) throw new Error('고른 파일을 읽지 못했습니다. 기기에 저장한 뒤 다시 고르십시오.');
  return out;
}

/** on: { stop: 취소 단추, opening() 가져오는 동안 화면을 막는다, stopped() 그만두었다, open({ name, bytes, uri }), media([{ name, size, media, uri }], 못 읽은 수), failed({ what, name, uri, why }) } */
export function setupNative(on) {
  bridgeClipboard();
  // 여러 파일을 한꺼번에 고르면 하나씩 읽어서 연다
  let line = Promise.resolve(); const inLine = (fn) => { line = line.then(fn).catch((e) => console.error('열기', e)); };
  // 고른 때부터 다 열 때까지 화면을 막는다. 클라우드의 파일은 가져오는 데 오래 걸려, 그동안 다른 일을 하면 문서가 갑자기 떴다
  let left = 0, turn = 0, told = false, showing = false, timer = 0; // left: 아직 오지 않은 파일, turn: 그만둘 때마다 늘어난다, showing: 온 파일을 여는 중(암호를 묻고 있을 수 있다)
  const hush = () => { clearTimeout(timer); if (on.stop) on.stop.hidden = true; };
  const wait = () => {
    if (showing) return; on.opening(); hush(); if (!on.stop) return;
    timer = setTimeout(() => { on.stop.hidden = false; on.stop.onclick = () => { turn++; left = 0; hush(); bridge()?.giveUp?.(); on.stopped?.(); }; }, 3000);
  };
  const came = (n, mine, fn) => inLine(async () => {
    if (mine !== turn) return;
    try { await fn(() => { hush(); showing = true; }); } finally { showing = false; if (mine === turn) { left = Math.max(0, left - n); if (left) wait(); } }
  });
  window.duruNative = async (event, v) => {
    const mine = turn;
    if (event === 'coming') { told = true; left += v.n; wait(); } else if (event === 'opening') { if (!told) left++; wait(); } // iOS는 몇 개가 올지 알리지 않는다
    else if (event === 'open') {
      came(1, mine, async (show) => {
        let bytes; try { bytes = await readCopy(v.path, v.size); } catch (e) { console.error(e); hush(); on.failed({ what: 'open', name: v.name, why: String(e.message || e) }); return; }
        if (mine !== turn) return; show();
        await on.open({ name: v.name, uri: v.uri, over: v.over || '', bytes });
      });
    } else if (event === 'media') came(v.files.length + (v.missed || 0), mine, (show) => { show(); return on.media(v.files, v.missed || 0); });
    else if (event === 'failed' && v.what === 'open') came(1, mine, (show) => { show(); return on.failed(v); });
    else if (event === 'failed') { for (const k of ['saved', 'picked', 'folder']) if (v.what === 'launch' && waiting[k]) { waiting[k]({ ok: false, files: [], missed: 1 }); waiting[k] = null; } if (v.what === 'print') on.say?.('인쇄 창을 열지 못했습니다.'); else on.failed(v); }
    else if (event in hear) hear[event]?.(v);
    else if (event === 'noFolder') on.say?.(NO_FOLDER);
    else if (event in waiting) { const done = waiting[event]; waiting[event] = null; done?.(v); }
  };
  const input = document.createElement('input');
  input.type = 'file'; input.multiple = true; input.hidden = true; input.id = 'm-file';
  input.onchange = async () => { const files = [...input.files]; input.value = ''; for (const f of files) inLine(async () => { on.opening(f.name); await on.open({ name: f.name, uri: '', bytes: new Uint8Array(await f.arrayBuffer()) }); }); };
  document.body.append(input);

  return {
    ready: () => bridge()?.ready(),
    pick: () => (isAndroid() ? bridge().pick() : input.click()),
    pickMedia: () => (isAndroid() ? bridge().pickMedia() : input.click()),
    openAgain: (uri) => bridge()?.openAgain(uri),
    forget: (uri) => bridge()?.forget(uri),
    keyboard: (show) => bridge()?.keyboard(show),
    device: () => { try { return JSON.parse(bridge()?.device() || '{}'); } catch { return {}; } },
    lastGone: () => bridge()?.lastGone() || '',
    lastExit: () => { try { return JSON.parse(bridge()?.lastExit() || '{}'); } catch { return {}; } },
    async share(bytes, name) {
      if (isAndroid()) { bridge().share(await putCopy(bytes, name), mimeOf(name)); return true; }
      return download(bytes, name);
    },
    shareText(text) { if (isAndroid()) bridge().shareText(text); else navigator.clipboard?.writeText(text); },
    saveAs,
  };
}

function download(bytes, name) {
  const a = document.createElement('a'), url = URL.createObjectURL(new Blob([bytes], { type: mimeOf(name) }));
  a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return true;
}
