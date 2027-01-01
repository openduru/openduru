// 자막 읽기: SMI, SRT, VTT, ASS. 화면(DOM)을 모른다. 결과는 글 조각이라 자막 속 태그가 화면의 코드로 실행되지 않는다.
export const SUB_EXTS = ['smi', 'srt', 'vtt', 'ass', 'ssa'];
export const isSub = (name) => SUB_EXTS.includes((/\.([^.\\/]+)$/.exec(name || '')?.[1] || '').toLowerCase());

/** 바이트 → 글. 옛 한글 자막은 완성형(CP949)이 많다 */
export function subText(b) {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('euc-kr').decode(b); }
}

const NAMED = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const plain = (s) => s.replace(/&(?:#(\d+)|#x([\da-f]+)|([a-z]+));?/gi, (all, d, h, n) => { const c = d ? +d : h ? parseInt(h, 16) : 0; return c ? (c < 0x110000 ? String.fromCodePoint(c) : '') : NAMED[n?.toLowerCase()] ?? all; });
const color = (v) => { const c = (v || '').trim().toLowerCase(); return /^#?[\da-f]{6}$/.test(c) ? `#${c.replace('#', '')}` : /^[a-z]{3,20}$/.test(c) ? c : ''; };
/** 태그가 섞인 글 → 줄마다 [{ t, b?, i?, u?, color? }] */
export function styled(html) {
  const lines = [[]], on = { b: 0, i: 0, u: 0 }, colors = [];
  for (const [, tag, text] of html.matchAll(/<([^>]*)>|([^<]+|<)/g)) {
    if (tag == null) {
      const t = plain(text); if (!t) continue;
      const c = colors.findLast(Boolean); lines.at(-1).push({ t, ...(on.b > 0 && { b: true }), ...(on.i > 0 && { i: true }), ...(on.u > 0 && { u: true }), ...(c && { color: c }) }); continue;
    }
    const m = /^(\/?)([a-z]+)/i.exec(tag), n = m?.[2].toLowerCase(), end = m?.[1] === '/';
    if (n === 'br' || (n === 'p' && !end && lines.at(-1).length)) lines.push([]);
    else if (n === 'font') { if (end) colors.pop(); else colors.push(color(/color\s*=\s*["']?([^"'\s>]+)/i.exec(tag)?.[1])); } else if (n in on) on[n] = Math.max(0, on[n] + (end ? -1 : 1));
  }
  const shown = lines.map((l) => { const s = l.map((x) => ({ ...x })); if (s[0]) s[0].t = s[0].t.trimStart(); if (s.length) s.at(-1).t = s.at(-1).t.trimEnd(); return s.filter((x) => x.t); });
  while (shown.length && !shown[0].length) shown.shift(); while (shown.length && !shown.at(-1).length) shown.pop();
  return shown;
}
const clock = (s) => { const m = /(?:(\d+):)?(\d{1,2}):(\d{1,2})[.,:]?(\d{1,3})?/.exec(s); return m ? (+m[1] || 0) * 3600 + +m[2] * 60 + +m[3] + (m[4] ? +m[4].padEnd(3, '0') / 1000 : 0) : NaN; };
const tidy = (cues) => cues.filter((c) => c.b > c.a && c.lines.length).sort((x, y) => x.a - y.a);

const TONGUE = { ko: '한국어', kr: '한국어', en: '영어', ja: '일본어', jp: '일본어', zh: '중국어', cn: '중국어' };
function smi(text) {
  const names = new Map([...text.matchAll(/\.([\w-]+)\s*\{([^}]*)\}/g)].map(([, id, css]) => [id.toLowerCase(), TONGUE[/lang\s*:\s*([a-z]{2})/i.exec(css)?.[1]?.toLowerCase()] || /name\s*:\s*["']?([^;"'}]+)/i.exec(css)?.[1]?.trim() || id]));
  const by = new Map(), syncs = text.split(/<sync\b/i).slice(1);
  for (const s of syncs) {
    const at = +/^[^>]*?start\s*=\s*["']?(-?\d+)/i.exec(s)?.[1] / 1000; if (!Number.isFinite(at)) continue;
    const body = s.slice(s.indexOf('>') + 1).replace(/<!--[^]*?-->/g, '').replace(/<\/(body|sami|sync)>[^]*$/i, '').replace(/\s*\r?\n\s*/g, ' ');
    const parts = body.split(/(?=<p\b)/i).filter((x) => /^<p\b/i.test(x)); if (!parts.length) parts.push(body);
    for (const p of parts) {
      const id = (/^<p\b[^>]*class\s*=\s*["']?([\w-]+)/i.exec(p)?.[1] || '').toLowerCase(); if (!by.has(id)) by.set(id, []);
      const list = by.get(id), last = list.at(-1); if (last && last.b === Infinity) last.b = at;
      const lines = styled(p.replace(/^<p\b[^>]*>/i, '')); if (lines.length) list.push({ a: at, b: Infinity, lines });
    }
  }
  return [...by].map(([id, cues]) => { const l = cues.at(-1); if (l?.b === Infinity) l.b = l.a + 5; return { label: names.get(id) || id, cues: tidy(cues) }; });
}
function srt(text) {
  const cues = [];
  for (const block of text.replace(/\r\n?/g, '\n').split(/\n[ \t]*\n+/)) {
    const rows = block.split('\n'), i = rows.findIndex((r) => r.includes('-->')); if (i < 0) continue;
    const [a, b] = rows[i].split('-->').map(clock);
    cues.push({ a, b, lines: styled(rows.slice(i + 1).join('<br>').replace(/\{\\[^}]*\}/g, '')) });
  }
  return [{ label: '', cues: tidy(cues) }];
}
function ass(text) {
  let cols = ['layer', 'start', 'end', 'style', 'name', 'marginl', 'marginr', 'marginv', 'effect', 'text'], events = false; const cues = [];
  for (const row of text.split(/\r?\n/)) {
    if (/^\s*\[/.test(row)) events = /\[events\]/i.test(row);
    else if (events && /^format\s*:/i.test(row)) cols = row.slice(row.indexOf(':') + 1).split(',').map((c) => c.trim().toLowerCase());
    else if (events && /^dialogue\s*:/i.test(row)) {
      const v = row.slice(row.indexOf(':') + 1).split(','), n = cols.length - 1, f = [...v.slice(0, n), v.slice(n).join(',')], of = (k) => f[cols.indexOf(k)] || '';
      if (/\{[^}]*\\p[1-9]/.test(of('text'))) continue; // 글이 아니라 그림
      const t = of('text').replace(/</g, '&lt;').replace(/\{[^}]*\}/g, (s) => [...s.matchAll(/\\([biu])([01])/g)].map(([, k, o]) => `<${o === '1' ? '' : '/'}${k}>`).join('')).replace(/\\N/gi, '<br>').replace(/\\h/g, ' ');
      cues.push({ a: clock(of('start')), b: clock(of('end')), lines: styled(t) });
    }
  }
  return [{ label: '', cues: tidy(cues) }];
}
/** → [{ label, cues: [{ a, b, lines }] }]. 때는 초. 말이 여럿인 SMI는 말마다 하나 */
export function parseSubs(bytes, name) {
  const text = subText(bytes).replace(/^\ufeff/, ''), ext = /\.([^.]+)$/.exec(name)?.[1].toLowerCase();
  const kind = /<sami|<sync\b/i.test(text) ? smi : /^\s*\[script info\]/i.test(text) || ext === 'ass' || ext === 'ssa' ? ass : srt;
  return kind(text).filter((t) => t.cues.length);
}
/** 지금 보일 자막들. 겹친 것은 시작한 차례로 */
export function cuesAt(cues, t) {
  let lo = 0, hi = cues.length; while (lo < hi) { const m = (lo + hi) >> 1; if (cues[m].a <= t) lo = m + 1; else hi = m; }
  const out = []; for (let i = lo - 1; i >= 0 && i > lo - 30; i--) if (cues[i].b > t) out.unshift(cues[i]);
  return out;
}
/** 초 → 1:02:03 */
export const clockText = (s) => { const n = Math.max(0, Math.floor(s || 0)), h = Math.floor(n / 3600), two = (x) => String(x).padStart(2, '0'); return `${h ? `${h}:` : ''}${h ? two(Math.floor(n / 60) % 60) : Math.floor(n / 60)}:${two(n % 60)}`; };
