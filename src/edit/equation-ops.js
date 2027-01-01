// 수식 넣기·고치기의 엔진 쪽 층. 화면(DOM)을 모른다.
import { either } from '../i18n/index.js';
import { at } from './doc-ops.js';
import { place } from './insert-ops.js';

const parse = (s) => (typeof s === 'string' ? JSON.parse(s) : s);
const swap = (n) => ((n & 0xff) << 16) | (n & 0xff00) | ((n >> 16) & 0xff);
/** '#rrggbb' ↔ 문서의 색 번호 */
export const toColor = (hex) => swap(parseInt(String(hex || '#000000').slice(1), 16) || 0);
export const fromColor = (n) => `#${swap(n || 0).toString(16).padStart(6, '0')}`;

/** p 문단의 수식 [{ control, offset, script, fontSize, color, fontName, treatAsChar }] */
export function equations(ops, p) { if (p.box) return []; try { return parse(ops.doc.getEquationsAt(JSON.stringify(place(p)))); } catch { return []; } }
/** 커서 바로 앞이나 바로 뒤의 수식. 둘 다면 side(-1 앞, 1 뒤)를 따른다 */
export function equationAt(ops, p, side = -1) {
  const list = equations(ops, p), before = list.find((e) => e.offset === p.off - 1), after = list.find((e) => e.offset === p.off);
  return side > 0 ? after || before || null : before || after || null;
}
/** 수식을 글자처럼 넣는다. fontSize는 HWPUNIT(10pt = 1000), color는 '#rrggbb'. 넣은 뒤 자리 */
export function addEquation(ops, p, { script, fontSize = 1000, color = '#000000' }) {
  if (p.cell) { // 엔진은 본문에만 넣는다. 표가 든 문단 끝에 넣은 뒤 칸 안 글 사이로 옮긴다
    const host = at({ sec: p.sec, cell: null }, p.cell.ppi, 0), r = parse(ops.doc.insertEquation(p.sec, host.para, ops.plain(at(host, host.para, ops.len(host))), script, fontSize, toColor(color)));
    const owner = (cellPath) => ({ kind: 'body', sectionIndex: p.sec, paragraphIndex: host.para, cellPath });
    ops.doc.moveInlineControl(JSON.stringify({ owner: owner([]), controlIndex: r.controlIdx }), JSON.stringify({ owner: owner(place(p).cellPath), charOffset: p.off }));
    return at(p, p.para, p.off + 1);
  }
  ops.doc.insertEquation(p.sec, p.para, ops.plain(p), script, fontSize, toColor(color));
  return at(p, p.para, p.off + 1);
}
export function setEquation(ops, p, control, { script, fontSize, color }) {
  ops.doc.setEquationAt(JSON.stringify(place(p)), control, JSON.stringify({ script, fontSize, color: toColor(color) }));
}
export const preview = (ops, script, fontSize, color) => ops.doc.renderEquationPreview(script, fontSize, toColor(color));

