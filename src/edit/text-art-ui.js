// 글맵시 창과 문서에 넣고 고치기. 글자를 휘는 것은 text-art.js, 윤곽을 엔진에 맡기는 것은 ../text-art-draw.js
import { group, select, mm, num, fromMm, check, color } from './hwp-dialog.js';
import { SHAPES, outlineOf, artPicture } from './text-art.js';
import { artFont, artFontName } from '../text-art-draw.js';
import { SUBST_MAP } from '../font-subst.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const flip = (n) => ((n & 255) << 16) | (n & 0xff00) | ((n >> 16) & 255);
const toInt = (hex) => flip(parseInt(hex.slice(1), 16)), toHex = (n, or) => (n == null ? or : `#${flip(n).toString(16).padStart(6, '0')}`);
const ALIGNS = [['LEFT', '왼쪽'], ['CENTER', '가운데'], ['RIGHT', '오른쪽']];

/** 글맵시면 그 내용, 아니면 null */
export function artOf(ops, o) { if (!o || o.path) return null; try { return JSON.parse(ops.doc.getTextArt(o.sec, o.para, o.ctrl)); } catch { return null; } }
export function setArt(ops, o, r) {
  ops.doc.setTextArt(o.sec, o.para, o.ctrl, JSON.stringify(r.art));
  ops.doc.setShapeProperties(o.sec, o.para, o.ctrl, JSON.stringify(r.look));
}
/** 커서가 있는 쪽의 커서 자리에 넣는다 */
export function addArt(editor, r) {
  const c = editor.caretRect, page = c?.pageIndex ?? 0, size = editor.adapter.pageSize(page), w = r.look.width / 75, h = r.look.height / 75;
  const x = Math.max(0, Math.min(c?.x ?? 0, size.width - w - 40)), y = Math.max(0, Math.min((c?.y ?? 0) + (c?.height ?? 0) + 4, size.height - h));
  editor.objects.add('rectangle', page, { x, y, w, h }, false, { made: (o) => setArt(editor.ops, o, r) });
}

