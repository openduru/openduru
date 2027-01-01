// 찾기·바꾸기 창의 '서식' 칸들. 찾을 서식과 바꿀 서식이 같은 칸을 쓴다
import { styleLabel } from '../i18n/index.js';
import { numberBox } from '../ui/number-box.js';
import { SIZES } from './sizes.js';
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ALIGN = [['justify', '양쪽'], ['left', '왼쪽'], ['center', '가운데'], ['right', '오른쪽'], ['distribute', '배분'], ['split', '나눔']];
const FLAGS = [['bold', '굵게'], ['italic', '기울임'], ['underline', '밑줄'], ['strike', '취소선']];

/** box 안에 칸을 만든다. any: 정하지 않은 칸에 보일 말. → { read(), clear(), fill(값), lists({ fonts, styles }) } */
export function formatFields(box, any) {
  const opt = (list) => `<option value="">${any}</option>${list.map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join('')}`;
  box.innerHTML = `<label>글꼴<input data-f="font" list="ff-fonts" placeholder="${any}" /></label><label>크기${numberBox({ 'data-f': 'size', min: 1, max: 4096, step: 0.5, placeholder: any }, { unit: 'pt', by: 1, list: SIZES })}</label>
    ${FLAGS.map(([k, t]) => `<label>${t}<select data-f="${k}">${opt([['1', '있음'], ['0', '없음']])}</select></label>`).join('')}
    <label>글자 색<span><input type="checkbox" data-f="useColor" aria-label="글자 색 정하기" /><input type="color" data-f="color" value="#000000" aria-label="글자 색" /></span></label>
    <label>정렬<select data-f="align">${opt(ALIGN)}</select></label><label>스타일<select data-f="style">${opt([])}</select></label>`;
  const el = (k) => box.querySelector(`[data-f="${k}"]`);
  el('color').addEventListener('input', () => { el('useColor').checked = true; });
  const flag = (k) => (el(k).value === '' ? null : el(k).value === '1');
  return {
    read: () => ({ font: el('font').value.trim() || null, size: parseFloat(el('size').value) || null, ...Object.fromEntries(FLAGS.map(([k]) => [k, flag(k)])), color: el('useColor').checked ? el('color').value : null, align: el('align').value || null, style: el('style').value === '' ? null : Number(el('style').value) }),
    clear() { for (const x of box.querySelectorAll('input, select')) if (x.type === 'checkbox') x.checked = false; else if (x.type === 'color') x.value = '#000000'; else x.value = ''; },
    /** 커서 자리의 모양을 채운다 */
    fill(c, p) {
      el('font').value = c.fontFamily || ''; el('size').value = c.fontSize ? c.fontSize / 100 : '';
      for (const [k] of FLAGS) el(k).value = c[k === 'strike' ? 'strikethrough' : k] ? '1' : '0';
      el('useColor').checked = true; el('color').value = /^#[0-9a-f]{6}$/i.test(c.textColor || '') ? c.textColor : '#000000'; el('align').value = p?.alignment || '';
    },
    lists(styles) { const now = el('style').value; el('style').innerHTML = opt(styles.map((s) => [s.id, styleLabel(s.name, s.englishName)])); el('style').value = now; },
  };
}
/** 바꿀 서식 → replaceHits의 to */
export function toChange(w) {
  const char = {};
  if (w.font) char.fontName = w.font;
  if (w.size) char.fontSize = Math.round(w.size * 100);
  if (w.bold != null) char.bold = w.bold;
  if (w.italic != null) char.italic = w.italic;
  if (w.underline != null) Object.assign(char, { underline: w.underline, underlineType: w.underline ? 'Bottom' : 'None' });
  if (w.strike != null) char.strikethrough = w.strike;
  if (w.color) char.textColor = w.color;
  return { char: Object.keys(char).length ? char : null, para: w.align ? { alignment: w.align } : null, style: w.style };
}
