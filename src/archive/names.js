// 압축 파일 이름과 그 안의 이름 다루기. 남이 만든 이름을 그대로 믿지 않는다(폴더 밖으로 나가는 자리, 윈도우가 못 쓰는 글자).

const EXT = /\.(zip|7z|rar|egg|alz|cab|lzh|lha|tar|tgz|tbz2?|txz|tzst|gz|bz2|xz|zst)$/i, PART = /\.(zip|7z)\.\d{3}$/i;
/** 압축 파일로 여는 이름인가 */
export const isArchive = (name) => EXT.test(name) || PART.test(name);
export const ARCHIVE_EXTS = ['zip', '7z', 'rar', 'egg', 'alz', 'cab', 'lzh', 'lha', 'tar', 'tgz', 'tbz', 'tbz2', 'txz', 'tzst', 'gz', 'bz2', 'xz', 'zst', '001'];
/** '과제.tar.gz' → '과제', '붙임.part1.rar' → '붙임' */
export const stemOf = (name) => name.replace(/\.(part\d+|vol\d+)\.(rar|egg)$/i, '').replace(PART, '').replace(EXT, '').replace(/\.tar$/i, '') || name;
export const formatOf = (name) => (PART.exec(name)?.[1] || EXT.exec(name)?.[1] || 'zip').toUpperCase();

/**
 * 나뉜 압축 파일의 n번째(1부터) 이름. 나뉜 이름이 아니면 null.
 * '묶음.part2.rar'처럼 뒤쪽 조각을 골라도 첫 조각부터 찾는다.
 */
export function volumeName(name, n) {
  let m = /^(.*\.part)(\d+)(\.rar)$/i.exec(name) || /^(.*\.vol)(\d+)(\.egg)$/i.exec(name) || /^(.*\.(?:zip|7z)\.)(\d{3})()$/i.exec(name);
  if (m) return m[1] + String(n).padStart(m[2].length, '0') + m[3];
  m = /^(.*)\.(rar|r\d\d)$/i.exec(name) || /^(.*)\.(alz|a\d\d)$/i.exec(name);
  if (!m) return null;
  const c = m[2][0], full = c.toLowerCase() === 'r' ? (c === 'R' ? 'RAR' : 'rar') : c === 'A' ? 'ALZ' : 'alz';
  return n === 1 ? `${m[1]}.${full}` : `${m[1]}.${String.fromCharCode(c.charCodeAt(0) + Math.floor((n - 2) / 100))}${String((n - 2) % 100).padStart(2, '0')}`;
}
/** 나뉜 압축 파일의 둘째부터의 조각인가(함께 끌어다 놓으면 첫 조각만 연다) */
export const isLaterVolume = (name) => volumeName(name, 1) != null && volumeName(name, 1).toLowerCase() !== name.toLowerCase();

