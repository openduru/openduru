// 참고 문헌: 자료 목록, 인용과 목록에 적는 꼴, 다른 프로그램의 자료 파일(BibTeX·RIS) 읽기. 화면(DOM)을 모른다.
import { at } from './doc-ops.js';
import { walk } from './find-ops.js';

export const KINDS = [['book', '책'], ['article', '학술지 논문'], ['thesis', '학위 논문'], ['report', '보고서'], ['web', '웹 문서']];
/** 칸 이름. 종류마다 쓰는 칸이 다르다 */
export const FIELDS = [['authors', '지은이'], ['year', '연도'], ['title', '제목'], ['journal', '학술지 이름'], ['volume', '권'], ['issue', '호'], ['pages', '쪽'], ['publisher', '펴낸 곳'], ['url', '주소(URL·DOI)'], ['visited', '찾아본 날']];
export const USES = { book: ['authors', 'year', 'title', 'publisher', 'url'], article: ['authors', 'year', 'title', 'journal', 'volume', 'issue', 'pages', 'url'], thesis: ['authors', 'year', 'title', 'publisher', 'url'], report: ['authors', 'year', 'title', 'publisher', 'url'], web: ['authors', 'year', 'title', 'publisher', 'url', 'visited'] };
export const STYLES = [['date', '지은이-연도 (APA 방식)'], ['korean', '낫표 (「논문」, 『책』)']];

