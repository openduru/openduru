// DOCX → 가운데 자료(model.js)
import { readZip } from '../../tools/zip.js';
import { parseXml } from './xml.js';
import { fromOmml, fromScript, measure, toScript } from './equation.js';
import { runHeight, standIns } from './line-height.js';
import { boxLook, drawPaint, fromDrawing, fromVml, vmlName } from './shapes.js';
import { Lost, joinRuns, pairMemos, imageKind, sizeOf, solveTracks } from './model.js';

const TW = 1 / 20, EMU = 1 / 12700;
const on = (e) => !!e && !/^(0|false|off|none)$/i.test(e.a['w:val'] ?? '1');
const val = (e) => e?.a['w:val'];
const hex = (c) => (/^[\da-f]{6}$/i.test(c || '') ? `#${c.toUpperCase()}` : null);
// 이름으로 적힌 VML의 색
const vmlColor = (v) => { const s = (v || '').trim().split(' ')[0].toLowerCase(); if (/^#[\da-f]{6}$/.test(s)) return s.toUpperCase(); if (/^#[\da-f]{3}$/.test(s)) return `#${[...s.slice(1)].map((x) => x + x).join('')}`.toUpperCase(); return { '#0': '#000000', black: '#000000', white: '#FFFFFF', red: '#FF0000', blue: '#0000FF', green: '#008000', lime: '#00FF00', yellow: '#FFFF00', aqua: '#00FFFF', fuchsia: '#FF00FF', gray: '#808080', silver: '#C0C0C0', maroon: '#800000', navy: '#000080', olive: '#808000', purple: '#800080', teal: '#008080' }[s] || null; };
const MARKS = { yellow: '#FFFF00', green: '#00FF00', cyan: '#00FFFF', magenta: '#FF00FF', blue: '#0000FF', red: '#FF0000', darkBlue: '#000080', darkCyan: '#008080', darkGreen: '#008000', darkMagenta: '#800080', darkRed: '#800000', darkYellow: '#808000', darkGray: '#808080', lightGray: '#C0C0C0', black: '#000000' };
const JC = { both: 'justify', left: 'left', start: 'left', right: 'right', end: 'right', center: 'center', distribute: 'dist', thaiDistribute: 'dist' };
// Wingdings·Symbol 글머리표 → 어느 글꼴에나 있는 글자
const SYM = { 0xb7: '•', 0xa7: '▪', 0x6c: '●', 0x6e: '■', 0x6f: '□', 0x75: '◆', 0x76: '❖', 0xd8: '➢', 0xfc: '✓', 0xfe: '☑', 0xa8: '□', 0x71: '❑', 0x72: '❒', 0xe0: '→', 0xf0: '⇨', 0x4a: '☺', 0xab: '★', 0x9f: '•', 0xa1: '○', 0x2d: '-', 0xd2: '®', 0xd3: '©', 0xd4: '™' };
const plainSym = (s) => [...s].map((c) => { const n = c.codePointAt(0); return n >= 0xf000 && n <= 0xf0ff ? SYM[n - 0xf000] || '•' : c; }).join('');
const CJK = /[\u1100-\u11ff\u2e80-\ud7af\uf900-\ufaff\uff00-\uffef]/;

class Reader {
  constructor(files) { this.files = new Map(files.map((f) => [f.name.replace(/^\//, ''), f.data])); this.lost = new Lost(); this.cache = new Map(); this.starts = new Map(); }
  xml(name) { if (!this.cache.has(name)) { const d = this.files.get(name); this.cache.set(name, d ? parseXml(d) : null); } return this.cache.get(name); }
  rels(part) { const x = this.xml(part.replace(/([^/]+)$/, '_rels/$1.rels')), base = part.split('/').slice(0, -1); return new Map((x?.els || []).map((r) => { let t = r.a.Target || ''; if (r.a.TargetMode !== 'External') { const p = t.startsWith('/') ? [] : [...base]; for (const s of t.split('/')) if (s === '..') p.pop(); else if (s && s !== '.') p.push(s); t = p.join('/'); } return [r.a.Id, { target: t, type: (r.a.Type || '').split('/').pop(), external: r.a.TargetMode === 'External' }]; })); }

  // ── 서식 ──
  setup() {
    const root = this.rels(''), main = [...root.values()].find((r) => r.type === 'officeDocument')?.target || 'word/document.xml', rel = this.mainRels = this.rels(main), of = (t) => { const r = [...rel.values()].find((x) => x.type === t); return r && this.xml(r.target); };
    this.main = main; this.partOf = (t) => [...rel.values()].find((x) => x.type === t)?.target;
    const st = of('styles'), theme = of('theme'), se = this.settings = of('settings');
    const lang = se?.kid('w:themeFontLang')?.a['w:eastAsia'] || 'ko-KR', script = /^ja/.test(lang) ? 'Jpan' : /TW|HK/.test(lang) ? 'Hant' : /^zh/.test(lang) ? 'Hans' : 'Hang';
    this.theme = {}; this.colors = {}; for (const c of theme?.find('a:clrScheme')?.els || []) this.colors[c.n.slice(2)] = c.els[0]?.a.lastClr || c.els[0]?.a.val;
    for (const k of ['major', 'minor']) { const f = theme?.find(`a:${k}Font`); if (!f) continue; const ea = f.kid('a:ea')?.a.typeface || f.kids('a:font').find((x) => x.a.script === script)?.a.typeface; this.theme[`${k}EastAsia`] = ea; for (const s of ['Ascii', 'HAnsi']) this.theme[k + s] = f.kid('a:latin')?.a.typeface; }
    this.styles = new Map((st?.kids('w:style') || []).map((s) => [s.a['w:styleId'], s])); this.base = {}; for (const s of this.styles.values()) if (on({ a: { 'w:val': s.a['w:default'] ?? '0' } })) this.base[s.a['w:type']] = s.a['w:styleId'];
    const dd = st?.kid('w:docDefaults'); this.defR = this.rpr(dd?.kid('w:rPrDefault', 'w:rPr')); this.defP = this.ppr(dd?.kid('w:pPrDefault', 'w:pPr'));
    this.stand = standIns(of('fontTable')); this.modern = parseFloat(se?.kid('w:compat')?.kids('w:compatSetting').find((x) => x.a['w:name'] === 'compatibilityMode')?.a['w:val'] || '0') >= 15; this.auto = 14; this.sum = !!se?.kid('w:compat') && on(se.kid('w:compat', 'w:doNotUseHTMLParagraphAutoSpacing')); if (this.sum) this.auto = 5;
    const nu = of('numbering'); this.abs = new Map((nu?.kids('w:abstractNum') || []).map((a) => [a.a['w:abstractNumId'], a])); this.nums = new Map((nu?.kids('w:num') || []).map((n) => [n.a['w:numId'], n]));
    this.chains = new Map(); this.tab = parseFloat(val(se?.kid('w:defaultTabStop')) || 800) * TW;
  }
  chain(id) { if (!this.chains.has(id)) { const out = [], seen = new Set(); for (let s = this.styles.get(id); s && !seen.has(s); s = this.styles.get(val(s.kid('w:basedOn')))) { seen.add(s); out.unshift(s); } this.chains.set(id, out); } return this.chains.get(id); }
  styleR(id) { return Object.assign({}, ...this.chain(id).map((s) => this.rpr(s.kid('w:rPr')))); }
  styleP(id) { return Object.assign({}, ...this.chain(id).map((s) => this.ppr(s.kid('w:pPr')))); }

  /** 적힌 것만 담은 글자 서식 */
  rpr(e) {
    const o = {}; if (!e) return o;
    for (const x of e.els) switch (x.n) {
      case 'w:rFonts': { const g = (k) => this.theme[x.a[`w:${k}Theme`]] || x.a[`w:${k}`], ea = g('eastAsia'), la = this.theme[x.a['w:asciiTheme']] || x.a['w:ascii'] || g('hAnsi'); if (ea) o.font = ea; if (la) o.latin = la; break; }
      case 'w:b': o.bold = on(x); break; case 'w:i': o.italic = on(x); break;
      case 'w:strike': case 'w:dstrike': if (on(x) || o.strike === undefined) o.strike = on(x); break;
      case 'w:u': { const v = val(x) || 'single'; o.under = v === 'none' ? false : v === 'double' ? 'double' : /dash|dot/i.test(v) ? 'dash' : true; break; }
      case 'w:color': o.color = hex(val(x)) || '#000000'; break;
      case 'w:sz': o.size = (parseFloat(val(x)) || 20) / 2; break;
      case 'w:highlight': o.mark = MARKS[val(x)] || null; break;
      case 'w:shd': o.shade = hex(x.a['w:fill']) || (/^solid$/.test(val(x)) ? hex(x.a['w:color']) : null); break;
      case 'w:vertAlign': o.sup = { superscript: 1, subscript: -1 }[val(x)] || 0; break;
      case 'w:w': o.ratio = parseFloat(val(x)) || 100; break;
      case 'w:spacing': o.space = (parseFloat(val(x)) || 0) * TW; break;
      case 'w:position': o.raise = (parseFloat(val(x)) || 0) / 2; break;
      case 'w:vanish': o.hidden = on(x); break; case 'w:caps': o.caps = on(x); break;
      default:
    }
    return o;
  }
  char(o) {
    const c = { font: o.font || o.latin || '바탕', size: o.size || 10, color: o.color || '#000000' }; if (o.latin && o.latin !== c.font) c.latin = o.latin;
    for (const k of ['bold', 'italic', 'strike', 'under', 'sup']) if (o[k]) c[k] = o[k];
    const s = o.mark || o.shade; if (s && s !== '#FFFFFF') c.shade = s; if (o.ratio && o.ratio !== 100) c.ratio = o.ratio; if (o.space) c.spacing = Math.max(-50, Math.min(50, Math.round(o.space / c.size * 100)));
    return c;
  }
  /** 적힌 것만 담은 문단 서식 */
  ppr(e) {
    const o = {}; if (!e) return o; const n = (x, k) => (x.a[`w:${k}`] === undefined ? undefined : parseFloat(x.a[`w:${k}`]) || 0);
    for (const x of e.els) switch (x.n) {
      case 'w:jc': o.align = JC[val(x)] || 'left'; break;
      case 'w:ind': {
        // 글자 단위의 0만 적혀 있으면 '글자 단위를 쓰지 않음'이다. 스타일이나 번호 매기기에 적힌 길이는 그대로 쓴다
        const set = (k, v, c) => { if (c) o[k] = { chars: c / 100, pt: (v || 0) * TW }; else if (v !== undefined) o[k] = v * TW; if (c || v !== undefined || c === 0) o[`${k}Pt`] = !c && v === undefined; };
        set('left', n(x, 'left') ?? n(x, 'start'), n(x, 'leftChars') ?? n(x, 'startChars')); set('right', n(x, 'right') ?? n(x, 'end'), n(x, 'rightChars') ?? n(x, 'endChars'));
        const h = n(x, 'hanging'), hc = n(x, 'hangingChars'), f = n(x, 'firstLine'), fc = n(x, 'firstLineChars');
        if (hc) o.indent = { chars: -hc / 100 }; else if (h) o.indent = -h * TW; else if (fc) o.indent = { chars: fc / 100 }; else if (f !== undefined || h !== undefined) o.indent = (f || 0) * TW;
        break;
      }
      case 'w:spacing': { if (n(x, 'before') !== undefined) o.before = n(x, 'before') * TW; if (n(x, 'after') !== undefined) o.after = n(x, 'after') * TW; for (const k of ['before', 'after']) { const v = x.a[`w:${k}Autospacing`]; if (v !== undefined) o[`${k}Auto`] = /^(1|true|on)$/.test(v); } const l = n(x, 'line'), r = x.a['w:lineRule'] || 'auto'; if (l) o.line = r === 'auto' ? { auto: l / 240 } : { pt: l * TW, exact: r === 'exact' }; break; }
      case 'w:contextualSpacing': o.context = on(x); break; case 'w:keepNext': o.keepNext = on(x); break; case 'w:keepLines': o.keepLines = on(x); break; case 'w:pageBreakBefore': o.pageBefore = on(x); break;
      case 'w:outlineLvl': o.level = parseInt(val(x), 10); break; case 'w:snapToGrid': o.snap = on(x); break; case 'w:wordWrap': o.word = on(x); break;
      case 'w:shd': o.fill = hex(x.a['w:fill']); break; case 'w:pBdr': o.borders = this.edges(x); break;
      case 'w:numPr': { const id = val(x.kid('w:numId')), lv = val(x.kid('w:ilvl')); if (id !== undefined) o.num = id; if (lv !== undefined) o.lv = parseInt(lv, 10) || 0; break; }
      case 'w:tabs': o.tabs = x.kids('w:tab').map((t) => ({ pos: n(t, 'pos') * TW, type: { right: 'right', end: 'right', center: 'center', decimal: 'decimal', clear: 'clear' }[val(t)] || 'left', leader: /dot|hyphen|underscore|middle/i.test(t.a['w:leader'] || '') })); break;
      default:
    }
    return o;
  }
  edge(x) { const v = val(x); if (!x || !v || v === 'nil' || v === 'none') return null; return { w: Math.max(0.25, (parseFloat(x.a['w:sz']) || 4) / 8), color: hex(x.a['w:color']) || '#000000', ...(/double|triple|thin.*thick/i.test(v) ? { double: true } : /dash|dot/i.test(v) ? { dash: true } : {}) }; }
  edges(e) { const o = {}; for (const [k, ...n] of [['top', 'top'], ['bottom', 'bottom'], ['left', 'left', 'start'], ['right', 'right', 'end'], ['insideH', 'insideH'], ['insideV', 'insideV']]) { const x = n.map((m) => e?.kid(`w:${m}`)).find(Boolean); if (x) o[k] = this.edge(x); } return o; }

  // ── 번호 ──
  level(id, lv) {
    const num = this.nums.get(id); if (!num) return null;
    let abs = this.abs.get(val(num.kid('w:abstractNumId'))); const link = val(abs?.kid('w:numStyleLink'));
    if (link) { const n = this.styles.get(link)?.kid('w:pPr', 'w:numPr', 'w:numId'), other = n && this.nums.get(val(n)); abs = (other && this.abs.get(val(other.kid('w:abstractNumId')))) || abs; }
    if (!abs) return null;
    const over = num.kids('w:lvlOverride'), get = (i) => { const o = over.find((x) => x.a['w:ilvl'] === `${i}`), l = o?.kid('w:lvl') || abs.kids('w:lvl').find((x) => x.a['w:ilvl'] === `${i}`); return l && { el: l, start: parseInt(val(o?.kid('w:startOverride')) ?? val(l.kid('w:start')) ?? '1', 10), again: !!o?.kid('w:startOverride') }; };
    const me = get(lv); if (!me) return null;
    const fmt = (l) => val(l.el.kid('w:numFmt')) || 'decimal', text = (l) => plainSym(val(l.el.kid('w:lvlText')) || ''), f = fmt(me), ppr = this.ppr(me.el.kid('w:pPr'));
    if (f === 'bullet') return { ppr, list: { kind: 'bullet', id: `b${text(me) || '•'}`, level: lv, text: (/^o$/.test(text(me)) ? '○' : text(me).trim()) || '•' } };
    if (f === 'none' && !text(me).trim() || !text(me)) return { ppr, list: null };
    const levels = Array.from({ length: 9 }, (_, i) => { const l = get(i); return l ? { fmt: fmt(l), text: text(l), start: l.start } : { fmt: 'none', text: '', start: 1 }; });
    return { ppr, list: { kind: 'number', id: me.again ? `n${id}` : `a${abs.a['w:abstractNumId']}`, level: lv, levels } };
  }

  // ── 본문 ──
  ctx(part) { return { part, rels: part === this.main ? this.mainRels : this.rels(part) }; }
  blocks(els, cx, tbl = {}) { const out = []; this.into(els, cx, tbl, out); return out; }
  into(els, cx, tbl, out) {
    for (const e of els) {
      if (e.n === 'w:p') this.para(e, cx, tbl, out);
      else if (e.n === 'w:tbl') { const t = this.table(e, cx, tbl); if (t) { if (cx.breakNext) { t.pageBreak = true; cx.breakNext = false; } out.push(t); cx.last = null; } } else if (e.n === 'w:sdt') this.into(e.kid('w:sdtContent')?.els || [], cx, tbl, out);
      else if (e.n === 'w:customXml' || e.n === 'w:ins' || e.n === 'w:moveTo' || e.n === 'w:smartTag') this.into(e.els, cx, tbl, out);
      else if (e.n === 'mc:AlternateContent') this.into((e.kid('mc:Choice') || e.kid('mc:Fallback'))?.els || [], cx, tbl, out);
      else if (e.n === 'w:altChunk') this.lost.add('끼워 넣은 문서');
    }
  }

  para(p, cx, tbl, out) {
    const pr = p.kid('w:pPr'), direct = this.ppr(pr), id = val(pr?.kid('w:pStyle')) || this.base.paragraph, sp = this.styleP(id), sr = this.styleR(id), before = { ...this.defP, ...tbl.p, ...sp };
    const numId = direct.num ?? sp.num, lv = direct.lv ?? sp.lv ?? this.levelOf(numId, id) ?? 0, nl = numId && numId !== '0' ? this.level(numId, lv) : null;
    const o = { ...before, ...(nl && direct.num === undefined ? { ...nl.ppr, ...pick(sp, ['left', 'leftPt', 'indent']) } : nl?.ppr), ...direct }, baseR = { ...this.defR, ...tbl.r, ...sr }, markR = { ...baseR, ...this.styleR(val(pr?.kid('w:rPr', 'w:rStyle'))), ...this.rpr(pr?.kid('w:rPr')) }, mark = this.char(markR);
    const pt = (v, k) => (v && typeof v === 'object' ? (o[k] ? v.pt : v.chars * (markR.size || 10)) : v || 0), shape = { align: o.align || 'left', left: pt(o.left, 'leftPt'), right: pt(o.right, 'rightPt'), indent: pt(o.indent), before: o.beforeAuto ? (cx.last || cx.any ? this.auto : 0) : o.before || 0, after: o.afterAuto ? this.auto : o.after || 0, list: nl?.list || null, word: o.word ?? !!this.base.paragraph };
    // 양쪽 맞춤인 줄은 워드 2013부터 공백을 줄여 한 낱말을 더 담는다
    if (shape.align === 'justify' && this.modern) shape.squeeze = 25;
    for (const k of ['keepNext', 'keepLines', 'fill', 'level']) if (o[k] !== undefined && o[k] !== false && o[k] !== null) shape[k] = o[k]; if (shape.level > 8) delete shape.level;
    if (o.borders && (o.borders.top || o.borders.bottom || o.borders.left || o.borders.right)) shape.borders = o.borders;
    const tabs = [...(sp.tabs || []), ...(direct.tabs || [])].filter((t, i, a) => t.type !== 'clear' && !a.slice(i + 1).some((u) => Math.abs(u.pos - t.pos) < 0.6)); if (tabs.length) shape.tabs = tabs.sort((a, b) => a.pos - b.pos);
    // 같은 스타일끼리는 문단 사이를 두지 않는 설정
    if (o.context) { if (cx.last?.style === id && cx.last.context) { shape.before = 0; cx.last.p.shape.after = 0; } }
    // 워드는 앞 문단의 뒤 간격과 이 문단의 앞 간격 가운데 큰 쪽만 둔다(한글은 둘을 더한다)
    if (!this.sum && cx.last) shape.before = Math.max(0, shape.before - cx.last.p.shape.after); cx.any = true;
    let runs = [], startBreak = cx.breakNext || o.pageBefore, colBreak = cx.colNext, made = 0; cx.breakNext = cx.colNext = false; const start = out.length;
    let mathAlign = null;
    const flush = (end) => {
      const list = joinRuns(pairMemos(runs)); runs = []; if (end && made && !list.length) return null;
      const q = { t: 'p', shape: made ? { ...shape, list: null, before: 0, indent: made ? Math.min(0, shape.indent) : shape.indent } : shape, runs: list, mark }; if (startBreak) q.pageBreak = true; if (colBreak) q.columnBreak = true; startBreak = colBreak = false;
      q.shape = { ...q.shape, line: this.lineOf(o.line, q, o.snap) }; if (mathAlign) q.shape.align = mathAlign; made++; out.push(q); return q;
    };
    const st = { fields: [], link: null };
    const text = (s, c, r) => { if (!s || r.hidden) return; if (r.caps) s = s.toUpperCase(); runs.push({ text: s, char: st.link ? { ...c, link: st.link } : c }); };
    const inline = (els, extra = {}) => {
      for (const e of els) switch (e.n) {
        case 'w:r': run(e, extra); break;
        case 'w:hyperlink': { const r = cx.rels.get(e.a['r:id']), was = st.link; if (r?.external && /^(https?:|mailto:|ftp:)/i.test(r.target)) st.link = r.target; inline(e.els, extra); st.link = was; break; }
        case 'w:ins': case 'w:moveTo': case 'w:smartTag': case 'w:customXml': case 'w:dir': case 'w:bdo': inline(e.els, extra); break;
        case 'w:sdt': inline(e.kid('w:sdtContent')?.els || [], extra); break;
        case 'w:fldSimple': { const k = fieldOf(e.a['w:instr']); if (k) runs.push({ field: k, char: this.char(baseR) }); else inline(e.els, extra); break; }
        case 'w:del': case 'w:moveFrom': this.lost.add('지운 것으로 표시된 글(변경 추적)'); break;
        case 'm:oMathPara': { const l = e.kids('m:oMath'); l.forEach((x, i) => { if (i) runs.push({ text: '\n', char: this.char(baseR) }); inline([x], extra); }); const jc = e.kid('m:oMathParaPr', 'm:jc')?.a['m:val']; if (els.every((x) => x === e || !/^(w:r|w:hyperlink)$/.test(x.n))) mathAlign = { left: 'left', right: 'right' }[jc] || 'center'; break; }
        case 'm:oMath': { const s = toScript(fromOmml(e)), rp = e.find('w:rPr'); if (s) runs.push({ eq: s, char: this.char({ ...baseR, ...this.rpr(rp) }) }); break; }
        case 'mc:AlternateContent': inline((e.kid('mc:Choice') || e.kid('mc:Fallback'))?.els || [], extra); break;
        case 'w:commentRangeStart': { const m = this.memo(e.a['w:id']); if (m) runs.push({ memo: m }); break; }
        case 'w:commentRangeEnd': runs.push({ memoEnd: e.a['w:id'] }); break;
        default:
      }
    };
    const run = (e, extra) => {
      const rp = e.kid('w:rPr'), r = { ...baseR, ...this.styleR(val(rp?.kid('w:rStyle'))), ...this.rpr(rp), ...extra }, c = this.char(r), skip = () => st.fields.some((f) => f.skip);
      for (const x of e.els) switch (x.n) {
        case 'w:fldChar': { const t = x.a['w:fldCharType']; if (t === 'begin') st.fields.push({ instr: '', link: st.link }); else { const f = st.fields[st.fields.length - 1]; if (!f) break; if (t === 'separate') this.field(f, st, runs, c); else if (t === 'end') { if (!f.done) this.field(f, st, runs, c); st.fields.pop(); st.link = f.link; } } break; }
        case 'w:instrText': { const f = st.fields[st.fields.length - 1]; if (f && !f.done) f.instr += x.text; break; }
        case 'w:t': if (!skip() && !st.fields.some((f) => !f.done)) text(x.text, c, r); break;
        case 'w:tab': case 'w:ptab': if (!skip()) text('\t', c, r); break;
        case 'w:noBreakHyphen': text('-', c, r); break; case 'w:softHyphen': text('\u00ad', c, r); break;
        case 'w:cr': text('\n', c, r); break;
        case 'w:sym': text(SYM[parseInt(x.a['w:char'], 16) & 0xff] && /wing|symbol/i.test(x.a['w:font'] || '') ? SYM[parseInt(x.a['w:char'], 16) & 0xff] : plainSym(String.fromCodePoint(parseInt(x.a['w:char'], 16) || 0x2022)), c, r); break;
        case 'w:br': { const t = x.a['w:type']; if (t === 'page' || t === 'column') { if (cx.cell) break; if (runs.length || !made) { if (runs.length || t === 'page') flush(); } if (t === 'page') startBreak = true; else colBreak = true; } else text('\n', c, r); break; }
        case 'w:footnoteReference': case 'w:endnoteReference': { const end = x.n[2] === 'e', n = this.note(end, x.a['w:id']); if (n) runs.push({ note: n, char: { ...c, sup: undefined } }); break; }
        case 'w:commentReference': { const id = x.a['w:id']; if (this.memoSeen?.has(id)) break; const m = this.memo(id), last = runs.findLastIndex((q) => q.text?.trim()); if (m) { if (last < 0) this.lost.add('글이 없는 자리의 메모'); else runs.splice(last, 1, { memo: m }, runs[last], { memoEnd: id }); } break; }
        case 'w:footnoteRef': case 'w:endnoteRef': runs.push({ noteMark: true, char: c }); break;
        case 'w:drawing': this.drawing(x, cx, runs, c, block); break;
        case 'w:pict': case 'w:object': this.vml(x, cx, runs, c, block); if (x.n === 'w:object') this.lost.add('끼워 넣은 개체(그림으로)'); break;
        case 'mc:AlternateContent': { const ch = x.kids('mc:Choice').find((k) => /^(wps|wpg|wpc|wp14|w14|cx\d*|a14|)$/.test(k.a.Requires || '')) || x.kid('mc:Fallback'); for (const y of ch?.els || []) { if (y.n === 'w:drawing') this.drawing(y, cx, runs, c, block); else if (y.n === 'w:pict') this.vml(y, cx, runs, c, block); } break; }
        case 'w:ruby': { const s = (k) => [...(x.kid(k)?.all('w:t') || [])].map((t) => t.text).join(''), b = s('w:rubyBase'), f = x.kid('w:rubyBase')?.find('w:rPr'); if (b && !r.hidden && !skip()) runs.push({ text: b, ruby: s('w:rt'), rise: [(parseFloat(val(x.kid('w:rubyPr', 'w:hpsRaise'))) || 0) / 2, (parseFloat(val(x.kid('w:rubyPr', 'w:hps'))) || 0) / 2], char: f ? this.char({ ...r, ...this.rpr(f) }) : c }); break; }
        default:
      }
    };
    const block = (t, f) => { if (f) { t.float = f; t.pageBreak = false; out.splice(start + (made ? out.length - start : 0), 0, t); } else { if (runs.length) flush(); if (shape.align === 'center' || shape.align === 'right') t.align = shape.align; if (startBreak) { t.pageBreak = true; startBreak = false; } out.push(t); made++; } };
    inline(p.els);
    const breaks = startBreak && made, q = breaks && !runs.length ? null : flush(true); if (breaks && !q) { cx.breakNext = true; } if (colBreak && !q) cx.colNext = true;
    const lastP = q || out[out.length - 1]; cx.last = lastP?.t === 'p' ? { style: id, context: o.context, p: lastP } : null;
  }

  levelOf(numId, style) { const abs = this.abs.get(val(this.nums.get(numId)?.kid('w:abstractNumId'))); const l = abs?.kids('w:lvl').find((x) => val(x.kid('w:pStyle')) === style); return l && parseInt(l.a['w:ilvl'], 10); }
  field(f, st, runs, c) { f.done = true; const k = fieldOf(f.instr); if (k) { runs.push({ field: k, char: c }); f.skip = true; } else { const m = /^\s*HYPERLINK\s+"([^"]+)"/i.exec(f.instr); if (m && /^(https?:|mailto:|ftp:)/i.test(m[1])) st.link = m[1]; } }

  /** 줄 높이. 한글의 %는 글자 크기의 배수라 워드의 '몇 줄'을 바꾸어 적는다 */
  eqSize(x) { const m = measure(fromScript(x.eq)), k = x.char?.size || 10; return { w: m.w * k, h: (m.up + m.down) * k }; }
  lineOf(l, q, snap) {
    if (l?.exact) return l;
    let r = 0; const size = Math.max(0, ...q.runs.map((x) => (x.text !== undefined ? x.char?.size || 0 : 0))) || sizeOf(q); for (const x of q.runs.length ? q.runs : [{ text: '', char: q.mark }]) { const c = x.char || q.mark; if (!x.image && !x.draw && !x.art && x.eq === undefined && !x.memo && x.memoEnd === undefined) r = Math.max(r, runHeight(c, x.text || '', this.stand) * c.size / size); }
    if (!r) r = runHeight(q.mark || { font: '' }, '', this.stand);
    let h = r * size; const g = this.grid; if (g && snap !== false) h = Math.max(1, Math.ceil(h / g - 0.02)) * g;
    // '적어도 몇 pt': 글이 더 크면 글의 높이가 된다. 한글의 '최소'는 글자 크기만 보므로 워드의 한 줄 높이로 바꾸어 적는다
    if (l?.pt !== undefined) { if (l.pt >= h) return l; l = null; }
    // 글자처럼 놓은 그림: 워드는 그림 높이에 글꼴의 아래 몫만 더하고, 한글은 그림이 든 줄에도 %를 곱한다
    const im = q.runs.map((x) => ((x.draw || x.art) && !(x.draw || x.art).float ? { image: x.draw || x.art } : x.eq !== undefined ? { image: this.eqSize(x) } : x)).filter((x) => x.image && !x.image.float);
    if (im.length) {
      const tall = Math.max(...im.map((x) => x.image.h)), wide = im.reduce((n, x) => n + x.image.w, 0), text = q.runs.reduce((n, x) => n + [...(x.text || '')].reduce((k, c) => k + (CJK.test(c) ? 1 : 0.5), 0) * (x.char?.size || size), 0), room = Math.max(50, this.width || 450);
      if (tall > h) { const rows = Math.max(1, Math.ceil(wide / room)), more = text ? Math.max(0, Math.ceil((text + wide) / room) - rows) : 0; return { pct: Math.round(Math.max(60, Math.min(500, ((tall + h * 0.22) * rows + h * more) * (l?.auto || 1) / (tall * rows + size * more) * 100))) }; }
      if (tall > size * 1.05 && q.runs.some((x) => x.eq !== undefined) && !im.some((x) => x.image.bytes)) return { pct: Math.round(h * (l?.auto || 1) / tall * 100) }; // 수식은 글보다 조금 높아서 그만큼 %를 줄인다
    }
    // 덧말: 워드는 덧말이 기본 글 위로 나온 만큼만, 한글은 글자 크기의 절반을 줄 높이에 더하고 줄 간격도 그 높이의 배수로 잡는다
    const ruby = q.runs.filter((x) => x.ruby && x.rise?.[0]), all = q.runs.reduce((n, x) => n + (x.text || '').length, 0);
    if (ruby.length && ruby.reduce((n, x) => n + x.text.length, 0) > all * 0.1) h = Math.max(...ruby.map((x) => { const c = x.char.size, k = r * size / c; return (h + Math.max(0, x.rise[0] - 0.7 * k * (c - x.rise[1]))) * size / (1.5 * c); }));
    return { pct: Math.round(Math.max(60, Math.min(500, h * (l?.auto || 1) / size * 100))) };
  }

  /** 메모. 워드는 이 컴퓨터의 때를 세계 표준시처럼 적는다 */
  memo(id) {
    const part = this.partOf('comments'), e = part && this.xml(part)?.els.find((x) => x.a['w:id'] === id); if (!e || this.memoSeen?.has(id)) return null; (this.memoSeen ||= new Set()).add(id);
    const g = this.grid; this.grid = 0; const blocks = this.blocks(e.els, this.ctx(part)); this.grid = g; const t = new Date((e.a['w:date'] || '').replace(/Z$/, ''));
    return { id, author: e.a['w:author'] || '', date: Number.isNaN(t.getTime()) ? null : t.toISOString().replace(/\.\d+Z/, 'Z'), blocks };
  }
  note(end, id) { const part = this.partOf(end ? 'endnotes' : 'footnotes'), x = part && this.xml(part), n = x?.els.find((e) => e.a['w:id'] === id); if (!n || n.a['w:type'] && n.a['w:type'] !== 'normal') return null; const g = this.grid; this.grid = 0; const blocks = this.blocks(n.els, this.ctx(part)); this.grid = g; return { end, blocks }; }

  // ── 그림·글상자 ──
  media(id, cx) { const r = cx.rels.get(id), bytes = r && !r.external && this.files.get(r.target); if (!bytes) { this.lost.add('파일에 들어 있지 않은 그림'); return null; } const ext = imageKind(bytes); if (!ext) { this.lost.add('알 수 없는 꼴의 그림'); return null; } return { bytes, ext }; }
  drawing(d, cx, runs, c, block) {
    const w = d.els[0]; if (!w) return; const ex = w.kid('wp:extent'), box = { w: (ex?.num('cx') || 0) * EMU, h: (ex?.num('cy') || 0) * EMU }, f = w.n === 'wp:anchor' ? this.anchor(w) : null, gd = w.kid('a:graphic', 'a:graphicData'); if (!gd) return;
    const alt = w.kid('wp:docPr')?.a.descr;
    const one = (e, size, fl) => {
      if (e.n === 'pic:pic') { const b = e.find('a:blip'), im = b && this.media(b.a['r:embed'], cx); if (!im) return; const s = e.kid('pic:blipFill', 'a:srcRect'), k = (n) => Math.max(0, (s?.num(n) || 0) / 100000); Object.assign(im, size); if (s && (k('l') || k('t') || k('r') || k('b'))) im.crop = { l: k('l'), t: k('t'), r: k('r'), b: k('b') }; if (alt) im.alt = alt; if (fl) im.float = fl; if (im.w > 0 && im.h > 0) runs.push({ image: im, char: c }); if (Math.abs(e.find('a:xfrm')?.num('rot') || 0) % 21600000) this.lost.add('돌린 그림(똑바로)'); } else if (e.n === 'wps:wsp') {
        const tx = e.kid('wps:txbx', 'w:txbxContent'), sp = e.kid('wps:spPr'); if (!tx) { const list = fromDrawing(e, size, fl, this.colors); if (!list) this.lost.add('선·도형'); else for (const draw of list) runs.push({ draw, char: c }); return; }
        const body = e.kid('wps:bodyPr'), ins = (n, v) => (body?.a[n] !== undefined ? body.num(n) : v) * EMU;
        const look = { name: sp?.kid('a:prstGeom')?.a.prst, ...boxLook(sp?.kid('a:prstGeom')?.a.prst) }; if (/270/.test(body?.a.vert || '')) this.lost.add('아래에서 위로 쓴 글상자(위에서 아래로)');
        // 네모가 아닌 도형에 든 글: 도형을 밑에 깔고 글은 테두리 없는 상자에 둔다
        let { line: lc, fill } = drawPaint(e, this.colors); if (fl && (lc || fill) && sp?.kid('a:prstGeom') && !/^(rect|textBox|bevel|foldedCorner)$/.test(look.name) && !look.oval && look.round === undefined) { const under = fromDrawing(e, size, { ...fl, wrap: 'behind' }, this.colors); if (under?.length) { for (const draw of under) runs.push({ draw: { ...draw, under: true }, char: c }); lc = fill = null; } }
        block(this.boxOf(this.blocks(tx.els, { ...cx, cell: true, last: null, any: false }), size, lc, fill, { t: 'top', ctr: 'center', b: 'bottom' }[body?.a.anchor] || 'top', { l: ins('lIns', 91440), r: ins('rIns', 91440), t: ins('tIns', 45720), b: ins('bIns', 45720) }, /vert/i.test(body?.a.vert || ''), look), fl);
      } else if (e.n === 'wpg:wgp' || e.n === 'wpg:grpSp' || e.n === 'wpc:wpc') {
        if (e.n === 'wpg:wgp') this.lost.add('묶은 도형(하나씩 풀어서)'); const x = e.find('a:xfrm'), k = x?.kid('a:chExt') ? size.w / (x.kid('a:chExt').num('cx') || 1) : EMU, ky = x?.kid('a:chExt') ? size.h / (x.kid('a:chExt').num('cy') || 1) : EMU;
        for (const y of e.els) { const xf = y.find('a:xfrm'), g = xf?.kid('a:ext'), of = xf?.kid('a:off'), co = x?.kid('a:chOff'); if (/^(pic:pic|wps:wsp|wpg:grpSp)$/.test(y.n)) one(y, g ? { w: g.num('cx') * k, h: g.num('cy') * ky } : size, shifted(fl, of ? (of.num('x') - (co?.num('x') || 0)) * k : 0, of ? (of.num('y') - (co?.num('y') || 0)) * ky : 0)); }
      } else if (/chart/i.test(e.n)) this.lost.add('차트'); else if (/dgm|relIds/.test(e.n)) this.lost.add('스마트아트');
    };
    for (const e of gd.els) one(e, box, f);
  }
  anchor(w) {
    const h = w.kid('wp:positionH'), v = w.kid('wp:positionV'), R = { page: 'paper', margin: 'margin', leftMargin: 'paper' }, o = (e) => parseFloat(e?.kid('wp:posOffset')?.text || '0') * EMU || 0;
    const f = { x: o(h), y: o(v), relX: R[h?.a.relativeFrom] || 'column', relY: { page: 'paper', margin: 'margin', topMargin: 'paper' }[v?.a.relativeFrom] || 'para', wrap: w.kid('wp:wrapTopAndBottom') ? 'top' : w.kid('wp:wrapNone') ? (w.a.behindDoc === '1' ? 'behind' : 'front') : 'square' };
    const ah = h?.kid('wp:align')?.text, av = v?.kid('wp:align')?.text; if (/center|right/.test(ah || '')) f.alignX = ah; if (/center|bottom/.test(av || '')) f.alignY = av; return f;
  }
  boxOf(blocks, s, b, fill, valign, margin, vertical = false, look = {}) { return { t: 'table', box: true, oval: look.oval, round: look.round, widths: [Math.max(10, s.w)], heights: [Math.max(1, s.h)], split: false, cells: [{ row: 0, col: 0, rs: 1, cs: 1, left: b, right: b, top: b, bottom: b, fill: fill && fill !== '#FFFFFF' ? fill : null, valign, margin, blocks, ...(vertical ? { vertical: true } : {}) }] }; }
  vml(d, cx, runs, c, block) {
    const len = (s) => { const m = /^(-?[\d.]+)(pt|in|cm|mm|px)?$/.exec((s || '').trim()); return m ? m[1] * ({ in: 72, cm: 28.3465, mm: 2.83465, px: 0.75 }[m[2]] || 1) : 0; };
    const styleOf = (s) => Object.fromEntries((s.a.style || '').split(';').map((x) => x.split(':').map((y) => y.trim())));
    const floatOf = (css, s) => (css.position === 'absolute' ? { x: len(css['margin-left'] || css.left), y: len(css['margin-top'] || css.top), relX: { page: 'paper', margin: 'margin' }[css['mso-position-horizontal-relative']] || 'column', relY: { page: 'paper', margin: 'margin' }[css['mso-position-vertical-relative']] || 'para', wrap: s.find('w10:wrap') ? ({ topAndBottom: 'top' }[s.find('w10:wrap').a.type] || 'square') : parseFloat(css['z-index']) < 0 ? 'behind' : 'front' } : null);
    const walk = (e, kx = 1, ky = 1, g = null) => { for (const s of e.els) {
      if (s.n === 'v:group') { this.lost.add('묶은 도형(하나씩 풀어서)'); const css = styleOf(s), [cw, ch] = (s.a.coordsize || '1000,1000').split(',').map(Number), w = g ? len(css.width) * kx : len(css.width), h = g ? len(css.height) * ky : len(css.height), [ox, oy] = (s.a.coordorigin || '0,0').split(',').map((v) => parseFloat(v) || 0), own = g ? shifted(g.f, (len(css.left) - g.ox) * kx, (len(css.top) - g.oy) * ky) : floatOf(css, s); walk(s, w / (cw || 1000), h / (ch || 1000), { f: own, ox, oy }); continue; }
      if (!/^v:(shape|rect|roundrect|oval|line|polyline)$/.test(s.n)) continue;
      const css = styleOf(s), size = { w: len(css.width) * kx, h: len(css.height) * ky }, f = g ? shifted(g.f, (len(css.left) - g.ox) * kx, (len(css.top) - g.oy) * ky) : floatOf(css, s);
      const im = s.kid('v:imagedata'), tb = s.kid('v:textbox', 'w:txbxContent'), color = vmlColor;
      if (im && im.a['r:id']) { const m = this.media(im.a['r:id'], cx); if (m && size.w > 0 && size.h > 0) runs.push({ image: { ...m, ...size, ...(f ? { float: f } : {}) }, char: c }); } else if (tb) { if (/bottom-to-top/.test(s.kid('v:textbox').a.style || '')) this.lost.add('아래에서 위로 쓴 글상자(위에서 아래로)'); block(this.boxOf(this.blocks(tb.els, { ...cx, cell: true, last: null, any: false }), size, s.a.stroked === 'f' ? null : { w: len(s.a.strokeweight) || 0.75, color: color(s.a.strokecolor) || '#000000' }, s.a.filled === 'f' ? null : color(s.a.fillcolor), 'top', { l: 7.2, r: 7.2, t: 3.6, b: 3.6 }, /layout-flow:\s*vertical/.test(`${s.kid('v:textbox').a.style};${s.a.style}`), boxLook(vmlName(s))), f); }
      else if (s.kid('v:textpath')) { const tp = s.kid('v:textpath'), st = tp.a.style || '', text = (tp.a.string || '').replace(/\r\n?/g, '\n').trim(), rot = parseFloat(css.rotation) || 0; if (text && size.w > 0 && size.h > 0) { runs.push({ art: { text, font: /font-family:\s*"?([^";]+)/.exec(st)?.[1] || '맑은 고딕', bold: /font-weight:\s*bold/.test(st), italic: /font-style:\s*italic/.test(st), ...size, fill: s.a.filled === 'f' ? null : color(s.a.fillcolor) || '#FFFFFF', line: s.a.stroked === 'f' ? null : { w: len(s.a.strokeweight) || 0.75, color: color(s.a.strokecolor) || '#000000' }, ...(rot ? { rot: /fd$/.test(css.rotation) ? rot / 65536 : rot } : {}), ...(f ? { float: f } : {}) }, char: c }); if (!/_t(136|202)$/.test(s.a.type || '')) this.lost.add('휜 글맵시(반듯하게)'); } } else { const list = fromVml(s, size, f, css, color, len); if (!list) this.lost.add('선·도형'); else for (const draw of list) runs.push({ draw, char: c }); }
    } }; walk(d);
  }

  // ── 표 ──
  table(tb, cx, outer) {
    const pr = tb.kid('w:tblPr'), sid = val(pr?.kid('w:tblStyle')) || this.base.table, chain = this.chain(sid), S = chain.map((s) => s.kid('w:tblPr')).filter(Boolean);
    const bd = Object.assign({}, ...S.map((s) => this.edges(s.kid('w:tblBorders'))), this.edges(pr?.kid('w:tblBorders'))), box = (e, base) => { const o = { ...base }; for (const [k, ...n] of [['l', 'left', 'start'], ['r', 'right', 'end'], ['t', 'top'], ['b', 'bottom']]) { const x = n.map((m) => e?.kid(`w:${m}`)).find(Boolean); if (x) o[k] = x.a['w:type'] === 'nil' ? 0 : (parseFloat(x.a['w:w']) || 0) * TW; } return o; };
    let mar = { l: 0, r: 0, t: 0, b: 0 }; for (const s of [...S, pr].filter(Boolean)) mar = box(s.kid('w:tblCellMar'), mar);
    const lk = pr?.kid('w:tblLook'), bits = parseInt(val(lk) || '0', 16), look = (n, b) => (lk?.a[`w:${n}`] !== undefined ? lk.a[`w:${n}`] === '1' : !!(bits & b)), L = { firstRow: look('firstRow', 0x20), lastRow: look('lastRow', 0x40), firstCol: look('firstColumn', 0x80), lastCol: look('lastColumn', 0x100), h: !look('noHBand', 0x200), v: !look('noVBand', 0x400) };
    const cond = (t) => chain.flatMap((s) => s.kids('w:tblStylePr').filter((x) => x.a['w:type'] === t)), baseP = Object.assign({}, ...chain.map((s) => this.ppr(s.kid('w:pPr')))), baseR = Object.assign({}, ...chain.map((s) => this.rpr(s.kid('w:rPr'))));
    const unwrap = (els, n) => els.flatMap((e) => (e.n === n ? [e] : e.n === 'w:sdt' ? unwrap(e.kid('w:sdtContent')?.els || [], n) : /^w:(ins|customXml|smartTag)$/.test(e.n) ? unwrap(e.els, n) : []));
    const trs = unwrap(tb.els, 'w:tr').filter((r) => !r.kid('w:trPr', 'w:del')); if (!trs.length) return null;
    const grid = (tb.kid('w:tblGrid')?.kids('w:gridCol') || []).map((g) => (parseFloat(g.a['w:w']) || 0) * TW), cells = [], open = new Map(), heights = [], exact = []; let cols = grid.length, rep = 0;
    trs.forEach((tr, row) => {
      const tp = tr.kid('w:trPr'), h = tp?.kid('w:trHeight'); heights[row] = h ? (parseFloat(val(h)) || 0) * TW : 0; exact[row] = h?.a['w:hRule'] === 'exact'; if (on(tp?.kid('w:tblHeader')) && rep === row) rep++;
      let col = parseInt(val(tp?.kid('w:gridBefore')) || '0', 10) || 0;
      const list = unwrap(tr.els, 'w:tc'); list.forEach((tc, i) => {
        const cp = tc.kid('w:tcPr'), cs = Math.max(1, parseInt(val(cp?.kid('w:gridSpan')) || '1', 10) || 1), vm = cp?.kid('w:vMerge'), wEl = cp?.kid('w:tcW'), w = wEl?.a['w:type'] === 'dxa' ? (parseFloat(wEl.a['w:w']) || 0) * TW : 0;
        if (vm && val(vm) !== 'restart' && open.has(col)) { const c = open.get(col); c.rs = row - c.row + 1; c.last = tc; col += cs; cols = Math.max(cols, col); return; }
        const parts = []; const add = (t) => parts.push(...cond(t)), r0 = L.firstRow ? row - 1 : row, c0 = L.firstCol ? i - 1 : i;
        add('wholeTable'); if (L.v && c0 >= 0) add(c0 % 2 ? 'band2Vert' : 'band1Vert'); if (L.h && r0 >= 0) add(r0 % 2 ? 'band2Horz' : 'band1Horz'); if (L.lastCol && i === list.length - 1) add('lastCol'); if (L.firstCol && i === 0) add('firstCol'); if (L.lastRow && row === trs.length - 1) add('lastRow'); if (L.firstRow && row === 0) add('firstRow');
        const P = Object.assign({}, baseP, ...parts.map((x) => this.ppr(x.kid('w:pPr')))), R = Object.assign({}, baseR, ...parts.map((x) => this.rpr(x.kid('w:rPr')))), tp2 = [...chain.map((s) => s.kid('w:tcPr')), ...parts.map((x) => x.kid('w:tcPr'))].filter(Boolean), shade = (e) => { const s = e?.kid('w:shd'); return s ? hex(s.a['w:fill']) || (val(s) === 'solid' ? hex(s.a['w:color']) : 'none') : undefined; };
        const c = { row, col, rs: 1, cs, w, valign: { center: 'center', bottom: 'bottom' }[val(cp?.kid('w:vAlign')) || val([...tp2].reverse().map((x) => x.kid('w:vAlign')).find(Boolean))] || 'top', margin: box(cp?.kid('w:tcMar'), mar), sb: Object.assign({}, ...parts.map((x) => this.edges(x.kid('w:tblPr', 'w:tblBorders'))), ...tp2.map((x) => this.edges(x.kid('w:tcBorders')))), db: this.edges(cp?.kid('w:tcBorders')), tr2: row };
        const f = shade(cp) ?? [...tp2].reverse().map(shade).find((x) => x !== undefined); if (f && f !== 'none' && f !== '#FFFFFF') c.fill = f; if (/^tb|btLr/.test(val(cp?.kid('w:textDirection')) || '')) c.vertical = true;
        c.blocks = settle(this.blocks(tc.els, { ...cx, cell: true, last: null, any: false, breakNext: false, colNext: false }, { p: P, r: R }), 0); foldLast(c.blocks); for (let k = 0; k < cs; k++) open.delete(col + k); if (vm) open.set(col, c); cells.push(c); col += cs; cols = Math.max(cols, col);
      });
    });
    if (!cells.length) return null;
    const rows = trs.length; for (const c of cells) { // 테두리: 칸에 적힌 것 → 스타일 → 표의 바깥·안쪽 선
      const pickE = (k, out, inn) => (c.db[k] !== undefined ? c.db[k] : c.sb[k] !== undefined ? c.sb[k] : out ? bd[k] : c.sb[inn] !== undefined ? c.sb[inn] : bd[inn]) || null, bottomCell = c.last && this.edges(c.last.kid('w:tcPr', 'w:tcBorders'));
      c.top = pickE('top', c.row === 0, 'insideH'); c.left = pickE('left', c.col === 0, 'insideV'); c.right = pickE('right', c.col + c.cs >= cols, 'insideV'); c.bottom = bottomCell?.bottom !== undefined ? bottomCell.bottom : pickE('bottom', c.row + c.rs >= rows, 'insideH'); delete c.last; delete c.db; delete c.sb;
    }
    const spans = cells.filter((c) => c.w > 0).map((c) => ({ at: c.col, n: c.cs, size: c.w }));
    let widths = grid.length === cols && grid.every((g) => g > 0) ? grid : solveTracks(cols, spans, 3);
    const tw = pr?.kid('w:tblW'), room = outer.width || this.width || 450, sum = widths.reduce((a, b) => a + b, 0), want = tw?.a['w:type'] === 'pct' ? room * (/%/.test(tw.a['w:w']) ? parseFloat(tw.a['w:w']) / 100 : (parseFloat(tw.a['w:w']) || 5000) / 5000) : tw?.a['w:type'] === 'dxa' && parseFloat(tw.a['w:w']) > 0 ? parseFloat(tw.a['w:w']) * TW : sum; if (tw?.a['w:type'] === 'pct' && sum > 0 && Math.abs(want / sum - 1) > 0.03) widths = widths.map((w) => w * want / sum);
    const at = [0]; widths.forEach((w) => at.push(at[at.length - 1] + w));
    // 워드의 줄 높이: 적힌 높이에 칸 여백(그 줄에서 가장 큰 것)과 윗선의 두께를 더한다. 한글은 칸 높이에 여백이 들어 있고 선은 자리를 차지하지 않는다
    for (let row = 0; row < rows; row++) {
      const own = cells.filter((c) => c.row === row); if (!own.length) continue;
      const most = (f) => Math.max(0, ...own.map(f)), mt = most((c) => c.margin.t), mb = most((c) => c.margin.b), line = most((c) => c.top?.w || 0), last = row === rows - 1 ? most((c) => c.bottom?.w || 0) : 0;
      if (heights[row]) heights[row] += exact[row] ? mb : mt + mb + line + last;
      for (const c of own) c.margin = { ...c.margin, t: mt + (exact[row] ? 0 : line), b: mb + (c.rs === 1 ? last : 0) };
    }
    // 높이가 적히지 않은 줄은 글로 어림한다
    for (const c of cells) if (c.rs === 1 && !exact[c.row] && !(c.vertical && heights[c.row])) heights[c.row] = Math.max(heights[c.row], estimate(c.blocks, at[c.col + c.cs] - at[c.col] - c.margin.l - c.margin.r, 0.8) + c.margin.t + c.margin.b);
    const t = { t: 'table', widths, heights: heights.map((h) => Math.max(h, 2)), exact, cells, split: !trs.every((r) => on(r.kid('w:trPr', 'w:cantSplit'))), repeat: rep > 0 }; for (const c of cells) c.head = c.row < rep;
    const jc = val(pr?.kid('w:jc')); if (jc === 'center') t.align = 'center'; else if (jc === 'right' || jc === 'end') t.align = 'right'; else { const ind = pr?.kid('w:tblInd'), v = ind && ind.a['w:type'] !== 'pct' ? (parseFloat(ind.a['w:w']) || 0) * TW : 0; if (Math.abs(v) > 0.5) t.indent = v; }
    const fp = pr?.kid('w:tblpPr'); if (fp) { const R = { page: 'paper', margin: 'margin', text: 'column' }, g = (k) => (parseFloat(fp.a[`w:${k}`]) || 0) * TW; t.float = { x: g('tblpX'), y: g('tblpY'), relX: R[fp.a['w:horzAnchor']] || 'column', relY: { page: 'paper', margin: 'margin' }[fp.a['w:vertAnchor']] || 'para', wrap: 'square' }; if (/center|right/.test(fp.a['w:tblpXSpec'] || '')) t.float.alignX = fp.a['w:tblpXSpec']; if (/center|bottom/.test(fp.a['w:tblpYSpec'] || '')) t.float.alignY = fp.a['w:tblpYSpec']; }
    return t;
  }

  // ── 구역 ──
  section(sp, heads, prev) {
    const pg = sp?.kid('w:pgSz'), m0 = sp?.kid('w:pgMar'), m = m0?.kid('w:pgMar') || m0, n = (e, k, d) => (e?.a[`w:${k}`] !== undefined ? parseFloat(e.a[`w:${k}`]) * TW : d), page = { w: n(pg, 'w', 595.3), h: n(pg, 'h', 841.9), left: n(m, 'left', 85) + n(m, 'gutter', 0), right: n(m, 'right', 85), top: Math.abs(n(m, 'top', 99)), bottom: Math.abs(n(m, 'bottom', 85)), head: n(m, 'header', 42.5), foot: n(m, 'footer', 49.6), start: parseInt(sp?.kid('w:pgNumType')?.a['w:start'] || '0', 10) || 0 };
    const c = sp?.kid('w:cols'), cols = { n: Math.max(1, parseInt(c?.a['w:num'] || '1', 10) || 1), gap: n(c, 'space', 36) }, b = sp?.kid('w:pgBorders'), e = b && this.edges(b); if (cols.n > 1 && c.a['w:equalWidth'] === '0' && c.kids('w:col').length === cols.n) cols.share = c.kids('w:col').flatMap((x, i) => (i < cols.n - 1 ? [n(x, 'w', 72), n(x, 'space', 0)] : [n(x, 'w', 72)])); if (e && (e.top || e.left || e.bottom || e.right)) page.box = { ...e, paper: b.a['w:offsetFrom'] === 'page', gap: parseFloat(b.els[0]?.a['w:space']) || 0 };
    const out = []; for (const r of sp?.els || []) if (/^w:(header|footer)Reference$/.test(r.n)) heads[`${r.n.slice(2, 8)}:${r.a['w:type'] || 'default'}`] = r.a['r:id'];
    const even = on(this.settings?.kid('w:evenAndOddHeaders')), title = on(sp?.kid('w:titlePg')), g = this.grid; this.grid = 0;
    for (const kind of ['header', 'footer']) for (const [type, name] of [['default', even ? 'odd' : 'both'], ...(even ? [['even', 'even']] : []), ...(title ? [['first', 'first']] : [])]) { const part = this.mainRels.get(heads[`${kind}:${type}`])?.target, x = part && this.xml(part); if (x) out.push({ kind, on: name, blocks: this.blocks(x.els, this.ctx(part)) }); }
    this.grid = g;
    // 머리말이 길면 워드는 본문을 밀어 내린다
    const w = page.w - page.left - page.right; for (const h of out) { if (h.on === 'first') continue; const need = estimate(h.blocks, w); if (h.kind === 'header') page.top = Math.max(page.top, Math.min(page.h / 2, page.head + need)); else page.bottom = Math.max(page.bottom, Math.min(page.h / 2, page.foot + need)); }
    const type = val(sp?.kid('w:type')), same = prev && Math.abs(prev.page.w - page.w) < 1 && Math.abs(prev.page.h - page.h) < 1;
    return { page, cols, title, heads: out, pageNum: null, continuous: type === 'continuous' && !!same, blocks: [] };
  }

  async read() {
    this.setup(); const body = this.xml(this.main)?.kid('w:body'); if (!body) throw new Error('워드 문서의 본문을 찾지 못했습니다.');
    const cut = []; let part = []; // 구역의 설정은 구역 끝에 적혀 있다
    const take = (els) => { for (const e of els) { if (e.n === 'w:sdt') { take(e.kid('w:sdtContent')?.els || []); continue; } if (e.n === 'w:sectPr') continue; part.push(e); const s = e.n === 'w:p' && e.kid('w:pPr', 'w:sectPr'); if (s) { cut.push([s, part]); part = []; } } };
    take(body.els); cut.push([body.kid('w:sectPr'), part]);
    const sections = [], heads = {}, cx = this.ctx(this.main);
    for (const [sp, els] of cut) {
      const s = this.section(sp, heads, sections[sections.length - 1]), g = sp?.kid('w:docGrid'); this.grid = /lines|snapToChars/i.test(g?.a['w:type'] || '') ? (parseFloat(g.a['w:linePitch']) || 0) * TW : 0; this.width = (s.page.w - s.page.left - s.page.right - s.cols.gap * (s.cols.n - 1)) / s.cols.n;
      this.into(els, cx, {}, s.blocks); s.blocks = settle(s.blocks, this.width, s.page); if (!s.blocks.length && sections.length) continue; sections.push(s);
    }
    return { sections, lost: this.lost };
  }
}
const pick = (o, ks) => Object.fromEntries(ks.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
/** 묶음 안의 자리만큼 옮긴다 */
const shifted = (f, x, y) => (f ? { ...f, x: f.x + x, y: f.y + y } : f);
const fieldOf = (s) => { const m = /^\s*(\w+)/.exec(s || ''); return { PAGE: 'page', NUMPAGES: 'pages' }[(m?.[1] || '').toUpperCase()] || null; };

/** 글 둘레에 놓인 표 가운데 줄을 거의 다 차지하는 것은 글 흐름에 놓는다. 띄운 채로 두면 다른 표와 겹치기 쉽다 */
function settle(blocks, width, page) {
  const out = []; let fresh = true; // fresh: 새 쪽이 막 시작된 자리인가
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i]; if (b.pageBreak) fresh = true;
    if (b.t !== 'table' || !b.float || b.box || b.widths.reduce((x, y) => x + y, 0) < width * 0.6) { out.push(b); if (b.t === 'table' ? !b.float : b.runs.length) fresh = false; continue; }
    const f = b.float; delete b.float; if (f.alignX) b.align = f.alignX;
    // 쪽에서 자리를 정한 표는 그 위에 들어갈 문단을 먼저 놓는다
    if (fresh && page && f.relY !== 'para' && !f.alignY) {
      let room = f.y - (f.relY === 'paper' ? page.top : 0), n = 0;
      while (blocks[i + 1]?.t === 'p' && !(n && blocks[i + 1].pageBreak) && (room -= estimate([blocks[i + 1]], width)) > -6) { const p = blocks[++i]; if (!n && b.pageBreak) { p.pageBreak = true; b.pageBreak = false; } if (!n && p.pageBreak) b.pageBreak = false; out.push(p); n++; }
    }
    if (blocks[i + 1]?.t === 'table') b.after = 8; // 띄운 표가 이어지면 붙어 버리므로 사이를 둔다
    out.push(b); fresh = false;
  }
  return out;
}

/** 칸 안의 표 뒤에 반드시 따라오는 빈 문단: 워드는 이 문단에 자리를 주지 않는다 */
function foldLast(blocks) {
  const b = blocks[blocks.length - 1], t = blocks[blocks.length - 2]; if (b?.t !== 'p' || b.runs.length || t?.t !== 'table' || t.float) return;
  b.shape = { ...b.shape, before: 0, after: 0, line: { pt: 1, exact: true } }; b.mark = { ...b.mark, size: 1 };
}

/** 글이 차지할 높이를 어림한다 */
export function estimate(blocks, width, tight = 1) {
  let h = 0; for (const b of blocks) {
    if (b.t === 'table') { if (!b.float) h += b.heights.reduce((x, y) => x + y, 0); continue; }
    const s = b.shape, size = sizeOf(b), l = s.line, line = l?.pt ?? size * (l?.pct || 160) / 100, room = Math.max(size, width - (s.left || 0) - (s.right || 0)); let w = Math.max(0, s.indent || 0), n = 1, tall = 0;
    for (const r of b.runs) { if (r.image && !r.image.float) { tall = Math.max(tall, r.image.h); w += r.image.w; } if (r.text) for (const c of r.text) { if (c === '\n') { n++; w = 0; continue; } w += tight * (CJK.test(c) ? 1 : 0.52) * (r.char.size || size) * (r.char.ratio || 100) / 100; if (w > room) { n++; w = 0; } } }
    h += (s.before || 0) + (s.after || 0) + n * line + (tall ? Math.max(0, tall - line * 0.5) : 0);
  }
  return h;
}

export async function readDocx(bytes) { return new Reader(await readZip(bytes)).read(); }
