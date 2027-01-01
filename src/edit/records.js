// 자료 파일(CSV·엑셀)을 표로 읽는다. 첫 줄은 항목 이름. 화면(DOM)을 모른다.
import { readZip } from '../tools/zip.js';

const utf8 = (b) => new TextDecoder().decode(b);

/** 글 바이트 → 글. UTF-8이 아니면 엑셀이 한국어 윈도우에서 저장하는 방식(CP949)으로 읽는다 */
export function decodeText(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('euc-kr').decode(bytes); }
}
/** 쉼표·탭·쌍반점 가운데 첫 줄에 가장 많은 것으로 나눈다. 따옴표 안의 쉼표와 줄 바꿈은 글이다 */
export function parseCsv(text) {
  text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  let head = '', q = false;
  for (const c of text) { if (c === '"') q = !q; else if (c === '\n' && !q) break; if (!q) head += c; }
  const sep = ['\t', ',', ';'].map((s) => [s, head.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [[]];
  let cell = '', quoted = false;
  const put = () => { rows[rows.length - 1].push(cell); cell = ''; quoted = false; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
    else if (c === '"' && !cell) quoted = true;
    else if (c === sep) put();
    else if (c === '\n') { put(); rows.push([]); }
    else cell += c;
  }
  put();
  return rows;
}

// ---------------- 엑셀(XLSX) ----------------
const ENT = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const unesc = (s) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (m, h, d, n) => (h ? String.fromCodePoint(parseInt(h, 16)) : d ? String.fromCodePoint(Number(d)) : ENT[n] ?? m));
const attr = (tag, name) => { const m = new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(tag); return m ? unesc(m[1]) : null; };
/** 읽는 법(발음) 글은 빼고 글만 */
const texts = (xml) => [...xml.replace(/<(?:\w+:)?rPh[\s\S]*?<\/(?:\w+:)?rPh>/g, '').matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map((m) => unesc(m[1])).join('');
const two = (n) => String(n).padStart(2, '0');
/** 엑셀의 날짜 번호 → 글. kind: 'date' | 'time' | 'both' */
export function excelDate(n, kind, from1904 = false) {
  const ms = Math.round((n + (from1904 ? 1462 : 0) - 25569) * 86400) * 1000, d = new Date(ms);
  const date = `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())}`, time = `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
  return kind === 'time' ? time : kind === 'both' ? `${date} ${time}` : date;
}
const codeKind = (code) => {
  const s = code.replace(/"[^"]*"|\\.|\[[^\]]*\]/g, ''), d = /[yd]/i.test(s) || /[년일]/.test(code), t = /[hs]/i.test(s);
  return d ? (t ? 'both' : 'date') : t ? 'time' : /m/i.test(s) && !/[0#]/.test(s) ? 'date' : null;
};
const BUILT = (id) => ((id >= 14 && id <= 17) || (id >= 27 && id <= 31) || id === 36 || (id >= 50 && id <= 58) ? 'date' : id === 22 ? 'both' : (id >= 18 && id <= 21) || (id >= 32 && id <= 35) || (id >= 45 && id <= 47) ? 'time' : null);
/** 셀 모양에 적힌 자릿수·쉼표·백분율로 숫자를 적는다 */
function numberText(v, code) {
  const n = Number(v);
  if (v === '' || !Number.isFinite(n)) return v;
  const s = (code || '').split(';')[0].replace(/"[^"]*"|\\.|\[[^\]]*\]|_./g, ''), m = /[0#?][0#?,]*(?:\.([0#?]+))?/.exec(s);
  if (!m || /E[+-]/i.test(s) || !/0/.test(s)) return String(Number(n.toPrecision(15)));
  const pct = s.includes('%'), low = (m[1] || '').replace(/[^0]/g, '').length, width = m[0].split('.')[0].replace(/[^0]/g, '').length;
  let out = (pct ? n * 100 : n).toLocaleString('en-US', { useGrouping: m[0].includes(','), minimumFractionDigits: low, maximumFractionDigits: (m[1] || '').length, minimumIntegerDigits: Math.min(21, Math.max(1, width)) });
  if (pct) out += '%';
  return out;
}

/** XLSX → [{ name, rows: [[글]] }] */
export async function readXlsx(bytes) {
  const files = new Map((await readZip(bytes)).map((e) => [e.name.replace(/^\//, ''), e]));
  const read = (name) => { const e = files.get(name); return e ? utf8(e.data) : null; };
  const book = read('xl/workbook.xml');
  if (!book) throw new Error('엑셀 파일이 아닙니다.');
  const rels = new Map([...((read('xl/_rels/workbook.xml.rels')) || '').matchAll(/<(?:\w+:)?Relationship\s[^>]*>/g)].map((m) => [attr(m[0], 'Id'), attr(m[0], 'Target')]));
  const from1904 = /<(?:\w+:)?workbookPr\s[^>]*date1904="(?:1|true)"/.test(book);
  const shared = [...((read('xl/sharedStrings.xml')) || '').matchAll(/<(?:\w+:)?si(?:\s[^>]*)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?si>)/g)].map((m) => texts(m[1] || ''));
  const styles = (read('xl/styles.xml')) || '';
  const codes = new Map([...styles.matchAll(/<(?:\w+:)?numFmt\s[^>]*>/g)].map((m) => [Number(attr(m[0], 'numFmtId')), attr(m[0], 'formatCode') || '']));
  const xfs = [...((/<(?:\w+:)?cellXfs[\s\S]*?<\/(?:\w+:)?cellXfs>/.exec(styles) || [''])[0]).matchAll(/<(?:\w+:)?xf\s[^>]*>/g)].map((m) => Number(attr(m[0], 'numFmtId') || 0));
  const BASIC = { 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%', 37: '#,##0', 38: '#,##0', 39: '#,##0.00', 40: '#,##0.00', 41: '#,##0', 43: '#,##0.00' };
  const out = [];
  for (const m of book.matchAll(/<(?:\w+:)?sheet\s[^>]*>/g)) {
    if (/^(?:very)?hidden$/i.test(attr(m[0], 'state') || '')) continue;
    const target = rels.get(attr(m[0], 'r:id') || attr(m[0], '\\w+:id')) || '', xml = read(target.startsWith('/') ? target.slice(1) : `xl/${target}`);
    if (!xml) continue;
    const rows = [];
    let r = -1;
    for (const row of xml.matchAll(/<(?:\w+:)?row(?:\s([^>]*?))?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g)) {
      r = Number(attr(row[1] || '', 'r') || r + 2) - 1;
      const line = [];
      let c = -1;
      for (const cell of (row[2] || '').matchAll(/<(?:\w+:)?c(?:\s([^>]*?))?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
        const a = cell[1] || '', ref = /^[A-Z]+/.exec(attr(a, 'r') || '')?.[0];
        c = ref ? [...ref].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1 : c + 1;
        const body = cell[2] || '', type = attr(a, 't'), v = unesc((/<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/.exec(body) || [])[1] ?? '');
        const fmt = xfs[Number(attr(a, 's') || 0)] || 0, code = codes.get(fmt), kind = code != null ? codeKind(code) : BUILT(fmt);
        line[c] = type === 's' ? shared[Number(v)] ?? '' : type === 'inlineStr' ? texts(body) : type === 'b' ? (v === '1' ? 'TRUE' : 'FALSE') : type === 'str' || type === 'e' || type === 'd' || v === '' ? v : kind ? excelDate(Number(v), kind, from1904) : numberText(v, code ?? BASIC[fmt]);
      }
      rows[r] = Array.from(line, (x) => x ?? '');
    }
    out.push({ name: attr(m[0], 'name') || '', rows: Array.from(rows, (x) => x || []) });
  }
  return out;
}

/** 줄들 → { names, list: [[값]] }. 첫 줄이 항목 이름이고 빈 줄은 뺀다. 이름이 겹치면 뒤 것에 번호를 붙인다 */
export function toRecords(rows) {
  const full = rows.map((r) => r.map((v) => String(v ?? '').trim())).filter((r) => r.some(Boolean));
  const width = Math.max(0, ...full.map((r) => r.length)), names = [];
  for (let i = 0; i < width; i++) {
    const base = full[0]?.[i] || `항목 ${i + 1}`;
    let name = base;
    for (let n = 2; names.includes(name); n++) name = `${base} (${n})`;
    names.push(name);
  }
  return { names, list: full.slice(1).map((r) => names.map((_, i) => r[i] ?? '')) };
}

/** 자료 파일 → [{ name, names, list }] (엑셀은 시트마다 하나) */
export async function readData(bytes, fileName = '') {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return (await readXlsx(bytes)).map((s) => ({ name: s.name, ...toRecords(s.rows) }));
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new Error('XLS 파일은 읽을 수 없습니다. XLSX나 CSV로 저장하십시오.');
  if (/\.dbf$/i.test(fileName)) {
    const { parseDbf, guessCode } = await import('../convert/data/read-data.js'), d = parseDbf(bytes), code = guessCode(d.bytes());
    return [{ name: fileName, ...toRecords([d.names(code), ...d.rows(code)]) }];
  }
  return [{ name: fileName, ...toRecords(parseCsv(decodeText(bytes))) }];
}

// ---------------- 주소록 ----------------
export const NAMES = ['이름', '직함', '회사·학교', '우편번호', '주소', '전화', '휴대 전화', '전자 우편', '메모'];
const SAME = [/^(이름|성명|성함|name)$/i, /^(직함|직위|직책|title)$/i, /^(회사|학교|소속|기관|회사명|학교명|company)/i, /^(우편번호|zip|postal)/i, /^(주소|address)/i, /^(전화|전화번호|tel|phone)$/i, /^(휴대|핸드폰|휴대폰|mobile|cell)/i, /^(전자|이메일|메일|e-?mail)/i, /^(메모|비고|memo|note)/i];
export const person = (r) => NAMES.map((_, i) => String(r?.[i] ?? '').trim().slice(0, 300));
/** 자료 파일의 표 → 주소록의 줄. 항목 이름을 보고 맞는 칸에 넣는다 */
export function fromSheet({ names, list }) {
  const to = SAME.map((re) => names.findIndex((n) => re.test(n.replace(/\s/g, ''))));
  if (to[0] < 0) to[0] = to.includes(0) ? -1 : 0;
  return list.map((r) => person(to.map((k) => (k < 0 ? '' : r[k])))).filter((r) => r[0]);
}

