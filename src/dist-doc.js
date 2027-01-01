// 배포용 문서(HWP): 보기만 할 수 있게 한 문서. 한컴이 공개한 문서 형식대로 본문을 ViewText로 옮겨 잠근다.
// 푸는 열쇠가 파일 안에 함께 있어서 내용을 감추지는 못한다. 고치거나 복사하지 말라는 표시다.
import { readCfb, writeCfb } from './tools/cfb.js';
import { crc32, deflateRaw, inflateRaw } from './tools/zip.js';

// ---------------- AES-128 ECB(잠그기) ----------------
const SBOX = new Uint8Array(256);
{ let p = 1, q = 1; do { p ^= (p << 1) ^ (p & 128 ? 0x11b : 0); p &= 255; q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 255; if (q & 128) q ^= 9; const r = (n) => ((q << n) | (q >> (8 - n))) & 255; SBOX[p] = q ^ r(1) ^ r(2) ^ r(3) ^ r(4) ^ 0x63; } while (p !== 1); SBOX[0] = 0x63; }
const twice = (x) => ((x << 1) ^ (x & 128 ? 0x1b : 0)) & 255;
export function aesEcb(data, key) {
  const w = new Uint8Array(176); w.set(key);
  for (let i = 16, c = 1; i < 176; i += 4) {
    let t = [w[i - 4], w[i - 3], w[i - 2], w[i - 1]];
    if (i % 16 === 0) { t = [SBOX[t[1]] ^ c, SBOX[t[2]], SBOX[t[3]], SBOX[t[0]]]; c = twice(c); }
    for (let k = 0; k < 4; k++) w[i + k] = w[i - 16 + k] ^ t[k];
  }
  const out = new Uint8Array(Math.ceil(data.length / 16) * 16); out.set(data);
  const s = new Uint8Array(16), t = new Uint8Array(16);
  for (let o = 0; o < out.length; o += 16) {
    for (let i = 0; i < 16; i++) s[i] = out[o + i] ^ w[i];
    for (let r = 1; r <= 10; r++) {
      for (let i = 0; i < 16; i++) t[i] = SBOX[s[(i + (i % 4) * 4) % 16]];
      for (let c = 0; c < 16; c += 4) {
        const [a, b, d, e] = [t[c], t[c + 1], t[c + 2], t[c + 3]], x = a ^ b ^ d ^ e;
        if (r < 10) { s[c] = a ^ x ^ twice(a ^ b); s[c + 1] = b ^ x ^ twice(b ^ d); s[c + 2] = d ^ x ^ twice(d ^ e); s[c + 3] = e ^ x ^ twice(e ^ a); } else { s[c] = a; s[c + 1] = b; s[c + 2] = d; s[c + 3] = e; }
      }
      for (let i = 0; i < 16; i++) s[i] ^= w[r * 16 + i];
    }
    out.set(s, o);
  }
  return out;
}

/** 배포 정보 레코드(암호의 SHA-1, 막을 일)와 AES 열쇠 */
async function makeInfo(pw, { noCopy, noPrint }) {
  const wide = new Uint8Array(pw.length * 2); for (let i = 0; i < pw.length; i++) { wide[i * 2] = pw.charCodeAt(i); wide[i * 2 + 1] = pw.charCodeAt(i) >> 8; }
  const hex = [...new Uint8Array(await crypto.subtle.digest('SHA-1', wide))].map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase();
  const d = new Uint8Array(256), dv = new DataView(d.buffer), seed = crypto.getRandomValues(new Uint32Array(1))[0] & 0x7fffffff, at = 4 + (seed & 15);
  for (let i = 0; i < 40; i++) d[at + i * 2] = hex.charCodeAt(i);
  const key = d.slice(at, at + 16);
  dv.setUint16(at + 80, (noCopy ? 1 : 0) | (noPrint ? 2 : 0) | 0x8000, true); // 0x8000은 한글이 만든 문서에 늘 켜져 있다
  let s = seed, k = 0, left = 0; const rand = () => { s = (Math.imul(s, 214013) + 2531011) >>> 0; return (s >>> 16) & 0x7fff; };
  for (let i = 0; i < 256; i++) { if (!left) { k = rand() & 255; left = (rand() & 15) + 1; } if (i >= 4) d[i] ^= k; left--; }
  dv.setUint32(0, seed, true);
  const rec = new Uint8Array(260); new DataView(rec.buffer).setUint32(0, 0x1000001c, true); rec.set(d, 4);
  return { rec, key };
}
/** 풀린 내용 → 잠근 스트림. 줄인 내용 뒤에 CRC32와 원래 길이를 한 칸씩 둔다 */
async function lock(raw, { rec, key }) {
  const z = await deflateRaw(raw), n = Math.ceil(z.length / 16) * 16, body = new Uint8Array(n + 32), dv = new DataView(body.buffer);
  body.set(z); dv.setUint32(n, crc32(raw), true); dv.setUint32(n + 16, raw.length, true);
  const e = aesEcb(body, key), out = new Uint8Array(260 + e.length); out.set(rec); out.set(e, 260);
  return out;
}

