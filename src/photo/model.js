// 사진 고치기의 셈: 표시(가리기·글·화살표·네모)와 자르기, 돌리기. 자리는 돌린 뒤의 사진 px다. 화면(DOM)을 모른다.
export const fresh = () => ({ turn: 0, crop: null, marks: [] });
const round = (n) => Math.round(n * 10) / 10;
/** 돌린 뒤의 크기 */
export const frame = (st, w, h) => (st.turn % 180 ? [h, w] : [w, h]);

/** 시계 방향으로 90도(way 1) 또는 반대로(-1). 표시와 자르기도 따라 돈다. 글은 서 있는 채로 자리만 옮긴다 */
export function rotate(st, way, w, h) {
  const [fw, fh] = frame(st, w, h), pt = (x, y) => (way > 0 ? [fh - y, x] : [y, fw - x]);
  const box = (b) => { const [x, y] = way > 0 ? pt(b.x, b.y + b.h) : pt(b.x + b.w, b.y); return { ...b, x: round(x), y: round(y), w: b.h, h: b.w }; };
  return {
    turn: (st.turn + (way > 0 ? 90 : 270)) % 360,
    crop: st.crop && box(st.crop),
    marks: st.marks.map((m) => {
      if (m.kind === 'arrow') { const [x, y] = pt(m.x, m.y), [x2, y2] = pt(m.x2, m.y2); return { ...m, x, y, x2, y2 }; }
      if (m.kind === 'text') { const w2 = (m.tw || 0) / 2, h2 = (m.th || 0) / 2, [x, y] = pt(m.x + w2, m.y + h2); return { ...m, x: x - w2, y: y - h2 }; } // 가운데가 따라 돈다
      return box(m);
    }),
  };
}

/** 끌어 만든 네모를 사진 안으로 */
export function rectOf(x1, y1, x2, y2, fw, fh) {
  const c = (v, m) => Math.min(m, Math.max(0, v)), a = c(Math.min(x1, x2), fw), b = c(Math.min(y1, y2), fh);
  return { x: round(a), y: round(b), w: round(c(Math.max(x1, x2), fw) - a), h: round(c(Math.max(y1, y2), fh) - b) };
}

/** 찾은 얼굴 자리를 머리카락과 턱까지 넉넉히 넓힌다 */
export function roomy([x, y, w, h], fw, fh) { return rectOf(x - w * 0.18, y - h * 0.22, x + w * 1.18, y + h * 1.12, fw, fh); }

/** 가리기 표시가 실제로 그려지는 모양 안에 점이 드는지(draw.js의 shape·smile과 같은 꼴) */
function under(m, x, y) {
  const cx = m.x + m.w / 2, cy = m.y + m.h / 2, slack = 0.5;
  if (m.how === 'smile') return Math.hypot(x - cx, y - cy) <= Math.max(m.w, m.h) / 2 + slack;
  if (m.oval) return ((x - cx) / (m.w / 2 + slack)) ** 2 + ((y - cy) / (m.h / 2 + slack)) ** 2 <= 1;
  return x >= m.x - slack && x <= m.x + m.w + slack && y >= m.y - slack && y <= m.y + m.h + slack;
}
/**
 * 찾은 자리가 이미 모두 가려졌는지. 한 점이라도 드러나 있으면 아니다. 가린 것 여럿이 나누어 덮어도 된다.
 * oval: 얼굴처럼 둥근 자리
 */
export function covered(marks, r, { oval = false } = {}) {
  const hides = marks.filter((m) => m.kind === 'hide' && m.w > 0 && m.h > 0), N = 24; if (!hides.length) return false;
  for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
    const u = i / N * 2 - 1, v = j / N * 2 - 1, k = oval && Math.hypot(u, v) > 1 ? 1 / Math.hypot(u, v) : 1; // 둥근 자리는 네모 밖 점을 둘레로 당겨 본다
    const x = r.x + r.w / 2 * (1 + u * k), y = r.y + r.h / 2 * (1 + v * k);
    if (!hides.some((m) => under(m, x, y))) return false;
  }
  return true;
}

