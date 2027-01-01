// PDF 양식(입력 칸)에 값을 넣는다. pdf-lib만 쓴다.
import { PDFName, PDFDict, PDFTextField, PDFCheckBox, PDFRadioGroup, PDFDropdown, PDFOptionList } from 'pdf-lib';

/** 양식 칸의 글자 크기(pt). 0이거나 칸보다 크면 알맞게 정한다. 화면과 저장이 함께 쓴다 */
export const fieldSize = (size, height, multi) => { const room = multi ? height * 0.45 : height * 0.85; return size > 0 && size <= room ? size : Math.max(4, Math.min(12, multi ? 12 : height * 0.62)); };
/**
 * 화면 쪽을 그릴 때 체크·라디오의 모습은 건너뛴다(그 자리에는 입력 칸을 얹는다).
 * pdf.js 6은 켜진 모습과 꺼진 모습을 모두 보내서, 그대로 그리면 두 모습이 겹치고 꺼진 칸도 켜진 듯 보인다.
 */
export function noTicks(OPS) {
  let skip = false;
  return (i, { fnArray, argsArray }) => {
    if (fnArray[i] === OPS.beginAnnotation && argsArray[i]?.[5]) skip = true; // 여섯째 값이 'checked'나 'unchecked'
    const show = !skip; if (fnArray[i] === OPS.endAnnotation) skip = false; return show;
  };
}
export const hasForm = (doc) => { const f = doc.catalog.lookup(PDFName.of('AcroForm')); return f instanceof PDFDict && f.has(PDFName.of('Fields')); };

/** values: { 칸 이름: 글 | true/false | 고른 값 | [고른 값…] }, font: () => 넣은 글꼴 */
export async function fillForm(doc, values, font, onWarn = () => {}) {
  if (!hasForm(doc)) return;
  const form = doc.getForm(), bad = []; let f = null;
  if (form.hasXFA()) form.deleteXFA(); // XFA 양식이 남으면 다른 프로그램이 새 값을 보지 못한다
  for (const [name, v] of Object.entries(values)) {
    try {
      const x = form.getField(name);
      if (x instanceof PDFTextField) { if (x.isRichFormatted()) x.disableRichFormatting(); const max = x.getMaxLength(); x.setText(v ? (max != null ? String(v).slice(0, max) : String(v)) : undefined); }
      else if (x instanceof PDFCheckBox) { if (v) x.check(); else x.uncheck(); }
      else if (x instanceof PDFRadioGroup) { if (v == null) x.clear(); else pick(x, v); }
      else if (x instanceof PDFDropdown || x instanceof PDFOptionList) { const l = [].concat(v ?? []).filter((s) => s !== ''); if (l.length) x.select(l); else x.clear(); }
      if (x instanceof PDFTextField || x instanceof PDFDropdown || x instanceof PDFOptionList) { f ??= await font();
        if (x instanceof PDFTextField || x instanceof PDFDropdown) { const w = x.acroField.getWidgets()[0], now = Number(/([\d.]+)\s+Tf/.exec(w?.getDefaultAppearance() || x.acroField.getDefaultAppearance() || '')?.[1] || 0), size = w ? fieldSize(now, w.getRectangle().height, x instanceof PDFTextField && x.isMultiline()) : 0; if (size && size !== now) try { x.setFontSize(size); } catch { /* 모양 정보가 없는 칸은 그대로 */ } }
        x.updateAppearances(f); } else x.defaultUpdateAppearances?.(f ?? form.getDefaultFont());
    } catch (e) { bad.push(name); console.warn('양식 칸', name, e); }
  }
  if (bad.length) onWarn(`넣지 못한 칸이 있습니다: ${bad.slice(0, 5).join(', ')}${bad.length > 5 ? ` 등 ${bad.length}개` : ''}`);
}
/** 라디오 단추: 화면이 준 값은 단추의 켜짐 이름이다 */
function pick(x, v) {
  const on = x.acroField.getOnValues(), i = on.findIndex((o) => o.decodeText() === v);
  if (i >= 0) x.acroField.setValue(on[i]); else x.select(v); // 화면이 준 켜짐 이름이 먼저다. 보이는 이름과 엇갈릴 수 있다(이름 '1'의 켜짐 값이 '0')
}
export function flattenForm(doc, onWarn = () => {}) {
  try { doc.getForm().flatten({ updateFieldAppearances: false }); } catch (e) { console.warn('양식 새기기', e); onWarn('이 PDF의 양식 칸 일부는 새 파일에 옮기지 못했습니다.'); }
}
