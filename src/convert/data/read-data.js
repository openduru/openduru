// 텍스트·CSV·DBF 파일을 읽어 가운데 자료(convert/doc/model.js)로 만든다. 화면(DOM)을 모른다.
import { Lost } from '../doc/model.js';

/** 고를 수 있는 문자 코드 [값, 이름] */
export const CODES = [['utf-8', '유니코드 (UTF-8)'], ['utf-16le', '유니코드 (UTF-16)'], ['utf-16be', '유니코드 (UTF-16, 큰 쪽 먼저)'], ['euc-kr', '한국 (KS)'], ['johab', '한국 (KSSM, 조합형)'], ['shift_jis', '일본 (SJIS)'], ['gb18030', '간체 (GB)'], ['big5', '번체 (BIG5)']];
export const DATA_RE = /\.(txt|csv|tsv|dbf)$/i;

// 조합형: 5비트씩 첫소리·가운뎃소리·끝소리. 값의 자리가 곧 차례다
const LEAD = [-1, -1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18], VOWEL = [-1, -1, -1, 0, 1, 2, 3, 4, -1, -1, 5, 6, 7, 8, 9, 10, -1, -1, 11, 12, 13, 14, 15, 16, -1, -1, 17, 18, 19, 20];
const TAIL = [-1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, -1, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27];
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ', JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ', JONG = ' ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ';
function johab(b) {
  let out = '';
  for (let i = 0; i < b.length; i++) {
    if (b[i] < 0x80 || i + 1 >= b.length) { out += b[i] < 0x80 ? String.fromCharCode(b[i]) : '\ufffd'; continue; }
    const v = (b[i] << 8) | b[++i], l = LEAD[(v >> 10) & 31] ?? -1, m = VOWEL[(v >> 5) & 31] ?? -1, t = TAIL[v & 31] ?? -1;
    if (l >= 0 && m >= 0 && t >= 0) out += String.fromCharCode(0xac00 + (l * 21 + m) * 28 + t);
    else if (l >= 0 && m < 0 && t <= 0) out += CHO[l]; else if (l < 0 && m >= 0 && t <= 0) out += JUNG[m]; else if (l < 0 && m < 0 && t > 0) out += JONG[t];
    else out += '\ufffd'; // 한자와 기호의 자리
  }
  return out;
}
export const decode = (bytes, code) => (code === 'johab' ? johab(bytes) : new TextDecoder(code).decode(bytes)).replace(/^\ufeff/, '');
/** 앞머리 표시와 글자로 문자 코드를 짐작한다 */
export function guessCode(b) {
  if (b[0] === 0xff && b[1] === 0xfe) return 'utf-16le';
  if (b[0] === 0xfe && b[1] === 0xff) return 'utf-16be';
  const head = b.subarray(0, 65536), zeros = [0, 0]; for (let i = 0; i < head.length; i++) if (!head[i]) zeros[i & 1]++;
  if (zeros[1] > head.length / 8 && zeros[1] > zeros[0] * 4) return 'utf-16le';
  if (zeros[0] > head.length / 8 && zeros[0] > zeros[1] * 4) return 'utf-16be';
  try { new TextDecoder('utf-8', { fatal: true }).decode(b); return 'utf-8'; } catch { /* 아래로 */ }
  // 완성형으로 읽어 깨진 글자가 많은데 조합형으로는 적으면 조합형
  const bad = (s) => (s.match(/\ufffd/g) || []).length + (s.match(/[\u4e00-\u9fff]/g) || []).length / 4;
  return bad(johab(head)) * 3 < bad(new TextDecoder('euc-kr').decode(head)) ? 'johab' : 'euc-kr';
}

/** how: 'line' 줄마다 문단 | 'para' 빈 줄이 나올 때만 문단을 바꿈 */
export function splitText(text, how = 'line') {
  const lines = text.replace(/\r\n?|\f/g, '\n').replace(/[\u0000-\u0008\u000b\u000e-\u001f]/g, '').split('\n');
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  if (how === 'line') return lines;
  const out = []; let now = [];
  for (const l of [...lines, '']) { if (l.trim()) { now.push(l.trim()); continue; } if (now.length) out.push(now.join(' ')); now = []; }
  return out.length ? out : [''];
}

/** 첫 몇 줄에서 가장 고르게 나오는 구분 글자 */
export function guessComma(text) {
  const rows = (c) => parseCsv(text.slice(0, 20000), c).slice(0, 20), score = (c) => { const n = rows(c).map((r) => r.length), top = Math.min(...n.slice(0, Math.max(1, n.length - 1))); return top > 1 ? top : 0; };
  return [',', '\t', ';', '|'].reduce((best, c) => (score(c) > score(best) ? c : best), ',');
}
/** 큰따옴표로 묶은 칸 안의 줄 바꿈과 구분 글자를 지킨다 */
export function parseCsv(text, comma = ',') {
  const out = []; let row = [], cell = '', open = false, i = 0;
  const end = () => { row.push(cell); cell = ''; };
  for (; i < text.length; i++) {
    const c = text[i];
    if (open) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += '"'; i++; } else open = false; } else if (c === '"' && cell === '') open = true;
    else if (c === comma) end(); else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; end(); out.push(row); row = []; } else cell += c;
  }
  if (cell || row.length) { end(); out.push(row); }
  while (out.length && out[out.length - 1].every((v) => !v.trim())) out.pop();
  return out;
}