/** 가리기 하나가 저장할 그림에 남는지. 잘라 낸 자리나 사진 밖에만 있으면 아니다 */
function stays(m, c) {
  const g = m.how === 'smile' ? Math.abs(m.w - m.h) / 2 : 0, dx = m.how === 'smile' && m.w < m.h ? g : 0, dy = m.how === 'smile' && m.h < m.w ? g : 0; // 웃는 얼굴은 긴 쪽에 맞춘 동그라미다
  const x1 = Math.max(m.x - dx, c.x), y1 = Math.max(m.y - dy, c.y), x2 = Math.min(m.x + m.w + dx, c.x + c.w), y2 = Math.min(m.y + m.h + dy, c.y + c.h), N = 24;
  if (!(x2 - x1 >= 1 && y2 - y1 >= 1)) return false;
  for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) if (under(m, x1 + (x2 - x1) * i / N, y1 + (y2 - y1) * j / N)) return true;
  return false;
}
/** 저장할 그림에 가린 곳이 있는지. f.px: 돌리기 전 사진 크기 [w, h] */
export function hides(f) {
  const [w, h] = f.px ? frame(f.st, ...f.px) : [Infinity, Infinity], c = f.st.crop || { x: 0, y: 0, w, h };
  return f.st.marks.some((m) => m.kind === 'hide' && stays(m, c));
}
export const touched = (st) => !!(st.marks.length || st.crop || st.turn);
/** 저장하지 않은 고침이 있는지. kept: 마지막으로 저장한 모습 */
export const unsaved = (f) => f.st !== f.kept && touched(f.st);
/**
 * 가리기를 쓴 묶음(한 장이어도)에서 가린 곳이 없거나 찾기에 실패한 사진 → [{ f, why }]. 가리기를 쓰지 않았으면 빈 배열.
 * f.faces: 얼굴 찾기를 마쳤으면 찾은 수, 실패했으면 'fail', 해 보지 않았으면 없음 · f.names: 이름을 찾아 보았으면 찾은 수
 */
export function bare(list) {
  const drew = (f) => f.st.marks.some((m) => m.kind === 'hide');
  if (!list.some((f) => drew(f) || f.faces != null || f.names != null)) return [];
  return list.filter((f) => !hides(f) || f.faces === 'fail').map((f) => ({ f, why: f.faces === 'fail' ? '얼굴 찾기 실패' : drew(f) ? '가린 곳이 잘려 나감' : f.faces === 0 ? '찾은 얼굴 없음' : f.names === 0 ? '찾은 이름 없음' : '가린 곳 없음' }));
}
/** 저장할 이름들. 하나라도 가렸으면 이름과 번호가 드러나지 않게 모두 번호로 짓는다('사진_가림_01', 가리지 않은 것은 '사진_02'). keep: 원래 이름을 그대로 쓴다 */
export function savedNames(list, exts, keep = false) {
  const plain = !keep && list.some(hides), pad = Math.max(2, String(list.length).length);
  return list.map((f, i) => `${plain ? `사진${hides(f) ? '_가림' : ''}_${String(i + 1).padStart(pad, '0')}` : `${f.name.replace(/\.[^.]*$/, '')}_${hides(f) ? '가림' : '고침'}`}.${exts[i]}`);
}
/** 겹치지 않는 이름. 이미 쓴 이름은 used에 작은 글자로 쌓인다 */
export function freeName(name, used) {
  const dot = name.lastIndexOf('.') > 0 ? name.lastIndexOf('.') : name.length; let to = name;
  for (let n = 2; used.has(to.toLowerCase()); n++) to = `${name.slice(0, dot)} (${n})${name.slice(dot)}`;
  used.add(to.toLowerCase()); return to;
}

