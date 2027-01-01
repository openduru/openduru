// 매크로의 걸음을 적고 읽는다. 한 줄에 걸음 하나인 글이라 사람이 읽고 고칠 수 있다.
// 여기 적힌 여덟 가지 말고는 할 수 있는 일이 없다: 파일을 읽거나 인터넷에 이을 수 없다.
const NAMED = { ArrowLeft: '왼쪽', ArrowRight: '오른쪽', ArrowUp: '위', ArrowDown: '아래', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', Backspace: 'Backspace', Delete: 'Delete', Enter: 'Enter', Tab: 'Tab', Escape: 'Esc', Insert: 'Insert', Space: 'Space', BracketLeft: '[', BracketRight: ']', NumpadAdd: 'Num+', NumpadSubtract: 'Num-' };
const CODES = Object.fromEntries(Object.entries(NAMED).map(([k, v]) => [v.toLowerCase(), k]));
export const MAX_RUN = 20000;

/** 글쇠 → 이름. 글을 치는 글쇠와 Ctrl·Alt·Shift만 누른 것은 빈 글 */
export function keyName(e) {
  const code = e.code || e.key, base = /^Key([A-Z])$/.exec(code)?.[1] || /^Digit(\d)$/.exec(code)?.[1] || /^F([1-9]|1[0-2])$/.exec(code)?.[0] || NAMED[code];
  if (!base) return '';
  return `${e.ctrlKey || e.metaKey ? 'Ctrl+' : ''}${e.altKey ? 'Alt+' : ''}${e.shiftKey ? 'Shift+' : ''}${base}`;
}
/** 이름 → KeyboardEvent에 넣을 값. 모르는 이름은 null */
export function keyOf(name) {
  const m = /^((?:(?:Ctrl|Alt|Shift)\+)*)(.+)$/i.exec(String(name).trim());
  if (!m) return null;
  const mods = m[1].toLowerCase(), base = m[2];
  const code = /^[a-z]$/i.test(base) ? `Key${base.toUpperCase()}` : /^\d$/.test(base) ? `Digit${base}` : /^F([1-9]|1[0-2])$/i.test(base) ? base.toUpperCase() : CODES[base.toLowerCase()];
  if (!code) return null;
  const shiftKey = mods.includes('shift');
  const key = code.startsWith('Key') ? (shiftKey ? base.toUpperCase() : base.toLowerCase()) : code.startsWith('Digit') ? base : { Space: ' ', BracketLeft: '[', BracketRight: ']', NumpadAdd: '+', NumpadSubtract: '-' }[code] || code;
  return { code, key, ctrlKey: mods.includes('ctrl'), altKey: mods.includes('alt'), shiftKey };
}

const WORDS = { 글: 'text', 글쇠: 'key', 도구: 'cmd', 고르기: 'pick', 색: 'color', 칸: 'box', 창: 'form', 되풀이: 'loop', 끝: 'end' };
const NAMES = Object.fromEntries(Object.entries(WORDS).map(([k, v]) => [v, k]));
const enc = (s) => String(s).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/\t/g, '\\t').replace(/^ | $/g, '\\s');
const dec = (s) => s.replace(/\\([\\nts])/g, (_, c) => ({ '\\': '\\', n: '\n', t: '\t', s: ' ' }[c]));