const ko = (s) => /[가-힣]/.test(s);
const text = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
/** 저장된 값을 믿지 않고 고른다 */
export function cleanSource(s) {
  if (!s || typeof s !== 'object') return null;
  const o = { id: text(s.id) || `s${Math.random().toString(36).slice(2, 10)}`, kind: Object.hasOwn(USES, s.kind) ? s.kind : 'book' };
  for (const [k] of FIELDS) o[k] = text(s[k]).slice(0, 1000);
  return o.title ? o : null;
}
/** 지은이는 ; 로 나눈다. 한글 이름은 쉼표로 나눠도 된다 */
export const people = (s) => { const t = text(s.authors); return (t.includes(';') || !ko(t) ? t.split(';') : t.split(/[;,·]/)).map(text).filter(Boolean); };
/** 'Doe, Jane A.' 'Jane A. Doe' → { last: 'Doe', short: 'Doe, J. A.' }. 한글 이름과 단체는 그대로 */
function person(n) {
  if (ko(n) || !/[\s,]/.test(n)) return { last: n, short: n };
  if (/^(the|national|united|world|ministry|university|international)\b/i.test(n)) return { last: n, short: n };
  const [last, first] = n.includes(',') ? n.split(/,\s*/, 2) : [n.split(' ').at(-1), n.split(' ').slice(0, -1).join(' ')];
  const cut = first.split(/[\s.]+/).filter(Boolean).map((w) => w.split('-').map((x) => `${x[0].toUpperCase()}.`).join('-')).join(' ');
  return { last, short: cut ? `${last}, ${cut}` : last };
}
const yearOf = (s) => s.year || (ko(s.title + s.authors) ? '연도 미상' : 'n.d.');
/** 본문에 적을 인용의 이름 자리 */
function whoIn(s) {
  const l = people(s).map((n) => person(n).last), k = ko(l[0] || s.title);
  if (!l.length) return k ? `「${s.title}」` : `“${s.title}”`;
  return l.length === 1 ? l[0] : l.length === 2 ? (k ? `${l[0]}, ${l[1]}` : `${l[0]} & ${l[1]}`) : k ? `${l[0]} 외` : `${l[0]} et al.`;
}
/** 본문 인용. page: 쪽(없어도 된다), tail: 같은 해의 자료를 가르는 글자 */
export function cite(s, style = 'date', { page = '', tail = '' } = {}) {
  const p = text(page), y = `${yearOf(s)}${tail}`;
  if (style === 'korean') return `(${whoIn(s)}, ${y}${p ? `: ${p}` : ''})`;
  return `(${whoIn(s)}, ${y}${p ? `, ${ko(whoIn(s)) ? `${p}쪽` : `${/[-–,]/.test(p) ? 'pp.' : 'p.'} ${p}`}` : ''})`;
}
/** 목록에 적을 글 → [{ t, i(기울임) }] */
export function entry(s, style = 'date', tail = '') {
  const names = people(s), k = ko(names[0] || s.title), y = `${yearOf(s)}${tail}`, out = [], put = (t, i = false) => { if (t) out.push({ t, i }); };
  const span = s.pages.replace(/\s*-+\s*/g, '–'), vol = s.volume ? `${s.volume}${s.issue ? `(${s.issue})` : ''}` : s.issue ? `(${s.issue})` : '';
  const link = /^10\.\d{4,}\//.test(s.url) ? `https://doi.org/${s.url}` : s.url;
  if (style === 'korean') {
    const small = s.kind === 'article' || s.kind === 'web' || s.kind === 'thesis';
    put(names.length ? `${names.join(k ? '·' : ', ')}(${y}), ` : `(${y}), `);
    put(small ? `「${s.title}」` : `『${s.title}』`);
    if (s.journal) put(`, 『${s.journal}』${vol ? ` ${vol}` : ''}`);
    if (s.publisher) put(`, ${s.publisher}`);
    if (span) put(`, ${span}쪽`);
    if (link) put(`, ${link}`);
    if (s.visited) put(`(찾아본 날: ${s.visited})`);
    put('.');
    return out;
  }
  const all = names.map((n) => person(n).short);
  const who = !all.length ? '' : k ? all.join(', ') : all.length === 1 ? all[0] : all.length > 20 ? `${all.slice(0, 19).join(', ')}, … ${all.at(-1)}` : `${all.slice(0, -1).join(', ')}, & ${all.at(-1)}`;
  const dot = (t) => (/[.?!]$/.test(t) ? `${t} ` : `${t}. `);
  if (who) put(`${dot(who)}(${y}). `);
  if (s.kind === 'article') { put(dot(s.title)); put(`${s.journal}${s.journal && vol ? ', ' : ''}${s.volume}`, true); put(`${s.issue ? `(${s.issue})` : ''}${span ? `, ${span}` : ''}. `); }
  else { put(s.title, true); put(s.kind === 'thesis' ? (k ? ' [학위 논문]. ' : ' [Thesis]. ') : /[.?!]$/.test(s.title) ? ' ' : '. '); }
  if (!who) put(`(${y}). `);
  if (s.publisher && s.kind !== 'article') put(dot(s.publisher));
  if (s.visited) put(k ? `${s.visited}에 찾아봄. ` : `Retrieved ${s.visited}. `);
  put(link);
  const last = out[out.length - 1]; last.t = last.t.trimEnd();
  return out;
}
export const plain = (parts) => parts.map((x) => x.t).join('');
/** 한글 자료 먼저 가나다, 그 뒤 다른 말 ABC. 같은 사람은 해가 이른 것부터 */
export function sorted(list) {
  const key = (s) => people(s).map((n) => person(n).last).join(' ') || s.title;
  return [...list].sort((a, b) => ko(key(b)) - ko(key(a)) || key(a).localeCompare(key(b), 'ko') || String(a.year).localeCompare(String(b.year)) || a.title.localeCompare(b.title, 'ko'));
}
/** 이름과 해가 같은 자료는 a, b, c로 가른다 → Map(id → 글자) */
export function tails(list) {
  const same = new Map(), out = new Map();
  for (const s of sorted(list)) { const k = `${whoIn(s)}/${yearOf(s)}`; same.set(k, [...(same.get(k) || []), s]); }
  for (const l of same.values()) if (l.length > 1) l.forEach((s, i) => out.set(s.id, String.fromCharCode(97 + (i % 26))));
  return out;
}
/** 이 문서의 글에 인용된 자료의 id들 */
export function citedIn(ops, list) {
  const t = tails(list), had = new Set(), keys = list.map((s) => [s.id, `${whoIn(s)}, ${yearOf(s)}${t.get(s.id) || ''}`]);
  const see = (x) => { for (const [id, k] of keys) { const i = x.indexOf(k); if (i >= 0 && !/[a-z0-9]/.test(x[i + k.length] || '')) had.add(id); } };
  for (const { p } of walk(ops)) see(ops.text(p));
  return had;
}
const rx = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/**
 * 문서에 이미 넣은 인용과 목록을 style로 바꾼다. 다른 방식으로 적힌, 모아 둔 자료의 것만 알아본다(손으로 고친 것은 그대로).
 * all: 글이 든 자리들 [{ p, text }] → { cites, rows } 바꾼 수
 */