// ---- 모자이크: 원래 화소를 뭉개지 않는다. 가린 곳은 지우고, 둘레의 색을 아무렇게나 섞은 칸을 그 위에 그린다.
/** 칸 수. 짧은 쪽이 여섯 칸을 넘지 않는다 */
export function blocks(w, h) { const s = Math.min(w, h) / 6 || 1; return [Math.max(1, Math.round(w / s)), Math.max(1, Math.round(h / s))]; }
/** 가리기 하나의 무늬를 정하는 수. 사진과 아무 상관이 없어야 하므로 자리나 화소에서 만들지 않는다 */
export const dice = () => crypto.getRandomValues(new Uint32Array(1))[0];
function random(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export const EDGE = 2; // 가리는 모양보다 이만큼(px) 넓게 칠한다. 경계의 화소가 반만 덮여 비치지 않게
/** 네모 r이 가리기 표시 m의 칠하는 자리(EDGE까지)에 닿는지 */
function hit(m, r) {
  const g = EDGE + 1, cx = m.x + m.w / 2, cy = m.y + m.h / 2, big = Math.max(m.w, m.h) / 2, round1 = m.how === 'smile' || m.oval, a = (m.how === 'smile' ? big * 1.04 : m.w / 2) + g, b = (m.how === 'smile' ? big * 1.04 : m.h / 2) + g;
  if (!round1) return r.x < m.x + m.w + g && r.x + r.w > m.x - g && r.y < m.y + m.h + g && r.y + r.h > m.y - g;
  const x = Math.min(r.x + r.w, Math.max(r.x, cx)), y = Math.min(r.y + r.h, Math.max(r.y, cy)); return ((x - cx) / a) ** 2 + ((y - cy) / b) ** 2 < 1;
}
/** 색을 가져올 둘레의 작은 네모들. 이 가리기는 물론 다른 가리기(옆 사람의 얼굴)에 조금이라도 닿는 것은 뺀다. 좌표는 정수다 */
export function around(m, marks, fw, fh) {
  const hides = [m, ...marks.filter((q) => q !== m && q.kind === 'hide')], out = [], N = 32, size = Math.max(1, Math.round(Math.min(m.w, m.h) * 0.08)), cx = m.x + m.w / 2, cy = m.y + m.h / 2;
  for (const far of [0.12, 0.35, 0.8]) { // 가까운 둘레부터. 넉넉히 모이면 그만둔다
    const a = m.w / 2 + EDGE + 2 + size + m.w * far, b = m.h / 2 + EDGE + 2 + size + m.h * far;
    for (let i = 0; i < N; i++) {
      const t = (i / N) * Math.PI * 2, k = m.oval ? 1 : 1 / Math.max(Math.abs(Math.cos(t)), Math.abs(Math.sin(t))), r = { x: Math.round(cx + Math.cos(t) * k * a - size / 2), y: Math.round(cy + Math.sin(t) * k * b - size / 2), w: size, h: size };
      if (r.x >= 0 && r.y >= 0 && r.x + size <= fw && r.y + size <= fh && !hides.some((q) => hit(q, r))) out.push(r);
    }
    if (out.length >= N / 2) break;
  }
  return out;
}
/** 칸마다의 색 [[r, g, b], …](왼쪽 위부터 줄 차례로). colors: 둘레에서 가져온 색. 하나도 없으면 잿빛으로 만든다 */
export function fakeCells(nx, ny, colors, seed = 1) {
  const next = random(seed), from = colors.length ? colors : [[120, 120, 120], [168, 168, 168]], any = () => from[Math.floor(next() * from.length)];
  return Array.from({ length: nx * ny }, () => { const a = any(), b = any(), t = next(), lit = 1 + (next() - 0.5) * 0.24; return a.map((v, i) => Math.max(0, Math.min(255, Math.round((v + (b[i] - v) * t) * lit)))); });
}
/** 돌린 사진의 네모를 본디 사진(w×h)의 네모로 */
export function unturn({ x, y, w: a, h: b }, turn, w, h) {
  return turn === 90 ? { x: y, y: h - x - a, w: b, h: a } : turn === 180 ? { x: w - x - a, y: h - y - b, w: a, h: b } : turn === 270 ? { x: w - y - b, y: x, w: b, h: a } : { x, y, w: a, h: b };
}

const slim = (c) => c.charCodeAt(0) < 0x250;
const jamo = (c) => { const n = c.charCodeAt(0) - 0xac00; return n >= 0 && n < 11172 ? [Math.floor(n / 588), Math.floor(n % 588 / 28), n % 28] : null; };
/** 잘못 읽은 글자까지 가리려고 비슷한 이름도 같다고 본다: 글자마다 초성 0.4, 중성 0.35, 종성 0.25로 다름을 센다. 두 글자까지는 엄하게 */
export function alike(name, text) {
  const most = name.length > 2 ? 0.65 : 0.25; let d = 0;
  for (let i = 0; i < name.length; i++) { if (name[i] === text[i]) continue; const a = jamo(name[i]), b = jamo(text[i] || ''); if (!a || !b) { if (name[i].toLowerCase() === text[i]?.toLowerCase()) continue; return false; } d += (a[0] !== b[0]) * 0.4 + (a[1] !== b[1]) * 0.35 + (a[2] !== b[2]) * 0.25; if (d > most + 1e-9) return false; }
  return true;
}
/** 읽은 글(줄마다 [글, x, y, w, h, 글자마다의 자리])에서 이름이 든 자리. 띄어 쓴 이름과 줄 안에서 갈린 낱말도 찾는다. 글자의 자리를 모르면 낱말을 통째로 덮는다. gap: 그림에서 글자 사이의 빈틈을 찾는 것(gapFinder) */
export function findNames(lines, names, gap = null) {
  const want = names.map((n) => n.replace(/\s+/g, '')).filter(Boolean), out = [];
  for (const words of lines) {
    const at = [], own = []; let s = ''; // own: [낱말, 그 글자를 읽은 처음과 끝] | null. 한 글자의 자리는 옆 글자를 읽은 데까지라, 옆 글자의 자리에서 거꾸로 안다
    for (const word of words) { const [t, x, y, w, h, each] = word, known = each?.length === t.length; for (let i = 0; i < t.length; i++) if (t[i].trim()) { s += t[i]; at.push(known ? each[i] : [x, y, w, h]); own.push(known ? [word, i ? each[i - 1][0] + each[i - 1][2] : x, i < t.length - 1 ? each[i + 1][0] : x + w] : null); } }
    for (const n of want) for (let k = 0; k + n.length <= s.length; k++) {
      if (!alike(n, s.slice(k, k + n.length))) continue; const used = at.slice(k, k + n.length), x = Math.min(...used.map((w) => w[0])), y = Math.min(...used.map((w) => w[1])), r = Math.max(...used.map((w) => w[0] + w[2])), b = Math.max(...used.map((w) => w[1] + w[3])), p = (b - y) * 0.2;
      const f = own[k], l = own[k + n.length - 1], same = (o, w) => (o && w && o[0] === w[0] ? o : null), before = same(own[k - 1], f), after = same(own[k + n.length], l);
      const from = gap && f ? gap(f[1], before ? before[2] : null, y, b, -1, slim(s[k])) : null, to = gap && l ? gap(l[2], after ? after[1] : null, y, b, 1, slim(s[k + n.length - 1])) : null, wide = (o) => (gap && !o ? p * 2 : p), x0 = from ?? x - wide(before), x1 = to ?? r + wide(after); // 낱말 끝의 글자는 읽은 자리가 글자 가운데쯤이라 더 넉넉히
      out.push([x0, y - p, x1 - x0, b - y + p * 2]);
    }
  }
  return out;
}

/**
 * 그림에서 글자 사이의 빈틈을 찾는다. own: 가릴 끝 글자를 읽은 자리, next: 옆 글자를 읽은 자리(띄어 썼거나 줄 끝이면 null), y0·y1: 글줄의 위아래, slim: 영어나 숫자처럼 폭이 좁은 글자, dir: 1 오른쪽 끝, -1 왼쪽 끝
 * → 옆 글자가 시작하는 자리(빈틈은 모두 가린다). 빈틈이 뚜렷하지 않으면 null이고, 그때는 넉넉히 가린다
 */
export function gapFinder({ data, width, height }) {
  return (own, next, y0, y1, dir = -1, slim = false) => {
    const h = y1 - y0, top = Math.max(0, Math.round(y0)), end = Math.min(height, Math.round(y1)), far = next ?? own + dir * h * 1.6, n = Math.floor(Math.abs(far - own)); if (h < 6 || end - top < 6 || n < 2) return null;
    const light = (x, y) => { const p = (y * width + x) * 4; return data[p] * 0.3 + data[p + 1] * 0.59 + data[p + 2] * 0.11; }, cols = [], seen = new Uint32Array(26);
    for (let i = 0; i <= n; i++) { const x = Math.round(own + dir * i); if (x < 0 || x >= width) break; const c = []; for (let y = Math.max(0, Math.round(y0 - h * 0.3)), to = Math.min(height, y1 + h * 0.3); y < to; y++) { const v = light(x, y); if (y >= top && y < end) c.push(v); seen[v / 10 | 0]++; } cols.push(c); } // 바탕색은 글줄의 위아래까지 넣어 센다(굵은 글자가 더 많은 자리일 수 있다)
    const paper = seen.indexOf(Math.max(...seen)) * 10 + 5, ink = cols.map((c) => c.filter((v) => Math.abs(v - paper) > 38).length), least = Math.min(...ink); if (least > h * 0.04) return null; // 바탕이 고르지 않거나 옆 글자와 맞닿았다(0의 가운데처럼 가는 곳을 틈으로 보지 않게)
    const runs = []; for (let i = 0; i < ink.length; i++) if (ink[i] <= least) { const r = runs.at(-1); if (r && r[1] === i) r[1]++; else runs.push([i, i + 1]); }
    let best = null; // 자리는 가릴 글자를 읽은 데서 밖으로 센다
    if (next == null) { const l = runs.filter(([a, b]) => b > h * (slim ? 0.12 : 0.35) && a < h * 0.9); best = l.find(([a, b]) => b - a >= h * 0.13) || l.sort((a, b) => b[1] - b[0] - a[1] + a[0])[0]; } // 띄어 쓴 곳: 처음 나오는 넓은 빈틈
    else { const mid = n / 2, near = (r) => Math.max(0, r[0] - mid, mid - r[1]); best = runs.filter((r) => near(r) <= n * 0.3 && r[1] > n * 0.3).sort((a, b) => (b[1] - b[0] - near(b) * 0.6) - (a[1] - a[0] - near(a) * 0.6))[0]; }
    if (!best) return null; const at = next == null ? Math.min(best[1], best[0] + h * 0.16) : best[1]; return own + dir * at + (dir > 0 ? 1 : 0);
  };
}

/** 여러 장의 새 이름. how: keep | number | date. list: [{ name, when }], ext: 새 확장자들 */
export function newNames(list, how, word, exts) {
  const pad = Math.max(2, String(list.length).length), used = new Set();
  return list.map((f, i) => {
    const stem = f.name.replace(/\.[^.]*$/, ''), no = String(i + 1).padStart(pad, '0'), w = word.trim();
    const d = f.when ? f.when.replace(/^(\d+):(\d+):(\d+) (\d+):(\d+):(\d+)$/, '$1$2$3_$4$5$6') : '';
    const base = how === 'number' ? `${w || '사진'}_${no}` : how === 'date' ? `${w ? `${w}_` : ''}${d || stem}` : stem;
    let name = `${base}.${exts[i]}`;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base} (${n}).${exts[i]}`;
    used.add(name.toLowerCase());
    return name;
  });
}

/** 큰 사진의 작은 글자를 본디 크기로 읽을 조각들. 조각의 금에 걸린 글자도 옆 조각에 온전히 들게 겹친다. 사진이 작으면 [] */
export function pieces(w, h, side, lap = Math.round(side / 4)) {
  if (Math.max(w, h) <= side * 1.15) return [];
  const cuts = (n) => { if (n <= side) return [[0, n]]; const count = Math.ceil((n - lap) / (side - lap)), gap = (n - side) / (count - 1); return Array.from({ length: count }, (_, i) => [Math.round(gap * i), side]); };
  return cuts(h).flatMap(([y, hh]) => cuts(w).map(([x, ww]) => ({ x, y, w: ww, h: hh })));
}
/** 여러 번 찾은 자리를 하나로: 작은 쪽의 절반 넘게 겹치면 같은 글자로 보고 둘 다 덮는 네모 [x, y, 폭, 높이] */
export function mergeSpots(spots) {
  const out = [];
  for (let s of spots) {
    for (let i = 0; i < out.length; i++) { const o = out[i], w = Math.min(o[0] + o[2], s[0] + s[2]) - Math.max(o[0], s[0]), h = Math.min(o[1] + o[3], s[1] + s[3]) - Math.max(o[1], s[1]); if (w > 0 && h > 0 && w * h > Math.min(o[2] * o[3], s[2] * s[3]) / 2) { const x = Math.min(o[0], s[0]), y = Math.min(o[1], s[1]); s = [x, y, Math.max(o[0] + o[2], s[0] + s[2]) - x, Math.max(o[1] + o[3], s[1] + s[3]) - y]; out.splice(i, 1); i = -1; } }
    out.push(s);
  }
  return out;
}
