// 수식. 워드 수식(OMML) ↔ 한글 수식 글(script). 가운데 자료는 수식 나무다.
//
// 줄은 마디의 배열. 마디: { t, rm }(글) | { frac: [위, 아래], bar } | { base, sub, sup } | { root, deg } | { nary, sub, sup, e } | { l, r, e: [줄…] }(괄호) | { fn, e } | { lim, base, up } | { rows: [[줄…]…], l, r }(행렬) | { pile: [줄…] } | { acc, e }
import { esc, parseXml } from './xml.js';

// 한글 수식의 낱말 ↔ 글자
const GREEK = 'alpha α beta β gamma γ delta δ epsilon ε zeta ζ eta η theta θ iota ι kappa κ lambda λ mu μ nu ν xi ξ omicron ο pi π rho ρ sigma σ tau τ upsilon υ phi φ chi χ psi ψ omega ω GAMMA Γ DELTA Δ THETA Θ LAMBDA Λ XI Ξ PI Π SIGMA Σ UPSILON Υ PHI Φ PSI Ψ OMEGA Ω vartheta ϑ varphi ϕ varepsilon ϵ varsigma ς'.split(' ');
const SIGN = 'times × div ÷ +- ± -+ ∓ cdot ⋅ BULLET • CIRC ∘ ast ∗ star ⋆ != ≠ <= ≤ >= ≥ << ≪ >> ≫ approx ≈ sim ∼ simeq ≃ cong ≅ == ≡ propto ∝ inf ∞ partial ∂ nabla ∇ in ∈ notin ∉ owns ∋ subset ⊂ supset ⊃ subseteq ⊆ supseteq ⊇ cap ∩ cup ∪ emptyset ∅ forall ∀ exist ∃ therefore ∴ because ∵ angle ∠ bot ⊥ parallel ∥ TRIANGLE △ -> → <- ← <-> ↔ RARROW ⇒ LARROW ⇐ LRARROW ⇔ uparrow ↑ downarrow ↓ cdots ⋯ LDOTS … vdots ⋮ ddots ⋱ oplus ⊕ otimes ⊗ wedge ∧ vee ∨ LNOT ¬ prime ′ hbar ℏ ell ℓ aleph ℵ DEG ° dagger † lbrace { rbrace } lfloor ⌊ rfloor ⌋ lceil ⌈ rceil ⌉ langle 〈 rangle 〉'.split(' ');
const TO = new Map(), FROM = new Map(); for (const list of [GREEK, SIGN]) for (let i = 0; i < list.length; i += 2) { TO.set(list[i], list[i + 1]); FROM.set(list[i + 1], list[i]); }
for (const [a, b] of [['⟨', 'langle'], ['⟩', 'rangle'], ['·', 'cdot'], ['∙', 'cdot'], ['−', '-'], ['≔', ':='], ['∕', '/'], ['∣', '|'], ['‖', '∥'], ['∆', 'DELTA'], ['Ω', 'OMEGA'], ['µ', 'mu'], ['∙', 'cdot']]) FROM.set(a, b);
for (const [a, b] of [['neq', '≠'], ['leq', '≤'], ['geq', '≥'], ['le', '≤'], ['ge', '≥'], ['ne', '≠'], ['infty', '∞'], ['equiv', '≡'], ['pm', '±'], ['PLUSMINUS', '±'], ['MINUSPLUS', '∓'], ['smallinter', '∩'], ['smallunion', '∪'], ['exists', '∃'], ['perp', '⊥'], ['rarrow', '→'], ['larrow', '←'], ['lrarrow', '↔'], ['UPARROW', '⇑'], ['DOWNARROW', '⇓'], ['bullet', '•'], ['circ', '∘'], ['triangle', '△'], ['ldots', '…'], ['CDOTS', '⋯'], ['VDOTS', '⋮'], ['DDOTS', '⋱'], ['deg', '°']]) TO.set(a, b);
const NARY = { sum: '∑', prod: '∏', coprod: '∐', int: '∫', dint: '∬', tint: '∭', oint: '∮', union: '⋃', inter: '⋂', bigoplus: '⨁', bigotimes: '⨂' }, NAME = Object.fromEntries(Object.entries(NARY).map(([k, v]) => [v, k])); Object.assign(NARY, { INT: '∫', SUM: '∑', PROD: '∏', iint: '∬', iiint: '∭', OINT: '∮' });
const FUNCS = 'sin cos tan cot sec csc cosec arcsin arccos arctan sinh cosh tanh coth log ln lg exp det gcd mod max min arg dim ker hom Pr'.split(' '), LIMS = ['lim', 'Lim', 'max', 'min', 'sup', 'inf'];
const ACC = { vec: '\u20d7', hat: '\u0302', tilde: '\u0303', dot: '\u0307', ddot: '\u0308', check: '\u030c', acute: '\u0301', grave: '\u0300', arch: '\u0311', dyad: '\u20e1', bar: '\u0305' }, ACCN = { ...Object.fromEntries(Object.entries(ACC).map(([k, v]) => [v, k])), '\u0304': 'bar', '¯': 'bar', '^': 'hat', '~': 'tilde', '→': 'vec', '\u20d1': 'vec', '˙': 'dot', '¨': 'ddot', 'ˇ': 'check', '\u0332': 'under' };
const MATS = { matrix: ['', ''], pmatrix: ['(', ')'], bmatrix: ['[', ']'], dmatrix: ['|', '|'], Bmatrix: ['{', '}'] }, WORDS = new Set([...[...TO.keys(), ...Object.keys(NARY), ...FUNCS, ...LIMS, ...Object.keys(ACC), ...Object.keys(MATS)].filter((k) => /^[a-z]+$/i.test(k)).map((k) => k.toLowerCase()), 'over', 'atop', 'sqrt', 'root', 'of', 'left', 'right', 'pile', 'lpile', 'rpile', 'cases', 'eqalign', 'rm', 'it', 'bold', 'rmbold', 'under', 'box', 'sup', 'sub', 'from', 'to', 'not', 'lsup', 'lsub', 'rel', 'buildrel', 'size', 'color', 'binom', 'choose', 'ladder', 'slash']);

