// 화면의 말: 한국어 기기는 한국어, 나머지는 모두 영어. 설정에서 바꿀 수 있다(docs/I18N.md).
// 소스에는 한국어만 적는다. 만들 때 tools/i18n/plugin.mjs가 글마다 __t를 붙이고, 영어일 때만 표를 읽는다.
const KEY = 'duru-lang';
const saved = () => { try { return localStorage.getItem(KEY); } catch { return null; } }; // 일꾼(worker)의 글은 바꾸지 않고, 받은 쪽에서 fromApp으로 바꾼다
export const langOf = (pick, device) => (pick === 'ko' || pick === 'en' ? pick : /^ko(-|$)/i.test(device || '') ? 'ko' : 'en');
export const LANG = langOf(saved(), globalThis.navigator?.language);
/** 'auto' | 'ko' | 'en'. 다시 켠 창부터 바뀐다 */
export const pickedLang = () => saved() || 'auto';
export const setLang = (v) => { try { if (v === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, v); } catch { /* 저장할 수 없는 창 */ } };

const table = LANG === 'en' && !globalThis.process?.versions?.node ? (await import('./en.json')).default : null;
/** {0}은 값, {0|file|files}는 값이 1일 때와 아닐 때 */
export const fill = (s, args) => s.replace(/\{(\d+)(?:\|([^|}]*)\|([^}]*))?\}/g, (_, n, one, many) => (one === undefined ? `${args[n]}` : Number(String(args[n]).replace(/,/g, '')) === 1 ? one : many));
export const __t = (key, ...args) => { const s = (table && Object.hasOwn(table, key) && table[key]) || key; return args.length ? fill(s, args) : s; };
/** 같은 한국어라도 자리에 따라 다른 영어로: either('정렬', 'Sort') */
export const either = (ko, en) => (table ? en : ko);

/** 문서의 스타일 이름. 영어 화면은 문서에 함께 적힌 영문 이름을 보인다. 문서에 적는 값은 바꾸지 않는다 */
export const styleLabel = (name, english = '') => (LANG === 'en' ? english || String(name).replace(/^heading (?=\d$)/, 'Heading ') : name);

let rules = null;
/** 앱(러스트·코틀린)에서 온 글: 표에서 꼴이 맞는 것을 찾는다 */
export function fromApp(text) {
  if (table && text instanceof Error) return fromApp(text.message);
  if (!table || typeof text !== 'string' || !/[가-힣]/.test(text)) return text;
  if (Object.hasOwn(table, text)) return table[text];
  rules ||= Object.keys(table).filter((k) => /\{\d+\}/.test(k) && !k.includes('<')).map((k) => [new RegExp(`^${k.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\d+\}/g, '([\\s\\S]+?)')}$`), k]).sort((a, b) => b[1].length - a[1].length);
  for (const [re, k] of rules) { const m = re.exec(text); if (m) return fill(table[k], m.slice(1).map(fromApp)); }
  return text;
}

const ATTRS = ['title', 'aria-label', 'aria-description', 'placeholder', 'alt', 'label', 'data-words', 'data-tip'];
/** 화면 파일(html)에 적힌 글을 바꾼다. 태그가 섞인 한 덩이(<b> 등)는 덩이째 본다 */
export function translate(root) {
  if (!table) return;
  for (const el of root.querySelectorAll('*')) {
    if (/^(SCRIPT|STYLE)$/.test(el.tagName)) continue;
    for (const a of ATTRS) { const v = el.getAttribute(a)?.trim(); if (v && Object.hasOwn(table, v)) el.setAttribute(a, table[v]); }
    if (el.dataset?.en) { const up = el.parentElement; if (up?.title && (up.title === el.textContent || up.title === table[el.textContent])) up.title = el.dataset.en; el.textContent = el.dataset.en; continue; } // 같은 한국어라도 자리에 따라 다른 말
    const whole = el.children.length && el.innerHTML.trim();
    if (whole && Object.hasOwn(table, whole)) { el.innerHTML = table[whole]; continue; }
    for (const n of el.childNodes) if (n.nodeType === 3) { const v = n.data.trim(); if (v && Object.hasOwn(table, v)) n.data = n.data.replace(v, () => table[v]); }
  }
}
if (globalThis.document?.documentElement) {
  document.documentElement.lang = LANG;
  translate(document);
}
