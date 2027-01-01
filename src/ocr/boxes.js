// 글자 읽기의 셈: 글줄 자리 찾기(확률 그림 → 기울어진 네모), 읽은 번호 → 글자. 화면도 모델도 모른다.

/** 점들의 볼록 껍질 */
function hull(pts) {
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]); const side = (list) => { const o = []; for (const p of list) { while (o.length > 1 && (o.at(-1)[0] - o.at(-2)[0]) * (p[1] - o.at(-2)[1]) - (o.at(-1)[1] - o.at(-2)[1]) * (p[0] - o.at(-2)[0]) <= 0) o.pop(); o.push(p); } o.pop(); return o; };
  return pts.length < 3 ? pts : side(pts).concat(side([...pts].reverse()));
}
/** 점들을 감싸는 가장 작은 네모 { x, y(가운데), ux, uy(긴 쪽 방향), w, h } */
export function smallest(pts) {
  const h = hull(pts); let best = null;
  for (let i = 0; i < h.length; i++) {
    const a = h[i], b = h[(i + 1) % h.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (!l) continue; const ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l; let s1 = Infinity, s2 = -Infinity, t1 = Infinity, t2 = -Infinity;
    for (const [x, y] of h) { const s = x * ux + y * uy, t = y * ux - x * uy; s1 = Math.min(s1, s); s2 = Math.max(s2, s); t1 = Math.min(t1, t); t2 = Math.max(t2, t); }
    const area = (s2 - s1) * (t2 - t1); if (!best || area < best.area) { const s = (s1 + s2) / 2, t = (t1 + t2) / 2; best = { area, x: s * ux - t * uy, y: s * uy + t * ux, ux, uy, w: s2 - s1, h: t2 - t1 }; }
  }
  return best;
}
/** 확률 그림(p, W×H)에서 글줄의 네 귀퉁이 [[왼위], [오위], [오아래], [왼아래]]들. 자리는 그림의 px */
export function findBoxes(p, W, H, { on = 0.3, sure = 0.5, grow = 1.8, most = 1000 } = {}) {
  const seen = new Uint8Array(W * H), out = [], stack = new Int32Array(W * H);
  for (let s = 0; s < W * H && out.length < most; s++) {
    if (seen[s] || p[s] <= on) continue; let n = 0, k = 0, sum = 0; const rows = new Map(); stack[k++] = s; seen[s] = 1;
    while (k) { const i = stack[--k], x = i % W, y = (i - x) / W; n++; sum += p[i]; const r = rows.get(y); if (!r) rows.set(y, [x, x]); else { if (x < r[0]) r[0] = x; if (x > r[1]) r[1] = x; } for (let dy = -1; dy < 2; dy++) for (let dx = -1; dx < 2; dx++) { const X = x + dx, Y = y + dy, j = Y * W + X; if (X >= 0 && Y >= 0 && X < W && Y < H && !seen[j] && p[j] > on) { seen[j] = 1; stack[k++] = j; } } }
    if (n < 8 || sum / n < sure) continue; const pts = []; for (const [y, [a, b]] of rows) { pts.push([a, y]); if (b > a) pts.push([b, y]); }
    const r = smallest(pts); if (!r || Math.min(r.w, r.h) < 2) continue;
    const d = r.w * r.h * grow / (2 * (r.w + r.h)), w = r.w / 2 + d, h = r.h / 2 + d, c = [[-w, -h], [w, -h], [w, h], [-w, h]].map(([a, b]) => [r.x + a * r.ux - b * r.uy, r.y + a * r.uy + b * r.ux]).sort((a, b) => a[0] - b[0]);
    const l = c.slice(0, 2).sort((a, b) => a[1] - b[1]), q = c.slice(2).sort((a, b) => a[1] - b[1]); out.push([l[0], q[0], q[1], l[1]]);
  }
  return out;
}
/** 읽은 값(칸 수 T × 글자 수 C) → [[글자, 시작, 끝(0~1)], …]. 0번은 빈 자리. 길이 1이 그림의 used만큼 */
export function decode(y, T, C, keys, used = 1) {
  const out = []; let last = 0;
  for (let t = 0; t < T; t++) { let b = 0, v = -Infinity; for (let c = 0, o = t * C; c < C; c++) if (y[o + c] > v) { v = y[o + c]; b = c; } if (b && b !== last) out.push([keys[b - 1] ?? ' ', t / T / used, (t + 1) / T / used, v]); else if (b) out.at(-1)[2] = (t + 1) / T / used; last = b; }
  return out;
}
/** 한 줄의 글자들을 낱말로: [[글, x, y, w, h, 글자마다의 자리 [[x, y, w, h], …]], …]. quad는 그 줄의 네 귀퉁이.
 *  엔진이 짚는 곳은 글자의 한 토막이라, 글자의 자리는 앞 글자가 끝난 곳부터 다음 글자가 시작하는 곳까지로 넓게 본다(가릴 때 덜 덮이지 않게) */
export function toWords(chars, [a, b, c, d]) {
  const out = []; let now = null; const at = (p, q, s) => [p[0] + (q[0] - p[0]) * s, p[1] + (q[1] - p[1]) * s];
  const box = (s, e) => { const P = [at(a, b, s), at(a, b, e), at(d, c, e), at(d, c, s)], xs = P.map((p) => p[0]), ys = P.map((p) => p[1]), x = Math.min(...xs), y = Math.min(...ys); return [x, y, Math.max(...xs) - x, Math.max(...ys) - y]; };
  for (const [t, s, e] of chars) { if (!t.trim()) { now = null; continue; } if (!now) out.push(now = { t: '', s, e, each: [] }); for (let i = 0; i < t.length; i++) now.each.push([s, Math.min(1, e)]); now.t += t; now.e = Math.min(1, e); }
  return out.map(({ t, s, e, each }) => [t, ...box(s, e), each.map(([p, q]) => box(Math.max(s, ...each.filter((o) => o[1] <= p).map((o) => o[1])), Math.min(e, ...each.filter((o) => o[0] >= q).map((o) => o[0]))))]);
}
/** 글줄을 위에서 아래로, 같은 높이면 왼쪽부터 */
export function inOrder(lines) {
  const mid = (l) => (l.quad[0][1] + l.quad[1][1] + l.quad[2][1] + l.quad[3][1]) / 4, high = (l) => Math.hypot(l.quad[3][0] - l.quad[0][0], l.quad[3][1] - l.quad[0][1]), all = lines.map((l) => ({ l, y: mid(l), h: high(l) })).sort((a, b) => a.y - b.y), rows = [];
  for (const a of all) { const r = rows.at(-1); if (r && a.y - r.y < Math.min(a.h, r.h) * 0.5) r.list.push(a.l); else rows.push({ y: a.y, h: a.h, list: [a.l] }); }
  return rows.flatMap((r) => r.list.sort((a, b) => a.quad[0][0] - b.quad[0][0]));
}
/** 반 크기 수로 묶어 둔 자료를 ONNX로 되돌린다(tools/ocr/pack.py) */
export function unpack(buf) {
  const dv = new DataView(buf); if (dv.getUint32(0, true) !== 0x3148444f) throw new Error('글자 읽기 자료가 아닙니다.');
  const n = dv.getUint32(4, true), head = []; let size = 0, p = 8 + n * 8; for (let i = 0; i < n; i++) { const kind = dv.getUint32(8 + i * 8, true), len = dv.getUint32(12 + i * 8, true); head.push([kind, len]); size += kind ? len * 2 : len; }
  const out = new Uint8Array(size), to = new DataView(out.buffer), wide = new Uint32Array(65536);
  for (let h = 0; h < 65536; h++) { const s = (h & 0x8000) << 16, e = (h >> 10) & 31, m = h & 1023; let v; if (e === 31) v = 0x7f800000 | (m << 13); else if (e) v = ((e + 112) << 23) | (m << 13); else if (m) { const z = Math.clz32(m) - 21; v = ((113 - z) << 23) | (((m << z) & 1023) << 13); } else v = 0; wide[h] = (s | v) >>> 0; }
  let o = 0; for (const [kind, len] of head) { if (!kind) { out.set(new Uint8Array(buf, p, len), o); o += len; } else for (let i = 0; i < len; i += 2, o += 4) to.setUint32(o, wide[dv.getUint16(p + i, true)], true); p += len; }
  return out;
}

/** 글줄 네모 → 높이 48로 바로 펴는 셈 { quad, wide, turn: setTransform 값 } | null(너무 작거나 세로로 긴 것) */
export function cropOf(q) {
  const len = Math.max(Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]), 1), high = Math.max(Math.hypot(q[3][0] - q[0][0], q[3][1] - q[0][1]), 1); if (len < 4 || high < 4 || high > len * 1.5) return null;
  const s = 48 / high, wide = Math.min(4000, Math.max(48, Math.round(len * s))), m = wide / len, a = (q[1][0] - q[0][0]) / len, b = (q[1][1] - q[0][1]) / len, c = (q[3][0] - q[0][0]) / high, d = (q[3][1] - q[0][1]) / high, v = a * d - b * c; if (Math.abs(v) < 0.2) return null;
  return { quad: q, wide, turn: [d / v * m, -b / v * s, -c / v * m, a / v * s, (c * q[0][1] - d * q[0][0]) / v * m, (b * q[0][0] - a * q[0][1]) / v * s] };
}
/** 글줄을 같은 폭(room)끼리 묶는다. 폭은 320보다 좁게 하지 않는다(짧은 이름을 더 놓친다) */
export function packs(crops, { step = 1, most = 1 } = {}) {
  const list = crops.map((c) => ({ ...c, room: Math.ceil(Math.max(320, c.wide) / step) * step })).sort((a, b) => a.room - b.room), out = [];
  for (const c of list) { const set = out.at(-1); if (set && set.length < most && set[0].room === c.room) set.push(c); else out.push([c]); } return out;
}
