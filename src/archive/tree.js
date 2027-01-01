// 압축 파일의 목록을 폴더로 짜고, 화면에 보일 줄을 고른다. 엔진이 준 차례(i)는 바꾸지 않는다.
import { isJunk, showName } from './names.js';

const order = new Intl.Collator('ko', { numeric: true }).compare; // 1반, 2반, 10반
const endOf = (p) => p.slice(p.lastIndexOf('/') + 1), upOf = (p) => p.slice(0, Math.max(p.lastIndexOf('/'), 0));
export const extOfName = (n) => (/\.([^.]{1,10})$/.exec(n)?.[1] || '').toLowerCase();

/** → Map(폴더 자리 → { path, name, dirs, files, size, packed, count, time, i }). 맨 위는 '' */
export function makeTree(entries) {
  const map = new Map(), node = (path) => ({ dir: true, path, name: endOf(path), dirs: [], files: [], size: 0, packed: 0, count: 0, time: '', i: -1 });
  map.set('', node(''));
  const folder = (path) => {
    if (map.has(path)) return map.get(path);
    const me = node(path); map.set(path, me); folder(upOf(path)).dirs.push(me);
    return me;
  };
  entries.forEach((e, i) => {
    if (isJunk(e.name)) return;
    const path = showName(e.name).replace(/\\/g, '/').split('/').filter(Boolean).join('/');
    if (!path) return;
    if (e.dir) { const d = folder(path); d.i = i; d.time = e.time; return; }
    folder(upOf(path)).files.push({ ...e, i, path, name: endOf(path) });
  });
  for (const d of map.values()) for (const f of d.files) for (let p = d.path; ; p = upOf(p)) { const u = map.get(p); u.size += f.size; u.packed += f.packed || 0; u.count++; if (!p) break; }
  for (const d of map.values()) d.dirs.sort((a, b) => order(a.name, b.name));
  return map;
}
/** 그 폴더 아래의 파일과 폴더 번호 모두(빈 폴더도) */
export function under(tree, path) {
  const out = [], go = (d) => { if (d.i >= 0) out.push(d.i); for (const f of d.files) out.push(f.i); d.dirs.forEach(go); }, d = tree.get(path);
  if (d) go(d);
  return out;
}

const BY = { name: (a, b) => order(a.name, b.name), size: (a, b) => a.size - b.size, packed: (a, b) => (a.packed || 0) - (b.packed || 0), kind: (a, b) => order(extOfName(a.name), extOfName(b.name)), time: (a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0) };
/**
 * 화면에 보일 줄. dir: 지금 폴더, query: 찾는 말, flat: 아래 폴더의 파일까지 한꺼번에, by·down: 차례
 * 줄마다 from(지금 폴더에서 그 파일이 든 폴더까지)이 있으면 이름 옆에 보인다. 폴더는 늘 위에 둔다
 */
export function rowsOf(tree, { dir = '', query = '', flat = false, by = 'name', down = false } = {}) {
  const top = tree.get(dir) || tree.get(''), q = query.trim().normalize('NFC').toLowerCase();
  let dirs = top.dirs, files = top.files;
  if (q || flat) {
    dirs = []; files = [];
    const cut = top.path ? top.path.length + 1 : 0, all = (d) => {
      for (const x of d.dirs) { if (q && x.name.toLowerCase().includes(q)) dirs.push({ ...x, from: upOf(x.path).slice(cut) }); all(x); }
      for (const f of d.files) if (!q || f.name.toLowerCase().includes(q)) files.push({ ...f, from: upOf(f.path).slice(cut) });
    };
    all(top);
  }
  const cmp = (a, b) => (down ? -1 : 1) * BY[by](a, b) || order(a.name, b.name) || order(a.path, b.path);
  return [...[...dirs].sort(cmp), ...[...files].sort(cmp)];
}
/** 자리를 마디로: '1반/과제' → [['1반', '1반'], ['과제', '1반/과제']] */
export const crumbs = (dir) => (dir ? dir.split('/').map((n, k, all) => [n, all.slice(0, k + 1).join('/')]) : []);
export { upOf };
