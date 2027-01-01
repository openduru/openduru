// 그림 자르기 창: 네 변을 끌거나 길이로 적는다. 값은 보이는 네 변(왼쪽, 위, 오른쪽, 아래)에서 잘라 낼 비율이다
import { group, num } from '../edit/hwp-dialog.js';
import { trim } from './layout.js';

const SIDES = ['l', 't', 'r', 'b'], NAMES = ['왼쪽', '위쪽', '오른쪽', '아래쪽'], PT_MM = 25.4 / 72;

/** look: 엔진의 picinfo(crop, 자르기 전 크기 w·h pt), bytes: 자르기 전 그림 → 새 네 변 | null */
export async function cropDialog(dialog, look, bytes) {
  const url = URL.createObjectURL(new Blob([bytes])), start = look.crop.map((v) => Math.max(0, v)), full = [look.w, look.h, look.w, look.h].map((v) => v * PT_MM);
  let crop = start;
  const mm = (i) => Math.round(crop[i] * full[i] * 10) / 10;
  try {
    const v = await dialog('그림 자르기', `<div class="wd-crop"><div class="wd-pic" style="aspect-ratio:${look.w}/${look.h};width:min(100%, ${Math.round((260 * look.w) / look.h)}px)"><img src="${url}" alt="" draggable="false"/><div class="wd-keep">${SIDES.map((s) => `<i data-side="${s}"></i>`).join('')}</div></div></div>
      ${group('잘라 낼 길이', `<div class="hd-grid">${SIDES.map((s, i) => num(s, NAMES[i], mm(i), { max: Math.round(full[i] * 10) / 10, step: 0.5, unit: 'mm' })).join('')}</div>`)}
      <div class="hd-line"><button type="button" data-whole>자르지 않은 그림으로</button></div>`, { width: 460, onOpen: (form) => {
      const pic = form.querySelector('.wd-pic'), keep = form.querySelector('.wd-keep');
      const draw = (but) => {
        Object.assign(keep.style, { left: `${crop[0] * 100}%`, top: `${crop[1] * 100}%`, right: `${crop[2] * 100}%`, bottom: `${crop[3] * 100}%` });
        SIDES.forEach((s, i) => { if (i !== but) form.elements[s].value = mm(i); });
      };
      SIDES.forEach((s, i) => form.elements[s].addEventListener('input', () => { crop = trim(crop, i, (parseFloat(form.elements[s].value) || 0) / full[i]); draw(i); }));
      form.querySelector('[data-whole]').addEventListener('click', () => { crop = [0, 0, 0, 0]; draw(-1); });
      keep.addEventListener('pointerdown', (e) => {
        const i = SIDES.indexOf(e.target.dataset.side);
        if (i < 0 || e.button) return;
        e.preventDefault(); e.target.setPointerCapture(e.pointerId);
        const move = (m) => { const r = pic.getBoundingClientRect(); crop = trim(crop, i, [(m.clientX - r.left) / r.width, (m.clientY - r.top) / r.height, (r.right - m.clientX) / r.width, (r.bottom - m.clientY) / r.height][i]); draw(-1); };
        const end = () => { e.target.removeEventListener('pointermove', move); };
        e.target.addEventListener('pointermove', move); e.target.addEventListener('pointerup', end, { once: true }); e.target.addEventListener('pointercancel', end, { once: true });
      });
      draw(-1);
    } });
    return v && crop.some((x, i) => Math.abs(x - look.crop[i]) > 1e-4) ? crop : null;
  } finally { URL.revokeObjectURL(url); }
}
