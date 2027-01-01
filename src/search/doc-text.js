// 문서를 그리지 않고 글만 빠르게 꺼낸다(폴더에서 글로 문서 찾기). 문단마다 한 줄.
import { readCfb, isCfb } from '../tools/cfb.js';
import { readZip, inflateRaw } from '../tools/zip.js';

const dec = new TextDecoder();
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescape = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => { if (e[0] !== '#') return ENT[e] ?? m; const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1)); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; });

/** HWPX·DOCX의 XML → 문단 글. 표 안의 문단은 바깥 문단과 섞지 않는다 */
export function xmlParas(xml) {
  const out = [], stack = [], re = /<(\/?)(?:\w+:)?([A-Za-z]+)\b[^>]*?(\/?)>|([^<]+)/g; let inText = 0;
  for (let m; (m = re.exec(xml));) {
    const now = stack.at(-1), tag = m[2];
    if (m[4] != null) { if (inText && now) now.s += unescape(m[4]); }
    else if (tag === 'p') { if (m[1]) { const p = stack.pop(); if (p) out[p.at] = p.s; } else if (m[3]) out.push(''); else { stack.push({ at: out.length, s: '' }); out.push(''); } }
    else if (tag === 't') { if (!m[3]) inText += m[1] ? -1 : 1; }
    else if (now && !m[1] && (tag === 'tab' ? inText || /^<\w+:tab\/>$/.test(m[0]) : /^(?:lineBreak|br|cr)$/.test(tag))) now.s += tag === 'tab' ? '\t' : ' ';
  }
  return out.filter((s) => s.trim());
}

/** ODT의 XML → 문단 글. 글이 text:p·text:h 안에 바로 들어 있다 */
export function odtParas(xml) {
  const out = [], stack = [], re = /<(\/?)([\w:-]+)\b([^>]*?)(\/?)>|([^<]+)/g;
  for (let m; (m = re.exec(xml));) {
    const now = stack.at(-1), tag = m[2];
    if (m[5] != null) { if (now) now.s += unescape(m[5]); } else if (tag === 'text:p' || tag === 'text:h') { if (m[1]) { const p = stack.pop(); if (p) out[p.at] = p.s; } else if (!m[4]) { stack.push({ at: out.length, s: '' }); out.push(''); } }
    else if (now && !m[1] && /^text:(s|tab|line-break)$/.test(tag)) now.s += tag === 'text:tab' ? '\t' : ' ';
  }
  return out.filter((s) => s.trim());
}

/** HWP 5의 본문 스트림(압축을 푼 것) → 문단 글 */
export function hwpParas(b) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), out = [];
  for (let o = 0; o + 4 <= b.length;) {
    const h = dv.getUint32(o, true); let n = h >>> 20; o += 4;
    if (n === 0xfff) { if (o + 4 > b.length) break; n = dv.getUint32(o, true); o += 4; }
    if ((h & 0x3ff) === 67) { // 문단의 글
      let s = '';
      for (let i = o, end = Math.min(o + n, b.length) - 1; i < end; i += 2) {
        const c = dv.getUint16(i, true);
        if (c >= 32) s += String.fromCharCode(c);
        else if (c === 9) { s += '\t'; i += 14; } // 탭과 개체 자리는 여덟 글자를 차지한다
        else if (c === 10 || c === 24 || c === 30 || c === 31) s += c === 24 ? '-' : ' ';
        else if (c !== 0 && c !== 13 && !(c >= 25 && c <= 29)) i += 14;
      }
      if (s.trim()) out.push(s);
    }
    o += n;
  }
  return out;
}

export class Locked extends Error {}
const num = (s) => Number(/(\d+)\D*$/.exec(s)?.[1] || 0);

/** engine(bytes, 찾는 말) 없이 꺼낼 수 있는 것만. → 문단 글, 배포용 HWP와 한글 3.x는 null(엔진이 읽는다) */
export async function docParas(bytes) {
  if (isCfb(bytes)) {
    const cfb = readCfb(bytes), head = cfb.entries.find((e) => e.path === 'FileHeader')?.data;
    if (!head) throw new Error('한글 문서가 아닙니다.');
    const flags = head[36];
    if (flags & 2) throw new Locked('암호가 걸린 문서');
    if (flags & 4) return null;
    const out = [];
    for (const e of cfb.entries.filter((x) => /^BodyText\/Section\d+$/.test(x.path)).sort((a, b) => num(a.path) - num(b.path))) out.push(...hwpParas(flags & 1 ? await inflateRaw(e.data) : e.data));
    return out;
  }
  if (dec.decode(bytes.subarray(0, 17)) === 'HWP Document File') return null; // 한글 3.x
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new Error('아는 문서가 아닙니다.');
  const files = await readZip(bytes, (n) => /^(?:Contents\/section\d+\.xml|META-INF\/manifest\.xml|content\.xml|word\/(?:document|header\d*|footer\d*|footnotes|endnotes|comments)\.xml)$/.test(n));
  if (files.some((f) => f.name.startsWith('META-INF') && /encryption-data/.test(dec.decode(f.data)))) throw new Locked('암호가 걸린 문서');
  const body = files.filter((f) => !f.name.startsWith('META-INF')).sort((a, b) => (b.name === 'word/document.xml') - (a.name === 'word/document.xml') || num(a.name) - num(b.name));
  if (!body.length) throw new Error('본문을 찾지 못했습니다.');
  if (body[0].name === 'content.xml') return odtParas(dec.decode(body[0].data));
  return body.flatMap((f) => xmlParas(dec.decode(f.data)));
}

/** 찾는 말 → 견줄 것. all: 띄어 적은 낱말이 모두 있는 문서 */
export function makeQuery(text, { matchCase = false, space = false, all = false } = {}) {
  const fold = (s) => { let r = s.normalize('NFC'); if (!matchCase) r = r.toLowerCase(); return r; };
  const words = (all ? text.trim().split(/\s+/) : [text.trim()]).filter(Boolean).map((w) => fold(space ? w.replace(/\s+/g, '') : w.replace(/\s+/g, ' ')));
  return { fold, space, words };
}
/** 글에서 찾는다 → { count, lines: [앞뒤 글 [앞, 맞은 글, 뒤]] } | null */
export function search(paras, q, keep = 3) {
  const found = new Set(), lines = []; let count = 0;
  for (const raw of paras) {
    const p = raw.normalize('NFC').replace(/\s+/g, ' ');
    // 띄어쓰기를 무시할 때는 빈칸을 뺀 글에서 찾고 원래 자리로 되짚는다
    let s = q.fold(p), map = null;
    if (q.space) { map = []; let t = ''; for (let i = 0; i < p.length; i++) if (p[i] !== ' ') { map.push(i); t += p[i]; } s = q.fold(t); }
    for (const w of q.words) for (let i = s.indexOf(w); i >= 0; i = s.indexOf(w, i + w.length)) {
      count++; found.add(w);
      if (lines.length < keep) { const a = map ? map[i] : i, b = (map ? map[i + w.length - 1] : i + w.length - 1) + 1; lines.push([(a > 24 ? '…' : '') + p.slice(Math.max(0, a - 24), a), p.slice(a, b), p.slice(b, b + 50) + (p.length > b + 50 ? '…' : '')]); }
    }
  }
  return q.words.length && found.size === new Set(q.words).size ? { count, lines } : null;
}
