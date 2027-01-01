import { readPath } from './platform.js';
// 사용자가 고른 글꼴 파일(TTF·OTF)을 이 창에서만 쓰도록 등록한다.
// 글꼴 파일 안의 이름(한글 이름·영문 이름 모두)을 읽어 그 이름으로 등록하므로,
// 문서에 "함초롬바탕"이라고 적혀 있으면 사용자가 가진 함초롬바탕 파일이 그대로 쓰인다.
// 글꼴 파일은 앱에 넣지 않고, 어디에도 올리지 않는다.

function readNames(buf) {
  const dv = new DataView(buf);
  let base = 0;
  const tag = dv.getUint32(0);
  if (tag === 0x74746366) base = dv.getUint32(12); // 'ttcf' → 첫 글꼴
  else if (tag === 0x774f4646 || tag === 0x774f4632) return []; // woff/woff2: 이름은 파일명으로
  const numTables = dv.getUint16(base + 4);
  let nameOff = -1;
  for (let i = 0; i < numTables; i++) {
    const rec = base + 12 + i * 16;
    if (dv.getUint32(rec) === 0x6e616d65) { nameOff = dv.getUint32(rec + 8); break; } // 'name'
  }
  if (nameOff < 0) return [];
  const count = dv.getUint16(nameOff + 2);
  const strOff = nameOff + dv.getUint16(nameOff + 4);
  const names = new Set();
  for (let i = 0; i < count; i++) {
    const r = nameOff + 6 + i * 12;
    const platform = dv.getUint16(r);
    const nameId = dv.getUint16(r + 6);
    if (nameId !== 1 && nameId !== 4 && nameId !== 16) continue; // family, full, typographic family
    const len = dv.getUint16(r + 8);
    const off = strOff + dv.getUint16(r + 10);
    let s = '';
    if (platform === 3 || platform === 0) {
      for (let j = 0; j + 1 < len; j += 2) s += String.fromCharCode(dv.getUint16(off + j));
    } else if (platform === 1) {
      for (let j = 0; j < len; j++) s += String.fromCharCode(dv.getUint8(off + j));
    }
    s = s.replace(/\0/g, '').trim();
    if (s) names.add(s);
  }
  return [...names];
}

export const loadedFonts = [];

export async function registerFontFiles(files) {
  const added = [];
  for (const file of files) added.push(...(await registerFontBuffer(await file.arrayBuffer(), file.name)));
  return added;
}

/** 글꼴 파일 내용(ArrayBuffer)을 그 안의 이름들로 등록한다. source는 표시용(파일 이름 또는 '한글 설치 폴더'). */
export async function registerFontBuffer(buf, fileName, source = 'user') {
  let names = [];
  try { names = readNames(buf); } catch { names = []; }
  if (!names.length) names = [fileName.replace(/\.[^.]+$/, '')];
  for (const family of names) {
    const face = new FontFace(family, buf);
    await face.load();
    document.fonts.add(face);
  }
  loadedFonts.push({ file: fileName, names, source, buf });
  return names;
}

/** 불러온 글꼴 파일의 내용. 없으면 null */
export const fontBuffer = (name) => loadedFonts.findLast((f) => f.buf && f.names.some((n) => norm(n) === norm(name)))?.buf || null;

// ---- 내 글꼴 폴더(앱, 기본 꺼짐) ----
// 사용자가 설정에서 직접 고른 폴더만 본다. 파일은 복사·저장·전송하지 않고, 문서에 필요한 글꼴만
// 이 PC 안에서 그 자리에서 읽어 이 창에서만 쓴다. 목록도 메모리에만 둔다(앱을 닫으면 사라짐).
const norm = (s) => s.replace(/\s+/g, '').toLowerCase();
let dirIndex = null; // { dir, list: Promise<Map<정규화 이름, 경로>> }
export function fontDirIndex(dir) {
  const t = typeof window !== 'undefined' ? window.__TAURI__ : null;
  if (!t?.core?.invoke || !dir) return Promise.resolve(new Map());
  if (!dirIndex || dirIndex.dir !== dir) {
    dirIndex = {
      dir,
      list: t.core.invoke('font_dir_list', { dir }).then((list) => {
        const m = new Map();
        for (const f of list || []) for (const n of f.names || []) if (!m.has(norm(n))) m.set(norm(n), f.path);
        return m;
      }).catch(() => new Map()),
    };
  }
  return dirIndex.list;
}

