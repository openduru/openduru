// 플랫폼 차이를 한 곳에 모은다: 브라우저(웹 데모)와 Tauri(윈도우·안드로이드 앱).
// Tauri 2에서 withGlobalTauri를 켜 두면 window.__TAURI__ 로 플러그인을 쓸 수 있다.


const tauri = () => (typeof window !== 'undefined' ? window.__TAURI__ : undefined);

export const isApp = () => !!tauri();
/** 컴퓨터에 설치한 앱(창을 여럿 띄울 수 있다) */
export const deskApp = () => isApp() && !/Android|iPhone|iPad/i.test(navigator.userAgent);
/** 손가락으로 쓰는 태블릿 화면(안드로이드). 브라우저에서는 주소에 ?touch를 붙여 볼 수 있다 */
/** 휴대폰·태블릿 앱(안드로이드, iOS). 메모리와 화면이 작아 한도를 낮춘다. 다리(DuruAndroid, DuruApple)가 있는지로 본다 */
export const isMobileApp = () => !!(globalThis.DuruAndroid || globalThis.DuruApple);
export const isTouch = () => isMobileApp() || new URLSearchParams(location.search).has('touch');

/** 글을 치는 중인지 앱에 알린다. 그동안 Alt+Space는 창 메뉴 대신 고정폭 빈칸이다 */
export const setTyping = (on) => { tauri()?.core.invoke('typing', { on }).catch(() => {}); };
/** 앱이 막은 Alt+Space. 웹 화면에는 이 글쇠가 오지 않는다 */
export const onAltSpace = (fn) => { tauri()?.webviewWindow?.getCurrentWebviewWindow().listen('alt-space', fn); };

const FILTERS = {
  hwp: { name: '한글 문서 (HWP)', extensions: ['hwp'] },
  hwpx: { name: '한글 문서 (HWPX)', extensions: ['hwpx'] },
  odt: { name: '오픈도큐먼트 문서 (ODT)', extensions: ['odt'] },
  pdf: { name: 'PDF 문서', extensions: ['pdf'] },
  docx: { name: '워드 문서 (DOCX)', extensions: ['docx'] },
  pptx: { name: '파워포인트 문서 (PPTX)', extensions: ['pptx'] },
  pptm: { name: '매크로가 든 파워포인트 문서 (PPTM)', extensions: ['pptm'] },
  ppsx: { name: '파워포인트 쇼 (PPSX)', extensions: ['ppsx'] },
  xlsx: { name: '엑셀 통합 문서 (XLSX)', extensions: ['xlsx'] },
  xlsm: { name: '매크로가 든 엑셀 통합 문서 (XLSM)', extensions: ['xlsm'] },
  txt: { name: '텍스트 (TXT)', extensions: ['txt'] },
  md: { name: '마크다운 (MD)', extensions: ['md', 'markdown'] },
  zip: { name: 'ZIP 압축 파일', extensions: ['zip'] },
  '7z': { name: '7Z 압축 파일', extensions: ['7z'] },
  mp3: { name: 'MP3 소리', extensions: ['mp3'] },
  wav: { name: 'WAV 소리', extensions: ['wav'] },
};