export function restyle(ops, list, style, all) {
  const t = tails(list), n = { cites: 0, rows: 0 }, others = STYLES.map(([v]) => v).filter((v) => v !== style);
  const heads = list.map((s) => ({ s, tail: t.get(s.id) || '', re: new RegExp(`\\(${rx(`${whoIn(s)}, ${yearOf(s)}${t.get(s.id) || ''}`)}(?:(?:, (?:pp?\\. )?|: )([\\d–,\\-~ ]*\\d)쪽?)?\\)`, 'g') }));
  const lines = list.flatMap((s) => others.map((v) => ({ s, tail: t.get(s.id) || '', old: plain(entry(s, v, t.get(s.id) || '')) }))).sort((a, b) => b.old.length - a.old.length);
  const put = (p, from, len, text) => {
    const a = at(p, p.para, from), shape = p.box ? null : ops.charShape(at(p, p.para, from + (len > 1 ? 1 : 0)));
    ops.replaceShort(a, len, text); if (shape) ops.applyCharShape(a, at(a, a.para, from + text.length), shape);
  };
  for (const { p, text } of all) {
    // 목록의 한 줄이나 각주: 문단이 그 자료의 글로 시작한다(각주는 번호 뒤, 끝에 'N쪽.'이 붙을 수 있다)
    const lead = /^[\s\uFFFC\u0002]*(?:\d+\)\s*)?/.exec(text)[0].length, row = lines.find((x) => text.startsWith(x.old, lead) && /^(?: [\d–,\-~ ]+쪽\.)?\s*$/.test(text.slice(lead + x.old.length)));
    if (row) {
      const parts = entry(row.s, style, row.tail), next = plain(parts); if (next === row.old) continue;
      put(p, lead, row.old.length, next);
      let off = lead; ops.applyChar(at(p, p.para, off), at(p, p.para, off + next.length), { italic: false });
      for (const x of parts) { if (x.i) ops.applyChar(at(p, p.para, off), at(p, p.para, off + x.t.length), { italic: true }); off += x.t.length; }
      n.rows++; continue;
    }
    const hits = heads.flatMap(({ s, tail, re }) => [...text.matchAll(re)].map((m) => ({ i: m.index, old: m[0], next: cite(s, style, { page: m[1] || '', tail }) }))).filter((h) => h.old !== h.next).sort((a, b) => b.i - a.i);
    for (const h of hits) { put(p, h.i, h.old.length, h.next); n.cites++; }
  }
  return n;
}
/** 목록을 커서 자리에 넣는다. 끝 자리 */
export function putList(ops, p, list, { style, title, tails: t = tails(list) }) {
  const rows = sorted(list).map((s) => entry(s, style, t.get(s.id) || ''));
  let head = p;
  if (p.off > 0) head = ops.split(p);
  const tail = ops.len(head) > 0, start = head.para, all = [...(title ? [[{ t: title, i: false }]] : []), ...rows];
  ops.insert(at(head, start, 0), all.map(plain).join('\n') + (tail ? '\n' : ''));
  all.forEach((parts, k) => {
    const a = at(head, start + k, 0), b = at(a, a.para, ops.len(a)), isTitle = title && !k;
    ops.applyPara(a, a, isTitle ? { headType: 'None', alignment: 'left', indent: 0, marginLeft: 0, spacingAfter: 500 } : { headType: 'None', alignment: 'left', marginLeft: 0, indent: -4000 });
    ops.applyChar(a, b, { bold: !!isTitle, italic: false });
    let off = 0;
    for (const x of parts) { if (x.i) ops.applyChar(at(a, a.para, off), at(a, a.para, off + x.t.length), { italic: true }); off += x.t.length; }
  });
  const end = at(head, start + all.length - 1, 0);
  return at(end, end.para, ops.len(end));
}

