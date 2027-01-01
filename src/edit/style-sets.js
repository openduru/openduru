// 스타일을 파일로 내보내고 가져오기, 여러 스타일을 한 번에 갈아입히는 스타일마당. 화면(DOM)을 모른다.
import { styleDetail, createStyle, changeStyle } from './format-ops.js';
import { CHAR, PARA } from './format-copy.js';
import { APP_NAME } from '../app-name.js';

const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o?.[k] !== undefined && o[k] !== null).map((k) => [k, o[k]]));
const isPara = (s) => s.type === 0 || s.type == null;
/** 문서의 문단 스타일을 옮겨 담을 꼴로. 번호·글머리표의 연결은 문서마다 달라 담지 않는다(개요는 담는다) */
export function takeStyles(ops) {
  const list = ops.styles().filter(isPara), name = new Map(list.map((s) => [s.id, s.name]));
  return list.map((s) => {
    const d = styleDetail(ops, s.id) || {}, c = d.charProps || {}, p = d.paraProps || {}, para = pick(p, PARA);
    delete para.numberingId; if (para.headType !== 'Outline') { delete para.headType; delete para.paraLevel; }
    return { name: s.name, englishName: s.englishName || '', next: name.get(s.nextStyleId) ?? s.name, char: { ...pick(c, CHAR), fonts: c.fontFamilies || (c.fontFamily ? Array(7).fill(c.fontFamily) : null) }, para };
  });
}
/** 담은 스타일을 문서에 넣는다. same: 이름이 같은 것을 'change' 고치기 | 'keep' 그대로 두기. { added, changed } */
export function giveStyles(ops, items, same = 'change') {
  let added = 0, changed = 0; const put = [];
  for (const it of items) {
    const old = ops.styles().find((s) => isPara(s) && s.name === it.name);
    if (old && same === 'keep') continue;
    const { fonts, ...rest } = it.char || {}, char = fonts ? ops.expandLangs({ ...rest, langs: { fontNames: fonts } }, {}) : rest;
    let id = old?.id;
    if (old) { changeStyle(ops, id, { name: old.name, englishName: old.englishName, next: old.nextStyleId }, char, it.para || {}); changed++; } else { id = createStyle(ops, { name: it.name, englishName: it.englishName }, char, it.para || {}); added++; }
    put.push([id, it]);
  }
  const all = ops.styles(); // 다음 스타일은 모두 넣은 뒤에 이름으로 잇는다
  for (const [id, it] of put) { const to = it.next && all.find((s) => isPara(s) && s.name === it.next), me = all.find((s) => s.id === id); if (to && me && me.nextStyleId !== to.id) changeStyle(ops, id, { name: me.name, englishName: me.englishName, next: to.id }); }
  return { added, changed };
}
export const stylesToFile = (list) => new TextEncoder().encode(JSON.stringify({ openduru: 'styles', version: 1, styles: list }, null, 1));
export function stylesFromFile(bytes) {
  let d = null;
  try { d = JSON.parse(new TextDecoder().decode(bytes)); } catch { /* 아래에서 알린다 */ }
  if (d?.openduru !== 'styles' || !Array.isArray(d.styles)) throw new Error(`${APP_NAME} 스타일 파일이나 한글 문서가 아닙니다.`);
  const keep = (o, keys) => pick(o && typeof o === 'object' ? o : {}, keys);
  return d.styles.filter((s) => typeof s?.name === 'string' && s.name.trim()).slice(0, 200).map((s) => ({ name: s.name.slice(0, 80), englishName: String(s.englishName || '').slice(0, 80), next: String(s.next || ''), char: { ...keep(s.char, CHAR), ...(Array.isArray(s.char?.fonts) && s.char.fonts.length === 7 ? { fonts: s.char.fonts.map(String) } : {}) }, para: keep(s.para, PARA.filter((k) => k !== 'numberingId')) }));
}