/** DBF(dBASE III 이후) → { fields: [이름], rows(code, trim) → 글 줄들, count }. 지운 레코드는 뺀다 */
export function parseDbf(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), broken = () => new Error('DBF 파일이 깨졌습니다.');
  if (b.length < 33) throw broken();
  const total = v.getUint32(4, true), head = v.getUint16(8, true), size = v.getUint16(10, true), cols = [];
  for (let at = 32, off = 1; at + 32 <= Math.min(head, b.length) && b[at] !== 0x0d; at += 32) {
    const type = String.fromCharCode(b[at + 11]), len = type === 'C' ? b[at + 16] | (b[at + 17] << 8) : b[at + 16];
    let n = 0; while (n < 11 && b[at + n]) n++;
    cols.push({ name: b.subarray(at, at + n), type, len, off }); off += len;
  }
  if (!cols.length || cols.some((c) => !/[A-Z@+0]/.test(c.type)) || !size || head < 33 || cols.reduce((n, c) => n + c.len, 1) > size) throw broken();
  const recs = [];
  for (let i = 0, at = head; i < total && at + size <= b.length; i++, at += size) if (b[at] !== 0x2a) recs.push(at);
  const value = (at, c, code, trim) => {
    const s = decode(b.subarray(at + c.off, at + c.off + c.len), code).replace(/\0/g, ' ');
    if (c.type === 'D') return /^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}` : s.trim();
    if (c.type === 'N' || c.type === 'F') return s.trim();
    if (c.type === 'L') return /[YT]/i.test(s) ? '예' : /[NF]/i.test(s) ? '아니요' : '';
    if (c.type === 'M' || c.type === 'G' || c.type === 'P' || c.type === 'B') return ''; // 다른 파일(DBT)에 든 글
    return trim ? s.replace(/\s+$/, '') : s;
  };
  return { count: recs.length, memo: cols.some((c) => 'MGPB'.includes(c.type)), names: (code) => cols.map((c) => decode(c.name, code).trim()), number: cols.map((c) => 'NF'.includes(c.type)),
    rows: (code, trim = true, from = 1, to = recs.length) => recs.slice(Math.max(0, from - 1), to).map((at) => cols.map((c) => value(at, c, code, trim))), bytes: () => (recs.length ? b.subarray(recs[0], Math.min(b.length, recs[0] + size * 200)) : b.subarray(32, head)) };
}

const PT = 72 / 25.4, wide = (s) => { let n = 0; for (const c of s) n += c.charCodeAt(0) > 0x2e80 ? 2 : 1; return n; };
const section = (blocks) => ({ sections: [{ page: { w: 210 * PT, h: 297 * PT, left: 30 * PT, right: 30 * PT, top: 35 * PT, bottom: 30 * PT, head: 20 * PT, foot: 15 * PT }, cols: { n: 1, gap: 0 }, heads: [], blocks }], lost: new Lost() });
const para = (text, font, align = 'justify', bold = false, pct = 160) => { const char = { font, size: 10, color: '#000000', bold }; return { t: 'p', shape: { align, line: { pct } }, runs: text ? [{ text, char }] : [], mark: char }; };

export const textDoc = (lines, font) => section(lines.map((l) => para(l, font)));
/** rows를 표 하나로. head: 첫 줄이 제목, number: 숫자 칸(오른쪽 맞춤) */
export function tableDoc(rows, font, { head = true, number = null } = {}) {
  const n = Math.max(1, ...rows.map((r) => r.length)), full = 150 * PT, need = Array(n).fill(3);
  for (const r of rows.slice(0, 500)) r.forEach((v, i) => { need[i] = Math.max(need[i], Math.min(40, ...[wide(v.split('\n')[0]) + 2])); });
  const sum = need.reduce((a, b) => a + b, 0), widths = need.map((w) => (w / sum) * full), line = { w: 0.34, color: '#000000' };
  const digits = Array.from({ length: n }, (_, i) => number?.[i] ?? (rows.length > 1 && rows.slice(1, 200).every((r) => !r[i]?.trim() || /^[-+]?[\d,]+(\.\d+)?%?$/.test(r[i].trim()))));
  const cells = rows.flatMap((r, row) => Array.from({ length: n }, (_, col) => ({
    row, col, rs: 1, cs: 1, left: line, right: line, top: line, bottom: line, valign: 'center', fill: head && !row ? '#e8f1ef' : null,
    blocks: (r[col] ?? '').split(/\r\n?|\n/).map((t) => para(t, font, head && !row ? 'center' : digits[col] ? 'right' : 'left', head && !row, 130)),
  })));
  return section([{ t: 'table', widths, heights: rows.map(() => 16), cells, repeat: head, split: true }]);
}