// ---------------- 복합 파일에 항목 더하기 ----------------
const NONE = 0xffffffff, view = (e) => new DataView(e.raw.buffer, e.raw.byteOffset, 128);
const nameOf = (e) => { const dv = view(e), n = dv.getUint16(64, true) / 2 - 1; let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(dv.getUint16(i * 2, true)); return s; };
function entry(id, name, type, data) {
  const raw = new Uint8Array(128), dv = new DataView(raw.buffer);
  for (let i = 0; i < name.length; i++) dv.setUint16(i * 2, name.charCodeAt(i), true);
  dv.setUint16(64, name.length * 2 + 2, true); raw[66] = type; raw[67] = 1;
  for (const o of [68, 72, 76]) dv.setUint32(o, NONE, true);
  return { id, name, type, raw, ...(data ? { data } : {}) };
}
/** 한 폴더의 형제들을 이름 차례(길이 먼저)로 고르게 다시 잇는다 */
function relink(parent, kids) {
  kids.sort((a, b) => { const x = nameOf(a).toUpperCase(), y = nameOf(b).toUpperCase(); return x.length - y.length || (x < y ? -1 : 1); });
  const tree = (lo, hi) => { if (lo > hi) return NONE; const m = (lo + hi) >> 1, e = kids[m], dv = view(e), l = tree(lo, m - 1), r = tree(m + 1, hi); dv.setUint32(68, l, true); dv.setUint32(72, r, true); e.raw[67] = 1; return e.id; };
  view(parent).setUint32(76, tree(0, kids.length - 1), true);
}

/** 본문을 읽지 못하는 프로그램이 보여 줄 한 줄(문단 하나짜리 구역) */
function notice(original) {
  const text = '배포용 문서입니다. 배포용 문서를 볼 수 있는 프로그램으로 여십시오.', dv = new DataView(original.buffer, original.byteOffset, original.byteLength), keep = [];
  // 원래 첫 문단의 구역 설정(용지 등)은 그대로 두고 글만 바꾼다
  const recs = []; for (let o = 0; o + 4 <= original.length;) { const h = dv.getUint32(o, true); let n = h >>> 20, at = o + 4; if (n === 0xfff) { n = dv.getUint32(at, true); at += 4; } recs.push({ tag: h & 1023, level: (h >>> 10) & 1023, data: original.slice(at, at + n) }); o = at + n; }
  const sect = recs.findIndex((r) => r.tag === 71 && r.level === 1 && String.fromCharCode(...r.data.subarray(0, 4)) === 'dces'); if (sect < 0) throw new Error('구역 설정을 찾지 못했습니다');
  const inner = []; for (let i = sect + 1; i < recs.length && recs[i].level > 1 && [73, 74, 75].includes(recs[i].tag); i++) inner.push(recs[i]);
  const u16 = [2, 0x6364, 0x7365, 0, 0, 0, 0, 2, ...[...text].map((c) => c.charCodeAt(0)), 13], t = new Uint8Array(u16.length * 2); u16.forEach((c, i) => { t[i * 2] = c; t[i * 2 + 1] = c >> 8; });
  const head = new Uint8Array(24), hv = new DataView(head.buffer); hv.setUint32(0, (u16.length | 0x80000000) >>> 0, true); hv.setUint32(4, 1 << 2, true); head[11] = 3; hv.setUint16(12, 1, true);
  keep.push([66, 0, head], [67, 1, t], [68, 1, new Uint8Array(8)], [71, 1, recs[sect].data], ...inner.map((r) => [r.tag, r.level, r.data]));
  const parts = keep.map(([tag, level, d]) => { const big = d.length >= 0xfff, b = new Uint8Array((big ? 8 : 4) + d.length), v = new DataView(b.buffer); v.setUint32(0, (tag | level << 10 | (big ? 0xfff : d.length) << 20) >>> 0, true); if (big) v.setUint32(4, d.length, true); b.set(d, big ? 8 : 4); return b; });
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/** HWP 바이트 → 배포용 HWP 바이트 */
export async function makeDistribution(bytes, pw, opt) {
  const cfb = readCfb(bytes), { entries } = cfb, by = (p) => entries.find((e) => e.path === p), head = by('FileHeader').data, packed = head[36] & 1;
  if (head[36] & 6) throw new Error('이미 잠긴 문서입니다');
  const info = await makeInfo(pw, opt), open = async (e) => (packed ? inflateRaw(e.data) : e.data.slice()), pack = async (d) => (packed ? deflateRaw(d) : d);
  for (const e of entries) e.raw = e.raw.slice();
  const free = entries.filter((e) => !e.type).map((e) => e.id); // 빈 자리부터 쓴다
  const put = (name, type, data) => { const id = free.length ? free.shift() : entries.length, e = entry(id, name, type, data); entries[id] = e; return e; };
  const root = entries.find((e) => e.type === 5), top = entries.filter((e) => (e.type === 1 || e.type === 2) && e.path && !e.path.includes('/'));
  const sections = entries.filter((e) => /^BodyText\/Section\d+$/.test(e.path || '')), kids = [];
  for (const s of sections) { const raw = await open(s); kids.push(put(nameOf(s), 2, await lock(raw, info))); s.data = await pack(notice(raw)); }
  if (!kids.length) throw new Error('본문을 찾지 못했습니다');
  for (const e of entries) if (/^Scripts\//.test(e.path || '') && e.data?.length) e.data = await lock(await open(e), info);
  const store = put('ViewText', 1); relink(store, kids); relink(root, [...top, store]);
  const h = head.slice(); h[36] |= 4; new DataView(h.buffer).setUint32(44, 4, true); by('FileHeader').data = h;
  return writeCfb(cfb);
}