// ── OMML 읽기 ──
export function fromOmml(el) {
  const on = (e, n) => { const v = e?.kid(n); return !!v && !/^(0|off|false)$/.test(v.a['m:val'] || '1'); }, chr = (e, n, d) => { const v = e?.kid(n); return v ? v.a['m:val'] ?? '' : d; };
  const row = (e) => (e ? e.els.flatMap(node) : []), one = (t, rm) => (t ? [{ t, ...(rm ? { rm } : {}) }] : []), name = (l) => l.map((x) => x.t ?? '').join('').trim();
  const node = (e) => {
    switch (e.n) {
      case 'm:oMathPara': case 'm:oMath': case 'm:box': case 'm:borderBox': case 'm:e': case 'm:phant': return e.n === 'm:oMathPara' ? row(e) : e.n === 'm:oMath' || e.n === 'm:e' ? row(e) : row(e.kid('m:e'));
      case 'm:r': { const p = e.kid('m:rPr'), t = e.kids('m:t').map((x) => x.text).join(''); return one(t, on(p, 'm:nor') || p?.kid('m:sty')?.a['m:val'] === 'p'); }
      case 'w:r': return one(e.kids('w:t').map((x) => x.text).join(''), true);
      case 'w:ins': case 'w:smartTag': return row(e);
      case 'm:f': { const t = e.kid('m:fPr', 'm:type')?.a['m:val'], a = row(e.kid('m:num')), b = row(e.kid('m:den')); return t === 'lin' || t === 'skw' ? [...group(a), { t: '/' }, ...group(b)] : [{ frac: [a, b], bar: t !== 'noBar' }]; }
      case 'm:sSup': return [{ base: row(e.kid('m:e')), sup: row(e.kid('m:sup')) }]; case 'm:sSub': return [{ base: row(e.kid('m:e')), sub: row(e.kid('m:sub')) }]; case 'm:sSubSup': return [{ base: row(e.kid('m:e')), sub: row(e.kid('m:sub')), sup: row(e.kid('m:sup')) }];
      case 'm:sPre': return [{ base: [], sub: row(e.kid('m:sub')), sup: row(e.kid('m:sup')) }, ...row(e.kid('m:e'))];
      case 'm:rad': return [{ root: row(e.kid('m:e')), deg: on(e.kid('m:radPr'), 'm:degHide') ? null : (row(e.kid('m:deg')).length ? row(e.kid('m:deg')) : null) }];
      case 'm:nary': { const p = e.kid('m:naryPr'); return [{ nary: chr(p, 'm:chr', '∫'), sub: on(p, 'm:subHide') ? null : row(e.kid('m:sub')), sup: on(p, 'm:supHide') ? null : row(e.kid('m:sup')), e: row(e.kid('m:e')) }]; }
      case 'm:d': { const p = e.kid('m:dPr'), l = chr(p, 'm:begChr', '('), r = chr(p, 'm:endChr', ')'), s = chr(p, 'm:sepChr', '|'), es = e.kids('m:e').map(row); if (es.length === 1 && es[0].length === 1 && es[0][0].rows && !es[0][0].l) return [{ ...es[0][0], l, r }]; return [{ l, r, e: es.flatMap((x, i) => (i ? [{ t: s }, ...x] : x)) }]; }
      case 'm:func': { const f = row(e.kid('m:fName')), a = row(e.kid('m:e')); return f.length === 1 && f[0].t !== undefined ? [{ fn: name(f), e: a }] : [...f, ...a]; }
      case 'm:limLow': return [{ lim: row(e.kid('m:lim')), base: row(e.kid('m:e')) }]; case 'm:limUpp': return [{ lim: row(e.kid('m:lim')), base: row(e.kid('m:e')), up: true }];
      case 'm:m': return [{ rows: e.kids('m:mr').map((r) => r.kids('m:e').map(row)) }]; case 'm:eqArr': return [{ pile: e.kids('m:e').map(row) }];
      case 'm:acc': return [{ acc: ACCN[chr(e.kid('m:accPr'), 'm:chr', '\u0302')] || 'hat', e: row(e.kid('m:e')) }]; case 'm:bar': return [{ acc: e.kid('m:barPr', 'm:pos')?.a['m:val'] === 'top' ? 'bar' : 'under', e: row(e.kid('m:e')) }];
      case 'm:groupChr': return row(e.kid('m:e')); default: return [];
    }
  };
  const group = (l) => (l.length > 1 ? [{ l: '(', r: ')', e: l }] : l); return node(el);
}