// ---------------- 자료 파일 ----------------
const TEX = { '\\&': '&', '\\%': '%', '\\_': '_', '\\$': '$', '\\#': '#', '--': '–' };
function readBib(src) {
  const out = [];
  for (const m of src.matchAll(/@(\w+)\s*\{/g)) {
    if (/^(comment|string|preamble)$/i.test(m[1])) continue;
    let i = m.index + m[0].length, deep = 1; const from = i;
    while (i < src.length && deep) { if (src[i] === '{') deep++; else if (src[i] === '}') deep--; i++; }
    const body = src.slice(from, i - 1), f = {};
    for (let k = body.indexOf(',') + 1; k > 0 && k < body.length;) {
      const h = /^[\s,]*([\w-]+)\s*=\s*/.exec(body.slice(k)); if (!h) break;
      k += h[0].length; let v = '';
      if (body[k] === '{' || body[k] === '"') { const quote = body[k] === '"'; let d = 0; const s = ++k; while (k < body.length && !(quote ? body[k] === '"' && !d : body[k] === '}' && !d)) { if (body[k] === '{') d++; else if (body[k] === '}') d--; k++; } v = body.slice(s, k++); }
      else { const e = /^[^,]*/.exec(body.slice(k))[0]; v = e; k += e.length; }
      f[h[1].toLowerCase()] = text(v.replace(/\\[&%_$#]|--/g, (x) => TEX[x]).replace(/[{}]/g, ''));
    }
    const type = m[1].toLowerCase();
    out.push({ kind: type === 'article' ? 'article' : /thesis/.test(type) ? 'thesis' : type === 'techreport' ? 'report' : (type === 'online' || type === 'electronic' || (type === 'misc' && f.url)) ? 'web' : 'book',
      authors: (f.author || f.editor || '').split(/\s+and\s+/).join('; '), year: f.year || (f.date || '').slice(0, 4), title: f.title, journal: f.journal || f.journaltitle || '', volume: f.volume, issue: f.number || f.issue, pages: f.pages, publisher: f.publisher || f.school || f.institution || f.organization || '', url: f.doi || f.url, visited: f.urldate });
  }
  return out;
}
function readRis(src) {
  const out = []; let now = null;
  for (const line of src.split(/\r?\n/)) {
    const m = /^([A-Z][A-Z0-9])  - ?(.*)$/.exec(line); if (!m) continue;
    const [, k, raw] = m, v = text(raw);
    if (k === 'TY') now = { kind: { JOUR: 'article', THES: 'thesis', RPRT: 'report', ELEC: 'web', WEB: 'web' }[v] || 'book', authors: '' };
    else if (!now) continue;
    else if (k === 'ER') { now.pages = [now.sp, now.ep].filter(Boolean).join('–'); out.push(now); now = null; }
    else if (k === 'AU' || k === 'A1') now.authors += `${now.authors ? '; ' : ''}${v}`;
    else { const to = { TI: 'title', T1: 'title', JO: 'journal', JF: 'journal', T2: 'journal', VL: 'volume', IS: 'issue', SP: 'sp', EP: 'ep', PB: 'publisher', DO: 'url', UR: 'url', PY: 'year', Y1: 'year' }[k]; if (to && !now[to]) now[to] = to === 'year' ? v.slice(0, 4) : v; }
  }
  return out;
}
/** BibTeX(.bib)·RIS(.ris) → 자료들 */
export function readSources(src) { return (/^\s*TY {2}-/m.test(src) ? readRis(src) : readBib(src)).map(cleanSource).filter(Boolean); }
