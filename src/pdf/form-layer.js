// PDF 양식의 입력 칸을 쪽 위에 얹는다. 고친 값은 onSet(칸 이름, 값)으로 알린다.
import { fieldSize } from './forms.js';

const hex = (c, none) => (c ? `rgb(${[...c].join(',')})` : none);

export function formLayer(widgets, view, values, onSet) {
  const box = document.createElement('div'); box.className = 'pdf-form';
  for (const w of widgets) {
    const kind = w.fieldType === 'Tx' ? 'text' : w.fieldType === 'Ch' ? 'choice' : w.checkBox ? 'check' : w.radioButton ? 'radio' : null;
    if (!kind) continue;
    const has = Object.hasOwn(values, w.fieldName), v = has ? values[w.fieldName] : w.fieldValue, k = view.vp.scale;
    let e;
    if (kind === 'text') { e = document.createElement(w.multiLine ? 'textarea' : 'input'); if (!w.multiLine) e.type = w.password ? 'password' : 'text'; e.value = v ?? ''; if (w.maxLen) e.maxLength = w.maxLen; e.spellcheck = false; e.style.textAlign = ['left', 'center', 'right'][w.textAlignment] || 'left'; }
    else if (kind === 'choice') {
      e = document.createElement('select'); if (w.multiSelect) e.multiple = true; else if (!w.combo) e.size = Math.max(2, w.options.length);
      const now = [].concat(v ?? []), opts = [...w.options];
      if (w.combo && !now.length) opts.unshift({ exportValue: '', displayValue: '' });
      for (const x of now) if (x && !opts.some((o) => o.exportValue === x || o.displayValue === x)) opts.push({ exportValue: x, displayValue: x });
      for (const o of opts) { const c = new Option(o.displayValue, o.exportValue); c.selected = now.includes(o.exportValue) || now.includes(o.displayValue); e.add(c); }
    } else { e = document.createElement('input'); e.type = kind === 'check' ? 'checkbox' : 'radio'; e.name = `pdf-${w.fieldName}`; e.checked = kind === 'check' ? (has ? !!v : v != null && v !== 'Off' && v === w.exportValue) : v === w.buttonValue && v != null; }
    const [x1, y1, x2, y2] = w.rect, t = view.t, at = (x, y) => [t[0] * x + t[2] * y + t[4], t[1] * x + t[3] * y + t[5]], a = at(x1, y1), b = at(x2, y2);
    const W = Math.abs(a[0] - b[0]), H = Math.abs(a[1] - b[1]), turn = (view.rot - (w.rotation || 0) + 360) % 360, side = turn % 180 !== 0, cw = side ? H : W, ch = side ? W : H;
    const cs = e.style; cs.width = `${cw}px`; cs.height = `${ch}px`; cs.left = `${(a[0] + b[0]) / 2 - cw / 2}px`; cs.top = `${(a[1] + b[1]) / 2 - ch / 2}px`;
    if (turn) cs.transform = `rotate(${turn}deg)`;
    if (kind === 'text' || kind === 'choice') { cs.fontSize = `${(fieldSize(w.defaultAppearanceData?.fontSize || 0, ch / k, w.multiLine) * k).toFixed(1)}px`; cs.color = hex(w.defaultAppearanceData?.fontColor, '#000'); }
    e.setAttribute('aria-label', w.alternativeText || w.fieldName); e.title = w.alternativeText || '';
    e.dataset.field = w.fieldName; e.dataset.kind = kind; if (kind === 'radio') e.dataset.value = w.buttonValue;
    if (w.required) { e.required = true; e.classList.add('need'); }
    e.disabled = !!w.readOnly;
    e.addEventListener('change', () => {
      const val = kind === 'check' ? e.checked : kind === 'radio' ? w.buttonValue : e.multiple ? [...e.selectedOptions].map((o) => o.value) : e.value;
      // 같은 이름의 칸은 함께 바뀐다
      document.querySelectorAll('.pdf-form [data-field]').forEach((o) => { if (o !== e && o.dataset.field === w.fieldName && o.closest('.page')?.__pdf === e.closest('.page')?.__pdf) { if (kind === 'check') o.checked = val; else if (kind === 'text' || (kind === 'choice' && !e.multiple)) o.value = val; } });
      onSet(w.fieldName, val);
    });
    box.append(e);
  }
  return box;
}