// ── 한글 수식 글 쓰기 ──
const G = (l) => `{${toScript(l) || '``'}}`, delim = (c) => (c ? { '{': 'lbrace', '}': 'rbrace', '‖': '∥', '〈': 'langle', '〉': 'rangle', '⟨': 'langle', '⟩': 'rangle', '⌊': 'lfloor', '⌋': 'rfloor', '⌈': 'lceil', '⌉': 'rceil' }[c] || c : '.');
function word(t, rm) {
  let out = ''; const put = (s) => { out += `${out && /[\w]$/.test(out) && /^\w/.test(s) ? ' ' : ''}${s}`; };
  for (const m of t.matchAll(/[A-Za-z]+|\d+(?:[.,]\d+)*|\s+|[\s\S]/gu)) { const s = m[0]; if (/^\s/.test(s)) put([...s].map((c) => (c === '\u2009' ? '`' : '~')).join('')); else if (/^[A-Za-z]/.test(s)) put(s.length > 1 && FUNCS.includes(s) ? ` ${s} ` : rm ? `rm{${WORDS.has(s.toLowerCase()) ? `"${s}"` : s}}` : WORDS.has(s.toLowerCase()) && s.length > 1 ? `"${s}"` : s); else if (FROM.has(s)) put(` ${FROM.get(s)} `); else if (/["{}#&~`^_\\]/.test(s)) put(s === '{' ? ' lbrace ' : s === '}' ? ' rbrace ' : s === '"' ? '″' : `"${s}"`); else put(s); }
  return out;
}
export function toScript(l) {
  const one = (x) => {
    if (x.t !== undefined) return word(x.t, x.rm); const ss = (s) => `${x.sub?.length ? `_${s(x.sub)}` : ''}${x.sup?.length ? `^${s(x.sup)}` : ''}`;
    if (x.frac) return `${G(x.frac[0])} ${x.bar === false ? 'atop' : 'over'} ${G(x.frac[1])}`; if (x.nary) return `${NAME[x.nary] || x.nary}${ss(G)} ${toScript(x.e)}`;
    if (x.root) return x.deg ? `root ${G(x.deg)} of ${G(x.root)}` : `sqrt ${G(x.root)}`; if (x.fn !== undefined) return `${FUNCS.includes(x.fn) || LIMS.includes(x.fn) ? x.fn : `rm{"${x.fn}"}`} ${toScript(x.e)}`;
    if (x.lim) { const n = x.base.length === 1 && x.base[0].t?.trim(); return !x.up && LIMS.includes(n) ? `${n}_${G(x.lim)}` : `${G(x.base)}${x.up ? '^' : '_'}${G(x.lim)}`; }
    if (x.rows) { const k = Object.entries(MATS).find(([k, v]) => k !== 'Bmatrix' && v[0] === (x.l || '') && v[1] === (x.r || ''))?.[0], body = `{${x.rows.map((r) => r.map(toScript).join(' & ')).join(' # ')}}`; return k ? `${k}${body}` : `LEFT ${delim(x.l)} matrix${body} RIGHT ${delim(x.r)}`; }
    if (x.pile) return `lpile{${x.pile.map(toScript).join(' # ')}}`; if (x.acc) return `${x.acc} ${G(x.e)}`;
    if (x.e) return x.l === '{' && !x.r && x.e.length === 1 && x.e[0].pile ? `cases{${x.e[0].pile.map(toScript).join(' # ')}}` : `LEFT ${delim(x.l)} ${toScript(x.e)} RIGHT ${delim(x.r)}`;
    const simple = x.base.length === 1 && x.base[0].t !== undefined && !x.base[0].rm && /^(\w|\d+|[^\x00-\x7f])$/u.test(x.base[0].t); const fn = x.base.length === 1 && FUNCS.includes(x.base[0].t?.trim()); return `${simple || fn ? toScript(x.base).trim() : G(x.base)}${ss(G)}`;
  };
  return l.map(one).join(' ').replace(/ {2,}/g, ' ').trim();
}

// ── 한글 수식 글 읽기 ──
export function fromScript(src) {
  const T = src.match(/"[^"]*"|[A-Za-z]+|\d+(?:\.\d+)?|<->|->|<-|\+-|-\+|!=|<=|>=|<<|>>|==|\s+|[\s\S]/gu)?.filter((t) => !/^\s/.test(t)) || []; let i = 0, depth = 0; const low = (t) => (t || '').toLowerCase(), end = (t) => t === undefined || t === '}' || t === '#' || t === '&' || low(t) === 'right';
  const merge = (l) => l.reduce((o, x) => { const p = o[o.length - 1]; if (p?.t !== undefined && x.t !== undefined && !!p.rm === !!x.rm) p.t += x.t; else o.push(x.t !== undefined ? { ...x } : x); return o; }, []);
  const row = () => { const out = []; let rm = false; if (++depth > 60) throw new Error('수식이 너무 깊다'); while (!end(T[i])) { const k = low(T[i]); if (k === 'rm' || k === 'rmbold') { i++; if (T[i] === '{') { out.push(...plain(arg())); } else rm = true; continue; } if (k === 'it') { i++; rm = false; continue; } if (k === 'bold') { i++; continue; }
    if ((k === 'over' || k === 'atop') && out.length) { i++; const a = out.pop(), b = term(); out.push({ frac: [a.group || [a], b.group || [b]], bar: k === 'over' }); continue; }
    const x = term(); out.push(rm && x.t !== undefined ? { ...x, rm: true } : x); } depth--; return merge(out.flatMap((x) => x.group || [x])); };
  const plain = (l) => l.map((x) => (x.t !== undefined ? { ...x, rm: true } : x)), arg = () => { const x = term(false); return x.group || [x]; };
  const cells = () => { if (T[i] === '{') i++; const rows = [[row()]]; while (T[i] === '&' || T[i] === '#') { if (T[i++] === '&') rows[rows.length - 1].push(row()); else rows.push([row()]); } if (T[i] === '}') i++; return rows; };
  const scripts = (x) => { const s = {}; for (;;) { const k = low(T[i]); if (T[i] === '_' || k === 'sub' || k === 'from' && x.nary) { i++; s.sub = arg(); } else if (T[i] === '^' || k === 'sup' || k === 'to' && x.nary) { i++; s.sup = arg(); } else break; } return s; };
  const atom = () => {
    const t = T[i++], k = low(t); if (t === undefined) return { t: '' };
    if (t === '{') { const l = row(); while (i < T.length && T[i] !== '}') { i++; l.push(...row()); } i++; return { group: l }; } if (t[0] === '"') return { t: t.slice(1, -1), rm: true }; if (t === '~') return { t: ' ' }; if (t === '`') return { t: '\u2009' };
    if (k === 'sqrt') { const a = arg(); return { root: a, deg: null }; } if (k === 'root') { const d = arg(); if (low(T[i]) === 'of') { i++; return { root: arg(), deg: d }; } return { root: d, deg: null }; }
    if (k === 'left') { const g = () => { const c = T[i++]; return c === '.' ? '' : TO.get(c) || TO.get(low(c)) || c || ''; }, l = g(), e = row(); while (i < T.length && low(T[i]) !== 'right') { i++; e.push(...row()); } i++; return { l, r: i <= T.length ? g() : '', e }; }
    if (/^[lr]?pile$|^eqalign$/.test(k)) return { pile: cells().map((r) => r.flat()) }; if (k === 'cases') return { l: '{', r: '', e: [{ pile: cells().map((r) => r.flat()) }] }; const m = t === 'Bmatrix' ? t : k; if (MATS[m]) { const rows = cells(), [l, r] = MATS[m]; return l ? { rows, l, r } : { rows }; }
    if (NARY[t] || NARY[k] && k !== 'inter' ) return { nary: NARY[t] || NARY[k] }; if (NARY[k]) return { nary: NARY[k] }; if ((t === 'lim' || t === 'Lim' || t === 'max' || t === 'min') && T[i] === '_') { i++; return { lim: arg(), base: [{ t, rm: true }] }; } if (FUNCS.includes(t) || t === 'lim') return { t, rm: true, f: true };
    if (ACC[k] && k !== 'dot' || k === 'dot' && T[i] === '{' || k === 'under') return { acc: k, e: arg() }; if (k === 'box') return { group: arg() }; if (k === 'not') { const x = atom(); return { t: `${x.t || ''}\u0338` }; } if (k === 'size' || k === 'color') { i++; return { t: '' }; }
    const c = TO.get(t) || (/^[A-Z][a-z]+$/.test(t) && TO.get(t.toUpperCase())) || TO.get(k); return c ? { t: c } : { t };
  };
  const term = (sc = true) => { const x = atom(); if (!sc) return x; const s = scripts(x); if (x.nary) { const e = end(T[i]) ? [] : [term()]; return { ...x, sub: s.sub || null, sup: s.sup || null, e: merge(e.flatMap((y) => y.group || [y])) }; } delete x.f; return s.sub || s.sup ? { base: x.group || [x], ...s } : x; };
  const all = [[...row()]]; while (i < T.length) { const t = T[i++]; if (t === '#') all.push(row()); else all[all.length - 1].push(...row()); } return all.length > 1 ? [{ pile: all }] : all[0];
}

// ── OMML 쓰기. rpr: 글자 모양(`<w:rPr>`) ──
export function toOmml(l, rpr = '') {
  const E = (n, x) => `<m:${n}>${row(x || [])}</m:${n}>`, V = (n, v) => `<m:${n} m:val="${esc(v)}"/>`, P = (n, x = '') => `<m:${n}Pr>${x}<m:ctrlPr>${rpr}</m:ctrlPr></m:${n}Pr>`, run = (t, rm) => `<m:r>${rm ? '<m:rPr><m:sty m:val="p"/></m:rPr>' : ''}${rpr}<m:t xml:space="preserve">${esc(t)}</m:t></m:r>`;
  const node = (x) => {
    if (x.t !== undefined) return x.t ? run(x.t, x.rm) : ''; if (x.frac) return `<m:f>${P('f', x.bar === false ? V('type', 'noBar') : '')}${E('num', x.frac[0])}${E('den', x.frac[1])}</m:f>`;
    if (x.nary) return `<m:nary>${P('nary', V('chr', x.nary) + V('limLoc', /[∫∬∭∮]/.test(x.nary) ? 'subSup' : 'undOvr') + (x.sub ? '' : V('subHide', '1')) + (x.sup ? '' : V('supHide', '1')))}${E('sub', x.sub)}${E('sup', x.sup)}${E('e', x.e)}</m:nary>`;
    if (x.root) return `<m:rad>${P('rad', x.deg ? '' : V('degHide', '1'))}${E('deg', x.deg)}${E('e', x.root)}</m:rad>`; if (x.fn !== undefined) return `<m:func>${P('func')}<m:fName>${run(x.fn, true)}</m:fName>${E('e', x.e)}</m:func>`;
    if (x.lim) { const n = x.up ? 'limUpp' : 'limLow'; return `<m:${n}>${P(n)}${E('e', x.base)}${E('lim', x.lim)}</m:${n}>`; }
    if (x.rows) { const m = `<m:m>${P('m')}${x.rows.map((r) => `<m:mr>${r.map((c) => E('e', c)).join('')}</m:mr>`).join('')}</m:m>`; return x.l || x.r ? d(x, m) : m; }
    if (x.pile) return `<m:eqArr>${P('eqArr')}${x.pile.map((r) => E('e', r)).join('')}</m:eqArr>`; if (x.acc) return x.acc === 'bar' || x.acc === 'under' ? `<m:bar>${P('bar', V('pos', x.acc === 'bar' ? 'top' : 'bot'))}${E('e', x.e)}</m:bar>` : `<m:acc>${P('acc', V('chr', ACC[x.acc] || '\u0302'))}${E('e', x.e)}</m:acc>`;
    if (x.e) return d(x, row(x.e)); const n = x.sub && x.sup ? 'sSubSup' : x.sub ? 'sSub' : 'sSup'; return `<m:${n}>${P(n)}${E('e', x.base)}${x.sub ? E('sub', x.sub) : ''}${x.sup ? E('sup', x.sup) : ''}</m:${n}>`;
  }, d = (x, body) => `<m:d>${P('d', V('begChr', x.l || '') + V('endChr', x.r || ''))}<m:e>${body}</m:e></m:d>`, row = (r) => r.map(node).join('');
  return `<m:oMath>${row(l)}</m:oMath>`;
}

/** 웹 문서에 넣을 MathML */
export function toMathml(l, style = '') {
  const row = (r) => `<mrow>${(r || []).map(node).join('')}</mrow>`, op = (c) => `<mo>${esc(c)}</mo>`, table = (rows) => `<mtable>${rows.map((r) => `<mtr>${r.map((c) => `<mtd>${row(c)}</mtd>`).join('')}</mtr>`).join('')}</mtable>`;
  const node = (x) => {
    if (x.t !== undefined) return [...x.t.matchAll(/\d+(?:[.,]\d+)*|[A-Za-z]|[\u1100-\u11ff\u3040-\ud7a3]+|\s+|[\s\S]/gu)].map(([s]) => (/^\d/.test(s) ? `<mn>${s}</mn>` : /^\s/.test(s) ? `<mspace width="${s === '\u2009' ? 0.17 : 0.3 * s.length}em"></mspace>` : /^[A-Za-z]/.test(s) ? `<mi${x.rm ? ' mathvariant="normal"' : ''}>${s}</mi>` : /^[\u1100-\u11ff\u3040-\ud7a3]/.test(s) ? `<mtext>${s}</mtext>` : /\p{L}/u.test(s) ? `<mi>${s}</mi>` : op(s))).join('');
    if (x.frac) return `<mfrac${x.bar === false ? ' linethickness="0"' : ''}>${row(x.frac[0])}${row(x.frac[1])}</mfrac>`; if (x.root) return x.deg ? `<mroot>${row(x.root)}${row(x.deg)}</mroot>` : `<msqrt>${row(x.root)}</msqrt>`; if (x.fn !== undefined) return `<mi>${esc(x.fn)}</mi>${row(x.e)}`;
    if (x.nary) { const t = /[∫∬∭∮]/.test(x.nary) ? ['msub', 'msup', 'msubsup'] : ['munder', 'mover', 'munderover'], n = x.sub && x.sup ? t[2] : x.sub ? t[0] : x.sup ? t[1] : ''; return `${n ? `<${n}>` : ''}${op(x.nary)}${x.sub ? row(x.sub) : ''}${x.sup ? row(x.sup) : ''}${n ? `</${n}>` : ''}${row(x.e)}`; }
    if (x.lim) { const n = x.up ? 'mover' : 'munder'; return `<${n}>${row(x.base)}${row(x.lim)}</${n}>`; } if (x.rows) return `${x.l ? op(x.l) : ''}${table(x.rows)}${x.r ? op(x.r) : ''}`; if (x.pile) return table(x.pile.map((r) => [r])); if (x.acc) return x.acc === 'under' ? `<munder>${row(x.e)}${op('_')}</munder>` : `<mover accent="true">${row(x.e)}${op({ vec: '→', hat: '^', tilde: '~', dot: '˙', ddot: '¨', check: 'ˇ', bar: '¯' }[x.acc] || '^')}</mover>`;
    if (x.e) return `${x.l ? op(x.l) : ''}${row(x.e)}${x.r ? op(x.r) : ''}`; const n = x.sub && x.sup ? 'msubsup' : x.sub ? 'msub' : 'msup'; return `<${n}>${row(x.base)}${x.sub ? row(x.sub) : ''}${x.sup ? row(x.sup) : ''}</${n}>`;
  }; return `<math xmlns="http://www.w3.org/1998/Math/MathML"${style}>${row(l)}</math>`;
}

/** 어림한 크기 { w, up, down }. 단위는 글자 크기 */
export function measure(l) {
  const size = (r) => r.reduce((a, x) => { const b = one(x); return { w: a.w + b.w, up: Math.max(a.up, b.up), down: Math.max(a.down, b.down) }; }, { w: 0, up: 0.84, down: 0.135 }), k = (b, s) => ({ w: b.w * s, up: b.up * s, down: b.down * s }), high = (b) => b.up + b.down, stack = (list) => { const h = list.reduce((a, b) => a + high(b), 0); return { w: Math.max(0.3, ...list.map((b) => b.w)), up: h / 2 + 0.35, down: h / 2 - 0.35 }; };
  const one = (x) => {
    if (x.t !== undefined) return { w: [...x.t].reduce((a, c) => a + (/\u2009/.test(c) ? 0.17 : /[=<>+×÷±\u2190-\u22ff]/.test(c) ? 1.1 : /[\u1100-\uffdc]/.test(c) ? 1 : /[\s,.;:()|'ijl]/.test(c) ? 0.33 : /[mwMW]/.test(c) ? 0.85 : 0.55), 0), up: 0.84, down: 0.135 };
    if (x.frac) { const a = size(x.frac[0]), b = size(x.frac[1]); return { w: Math.max(a.w, b.w) + 0.3, up: high(a) + 0.51, down: Math.max(0.135, high(b) - 0.21) }; } if (x.nary) { const a = k(size(x.sub || []), 0.6), b = k(size(x.sup || []), 0.6), e = size(x.e), low = /[∫∬∭∮]/.test(x.nary); return { w: (low ? 0.6 + Math.max(a.w, b.w) : Math.max(1.3, a.w, b.w)) + e.w, up: Math.max(e.up, 1.05 + (x.sup ? high(b) * (low ? 0.4 : 1) : 0)), down: Math.max(e.down, 0.4 + (x.sub ? high(a) * (low ? 0.4 : 1) : 0)) }; }
    if (x.root) { const b = size(x.root); return { w: b.w + 0.8, up: b.up + 0.15, down: b.down }; } if (x.fn !== undefined) { const b = size(x.e); return { ...b, w: b.w + x.fn.length * 0.5 + 0.2 }; } if (x.lim) { const a = size(x.base), b = k(size(x.lim), 0.6); return { w: Math.max(a.w, b.w), up: a.up + (x.up ? high(b) : 0), down: a.down + (x.up ? 0 : high(b)) }; }
    if (x.rows) { const r = x.rows.map((c) => c.map(size)), n = Math.max(...r.map((c) => c.length)), s = stack(r.map((c) => c.reduce((a, b) => ({ w: 0, up: Math.max(a.up, b.up + 0.1), down: Math.max(a.down, b.down + 0.1) }), { up: 0, down: 0 }))); return { ...s, w: Array.from({ length: n }, (_, i) => Math.max(0, ...r.map((c) => c[i]?.w || 0)) + 0.8).reduce((a, b) => a + b, 0) + (x.l ? 0.8 : 0) }; }
    if (x.pile) return stack(x.pile.map(size)); if (x.acc) { const b = size(x.e); return x.acc === 'under' ? { ...b, down: b.down + 0.15 } : { ...b, up: b.up + 0.2 }; } if (x.e) { const b = size(x.e); return { ...b, w: b.w + 0.9 }; }
    const b = size(x.base), s = k(size(x.sub || []), 0.6), p = k(size(x.sup || []), 0.6); return { w: b.w + Math.max(x.sub ? s.w : 0, x.sup ? p.w : 0), up: b.up + (x.sup ? Math.max(0, high(p) - 0.39) : 0), down: b.down + (x.sub ? Math.max(0, high(s) - 0.385) : 0) };
  }; return size(l);
}
export const parseOmml = (xml) => fromOmml(parseXml(xml));
/** 한글 수식 개체. size: 글자 크기(pt) */
export function equationHwpx(script, id, pos, size, color = '#000000') {
  let m; try { m = measure(fromScript(script)); } catch { m = { w: script.length * 0.5, up: 0.84, down: 0.135 }; } const u = Math.round(size * 100), h = Math.round((m.up + m.down) * u);
  return `<hp:equation id="${id}" zOrder="${id - 1000}" numberingType="EQUATION" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" version="Equation Version 60" baseLine="${Math.round(m.up / (m.up + m.down) * 100)}" textColor="${color}" baseUnit="${u}" lineMode="CHAR" font="HYhwpEQ"><hp:sz width="${Math.max(100, Math.round(m.w * u))}" widthRelTo="ABSOLUTE" height="${h}" heightRelTo="ABSOLUTE" protect="0"/>${pos}<hp:outMargin left="56" right="56" top="0" bottom="0"/><hp:script>${esc(script)}</hp:script></hp:equation>`;
}
