// 사진을 돌려 그 파일에 저장할 내용을 만든다. 화질은 줄지 않는다: JPG는 방향 표시만 바꾸고, PNG는 점을 그대로 옮겨 다시 눌러 담는다.
import { tiffAt } from './exif.js';

const CW = { 1: 6, 6: 3, 3: 8, 8: 1, 2: 7, 7: 4, 4: 5, 5: 2 }; // 오른쪽으로 한 번 돌린 방향 값
const join = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
/** deg: 90·180·270(오른쪽으로). 이 형식으로 저장할 수 없으면 null */
export async function turned(name, bytes, deg) {
  const n = ((deg / 90) % 4 + 4) % 4; if (!n) return bytes;
  if (/\.jpe?g$/i.test(name) && bytes[0] === 0xff && bytes[1] === 0xd8) return turnJpeg(bytes, n);
  if (/\.png$/i.test(name) && bytes[0] === 0x89 && bytes[1] === 0x50) return turnPng(bytes, n);
  return null;
}
export const canTurn = (name) => /\.(jpe?g|png)$/i.test(name);

function turnJpeg(b, n) {
  const t = tiffAt(b), next = (o) => { let x = CW[o] ? o : 1; for (let i = 0; i < n; i++) x = CW[x]; return x; };
  const xmp = (out, v) => { // 사진 앱이 함께 적은 XMP의 방향도 맞춘다(한 글자라 길이가 그대로다)
    for (let i = 2; i + 4 < out.length && out[i] === 0xff && out[i + 1] !== 0xda;) {
      const len = (out[i + 2] << 8) | out[i + 3]; if (len < 2) break;
      if (out[i + 1] === 0xe1) { const s = String.fromCharCode(...out.subarray(i + 4, i + 33)); if (s.startsWith('http://ns.adobe.com/xap/1.0/')) { const at = latin(out.subarray(i + 4, i + 2 + len)), m = /tiff:Orientation(?:="|>)(\d)/.exec(at); if (m) out[i + 4 + m.index + m[0].length - 1] = 48 + v; } }
      i += 2 + len;
    }
    return out;
  };
  if (t < 0) { // 숨은 정보가 없는 사진: 방향만 적은 것을 머리글 뒤에 넣는다
    const at = b[2] === 0xff && b[3] === 0xe0 ? 4 + ((b[4] << 8) | b[5]) : 2, v = next(1);
    const seg = new Uint8Array([0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, v, 0, 0, 0, 0, 0, 0]);
    return xmp(join(b.subarray(0, at), seg, b.subarray(at)), v);
  }
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength), le = b[t] === 0x49, ifd = t + view.getUint32(t + 4, le); if (ifd + 2 > b.length) return null;
  const count = view.getUint16(ifd, le); if (ifd + 6 + count * 12 > b.length) return null;
  for (let i = 0; i < count; i++) {
    const e = ifd + 2 + i * 12; if (view.getUint16(e, le) !== 0x0112) continue;
    const out = b.slice(), w = new DataView(out.buffer), v = next(view.getUint16(e + 8, le)); w.setUint16(e + 2, 3, le); w.setUint32(e + 4, 1, le); w.setUint16(e + 8, v, le); return xmp(out, v);
  }
  // 방향이 없는 정보 묶음: 첫 목록을 끝에 옮겨 적으며 방향을 더한다(다른 값의 자리는 그대로라 어긋나지 않는다)
  const seg = t - 10, len = (b[seg + 2] << 8) | b[seg + 3], end = seg + 2 + len, pad = (end - t) & 1, more = pad + 2 + (count + 1) * 12 + 4; if (len + more > 65535 || end > b.length) return null;
  const v = next(1), add = new Uint8Array(more), w = new DataView(add.buffer); w.setUint16(pad, count + 1, le);
  const rows = Array.from({ length: count }, (_, i) => b.subarray(ifd + 2 + i * 12, ifd + 14 + i * 12)), mine = new Uint8Array(12), mw = new DataView(mine.buffer); mw.setUint16(0, 0x0112, le); mw.setUint16(2, 3, le); mw.setUint32(4, 1, le); mw.setUint16(8, v, le);
  const tag = (r) => (le ? r[0] | (r[1] << 8) : (r[0] << 8) | r[1]), at = rows.findIndex((r) => tag(r) > 0x0112); rows.splice(at < 0 ? rows.length : at, 0, mine);
  rows.forEach((r, i) => add.set(r, pad + 2 + i * 12)); add.set(b.subarray(ifd + 2 + count * 12, ifd + 6 + count * 12), pad + 2 + (count + 1) * 12);
  const out = join(b.subarray(0, end), add, b.subarray(end)), o = new DataView(out.buffer); o.setUint16(seg + 2, len + more); o.setUint32(t + 4, end - t + pad, le); return xmp(out, v);
}
const latin = (b) => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return s; };

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = TABLE[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const pipe = async (b, by) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(by)).arrayBuffer());
function chunk(type, data) { const out = new Uint8Array(12 + data.length), v = new DataView(out.buffer); v.setUint32(0, data.length); for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i); out.set(data, 8); v.setUint32(8 + data.length, crc(out.subarray(4, 8 + data.length))); return out; }
const paeth = (a, b, c) => { const p = a + b - c, x = Math.abs(p - a), y = Math.abs(p - b), z = Math.abs(p - c); return x <= y && x <= z ? a : y <= z ? b : c; };
const MOST = 400 * 1048576; // 펼친 점이 이보다 크면 메모리가 모자랄 수 있다

