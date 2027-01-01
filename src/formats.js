// 형식 고르기의 틀: 두루두루가 다루는 형식을 기능별로 묶고, 무엇을 쓰고 무엇을 탐색기에 연결할지 정한다.
// 목록은 formats.json 하나다. 윈도우에 등록하는 쪽(src-tauri/src/shell)도 같은 파일을 읽는다. 새 형식을 더하는 법은 docs/FORMATS.md
import { APP_NAME } from './app-name.js';
import { fromApp } from './i18n/index.js';
import DATA from './formats.json' with { type: 'json' };

export const FORMATS = DATA.groups.map((g) => ({ ...g, title: fromApp(g.title), does: fromApp(g.does), exts: g.exts.map((e) => ({ ...e, name: fromApp(e.name) })) }));
const byExt = new Map(FORMATS.flatMap((g) => g.exts.map((e) => [e.ext, g])));
export const extOf = (name) => (/\.([^.\\/]+)$/.exec(name)?.[1] || '').toLowerCase();
/** 파일 이름 → 형식 묶음. 모르는 형식이면 null */
export function groupOf(name) {
  const e = extOf(name);
  return e === '001' && !/\.(zip|7z)\.001$/i.test(name) ? null : /^\d{3}$/.test(e) && /\.(zip|7z)\.\d{3}$/i.test(name) ? byExt.get('001') : byExt.get(e) || null;
}
export const groupById = (id) => FORMATS.find((g) => g.id === id) || null;

// saved = settings.formats = { off: [묶음], link: { 확장자: true | false } }. 처음 값과 다른 것만 적는다
/** 이 형식을 여는가. 무엇이든 끌 수 있다 */
export const formatOn = (id, saved) => !(saved?.off || []).includes(id);
/** 탐색기에서 두루두루로 열 수 있게 등록할 확장자인가(기본 프로그램을 바꾸지는 않는다) */
export const linked = (ext, saved) => { const g = byExt.get(ext); return !!g && formatOn(g.id, saved) && (saved?.link?.[ext] ?? g.exts.find((e) => e.ext === ext).link !== false); };
export const openExts = (saved) => FORMATS.filter((g) => formatOn(g.id, saved)).flatMap((g) => g.exts.map((e) => e.ext));
export const linkedExts = (saved) => [...byExt.keys()].filter((e) => linked(e, saved));
export const setFormat = (saved, id, on) => { const off = new Set(saved?.off || []); if (on) off.delete(id); else off.add(id); return { ...saved, off: [...off] }; };
export const setLink = (saved, ext, on) => { const link = { ...saved?.link }, base = byExt.get(ext)?.exts.find((e) => e.ext === ext).link !== false; if (on === base) delete link[ext]; else link[ext] = on; return { ...saved, link }; };
/** 묶음의 확장자가 하나라도 연결되어 있는가 */
export const groupLinked = (id, saved) => groupById(id).exts.some((e) => linked(e.ext, saved));
/** 묶음을 통째로 연결하거나 뺀다. 켜면 처음 고른 확장자로, 처음에 하나도 없는 묶음은 모두 */
export const setGroupLink = (saved, id, on) => { const { exts } = groupById(id), none = exts.every((e) => e.link === false); return exts.reduce((s, e) => setLink(s, e.ext, on && (none || e.link !== false)), saved); };
/** 한꺼번에 고르는 단추: 문서는 여러 묶음을 함께 */
export const LINK_SETS = [['문서', ['hangul', 'pdf', 'word', 'slides', 'sheet']], ['영상', ['video']], ['소리', ['sound']], ['사진', ['photo']], ['압축', ['archive']]];
export const setLinked = (ids, saved) => ids.some((id) => groupLinked(id, saved));
export const linkSet = (saved, ids, on) => ids.reduce((s, id) => setGroupLink(s, id, on), saved);
/** 모두 연결하거나 모두 뺀다. 꺼 둔 형식은 그대로 둔다 */
export const linkEvery = (saved, on) => FORMATS.filter((g) => formatOn(g.id, saved)).flatMap((g) => g.exts).reduce((s, e) => setLink(s, e.ext, on), saved);
export const linkBase = (saved) => ({ ...saved, link: {} });
/** 열기 창에서 한 묶음만 고르게 할 때 */
export const onlyFilters = (id) => [{ name: groupById(id).title, extensions: groupById(id).exts.map((e) => e.ext) }];
/** 설정 파일에서 온 값: 아는 이름만 남긴다 */
export function cleanFormats(v) {
  const off = (Array.isArray(v?.off) ? v.off : []).filter((id) => groupById(id));
  const link = Object.fromEntries(Object.entries(v?.link || {}).filter(([e, on]) => byExt.has(e) && typeof on === 'boolean'));
  return { off: [...new Set(off)], link };
}
/** 열기 대화상자의 파일 종류 */
export const openFilters = (saved) => {
  const on = FORMATS.filter((g) => g.exts.length && formatOn(g.id, saved));
  return [{ name: `${APP_NAME}로 열 수 있는 모든 파일`, extensions: on.flatMap((g) => g.exts.map((e) => e.ext)) }, ...on.map((g) => ({ name: g.title, extensions: g.exts.map((e) => e.ext) }))];
};
/** 꺼 둔 기능의 단추를 감춘다: <… data-format="묶음"> */
export function hideOff(root, saved) { for (const el of root.querySelectorAll('[data-format]')) el.classList.toggle('format-off', !formatOn(el.dataset.format, saved)); }