// ---------------- 스타일마당 ----------------
const pt = (n) => Math.round(n * 100), INK = '#1f2937';
const c = (size, more = {}) => ({ fontSize: pt(size), bold: false, italic: false, underline: false, underlineType: 'None', textColor: '#000000', ...more });
const p = (more = {}) => ({ alignment: 'justify', lineSpacingType: 'Percent', lineSpacing: 160, marginLeft: 0, marginRight: 0, indent: 0, spacingBefore: 0, spacingAfter: 0, ...more });
/** 묶음마다 바꿀 스타일. 문서에 없는 이름은 새로 만들지 않고 '본문'과 '개요 1~4', '바탕글'만 손댄다. 글꼴은 그대로 둔다 */
export const SETS = [
  { id: 'plain', name: '기본', about: '바탕 10pt, 개요도 같은 크기', of: { 바탕글: [c(10), p()], 본문: [c(10), p({ marginLeft: 1500 })], '개요 1': [c(10), p({ marginLeft: 1000 })], '개요 2': [c(10), p({ marginLeft: 2000 })], '개요 3': [c(10), p({ marginLeft: 3000 })], '개요 4': [c(10), p({ marginLeft: 4000 })] } },
  { id: 'report', name: '보고서', about: '제목은 굵고 크게, 본문은 넉넉하게', of: { 바탕글: [c(11), p({ lineSpacing: 170 })], 본문: [c(11), p({ lineSpacing: 170, marginLeft: 1000, spacingAfter: 300 })], '개요 1': [c(16, { bold: true, textColor: INK }), p({ alignment: 'left', spacingBefore: 1400, spacingAfter: 600 })], '개요 2': [c(13.5, { bold: true, textColor: INK }), p({ alignment: 'left', marginLeft: 500, spacingBefore: 900, spacingAfter: 400 })], '개요 3': [c(12, { bold: true }), p({ alignment: 'left', marginLeft: 1000, spacingBefore: 500, spacingAfter: 200 })], '개요 4': [c(11), p({ alignment: 'left', marginLeft: 1500, spacingBefore: 300 })] } },
  { id: 'letter', name: '안내문', about: '글자가 크고 줄 사이가 넓은 모양', of: { 바탕글: [c(12), p({ lineSpacing: 180 })], 본문: [c(12), p({ lineSpacing: 180, indent: 1200, spacingAfter: 400 })], '개요 1': [c(15, { bold: true, textColor: '#0f766e' }), p({ alignment: 'left', spacingBefore: 1000, spacingAfter: 400 })], '개요 2': [c(13, { bold: true }), p({ alignment: 'left', marginLeft: 800, spacingBefore: 500, spacingAfter: 200 })], '개요 3': [c(12), p({ alignment: 'left', marginLeft: 1600 })], '개요 4': [c(12), p({ alignment: 'left', marginLeft: 2400 })] } },
  { id: 'book', name: '책', about: '첫 줄 들여쓰기, 제목은 가운데', of: { 바탕글: [c(10.5), p({ lineSpacing: 175 })], 본문: [c(10.5), p({ lineSpacing: 175, indent: 1050 })], '개요 1': [c(18, { bold: true }), p({ alignment: 'center', spacingBefore: 2400, spacingAfter: 1800 })], '개요 2': [c(13, { bold: true }), p({ alignment: 'left', spacingBefore: 1200, spacingAfter: 600 })], '개요 3': [c(11, { bold: true }), p({ alignment: 'left', spacingBefore: 700, spacingAfter: 300 })], '개요 4': [c(10.5, { bold: true }), p({ alignment: 'left', spacingBefore: 400 })] } },
  { id: 'dense', name: '촘촘하게', about: '한 쪽에 많이 담는 모양', of: { 바탕글: [c(9.5), p({ lineSpacing: 140 })], 본문: [c(9.5), p({ lineSpacing: 140, marginLeft: 500 })], '개요 1': [c(12, { bold: true }), p({ alignment: 'left', lineSpacing: 140, spacingBefore: 500, spacingAfter: 150 })], '개요 2': [c(10.5, { bold: true }), p({ alignment: 'left', lineSpacing: 140, marginLeft: 400, spacingBefore: 250 })], '개요 3': [c(9.5, { bold: true }), p({ alignment: 'left', lineSpacing: 140, marginLeft: 800 })], '개요 4': [c(9.5), p({ alignment: 'left', lineSpacing: 140, marginLeft: 1200 })] } },
];
/** 묶음을 입힌다. 바꾼 스타일 수 */
export function wearSet(ops, set) {
  let n = 0;
  for (const s of ops.styles().filter(isPara)) { const v = set.of[s.name]; if (v) { changeStyle(ops, s.id, { name: s.name, englishName: s.englishName, next: s.nextStyleId }, v[0], v[1]); n++; } }
  return n;
}