/** 없는 글꼴 이름들 가운데 고른 폴더에 있는 것을 불러온다. 불러온 이름(문서에 적힌 이름)을 돌려준다. */
export async function loadDirFonts(dir, missing) {
  const t = window.__TAURI__;
  if (!t?.fs?.readFile || !missing.length || !dir) return [];
  const idx = await fontDirIndex(dir);
  const byPath = new Map();
  for (const name of missing) {
    const p = idx.get(norm(name));
    if (p && !loadedFonts.some((f) => f.file === p)) (byPath.get(p) || byPath.set(p, []).get(p)).push(name);
  }
  const loaded = [];
  for (const [path, names] of byPath) {
    try {
      const bytes = await readPath(path);
      const got = await registerFontBuffer(bytes.buffer ? bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) : new Uint8Array(bytes).buffer, path, 'dir');
      loaded.push(...names.filter((n) => got.some((g) => norm(g) === norm(n))));
    } catch (e) { console.warn('내 글꼴 폴더', path, e); }
  }
  return loaded;
}

export function dirLoadedNames() {
  return loadedFonts.filter((f) => f.source === 'dir').flatMap((f) => f.names);
}

/** 브라우저가 이 글꼴 이름을 그릴 수 있는지(설치됐거나 불러왔는지) 대략 확인한다. */
export function fontAvailable(family) {
  try {
    return document.fonts.check(`16px "${family}"`, '가');
  } catch {
    return false;
  }
}

/** 무료 대체 글꼴로 대신 그리는 이름(font-subst.js가 채운다). 이 이름들은 "설치됨"으로 치지 않는다. */
export const substitutedNames = new Set();

const localTried = new Map(); // 문서 글꼴 이름 → Promise<boolean>
/**
 * 깔려 있는데 가족 이름으로는 못 찾는 글꼴을 전체 이름(local)으로 찾아 그 이름으로 등록한다. 새로 찾은 이름을 돌려준다.
 * 윈도우 글꼴 목록은 'HY신명조'·'KoPub바탕체 Bold'·'나눔스퀘어 Bold' 같은 이름을 굵기로 나눠 묶어서, 한글이 쓰는 그 이름이
 * 가족 이름에는 없다. 글꼴 파일을 읽거나 복사하지 않고 이 PC의 것을 그대로 쓴다.
 */
export async function loadLocalFonts(missing) {
  const found = [];
  await Promise.all([...new Set(missing)].map(async (name) => {
    if (substitutedNames.has(name)) return;
    if (!localTried.has(name)) {
      const q = (s) => `local(${JSON.stringify(s)})`;
      localTried.set(name, new FontFace(name, `${q(name)}, ${q(`${name} Regular`)}`).load().then((face) => {
        document.fonts.add(face);
        loadedFonts.push({ names: [name], source: 'local' });
        found.push(name);
        return true;
      }, () => false));
    }
    await localTried.get(name);
  }));
  return found;
}

/** 확실히 확인하려면 폭을 비교한다: 없는 글꼴은 대체 글꼴과 폭이 같다. */
export function fontInstalled(family) {
  if (substitutedNames.has(family)) return false;
  const c = document.createElement('canvas').getContext('2d');
  const sample = '가나다라마바사 ABCabc 123';
  const widths = ['monospace', 'serif', 'sans-serif'].map((fb) => {
    c.font = `40px ${fb}`;
    const base = c.measureText(sample).width;
    c.font = `40px "${family}", ${fb}`;
    return c.measureText(sample).width !== base;
  });
  return widths.some(Boolean) || loadedFonts.some((f) => f.names.includes(family));
}
