// 칸에 친 글과 붙여 넣은 글을 알아보기. 화면(DOM)도 엔진도 모른다.

const pad = (n) => String(n).padStart(2, '0');
/**
 * 한국어 엑셀이 알아듣는데 엔진이 모르는 글을 바꿔 준다 → { as: 엔진이 아는 글, form: 일반 형식 칸에 입힐 표시 형식 } | null
 * 3월 5일 · 2026년 3월 5일 · 2026년 3월 · 오후 3:30 · 오후 3시 30분 · ₩1,000, 그리고 2026-3-5 · 3/5 · 13:30은 한국어 엑셀의 표시 형식으로
 */
export function koreanEntry(text, year = new Date().getFullYear()) {
  const t = text.trim(); let m;
  const day = (y, mo, d) => { const x = new Date(Date.UTC(y, mo - 1, d)); return x.getUTCMonth() === mo - 1 && x.getUTCDate() === d ? `${y}-${pad(mo)}-${pad(d)}` : null; };
  if ((m = /^(?:(\d{4}|\d{2})년\s*)?(\d{1,2})월\s*(\d{1,2})일$/.exec(t))) { const y = m[1] ? Number(m[1].length === 2 ? `${Number(m[1]) < 30 ? 20 : 19}${m[1]}` : m[1]) : year, as = y >= 1900 && day(y, Number(m[2]), Number(m[3])); return as ? { as, form: m[1] ? 'yyyy"년" m"월" d"일"' : 'm"월" d"일"' } : null; }
  if ((m = /^(\d{4})([-/])(\d{1,2})\2(\d{1,2})$/.exec(t))) { const as = Number(m[1]) >= 1900 && day(Number(m[1]), Number(m[3]), Number(m[4])); return as ? { as, form: 'yyyy-mm-dd' } : null; }
  if ((m = /^(\d{1,2})[-/](\d{1,2})$/.exec(t))) { const as = day(year, Number(m[1]), Number(m[2])); return as ? { as, form: 'mm"월" dd"일"' } : null; }
  if ((m = /^(\d{1,2}):(\d{2})(:\d{2})?$/.exec(t)) && Number(m[1]) < 24) return { as: t, form: m[3] ? 'h:mm:ss' : 'h:mm' };
  if ((m = /^(\d{4})년\s*(\d{1,2})월$/.exec(t))) { const as = Number(m[1]) >= 1900 && day(Number(m[1]), Number(m[2]), 1); return as ? { as, form: 'yyyy"년" m"월"' } : null; }
  if ((m = /^(오전|오후)?\s*(\d{1,2})(?::(\d{2})(?::(\d{2}))?|시(?:\s*(\d{1,2})분)?(?:\s*(\d{1,2})초)?)$/.exec(t)) && (m[1] || t.includes('시'))) {
    let h = Number(m[2]); const mi = Number(m[3] ?? m[5] ?? 0), s = Number(m[4] ?? m[6] ?? 0), word = t.includes('시'); if (mi > 59 || s > 59 || h > (m[1] ? 12 : 23) || (m[1] && !h)) return null;
    if (m[1]) h = h % 12 + (m[1] === '오후' ? 12 : 0);
    return { as: `${h}:${pad(mi)}${s ? `:${pad(s)}` : ''}`, form: word ? `h"시"${m[5] ? ' mm"분"' : ''}${m[6] ? ' ss"초"' : ''}` : 'h:mm AM/PM' };
  }
  if ((m = /^(-?)[₩￦]\s*(-?)(\d[\d,]*)(\.\d+)?$/.exec(t))) return { as: `${m[1] || m[2]}${m[3].replace(/,/g, '')}${m[4] || ''}`, form: m[4] ? '"₩"#,##0.00' : '"₩"#,##0' };
  return null;
}

/** 탭과 줄바꿈으로 나눈 글 → 줄마다 칸. 엑셀·한글이 복사해 준 따옴표 묶음을 푼다 */
export function splitCells(text) {
  const rows = [[]]; let cell = '', i = 0; const t = text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
  const put = () => { rows.at(-1).push(cell); cell = ''; };
  while (i < t.length) {
    if (t[i] === '"' && !cell) { const m = /"((?:[^"]|"")*)"(?=[\t\n]|$)/y; m.lastIndex = i; const q = m.exec(t); if (q) { cell = q[1].replace(/""/g, '"'); i = m.lastIndex; if (i >= t.length) break; } }
    if (t[i] === '\t') { put(); i++; } else if (t[i] === '\n') { put(); rows.push([]); i++; } else if (i < t.length) cell += t[i++];
  }
  put(); return rows;
}

/** 채우기에서 이어질 수: 두 개 이상이 같은 간격이면 이어 간다. 아니면 null(그대로 되풀이) */
export function series(nums, count) {
  if (nums.length < 2 || nums.some((n) => typeof n !== 'number')) return null; const step = nums[1] - nums[0]; for (let i = 2; i < nums.length; i++) if (Math.abs(nums[i] - nums[i - 1] - step) > 1e-9 * Math.max(1, Math.abs(nums[i]))) return null;
  return Array.from({ length: count }, (_, i) => Number((nums[0] + step * i).toPrecision(15)));
}
/** 식을 치는 중이고 커서 앞이 칸 이름이 올 자리인지: =SUM( · =A1+ · =IF(A1, */
export const wantsRef = (text, caret) => text.startsWith('=') && /[=(,+\-*/^&<>:;]\s*$/.test(text.slice(0, caret));

/**
 * 고른 곳 가운데 붙일 자리. 고른 곳이 붙일 것의 몇 곱이면 그 곱만큼 되풀이한다.
 * 줄이나 열을 통째로 골랐으면 글이 있는 마지막 줄·열까지만 붙인다(cut이 참). → { r2, c2, cut }
 */
export function pasteArea({ r1, c1, r2, c2 }, h, w, { rows, cols }, { lastRow, lastCol }) {
  const upTo = (from, last, n) => from + Math.max(1, Math.ceil((last - from + 1) / n)) * n - 1;
  const down = cols ? (1048576 - r1) % h === 0 : (r2 - r1 + 1) % h === 0, side = rows ? (16384 - c1) % w === 0 : (c2 - c1 + 1) % w === 0;
  if (!down || !side) return { r2: r1 + h - 1, c2: c1 + w - 1, cut: false };
  return { r2: cols ? upTo(r1, lastRow, h) : r2, c2: rows ? upTo(c1, lastCol, w) : c2, cut: cols || rows };
}

/** 붙일 칸들 [[줄, 칸, 글], …]. 값이 하나면 고른 곳 모두에 넣는다. most보다 많으면 앞의 것만 붙이지 않고 null */
export function pasteCells(rows, { r1, c1, r2, c2 }, most) {
  const one = rows.length === 1 && rows[0].length === 1; if ((one ? (r2 - r1 + 1) * (c2 - c1 + 1) : rows.reduce((n, r) => n + r.length, 0)) > most) return null;
  if (!one) return rows.flatMap((row, y) => row.map((t, x) => [r1 + y, c1 + x, t]));
  const out = []; for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) out.push([r, c, rows[0][0]]); return out;
}