/** 도구 상자. [묶음 이름, [[이름, 넣을 글, 단추에 보일 식]]]. 넣을 글의 {}는 채울 빈칸 */
export const PALETTE = [
  ['기본 꼴', [['분수', '{} over {}', 'a over b'], ['위 첨자', '^{}', 'x^n'], ['아래 첨자', '_{}', 'x_n'], ['제곱근', 'sqrt {}', 'sqrt x'], ['거듭제곱근', 'root {} of {}', 'root 3 of x'], ['합', 'sum _{} ^{}', 'sum _{i=1} ^{n}'], ['곱', 'prod _{} ^{}', 'prod _{i=1} ^{n}'], ['적분', 'int _{} ^{}', 'int _{a} ^{b}'], ['이중 적분', 'dint _{}', 'dint _{D}'], ['선 적분', 'oint _{}', 'oint _{C}'], ['극한', 'lim _{{} -> {}} {}', 'lim _{x -> 0}'], ['경우', 'cases{{} # {}}', 'cases{a#b}'], ['세로 쌓기', 'pile{{} # {}}', 'pile{a#b}'], ['줄 맞춤', 'eqalign{{} &= {} # {} &= {}}', 'eqalign{a&=b#c&=d}']]],
  ['괄호·행렬', [['소괄호', 'LEFT ( {} RIGHT )', 'LEFT ( a over b RIGHT )'], ['중괄호', 'LEFT lbrace {} RIGHT rbrace', 'LEFT lbrace a RIGHT rbrace'], ['대괄호', 'LEFT [ {} RIGHT ]', 'LEFT [ a RIGHT ]'], ['절댓값', 'LEFT | {} RIGHT |', 'LEFT | a RIGHT |'], ['행렬', 'matrix{{} & {} # {} & {}}', 'matrix{a&b#c&d}'], ['소괄호 행렬', 'pmatrix{{} & {} # {} & {}}', 'pmatrix{a&b#c&d}'], ['대괄호 행렬', 'bmatrix{{} & {} # {} & {}}', 'bmatrix{a&b#c&d}'], ['행렬식', 'dmatrix{{} & {} # {} & {}}', 'dmatrix{a&b#c&d}'], ['윗줄', 'bar {}', 'bar {AB}'], ['벡터', 'vec {}', 'vec a'], ['모자', 'hat {}', 'hat a'], ['물결', 'tilde {}', 'tilde a'], ['점', 'dot {}', 'dot a'], ['아래 줄', 'under {}', 'under a']]],
  ['그리스 문자', ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta', 'theta', 'iota', 'kappa', 'lambda', 'mu', 'nu', 'xi', 'pi', 'rho', 'sigma', 'tau', 'upsilon', 'phi', 'chi', 'psi', 'omega', 'GAMMA', 'DELTA', 'THETA', 'LAMBDA', 'XI', 'PI', 'SIGMA', 'PHI', 'PSI', 'OMEGA'].map((g) => [g, g, g])],
  ['기호', [['곱하기', 'times'], [either('나누기', 'Divide'), 'div'], ['더하기 빼기', '+-'], ['가운뎃점', 'cdot'], ['같지 않음', 'neq'], ['작거나 같음', 'leq'], ['크거나 같음', 'geq'], ['거의 같음', 'approx'], ['항등', 'equiv'], ['닮음', 'sim'], ['비례', 'propto'], ['무한대', 'inf'], ['편미분', 'partial'], ['나블라', 'nabla'], ['속함', 'in'], ['속하지 않음', 'notin'], ['부분집합', 'subset'], ['부분집합 또는 같음', 'subseteq'], ['교집합', 'cap'], ['합집합', 'cup'], ['공집합', 'emptyset'], ['모든', 'forall'], ['존재', 'exist'], ['그러므로', 'therefore'], ['왜냐하면', 'because'], ['오른쪽 화살표', 'rarrow'], ['왼쪽 화살표', 'larrow'], ['양쪽 화살표', 'lrarrow'], ['이면', 'RARROW'], ['동치', 'LRARROW'], ['각', 'angle'], ['삼각형', 'triangle'], ['수직', 'bot'], ['평행', 'parallel'], ['도', 'DEG'], ['가로 점', 'cdots'], ['세로 점', 'vdots'], ['대각선 점', 'ddots']].map(([n, s]) => [n, s, s])],
  ['함수', ['sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh', 'log', 'ln', 'exp', 'det', 'max', 'min', 'gcd', 'mod'].map((f) => [f, f, f])],
];
/** 수식 글의 s~e 자리에 도구 하나를 넣는다. 고른 글이 있으면 첫 빈칸에 담는다 → [새 글, 커서] */
export function putTool(text, s, e, tool) {
  const held = text.slice(s, e), body = held.trim() ? (tool.includes('{}') ? tool.replace('{}', `{${held.trim()}}`) : `${held} ${tool}`) : tool;
  const front = text.slice(0, s), tail = text.slice(e), a = front && !/[\s{(~`]$/.test(front) && !/^[\^_]/.test(body) ? ' ' : '', b = tail && !/^[\s})]/.test(tail) ? ' ' : '';
  const hole = body.indexOf('{}'), at = hole >= 0 ? hole + 1 : body.length;
  return [front + a + body + b + tail, front.length + a.length + at + (at === body.length ? b.length : 0)];
}
/** from 뒤의 다음 빈칸 {} 안 자리, 없으면 -1 */
export const nextHole = (text, from) => { const i = text.indexOf('{}', from); return i < 0 ? -1 : i + 1; };