async function turnPng(b, n) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), chunks = []; let done = false;
  for (let i = 8; i + 12 <= b.length;) { const len = v.getUint32(i), type = latin(b.subarray(i + 4, i + 8)); if (i + 12 + len > b.length) return null; chunks.push([type, b.subarray(i + 8, i + 8 + len)]); i += 12 + len; if (type === 'IEND') { done = true; break; } }
  const head = chunks[0]?.[1]; if (!done || chunks[0][0] !== 'IHDR' || head.length !== 13 || chunks.some(([t]) => t === 'acTL')) return null; // 움직이는 PNG는 그대로 둔다
  const h0 = new DataView(head.buffer, head.byteOffset, 13), w = h0.getUint32(0), h = h0.getUint32(4), depth = head[8], ways = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[head[9]]; if (!w || !h || !ways || head[12]) return null; // 엇갈려 담은 것(interlace)은 화면에서만 돌린다
  const bits = depth * ways, step = Math.max(1, bits >> 3), row = Math.ceil(w * bits / 8); if ((row + 1) * h > MOST) return null;
  const raw = await pipe(join(...chunks.filter(([t]) => t === 'IDAT').map(([, d]) => d)), new DecompressionStream('deflate')); if (raw.length !== (row + 1) * h) return null;
  const px = new Uint8Array(row * h);
  for (let y = 0; y < h; y++) {
    const how = raw[y * (row + 1)], from = y * (row + 1) + 1, to = y * row; if (how > 4) return null;
    for (let x = 0; x < row; x++) { const a = x >= step ? px[to + x - step] : 0, u = y ? px[to + x - row] : 0, c = x >= step && y ? px[to + x - row - step] : 0; px[to + x] = raw[from + x] + (how === 0 ? 0 : how === 1 ? a : how === 2 ? u : how === 3 ? (a + u) >> 1 : paeth(a, u, c)); }
  }
  const W = n === 2 ? w : h, H = n === 2 ? h : w, Row = Math.ceil(W * bits / 8), got = new Uint8Array(Row * H), mask = (1 << depth) - 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const X = n === 1 ? h - 1 - y : n === 2 ? w - 1 - x : y, Y = n === 1 ? x : n === 2 ? h - 1 - y : w - 1 - x;
    if (bits >= 8) { const s = y * row + x * step, d = Y * Row + X * step; for (let k = 0; k < step; k++) got[d + k] = px[s + k]; }
    else { const s = x * bits, d = X * bits, val = (px[y * row + (s >> 3)] >> (8 - bits - (s & 7))) & mask; got[Y * Row + (d >> 3)] |= val << (8 - bits - (d & 7)); }
  }
  // 줄마다 가장 작게 눌릴 방식을 고른다(견준 값의 합이 작은 것)
  const out = new Uint8Array((Row + 1) * H), tries = Array.from({ length: 5 }, () => new Uint8Array(Row));
  for (let y = 0; y < H; y++) {
    let best = 0, low = Infinity; const at = y * Row;
    for (let how = 0; how < (bits < 8 || head[9] === 3 ? 1 : 5); how++) { let sum = 0; const t = tries[how]; for (let x = 0; x < Row; x++) { const a = x >= step ? got[at + x - step] : 0, u = y ? got[at + x - Row] : 0, c = x >= step && y ? got[at + x - Row - step] : 0, d = (got[at + x] - (how === 0 ? 0 : how === 1 ? a : how === 2 ? u : how === 3 ? (a + u) >> 1 : paeth(a, u, c))) & 255; t[x] = d; sum += d < 128 ? d : 256 - d; } if (sum < low) { low = sum; best = how; } }
    out[y * (Row + 1)] = best; out.set(tries[best], y * (Row + 1) + 1);
  }
  const data = await pipe(out, new CompressionStream('deflate')), nh = head.slice(); new DataView(nh.buffer).setUint32(0, W); new DataView(nh.buffer).setUint32(4, H);
  const parts = [b.subarray(0, 8)]; let wrote = false;
  for (const [t, d] of chunks) {
    if (t === 'IDAT') { if (!wrote) parts.push(chunk('IDAT', data)); wrote = true; } else if (t === 'IHDR') parts.push(chunk(t, nh));
    else if (t === 'pHYs' && n !== 2) parts.push(chunk(t, join(d.subarray(4, 8), d.subarray(0, 4), d.subarray(8)))); // 가로세로 해상도를 맞바꾼다
    else parts.push(chunk(t, d));
  }
  return join(...parts);
}