export const samePath = (a, b) => !!a && !!b && a.replace(/\//g, '\\').toLowerCase() === b.replace(/\//g, '\\').toLowerCase();
/** 앱: 두 경로가 같은 파일인지. 글자가 달라도(네트워크 드라이브, 짧은 이름, 바로 이어진 폴더) 크기와 바뀐 때가 같으면 같은 파일로 본다 */
export async function sameFile(a, b) {
  if (!a || !b) return false; if (samePath(a, b)) return true;
  const { fs } = tauri(), of = async (p) => { const s = await fs.stat(p).catch(() => null), t = s?.mtime == null ? NaN : new Date(s.mtime).getTime(); return s && t ? `${s.size} ${t}` : null; };
  const [x, y] = await Promise.all([of(a), of(b)]); return !!x && x === y;
}
const backedUp = new Set(); // 이번 실행에서 원본을 이미 남긴 경로

/**
 * 원본 파일을 처음 덮어쓰기 전에 앱 데이터의 backup 폴더에 한 번 남긴다(이음오피스 결정 0061을 참고).
 * 남긴 파일 경로를 돌려준다. 남기지 못하면 예외.
 */
async function backupOriginal(t, path, originalBytes, again = false) {
  if (!again && backedUp.has(path.toLowerCase())) return null;
  const base = await t.path.appDataDir();
  const dir = await t.path.join(base, 'backup');
  await t.fs.mkdir(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-');
  const name = path.split(/[\\/]/).pop();
  let dst; for (let n = 1; !dst || (await t.fs.exists?.(dst)); n++) dst = await t.path.join(dir, `${stamp}${n > 1 ? `-${n}` : ''}-${name}`); // 창을 닫으며 이름이 같은 문서를 잇따라 저장할 때
  await place(t, dst, originalBytes);
  backedUp.add(path.toLowerCase());
  return dst;
}

/**
 * 파일 저장. 앱에서는 저장 대화상자, 브라우저에서는 내려받기. 저장했으면 true(앱에서 원본을 남겼으면 { backup }).
 * 앱: 연 파일 자리에 처음 덮어쓸 때는 원본을 먼저 남기고, 임시 파일에 다 쓴 뒤 이름을 바꿔 끼운다
 * (쓰다 멈춰도 원본이 반쯤 지워지지 않게).
 */
export const FORMAT_FILTERS = {
  ...FILTERS,
  png: { name: 'PNG 그림 (쪽마다 한 장)', extensions: ['png'] },
  jpg: { name: 'JPG 그림 (쪽마다 한 장)', extensions: ['jpg', 'jpeg'] },
  html: { name: '웹 문서 (HTML)', extensions: ['html', 'htm'] },
  epub: { name: '전자책 (EPUB)', extensions: ['epub'] },
};

/** 앱: 저장 대화상자에서 형식(파일 종류)까지 고른다. 고른 경로(취소면 null). 웹: null */
export async function pickSavePath(suggestedName, exts) {
  const t = tauri();
  if (!(t && t.dialog)) return null;
  return (await t.dialog.save({ defaultPath: suggestedName, filters: exts.map((e) => FORMAT_FILTERS[e]).filter(Boolean) })) || null;
}

/** 한 번에 읽는 파일의 가장 큰 크기. 4GB가 넘는 파일을 읽으려 하면 앱이 꺼진다(파일을 통째로 메모리에 담는다) */
export const MOST = 1024 * 1024 * 1024;
export const sizeText = (n) => (n < 1048576 ? `${Math.ceil(n / 1024)}KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)}MB` : `${(n / 1073741824).toFixed(1)}GB`);
/** 읽기 전에 크기를 본다. most보다 크면 오류(tooBig) */
export function fits(size, most = MOST) { if (size > most) throw Object.assign(new Error(`파일이 너무 큽니다(${sizeText(size)}). ${sizeText(most)}까지 읽을 수 있습니다.`), { tooBig: true, size }); }
/** 창에 놓았거나 고른 파일(경로를 모르는 것)을 읽는다 */
export async function readBlob(file, most = MOST) { fits(file.size, most); return new Uint8Array(await file.arrayBuffer()); }
/** 앱: 파일을 읽는다. 읽기 전에 크기를 보고 most보다 크면 읽지 않고 오류(tooBig). 파일을 읽는 곳은 모두 이것을 쓴다 */
export async function readPath(path, most = MOST) {
  const { fs } = tauri();
  fits(fs.stat ? (await fs.stat(path)).size : 0, most);
  return new Uint8Array(await fs.readFile(path));
}

/** 파일 내용의 지문. 문서를 열거나 저장할 때 적어 두고, 다시 저장하기 전에 견준다 */
export async function fingerprint(bytes) { const n = bytes.length; return `${n} ${[...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('')}`; }
/**
 * 앱: 연 뒤에 다른 프로그램이 내용을 바꿨으면 지금 디스크의 내용, 아니면 null. 고친 시각은 보지 않는다(동기화 폴더와 네트워크 폴더는 내용이 같아도 시각이 바뀐다).
 * was: 우리가 아는 내용. 회사·학교의 원드라이브는 오피스 문서를 올리며 문서 정보를 끼워 넣으므로, 본문이 같으면 바뀐 것으로 치지 않는다
 */
export async function changedOutside(path, mark, was = null) {
  const now = await readPath(path).catch(() => null);
  if (!now || (await fingerprint(now)) === (await mark)) return null;
  if (was?.[0] === 0x50 && was[1] === 0x4b && (await import('./tools/zip.js')).sameParts(was, now, /^(docProps|customXml)\/|\.rels$|^\[Content_Types\]\.xml$/)) return null;
  return now;
}

/** 같은 폴더의 아직 없는 임시 이름. 부를 때마다 달라서, 있던 파일이나 다른 창의 저장과 겹치지 않는다 */
async function freeTemp(t, path) {
  for (;;) { const tmp = `${path}.${crypto.randomUUID().slice(0, 8)}.openduru-tmp`; if (!(await t.fs.exists(tmp))) return tmp; }
}
/** 앱: 새 파일을 끝까지 쓴다. 큰 것은 나누어 써서 메모리를 한 벌 더 쓰지 않는다. 쓰다 멈추면 반쪽을 치우고 예외 */
async function writeWhole(fs, path, bytes, opts) {
  const PART = 32 * 1048576;
  try {
    if (bytes.length <= PART * 2) { await fs.writeFile(path, bytes, opts); return; }
    for (let at = 0; at < bytes.length; at += PART) await fs.writeFile(path, bytes.slice(at, at + PART), at ? { append: true } : opts);
  } catch (e) { await fs.remove?.(path).catch(() => {}); throw e; }
}
/** 앱: 임시 이름에 다 쓴 뒤 제 이름을 붙인다. 쓰다 멈춰도 있던 파일은 그대로고, 반쪽 파일이 제 이름으로 남지 않는다 */
async function place(t, path, bytes) {
  const tmp = await freeTemp(t, path);
  await writeWhole(t.fs, tmp, bytes, { createNew: true });
  try { await t.fs.rename(tmp, path); } catch (e) { await t.fs.remove?.(tmp).catch(() => {}); throw e; }
}
/** 앱: 정한 자리에 쓴다. 있던 파일은 새것을 다 쓴 뒤에 바뀐다. content: 주소(안드로이드의 파일 고르기)에는 임시 파일을 둘 폴더가 없다 */
export async function writeOver(path, bytes) {
  const t = tauri(); if (t.fs.rename && t.fs.exists && !/^content:/i.test(path)) await place(t, path, bytes); else await t.fs.writeFile(path, bytes);
}
/** 앱: 새 파일을 만든다. 같은 이름이 있으면 번호를 붙여 있던 파일을 건드리지 않는다. 임시 이름에 다 쓴 뒤 제 이름을 붙인다 → 만든 자리 */
export async function writeNew(path, bytes) {
  const t = tauri(), { fs } = t, at = path.lastIndexOf('.'), dot = at > Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1 ? at : path.length, tmp = await freeTemp(t, path); await writeWhole(fs, tmp, bytes, { createNew: true });
  try { for (let n = 1; ; n++) { const to = n > 1 ? `${path.slice(0, dot)} (${n})${path.slice(dot)}` : path; if (!(await fs.exists(to))) { await fs.rename(tmp, to); return to; } } } catch (e) { await fs.remove(tmp).catch(() => {}); throw e; }
}
/** 앱: 고치기 전 원본을 같은 폴더에 남긴다. 같은 이름이 있으면 번호를 붙이고, 이미 같은 내용으로 남아 있으면 그것을 쓴다 → 남긴 자리 */
export async function keepBeside(path, bytes) {
  const { fs } = tauri(), at = path.lastIndexOf('.'), dot = at > Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) ? at : path.length;
  for (let n = 1; ; n++) {
    const to = `${path.slice(0, dot)} (고치기 전${n > 1 ? ` ${n}` : ''})${path.slice(dot)}`;
    if (!(await fs.exists(to))) { await place(tauri(), to, bytes); return to; }
    const old = await readPath(to).catch(() => null); if (old && old.length === bytes.length && old.every((b, i) => b === bytes[i])) return to;
  }
}

/** 앱: 정한 경로에 쓴다(연 파일을 처음 덮어쓰면 원본을 남기고, 임시 파일에 쓴 뒤 바꿔 끼움).
 * opts.newer: 다른 프로그램이 바꿔 놓은 내용. 이미 원본을 남긴 파일이어도 한 번 더 남긴다.
 * opts.bak: 이미 있던 파일을 옆에 '이름.bak'으로 남긴다. 하나만 두고 저장할 때마다 바꾼다 */
export async function writeToPath(path, bytes, opts = {}) {
  const t = tauri();
  let backup = null;
  if (opts.originalPath && samePath(path, opts.originalPath)) {
    // PDF 탭은 메모리를 아끼려고 연 파일의 내용을 들고 있지 않는다. 그때는 디스크에 있는 것을 남긴다
    const was = opts.originalBytes || ((await t.fs.exists(path)) ? await readPath(path) : null);
    if (was) backup = await backupOriginal(t, opts.originalPath, opts.newer || was, !!opts.newer);
  }
  const had = !!t.fs.exists && (await t.fs.exists(path));
  let bak;
  if (opts.bak && had) {
    try { await place(t, `${path}.bak`, await readPath(path)); bak = true; } catch (e) { console.warn('백업 파일', e); bak = false; }
  }
  await writeOver(path, bytes);
  return { path, ...(backup ? { backup } : {}), ...(bak != null ? { bak } : {}) };
}

export async function saveBytes(bytes, suggestedName, opts = {}) {
  const ext = (suggestedName.split('.').pop() || '').toLowerCase();
  const t = tauri();
  if (t && t.dialog && t.fs) {
    const path = await t.dialog.save({
      defaultPath: opts.defaultPath || suggestedName,
      filters: FILTERS[ext] ? [FILTERS[ext]] : [],
    });
    if (!path) return false;
    // opts.keep: 덮어쓰면 안 되는 파일들(만드는 데 쓴 원본)
    for (const p of opts.keep || []) if (await sameFile(p, path)) throw Object.assign(new Error('원본 파일에는 저장할 수 없습니다. 다른 이름을 고르십시오.'), { isSource: true });
    return writeToPath(path, bytes, opts);
  }
  return downloadBytes(bytes, suggestedName);
}

/** 브라우저: 내려받기 */
export async function downloadBytes(bytes, suggestedName) {
  if (window.duruSave) return window.duruSave(bytes, suggestedName); // 안드로이드: 저장할 자리를 고르는 창(src/mobile/host.js)
  const ext = (suggestedName.split('.').pop() || '').toLowerCase();
  // claude.ai 미리보기 페이지 안에서는 그 페이지가 주는 내려받기 기능을 쓴다(HWP·HWPX는 아직 막혀 있음).
  if (window.claude && typeof window.claude.use === 'function') {
    const dl = await window.claude.use('downloads').catch(() => null);
    if (dl) {
      try {
        await dl.save({ filename: suggestedName, data: new Blob([bytes]) });
        return true;
      } catch (e) {
        if (e && e.code === 'declined') return false;
        if (e && e.code === 'rejected_extension') throw new Error(`웹 데모에서는 .${ext} 파일을 내려받을 수 없습니다.`);
        throw new Error(e && e.message ? e.message : '내려받지 못했습니다.');
      }
    }
  }
  const mime = ext === 'pdf' ? 'application/pdf' : 'application/octet-stream';
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = suggestedName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return true;
}


/** 앱: 열기 대화상자에서 고른 자리('' = 그만둠). 브라우저: null. 읽는 것은 여는 쪽이 한다(큰 압축 파일과 영상은 통째로 읽지 않는다) */
/** 열 파일을 고른다(여러 개) → 경로들. 앱이 아니면 null */
export async function pickOpenPaths(filters) {
  const t = tauri();
  if (!t || !t.dialog || !t.fs) return null;
  const path = await t.dialog.open({ multiple: true, filters });
  return [path || []].flat();
}

/** 간체·번체 바꾸기는 윈도우에 든 기능을 쓴다 */
export const hasHanVariant = () => !!tauri() && /Windows/.test(navigator.userAgent);
/** 글에 든 한자를 간체(simple)나 번체로 바꾸는 함수. 글자 수가 달라지는 것은 그대로 둔다 */
export async function hanVariant(text, simple) {
  const all = [...new Set(text.match(/[\u3400-\u4dbf\u4e00-\u9fff]/g) || [])].join('');
  if (!all) return (s) => s;
  const to = await tauri().core.invoke('han_variant', { text: all, simple }), map = new Map([...all].map((c, i) => [c, to[i]]));
  if (to.length !== all.length) throw new Error('han_variant');
  return (s) => s.replace(/[\u3400-\u4dbf\u4e00-\u9fff]/g, (c) => map.get(c) || c);
}
/** 파일 도구가 준 영어 오류를 알아볼 말로. 모르는 것은 '' */
export function diskWhy(text) {
  if (/^forbidden path/.test(text)) return '앱에 허용되지 않은 파일입니다. 파일 고르기 창에서 다시 고르십시오.'; // 앱 창의 파일 권한(src-tauri/capabilities)에 막힌 것
  const no = /\(os error (\d+)\)/.exec(text)?.[1];
  if (no === '32' || no === '33') return '다른 프로그램에서 사용 중인 파일입니다.';
  if (no === '5') return /failed to rename/.test(text) ? '다른 프로그램에서 사용 중이거나 읽기 전용인 파일입니다.' : '쓸 수 없는 폴더나 파일입니다.'; // 임시 파일은 썼는데 바꿔 끼우지 못했다
  if (no === '112' || no === '39') return '디스크 공간이 부족합니다.';
  return '';
}