/** now: 고칠 글맵시(내용과 도형 속성), text: 새로 넣을 때 처음 글 → { art, look } | null */
export async function artDialog(dialog, now, text = '') {
  const A = { text: text || '글맵시', font: '함초롬돋움', fontStyle: 'REGULAR', shape: 'RECTANGLE', lineSpacing: 120, charSpacing: 100, align: 'CENTER', shadowType: 0, shadowOffsetX: 3, shadowOffsetY: 3, shadowColor: 0xc0c0c0, ...now };
  const fonts = [...new Set([A.font, ...Object.keys(SUBST_MAP).filter((n) => /[가-힣]/.test(n))])], solid = !now || now.fillType === 'solid', lined = !!now && now.lineType > 0;
  const read = (form) => {
    const e = form.elements, n = (k) => Number(e[k].value), shadow = e.shadow.checked;
    return {
      art: { text: e.words.value.replace(/\r?\n/g, '\r\n'), font: e.font.value, fontStyle: e.bold.checked ? 'BOLD' : 'REGULAR', shape: e.shape.value, lineSpacing: n('lineSpacing'), charSpacing: n('charSpacing'), align: e.align.value, shadowType: shadow ? A.shadowType || 1 : 0, ...(shadow && { shadowOffsetX: n('sx'), shadowOffsetY: n('sy'), shadowColor: toInt(e.shadowColor.value) }) },
      look: { width: fromMm(e.w.value), height: fromMm(e.h.value), ...(solid || e.fill.dataset.touched ? { fillType: 'solid', fillBgColor: toInt(e.fill.value), fillPatType: -1 } : {}), ...(e.line.checked ? { lineType: now?.lineType || 1, borderColor: toInt(e.lineColor.value), borderWidth: fromMm(e.lineWidth.value) } : { lineType: 0 }) },
    };
  };
  let got = null;
  const fd = await dialog(now ? '글맵시 고치기' : '글맵시 넣기', `
    ${group('글', `<textarea name="words" rows="2" maxlength="200" class="hd-artwords" aria-label="글맵시 글">${esc(A.text)}</textarea>
      <div class="hd-grid">${select('font', '글꼴', fonts.map((f) => [esc(f), esc(f)]), esc(A.font))}${select('align', '여러 줄 정렬', ALIGNS, ALIGNS.some(([v]) => v === A.align) ? A.align : 'LEFT')}${num('charSpacing', '글자 간격', A.charSpacing, { min: 50, max: 500, step: 10, unit: '%' })}${num('lineSpacing', '줄 간격', A.lineSpacing, { min: 50, max: 500, step: 10, unit: '%' })}</div>
      <div class="hd-line">${check('bold', '굵게', /bold/i.test(A.fontStyle))}</div><p class="hint" data-font></p>`)}
    ${group('모양', `<div class="hd-artshapes" role="radiogroup" aria-label="글맵시 모양">${SHAPES.map(([v, t]) => `<label title="${t}"><input type="radio" name="shape" value="${v}" aria-label="${t}" ${v === A.shape ? 'checked' : ''}/><span data-shape="${v}"></span></label>`).join('')}</div>`)}
    ${group('색과 크기', `<div class="hd-grid">${color('fill', '글자색', toHex(solid ? now?.fillBgColor : null, '#1f5fa8'))}<span></span>${mm('w', '너비', now?.width || 28346, { min: 5 })}${mm('h', '높이', now?.height || 8504, { min: 3 })}</div>
      <div class="hd-line">${check('line', '테두리', lined)}${color('lineColor', '색', toHex(lined ? now.borderColor : null, '#000000'))}${mm('lineWidth', '굵기', lined ? now.borderWidth : 57, { min: 0.1, max: 10 })}</div>
      <div class="hd-line">${check('shadow', '그림자', A.shadowType > 0)}${color('shadowColor', '색', toHex(A.shadowColor, '#c0c0c0'))}${num('sx', '가로', A.shadowOffsetX, { min: -48, max: 48, unit: '%' })}${num('sy', '세로', A.shadowOffsetY, { min: -48, max: 48, unit: '%' })}</div>`)}`, { okLabel: now ? '고치기' : '넣기', width: 760, side: '<div class="hd-chartsee art" data-see></div>', onOpen: (form) => {
    const e = form.elements, see = form.querySelector('[data-see]'); let wait = 0, turn = 0;
    const draw = async () => {
      const mine = ++turn, { art, look } = read(form), said = form.querySelector('[data-font]'), sub = artFontName(art.font);
      said.textContent = SUBST_MAP[art.font] ? '' : `화면에서는 ${/Myeongjo/.test(sub) ? '명조' : '고딕'}로 표시됩니다.`; said.hidden = !said.textContent;
      form.querySelector('.hd-ok').disabled = !art.text.trim();
      for (const [k, on] of [['sx', e.shadow.checked], ['sy', e.shadow.checked], ['lineWidth', e.line.checked]]) e[k].disabled = !on;
      const fonts = await artFont(art.font, art.fontStyle).catch?.(() => null) ?? artFont(art.font, art.fontStyle);
      if (mine !== turn || !Array.isArray(fonts)) return;
      const path = art.text.trim() ? outlineOf(fonts, art) : '', ratio = look.width / look.height, c = (k) => e[k].value, line = e.line.checked ? `stroke="${c('lineColor')}" stroke-width="${Math.max(1, look.borderWidth / 75)}" vector-effect="non-scaling-stroke"` : '';
      see.style.aspectRatio = String(Math.max(0.5, Math.min(8, ratio)));
      see.innerHTML = path ? `<svg viewBox="-0.05 -0.05 1.1 1.1" preserveAspectRatio="none" role="img" aria-label="글맵시 미리 보기">${art.shadowType ? `<path d="${path}" fill="${c('shadowColor')}" transform="translate(${art.shadowOffsetX / 100} ${art.shadowOffsetY / 100})"/>` : ''}<path d="${path}" fill="${c('fill')}" ${line}/></svg>` : '';
    };
    const later = () => { clearTimeout(wait); wait = setTimeout(draw, 120); };
    form.addEventListener('input', later); form.addEventListener('change', (ev) => { if (ev.target.dataset.color === 'fill') e.fill.dataset.touched = '1'; later(); }); draw();
    // 모양 단추의 그림은 같은 글로 한 번만 그린다
    Promise.resolve(artFont('함초롬돋움')).then((f) => { for (const el of form.querySelectorAll('[data-shape]')) { const ring = /^ARCH|LINE_CIRCLE/.test(el.dataset.shape); el.innerHTML = artPicture(outlineOf(f, { text: /DOUBLE/.test(el.dataset.shape) ? '가나다\r라마바' : /TRIPLE/.test(el.dataset.shape) ? '가나다\r라마\r바사아' : ring ? '가나다라마바' : '가나다', shape: el.dataset.shape, lineSpacing: 120, charSpacing: 100, align: 'LEFT' })); } }).catch(() => {});
    form.addEventListener('submit', () => { got = read(form); }, true);
  } });
  return fd && got;
}