/** 걸음들 → 글 */
export function write(steps) {
  let depth = 0;
  return steps.map((s) => {
    if (s.t === 'end') depth--;
    const v = s.t === 'text' || s.t === 'pick' ? enc(s.v) : s.t === 'box' ? `${s.id}=${enc(s.v)}` : s.t === 'form' ? (s.v ? JSON.stringify(s.v) : '취소') : s.v ?? '';
    const line = `${'  '.repeat(Math.max(0, depth))}${NAMES[s.t]}${v === '' ? '' : ` ${v}`}`;
    if (s.t === 'loop') depth++;
    return line;
  }).join('\n');
}
/** 글 → { steps, bad: [줄 번호, 까닭] }. bad가 있으면 돌리지 않는다 */
export function read(text) {
  const steps = [], open = [];
  const lines = String(text).split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trimStart();
    if (!line.trim() || line.startsWith('#')) continue;
    const [, word, rest = ''] = /^(\S+)(?:\s(.*))?$/.exec(line) || [];
    const t = Object.hasOwn(WORDS, word || '') && WORDS[word], stop = (why) => ({ steps: [], bad: [i + 1, why] });
    if (!t) return stop(`‘${(word || line).slice(0, 12)}’은(는) 없는 명령입니다.`);
    if (t === 'text') { if (!rest) return stop('적을 글이 없습니다.'); steps.push({ t, v: dec(rest) }); }
    else if (t === 'key') { if (!keyOf(rest)) return stop('없는 글쇠입니다.'); steps.push({ t, v: rest.trim() }); }
    else if (t === 'cmd') { if (!/^[a-z][\w-]*$/i.test(rest.trim())) return stop('도구 이름이 잘못됐습니다.'); steps.push({ t, v: rest.trim() }); }
    else if (t === 'pick') { if (!rest.trim()) return stop('고를 항목을 적으십시오.'); steps.push({ t, v: dec(rest.trim()) }); }
    else if (t === 'color') { if (!/^(?:#[0-9a-f]{6}|없음)$/i.test(rest.trim())) return stop('색이 올바르지 않습니다. (예: #ff0000)'); steps.push({ t, v: rest.trim() }); }
    else if (t === 'box') { const m = /^([\w-]+)=(.*)$/.exec(rest); if (!m) return stop('형식이 올바르지 않습니다. (예: 칸 이름=값)'); steps.push({ t, id: m[1], v: dec(m[2]) }); }
    else if (t === 'form') {
      let v = null;
      if (rest.trim() !== '취소') { try { v = JSON.parse(rest); } catch { return stop('창에 넣을 값을 읽지 못했습니다.'); } if (!v || typeof v !== 'object' || Array.isArray(v)) return stop('창에 넣을 값을 읽지 못했습니다.'); }
      steps.push({ t, v });
    } else if (t === 'loop') { const n = +rest; if (!(Number.isInteger(n) && n >= 1 && n <= 1000)) return stop('되풀이는 1부터 1000까지입니다.'); open.push(i + 1); steps.push({ t, v: n }); }
    else { if (!open.length) return stop('‘끝’에 맞는 되풀이가 없습니다.'); open.pop(); steps.push({ t }); }
  }
  if (open.length) return { steps: [], bad: [open.pop(), '되풀이에 맞는 ‘끝’이 없습니다.'] };
  return { steps, bad: null };
}
/** 되풀이를 풀어 차례대로 하나씩 준다. 너무 많으면 던진다 */
export function* flow(steps) {
  const back = []; let made = 0;
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    if (s.t === 'loop') { back.push([i, s.v]); continue; }
    if (s.t === 'end') { const b = back.at(-1); if (--b[1] > 0) i = b[0]; else back.pop(); continue; }
    if (++made > MAX_RUN) throw new Error('단계가 너무 많습니다.');
    yield s;
  }
}
/** 이어 친 글을 한 걸음으로 모으며 더한다 */
export function add(steps, s) {
  const p = steps.at(-1);
  if (s.t === 'text' && p?.t === 'text') p.v += s.v; else if (s.t === 'box' && p?.t === 'box' && p.id === s.id) p.v = s.v; else steps.push(s);
  return steps;
}

/** 창의 값 적기: 이름 붙은 칸만. 같은 이름의 고르기 단추는 고른 값 하나 */
export function formValues(form) {
  const v = {};
  for (const el of form.elements) {
    if (!el.name || el.type === 'file' || el.type === 'password' || el.closest('fieldset[disabled]')) continue;
    if (el.type === 'radio') { if (el.checked) v[el.name] = el.value; } else v[el.name] = el.type === 'checkbox' ? el.checked : el.value;
  }
  return v;
}
/** 적어 둔 값을 창에 넣는다. 달라진 칸만 건드리고, 창이 따라 움직이게 알린다 */
export function fillForm(form, values) {
  const tell = (el, ...names) => { for (const n of names) el.dispatchEvent(new Event(n, { bubbles: true })); };
  for (const [name, v] of Object.entries(values)) {
    const els = [...form.elements].filter((el) => el.name === name);
    if (!els.length) continue;
    const radio = els[0].type === 'radio' && els.find((el) => el.value === String(v)), el = radio || els[0];
    if (el.type === 'radio') { if (radio && !el.checked) { el.checked = true; tell(el, 'input', 'change'); } }
    else if (el.type === 'checkbox') { if (el.checked !== !!v) { el.checked = !!v; tell(el, 'input', 'change'); } }
    else if (el.value !== String(v)) {
      el.value = String(v); tell(el, 'input', 'change');
      const b = el.type === 'hidden' && el.closest('.color-field');
      if (b) { b.classList.toggle('has', !!v); b.querySelector('i')?.style.setProperty('--c', v || 'transparent'); const t = b.querySelector('span'); if (t) t.textContent = b.title = v || b.dataset.none || ''; }
    }
  }
}
