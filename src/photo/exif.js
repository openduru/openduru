// 사진에 숨은 정보: 찍은 날짜를 읽고, 찍은 곳이 들었는지 보고, 지운다. 화면(DOM)을 모른다.
const text = (b, at, n) => String.fromCharCode(...b.subarray(at, at + n));

/** 숨은 정보 묶음(TIFF)의 시작 자리. 없으면 -1 */
export function tiffAt(b) {
  if (b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i + 4 < b.length && b[i] === 0xff;) {
      const kind = b[i + 1], len = (b[i + 2] << 8) | b[i + 3];
      if (kind === 0xda || len < 2) return -1;
      if (kind === 0xe1 && text(b, i + 4, 6) === 'Exif\0\0') return i + 10;
      i += 2 + len;
    }
    return -1;
  }
  // PNG·WEBP·HEIC: 담는 자리가 저마다 달라 앞쪽에서 표지를 찾는다
  const end = Math.min(b.length - 8, 4 * 1048576);
  for (let i = 0; i < end; i++) {
    if ((b[i] === 0x49 && b[i + 1] === 0x49 && b[i + 2] === 0x2a && !b[i + 3] && b[i + 4] === 8 && !b[i + 5]) || (b[i] === 0x4d && b[i + 1] === 0x4d && !b[i + 2] && b[i + 3] === 0x2a && !b[i + 4] && b[i + 7] === 8)) return i;
  }
  return -1;
}

/** → { when: '2026:05:02 10:20:30' | '', place: 찍은 곳이 들었는지 } */
export function photoInfo(b) {
  const out = { when: '', place: false }, t = tiffAt(b);
  if (t < 0) return out;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), le = b[t] === 0x49, u16 = (o) => v.getUint16(t + o, le), u32 = (o) => v.getUint32(t + o, le);
  const look = (at, each) => { const n = u16(at); for (let i = 0; i < Math.min(n, 200); i++) each(u16(at + 2 + i * 12), at + 2 + i * 12); };
  const date = (e) => { const s = text(b, t + u32(e + 8), 19); return /^\d{4}:\d\d:\d\d \d\d:\d\d:\d\d$/.test(s) && !s.startsWith('0000') ? s : ''; };
  try {
    let exif = 0, changed = '';
    look(u32(4), (tag, e) => {
      if (tag === 0x8769) exif = u32(e + 8);
      if (tag === 0x0132) changed = date(e);
      if (tag === 0x8825) look(u32(e + 8), (g) => { if (g === 2 || g === 4) out.place = true; });
    });
    if (exif) look(exif, (tag, e) => { if (tag === 0x9003) out.when = date(e); });
    out.when ||= changed;
  } catch { /* 깨진 정보는 없는 것으로 */ }
  return out;
}

/** 머리글에 적힌 크기 → [너비, 높이]. 모르는 형식이면 null */
export function photoSize(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), at = (o, s) => text(b, o, s.length) === s;
  try {
    if (b[0] === 0x89 && at(1, 'PNG')) return [v.getUint32(16), v.getUint32(20)];
    if (at(0, 'GIF8')) return [v.getUint16(6, true), v.getUint16(8, true)];
    if (at(0, 'BM')) return [Math.abs(v.getInt32(18, true)), Math.abs(v.getInt32(22, true))];
    if (at(0, 'RIFF') && at(8, 'WEBP')) {
      if (at(12, 'VP8X')) return [1 + (v.getUint32(23, true) >>> 8), 1 + (v.getUint32(26, true) >>> 8)];
      if (at(12, 'VP8L')) { const n = v.getUint32(21, true); return [1 + (n & 0x3fff), 1 + (n >>> 14 & 0x3fff)]; }
      if (at(12, 'VP8 ')) return [v.getUint16(26, true) & 0x3fff, v.getUint16(28, true) & 0x3fff];
    }
    if (b[0] === 0xff && b[1] === 0xd8) for (let i = 2; i + 9 < b.length && b[i] === 0xff;) {
      const kind = b[i + 1]; if (kind === 0xff) { i++; continue; } if (kind === 0xda) return null;
      if (kind >= 0xc0 && kind <= 0xcf && kind !== 0xc4 && kind !== 0xc8 && kind !== 0xcc) return [v.getUint16(i + 7), v.getUint16(i + 5)];
      i += 2 + v.getUint16(i + 2);
    }
  } catch { /* 잘린 파일 */ }
  return null;
}

