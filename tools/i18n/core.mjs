// 화면의 한국어 글을 찾아 영어 표(src/i18n/en.json)를 거치게 바꾼다. 소스에는 한국어를 그대로 적는다.
//   '열기'                  → __t("열기")
//   `파일 ${n}개`           → `${__t("파일 {0}개", n)}`
//   `<b class="x">열기</b>` → `<b class="x">${__t("열기")}</b>`   (태그 사이의 글과 title 같은 속성만)
// vite 플러그인(plugin.mjs)과 글 모으기(extract.mjs), 시험(tests/i18n.test.mjs)이 함께 쓴다.
import { parseAst } from 'vite';

const KO = /[\u3131-\u318E\uAC00-\uD7A3]/, MARK = 0xE100;
const ATTR = 'title|aria-label|aria-description|aria-roledescription|aria-valuetext|placeholder|alt|label|data-words|data-tip|data-say';
const TAG = /<!--[\s\S]*?-->|<\/?([a-zA-Z][\w-]*)((?:[^<>"']|"[^"]*"|'[^']*')*)>/g, SOFT = /^<\/?(?:b|br|strong|em|kbd|i|u)\s*\/?>$/;
/** 화면의 글이 아닌 파일: 맞춤법 자료, 새 문서의 본문, 글자를 다루는 셈 */
export const SKIP = /^src\/(i18n\/|spell\/(?!ui|panel|client|model)|edit\/(madang|hanja|radicals|romanize|jamo)|sample|legacy-symbols|font-(list|widths|subst)|equation-fonts|engine-guard|convert\/(doc|pdf-to-hwp\/(fonts|index))|pdf-worker)/;
/** 문서나 글꼴에서 온 값과 견주거나 문서에 그대로 적는 글: [파일, 글] */
const KEEP = [
  [/./, /^(맑은 고딕|함초롬(바탕|돋움)|바탕글?|돋움|굴림|궁서|[ㄱ-ㅎ]|개요 \d)$|font-family|;\}|oneCellAnchor|[가-힣]\?\[|가-힣/],
  [/edit\/find-ops/, /^.{1,2}$/], [/edit\/macro(-ui)?\.js/, /^(없음|취소)$/], [/edit\/(license-ops|doc-info)|doc-info/, /^(예|아니오|예 또는 아니오|날짜|숫자|텍스트\+숫자|텍스트)$/],
  [/edit\/table-ops/, /월화수목|가나다라|갑을병정|자축인묘|ㄱㄴㄷ|^\{0\}요일$/], [/edit\/format-ops/, /^(제\^|가, 나|일, 이|.$)/], [/edit\/style-sets/, /^본문$/], [/format-dialogs/, /^본문$/],
  [/edit\/insert-ops/, /^ㄱ, ㄴ|\{0\}년/], [/sheet\/typed/, /./], [/media\/mpv-player|settings-page|mobile\/main/, /^한국어$/], [/edit\/privacy-ops/, /\[|\\/], [/edit\/license-ops/, /./], [/ui\/icons\.js/, /./],
];
/** 앱이나 일꾼이 돌려준 까닭이 드는 자리. 그 글도 표에서 찾는다 */
const FAULT = /^(?:String\()?(?:e|err|error|[\w.?]*(?:\.error|\.reason|\.message))\b[^,]*$/;
export const keeps = (file, key) => KEEP.some(([f, k]) => f.test(file) && k.test(key));
/** 첫 인자가 견주는 글인 함수 */
const MATCHERS = new Set(['includes', 'startsWith', 'endsWith', 'indexOf', 'lastIndexOf', 'split', 'replace', 'replaceAll', 'match', 'test', 'has', 'get', 'set', 'delete', 'getItem', 'setItem', 'RegExp', 'charCodeAt']);

/** 글 하나(자리 표시가 든)를 조각으로: 글자 그대로인 조각(문자열)과 옮길 조각({ key, args: [몇 번째 식] }) */
export function cut(text) {
  const out = [], put = (s) => { if (s) { if (typeof out.at(-1) === 'string') out[out.length - 1] += s; else out.push(s); } };
  const say = (s) => {
    if (!KO.test(s)) { put(s); return; }
    const lead = /^\s*/.exec(s)[0], tail = /\s*$/.exec(s)[0]; let mid = s.slice(lead.length, s.length - tail.length);
    const whole = /^(<(b|strong|em|kbd|i|u)>)([^<]*)(<\/\2>)$/.exec(mid); put(lead); if (whole) { put(whole[1]); mid = whole[3]; }
    const args = [], key = mid.replace(/[\uE100-\uF8FF]/g, (c) => { args.push(c.charCodeAt(0) - MARK); return `{${args.length - 1}}`; });
    out.push({ key, args }); if (whole) put(whole[4]); put(tail);
  };
  const attrs = (s) => { let at = 0; for (const m of s.matchAll(new RegExp(`((?:^|[\\s"'])(?:${ATTR})=)("[^"]*"|'[^']*')`, 'g'))) { const from = m.index + m[1].length + 1; put(s.slice(at, from)); say(m[2].slice(1, -1)); at = from + m[2].length - 2; } put(s.slice(at)); };
  if (!/<[a-zA-Z/!]/.test(text)) { if (/(?:^|\s)[\w-]+="/.test(text)) attrs(text); else say(text); return out; }
  let at = 0, run = '';
  const flush = () => { say(run); run = ''; };
  for (const m of text.matchAll(TAG)) {
    run += text.slice(at, m.index); at = m.index + m[0].length;
    if (SOFT.test(m[0])) run += m[0]; else { flush(); attrs(m[0]); }
  }
  run += text.slice(at); const open = /<[a-zA-Z/][^<>]*$/.exec(run); // 태그 도중에 끝난 글
  if (open) { const rest = run.slice(open.index); run = run.slice(0, open.index); flush(); attrs(rest); } else flush();
  return out;
}
const raw = (s) => s.replace(/[\\`]|\$(?=\{)/g, '\\$&').replace(/\r/g, '\\r');

/** code: 소스 한 벌 → { code, keys: [{ key, at }], odd: [견주는 데 쓴 글] } */
export function transform(code, file = '') {
  if (!KO.test(code)) return null;
  const keys = [], odd = [], ast = parseAst(code);
  const splice = (from, to, edits) => { let out = '', at = from; for (const [a, b, s] of edits.sort((x, y) => x[0] - y[0])) { out += code.slice(at, a) + s; at = b; } return out + code.slice(at, to); };
  const make = (quasis, exprs, at) => {
    const text = quasis.map((q, i) => q + (i < exprs.length ? String.fromCharCode(MARK + i) : '')).join(''), parts = cut(text).map((p) => (typeof p === 'string' || !keeps(file, p.key) ? p : p.key.replace(/\{(\d+)\}/g, (_, n) => String.fromCharCode(MARK + p.args[n]))));
    if (!parts.some((p) => typeof p !== 'string')) return null;
    const call = (p) => { keys.push({ key: p.key, at }); return `__t(${[JSON.stringify(p.key), ...p.args.map((n) => { const e = exprs[n](); return FAULT.test(e) ? `__e(${e})` : `(${e})`; })].join(', ')})`; };
    if (parts.length === 1) return call(parts[0]);
    return `\`${parts.map((p) => (typeof p === 'string' ? raw(p).replace(/[\uE100-\uF8FF]/g, (c) => `\${${exprs[c.charCodeAt(0) - MARK]()}}`) : `\${${call(p)}}`)).join('')}\``;
  };
  const gather = (node) => { const edits = []; walk(node, null, '', edits); return edits; };
  const inner = (node) => splice(node.start, node.end, gather(node));
  function walk(n, parent, slot, edits) {
    if (!n || typeof n.type !== 'string') return;
    if (/^(Import|ExportAll)Declaration$/.test(n.type) || n.type === 'ImportExpression') return;
    if (n.type === 'Literal' && typeof n.value === 'string' && KO.test(n.value)) {
      if (parent?.type === 'Property' && slot === 'key' && !parent.computed) return;
      if (parent?.type === 'MemberExpression' && slot === 'property') return;
      if (parent?.type === 'BinaryExpression' && /^[<>]/.test(parent.operator)) return;
      if (/^(CallExpression|NewExpression)$/.test(parent?.type) && slot === 'arguments' && parent.arguments[0] === n && MATCHERS.has(parent.callee.property?.name || parent.callee.name)) { odd.push({ key: n.value, at: n.start }); return; }
      if (parent?.type === 'CallExpression' && parent.callee.object?.name === 'console') return;
      if ((parent?.type === 'BinaryExpression' && /^[!=]=/.test(parent.operator)) || (parent?.type === 'SwitchCase' && slot === 'test')) odd.push({ key: n.value, at: n.start });
      const s = make([n.value], [], n.start); if (s) edits.push([n.start, n.end, s]);
      return;
    }
    if (n.type === 'TemplateLiteral' && parent?.type !== 'TaggedTemplateExpression' && !(parent?.type === 'CallExpression' && parent.callee.object?.name === 'console') && n.quasis.some((q) => KO.test(q.value.cooked))) {
      const s = make(n.quasis.map((q) => q.value.cooked), n.expressions.map((e) => () => inner(e)), n.start);
      if (s) { edits.push([n.start, n.end, s]); return; }
    }
    for (const k in n) { if (k === 'type' || k === 'start' || k === 'end') continue; const v = n[k]; if (Array.isArray(v)) for (const x of v) walk(x, n, k, edits); else if (v && typeof v === 'object') walk(v, n, k, edits); }
  }
  // 간추린 속성({ '가' })과 겉모습이 같은 key·value는 두 번 지나지 않는다
  const edits = gather(ast); if (!edits.length) return { code, keys, odd };
  return { code: splice(0, code.length, edits), keys, odd };
}

/** 화면 파일(html)의 글 */
export function htmlKeys(html) {
  const keys = [];
  for (const p of cut(html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style)[\s\S]*?<\/\1>/g, ''))) if (typeof p !== 'string') keys.push(p.key);
  return keys;
}
/** 표의 짝이 맞는지: 자리 표시와 태그 → 잘못된 까닭 | '' */
export function pairBad(ko, en) {
  const holes = (s) => [...new Set([...s.matchAll(/\{(\d+)[}|]/g)].map((m) => m[1]))].sort().join(), tags = (s) => (s.match(/<[^>]*>/g) || []).sort().join();
  if (typeof en !== 'string' || !en.trim()) return '비었음';
  if (holes(ko) !== holes(en)) return '자리 표시가 다름';
  if (tags(ko) !== tags(en)) return '태그가 다름';
  if (/["<>]/.test(en.replace(/<[^>]*>/g, '')) && !/["<>]/.test(ko.replace(/<[^>]*>/g, ''))) return '큰따옴표나 꺾쇠';
  if (KO.test(en) && en !== ko) return '한국어가 남음';
  return '';
}

/** 러스트·코틀린의 글: "{name} 파일" → '{0} 파일'. 시험과 주석은 뺀다 */
export function appKeys(code, rust) {
  const body = rust ? code.split(/#\[cfg\((?:all\()?test/)[0] : code, keys = [];
  for (const line of body.split('\n')) {
    if (/^\s*(\/\/|\*)/.test(line) || /e?println!|log\(|Log\.|assert/.test(line)) continue;
    for (const m of line.replace(/\s\/\/ .*$/, '').matchAll(/"((?:[^"\\]|\\.)*)"/g)) if (KO.test(m[1])) { let n = 0; keys.push(m[1].replace(rust ? /\{[^{}]*\}/g : /\$\{[^}]*\}|\$\w+/g, () => `{${n++}}`).replace(/\\n/g, '\n').replace(/\\"/g, '"')); }
  }
  return keys;
}