// 눈에 안 보이거나 글의 방향을 뒤집어 확장자를 속이는 글자
// eslint-disable-next-line no-control-regex
const HIDDEN = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;
const RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)(\.|$)/i;
/** 화면에 보일 이름. 맥에서 만든 이름(ㄱㅏ처럼 풀린 글자)을 합치고 보이지 않는 글자를 뺀다 */
export const showName = (name) => name.normalize('NFC').replace(HIDDEN, '');
/** 파일이나 폴더 하나의 이름을 윈도우에서 쓸 수 있게. 쓸 수 없으면 '' */
export function safePart(part) {
  let s = showName(part).replace(/[<>:"|?*\\/]/g, '_').replace(/[. ]+$/, '').trimStart();
  if (!s || s === '.' || s === '..') return '';
  if (RESERVED.test(s)) s = `_${s}`;
  if (s.length > 180) { const e = /\.[^.]{1,10}$/.exec(s)?.[0] || ''; s = s.slice(0, 180 - e.length) + e; }
  return s;
}
/** 압축 파일 속 자리 → 새 폴더 안의 안전한 자리(늘 그 폴더 안) */
export function safePath(name) {
  const parts = name.replace(/\\/g, '/').split('/');
  if (/^[a-z]:$/i.test(parts[0])) parts.shift();
  return parts.map(safePart).filter(Boolean).slice(0, 40).join('/');
}

// 눌러서 실행되는 종류(화면이 쓰지 못하게 막은 것, src-tauri/capabilities/default.json). 앱에서는 압축 일꾼이 '인터넷에서 받음' 표시를 붙여 풀고, 브라우저에서는 빼고 알린다
const PROGRAM = /\.(exe|dll|com|scr|cpl|msi|bat|cmd|ps1|vbs|vbe|js|jse|wsf|hta|lnk|url|reg|jar)$/i;
export const isProgram = (name) => PROGRAM.test(name);
/** 맥과 윈도우가 저절로 넣는 파일. 목록에 보이지 않는다 */
export const isJunk = (name) => /(^|\/)(__MACOSX(\/|$)|\.DS_Store$|Thumbs\.db$|desktop\.ini$)/i.test(name);

/**
 * 어디에 무엇을 풀지 정한다. entries: 엔진이 준 목록, want: 고른 자리 번호
 * programs: 프로그램 파일도 푼다. strip: 앞에서 뗄 자리('1반/과제'). 폴더 안에서 고른 것은 그 폴더부터 푼다
 * → { files: [{ i, path }], dirs: [자리], skipped: [{ name, why: 'program' | 'link' | 'name' }], top: 하나뿐인 맨 위 폴더 }
 */
export function planExtract(entries, want, { programs = false, strip = '' } = {}) {
  const cutAt = (n) => (strip && n.startsWith(`${strip}/`) ? n.slice(strip.length + 1) : n);
  const files = [], dirs = new Set(), skipped = [], used = new Map(); // 소문자 자리 → 'file' | 'dir'
  const folder = (path) => { // 같은 이름의 파일이 먼저 있으면 폴더 이름을 바꾼다
    let at = '';
    for (const p of path.split('/').filter(Boolean)) {
      let next = at ? `${at}/${p}` : p;
      for (let n = 2; used.get(next.toLowerCase()) === 'file'; n++) next = `${at ? `${at}/` : ''}${p} (${n})`;
      used.set(next.toLowerCase(), 'dir'); dirs.add(next); at = next;
    }
    return at;
  };
  for (const i of want) {
    const e = entries[i];
    if (!e || isJunk(e.name)) continue;
    if (e.link) { skipped.push({ name: showName(e.name), why: 'link' }); continue; }
    const path = safePath(cutAt(showName(e.name)));
    if (!path) { if (!e.dir) skipped.push({ name: showName(e.name), why: 'name' }); continue; }
    if (e.dir) { folder(path); continue; }
    if (!programs && isProgram(path)) { skipped.push({ name: showName(e.name), why: 'program' }); continue; }
    const cut = path.lastIndexOf('/'), dir = folder(path.slice(0, Math.max(cut, 0))), base = path.slice(cut + 1), dot = base.lastIndexOf('.');
    const at = (n) => `${dir ? `${dir}/` : ''}${n < 2 ? base : dot > 0 ? `${base.slice(0, dot)} (${n})${base.slice(dot)}` : `${base} (${n})`}`;
    let n = 1; while (used.has(at(n).toLowerCase())) n++; // 윈도우는 대소문자를 가리지 않는다
    used.set(at(n).toLowerCase(), 'file');
    files.push({ i, path: at(n) });
  }
  const tops = new Set([...files.map((f) => f.path), ...dirs].map((p) => p.split('/')[0]));
  const top = tops.size === 1 && dirs.has([...tops][0]) ? [...tops][0] : null;
  return { files, dirs: [...dirs], skipped, top };
}

/** 목록을 폴더별로 묶는다 → [{ dir, files: [{ i, name, ...entry }] }]. 사람이 읽는 차례(1반, 2반, 10반)로 */
export function groupByFolder(entries) {
  const order = new Intl.Collator('ko', { numeric: true }).compare, map = new Map();
  entries.forEach((e, i) => {
    if (isJunk(e.name)) return;
    const name = showName(e.name).replace(/\/+$/, ''), cut = name.lastIndexOf('/');
    if (e.dir) { if (!map.has(name)) map.set(name, []); return; }
    const dir = name.slice(0, Math.max(cut, 0));
    if (!map.has(dir)) map.set(dir, []);
    map.get(dir).push({ ...e, i, name: name.slice(cut + 1) });
  });
  return [...map].filter(([dir, f]) => f.length || ![...map.keys()].some((d) => d !== dir && d.startsWith(`${dir}/`)))
    .map(([dir, files]) => ({ dir, files: files.sort((a, b) => order(a.name, b.name)) })).sort((a, b) => order(a.dir, b.dir));
}

/** 윈도우 탐색기와 휴대폰이 우리말로 보여 주는 폴더. 디스크에는 영어로 적혀 있다 */
const SHOWN = { downloads: '다운로드', download: '다운로드', documents: '문서', desktop: '바탕 화면', pictures: '사진', music: '음악', videos: '동영상', movies: '동영상' };
/** 들어 있던 폴더의 자리를 조각으로. 모르면 null. folder: 안드로이드가 알려 준 자리(primary:Download/국어) */
const homeOf = (x) => (x.path ? x.path.split(/[\\/]/).slice(0, -x.name.split('/').length) : x.folder ? x.folder.split(/[:/]/).filter(Boolean) : null);
/** 모두가 들어 있는 가장 가까운 폴더의 이름. 드라이브와 사용자 폴더(계정 이름이 드러난다)는 쓰지 않는다 */
function sharedFolder(items) {
  const all = items.map(homeOf); if (all.some((x) => !x)) return '';
  let n = 0; while (all.every((x) => x.length > n && x[n].toLowerCase() === all[0][n].toLowerCase())) n++;
  const at = all[0].slice(0, n), users = at.findIndex((x) => /^(users|home)$/i.test(x)); if (n < 2 || (users >= 0 && users <= 1 && n <= users + 2)) return '';
  const own = at[n - 1], top = users >= 0 && users <= 1 ? n === users + 3 : n === 2 && /^primary$/i.test(at[0]);
  return (top && SHOWN[own.toLowerCase()]) || own;
}
/** 압축 파일의 이름: 하나면 그 이름, 여럿이면 함께 들어 있는 폴더 이름, 그런 폴더가 없으면 '첫 파일 외 2개' */
export function guessName(items) {
  if (!items.length) return '';
  const top = (n) => n.split('/')[0], one = top(items[0].name);
  if (items.every((x) => top(x.name) === one)) return items.length === 1 && !items[0].dir && !items[0].name.includes('/') ? one.replace(/\.[^.]+$/, '') || one : one;
  const first = items.find((x) => !x.dir) || items[0], title = top(first.name).replace(first.name.includes('/') ? /$^/ : /\.[^.]+$/, ''), more = new Set(items.map((x) => top(x.name))).size - 1;
  return safePart(sharedFolder(items)) || `${title} 외 ${more}개`;
}