/** JPG에 찍은 날짜만 적어 넣는다(다른 정보는 없다) */
export function withDate(jpg, when) {
  if (!when || jpg[0] !== 0xff || jpg[1] !== 0xd8) return jpg;
  // TIFF 머리 8 + 첫 묶음(항목 하나) 18 + 날짜 묶음(항목 하나) 18 + 날짜 20
  const t = new Uint8Array(64), v = new DataView(t.buffer);
  t.set([0x49, 0x49, 0x2a, 0]); v.setUint32(4, 8, true);
  v.setUint16(8, 1, true); v.setUint16(10, 0x8769, true); v.setUint16(12, 4, true); v.setUint32(14, 1, true); v.setUint32(18, 26, true);
  v.setUint16(26, 1, true); v.setUint16(28, 0x9003, true); v.setUint16(30, 2, true); v.setUint32(32, 20, true); v.setUint32(36, 44, true);
  for (let i = 0; i < 19; i++) t[44 + i] = when.charCodeAt(i);
  const head = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, 72, 0x45, 0x78, 0x69, 0x66, 0, 0]), out = new Uint8Array(head.length + t.length + jpg.length - 2);
  out.set(head); out.set(t, head.length); out.set(jpg.subarray(2), head.length + t.length);
  return out;
}

/**
 * JPG의 화소는 그대로 두고 숨은 정보만 뺀다. 색 정보(ICC)는 남긴다. 그림 뒤에 덧붙은 것(움직이는 사진 등)도 뺀다.
 * 여러 번 나눠 그리는 JPG는 그림 조각 사이에도 정보가 낄 수 있어 끝까지 본다. 끝 표시가 없거나 꼴이 어긋나면 null(다시 만든 것을 쓴다)
 */
export function stripJpeg(b) {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  const parts = [b.subarray(0, 2)]; let i = 2, drawn = false;
  for (;;) {
    if (i + 1 >= b.length || b[i] !== 0xff) return null;
    const kind = b[i + 1]; if (kind === 0xff) { i++; continue; }
    if (kind === 0xd9) { if (!drawn) return null; parts.push(b.subarray(i, i + 2)); break; }
    const len = i + 4 <= b.length ? (b[i + 2] << 8) | b[i + 3] : 0; if (len < 2 || i + 2 + len > b.length) return null;
    if (kind === 0xe0 && text(b, i + 4, 5) === 'JFIF\0' && len > 16) { // 머리글에 든 작은 그림은 고치기 전 모습일 수 있다
      const head = b.slice(i, i + 18); head[2] = 0; head[3] = 16; head[16] = head[17] = 0; parts.push(head);
    } else if (!(kind >= 0xe0 && kind <= 0xef) || kind === 0xee || (kind === 0xe0 && text(b, i + 4, 4) === 'JFIF') || (kind === 0xe2 && text(b, i + 4, 11) === 'ICC_PROFILE')) { if (kind !== 0xfe) parts.push(b.subarray(i, i + 2 + len)); }
    i += 2 + len;
    if (kind === 0xda) { // 그림 조각: 다음 표시까지. FF00과 FFD0~D7은 조각의 일부다
      const from = i; while (i + 1 < b.length && !(b[i] === 0xff && b[i + 1] !== 0 && !(b[i + 1] >= 0xd0 && b[i + 1] <= 0xd7))) i++;
      if (i + 1 >= b.length) return null; parts.push(b.subarray(from, i)); drawn = true;
    }
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0; for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
/** JPG를 돌려 보여야 하는지(방향 표시) */
export { jpegOrientation } from '../tools/pdf-tools.js';
