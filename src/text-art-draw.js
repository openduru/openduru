// 글맵시 그리기: 엔진이 윤곽이 없다고 한 글맵시의 윤곽을 글꼴로 만들어 맡긴다.
// 브라우저는 이 PC에 깔린 글꼴의 파일을 내주지 않는다. 사용자가 불러온 글꼴과 함께 넣은 무료 대체 글꼴로 만든다.
import { fontBuffer } from './fonts.js';
import { fontBytes, SUBST_MAP } from './font-subst.js';
import { outlineOf } from './edit/text-art.js';

const GOTHIC = 'OpenDuru Gothic 09', MYEONGJO = 'OpenDuru Myeongjo 08';
const opened = new Map(); // 이름|굵기 → 글꼴(들). 불러오는 중이면 Promise
/** 이 글꼴 이름의 글맵시를 어느 대체 글꼴로 그리는지 */
export const artFontName = (name) => SUBST_MAP[name] || (/명조|바탕|궁서|신문|batang|myeong|serif|times/i.test(name) && !/sans/i.test(name) ? MYEONGJO : GOTHIC);

async function load(name, bold) {
  const { default: kit } = await import('@pdf-lib/fontkit'), open = (b) => kit.create(new Uint8Array(b)), list = [], own = fontBuffer(name);
  if (own) try { list.push(open(own)); } catch (e) { console.warn('글맵시 글꼴', name, e); }
  for (const n of new Set([artFontName(name), GOTHIC])) try { list.push(open(await fontBytes(n, bold))); } catch (e) { console.warn('글맵시 글꼴', n, e); }
  if (!list.length) throw new Error('글꼴을 불러오지 못했습니다');
  return list;
}
const isBold = (style) => /bold|굵/i.test(style || '');
/** 글꼴 묶음(앞에서부터 글자가 있는 것을 쓴다). 이미 불렀으면 바로, 아니면 Promise */
export function artFont(name, style = '') {
  const key = `${name}|${isBold(style)}`;
  if (!opened.has(key)) { const p = load(name, isBold(style)).then((f) => { opened.set(key, f); return f; }, (e) => { opened.delete(key); throw e; }); opened.set(key, p); }
  return opened.get(key);
}
const failed = new Set();
/** 없는 윤곽을 채운다. 바로 다 채웠으면 true, 글꼴을 기다려야 하면 Promise, 채울 것이 없으면 false */
export function fillOutlines(doc) {
  const miss = JSON.parse(doc.getMissingTextArts()).filter((k) => !failed.has(k));
  if (!miss.length) return false;
  const put = (key, fonts) => { try { if (doc.setTextArtOutline(key, outlineOf(fonts, JSON.parse(key)))) return; } catch (e) { console.warn('글맵시', e); } failed.add(key); };
  const wait = [];
  for (const key of miss) {
    const a = JSON.parse(key), f = artFont(a.font, a.fontStyle);
    if (Array.isArray(f)) put(key, f); else wait.push(f.then((v) => put(key, v), () => failed.add(key)));
  }
  return wait.length ? Promise.all(wait) : true;
}
