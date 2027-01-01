// 슬라이드 엔진은 글꼴 파일에서 글자 폭을 읽는데, 앱은 이 기기의 글꼴 파일을 건네줄 수 없다. 그래서 화면이 실제로 그릴 글자 폭을
// 재어 폭만 든 빈 글꼴을 만들어 준다: 줄을 나누는 폭과 화면에 그리는 폭이 언제나 같다.
// 글꼴이 이 기기에 없으면(안드로이드의 맑은 고딕 등) 오피스가 낸 PDF에서 잰 폭(widths.json)을 써서 줄이 정품과 같은 곳에서 바뀐다.

const EM = 16000, SIZE = 1000; // 1000px로 재고 1/16000em으로 적는다
const SERIF = /바탕|batang|명조|myeongjo|myungjo|궁서|gungsuh|serif|times|georgia|garamond|cambria|roman|palatino|宋|明|song|mincho|신문|순명/i, MONO = /체$|che$|mono|consol|courier|code/i;
export const quote = (n) => `"${String(n).replace(/["\\\n]/g, '')}"`;
/** 화면에 쓸 글꼴 목록 */
export const cssFamily = (n) => `${quote(n)}, ${SERIF.test(n) && !/sans/i.test(n) ? '"바탕", "Batang", "Noto Serif KR", serif' : MONO.test(n) && /mono|consol|courier|code/i.test(n) ? '"Consolas", "맑은 고딕", monospace' : '"맑은 고딕", "Malgun Gothic", sans-serif'}`;
export const cssFont = (px, n, bold, italic) => `${italic ? 'italic ' : ''}${bold ? '700 ' : ''}${px}px ${cssFamily(n)}`;

/** 정품 글꼴의 위아래 크기(em). 이 기기에 그 글꼴이 없을 때 쓴다 */
const BOX = [[/^(맑은 고딕|malgun gothic)/i, 1.0884, 0.2417], [/^(굴림|돋움|바탕|궁서|gulim|dotum|batang|gungsuh)/i, 0.8584, 0.1416], [/^(나눔고딕|nanumgothic)/i, 0.92, 0.23], [/^(함초롬|hcr )/i, 1.07, 0.23]];
const TABLE = { '맑은 고딕': 'MalgunGothic', 'malgun gothic': 'MalgunGothic', 바탕: 'Batang', batang: 'Batang', 바탕체: 'BatangChe', batangche: 'BatangChe', 굴림: 'Gulim', gulim: 'Gulim', 굴림체: 'GulimChe', gulimche: 'GulimChe', 돋움: 'Dotum', dotum: 'Dotum', 돋움체: 'DotumChe', dotumche: 'DotumChe', 궁서: 'Gungsuh', gungsuh: 'Gungsuh', 궁서체: 'GungsuhChe', gungsuhche: 'GungsuhChe', 나눔고딕: 'NanumGothic', nanumgothic: 'NanumGothic', 새굴림: 'New Gulim', 'new gulim': 'New Gulim' };
export const tableKey = (family) => TABLE[family.trim().toLowerCase()] || null;

// 한 칸(256자)씩 잰다. 한글 음절과 한자는 몇 자만 재어 폭이 모두 같으면 같은 칸을 되풀이해 쓴다
// 나머지는 문서에 나오는 칸만 잰다(글꼴 하나에 수천 자를 재면 문서를 여는 시간이 늘어난다)
const ALWAYS = [0x00, 0x20];
const COUNTED = (hi) => hi < 0x34 || hi === 0xf0 || hi >= 0xfb;
/** 글에 나온 칸 번호(글자 번호 / 256) */
export function cellsOf(text, out = new Set(ALWAYS)) { for (let i = 0; i < text.length; i++) { const hi = text.charCodeAt(i) >> 8; if (COUNTED(hi)) out.add(hi); } return out; }
const ZERO = (c) => c < 0x20 || (c >= 0x300 && c < 0x370) || (c >= 0x200b && c <= 0x200f) || (c >= 0x202a && c <= 0x202e) || (c >= 0x2060 && c <= 0x206f) || c === 0xfeff || (c >= 0x1160 && c <= 0x11ff);
const PROBE = '가각갂뷁힣한글이의는다을를에서로고하지그것';

/** width(글자) → em. 폭만 든 TTF를 만든다 */
export function widthFont(width, up, down, small = ALWAYS) {
  const ids = new Map([[EM, 0]]), advances = [EM]; // 폭이 같은 글자는 글리프 하나를 나눠 쓴다
  const id = (w) => { const v = Math.max(0, Math.min(65535, Math.round(w * EM))); if (!ids.has(v)) { if (advances.length > 60000) return 0; ids.set(v, advances.length); advances.push(v); } return ids.get(v); };
  const cell = (hi) => Uint16Array.from({ length: 256 }, (_, lo) => { const c = hi * 256 + lo; return ZERO(c) ? id(0) : id(width(String.fromCharCode(c))); });
  const same = (list) => { const w = [...list].map((ch) => Math.round(width(ch) * EM)); return w.every((x) => Math.abs(x - w[0]) <= 8); };
  const flat = (w) => new Uint16Array(256).fill(id(w));
  const cells = [...small].map((hi) => [hi, cell(hi)]);
  if (same(PROBE)) { const one = flat(width('가')); for (let hi = 0xac; hi <= 0xd7; hi++) cells.push([hi, one]); } else for (let hi = 0xac; hi <= 0xd7; hi++) cells.push([hi, cell(hi)]);
  const han = flat(width('一')); for (let hi = 0x34; hi <= 0x9f; hi++) cells.push([hi, han]); for (const hi of [0xf9, 0xfa]) cells.push([hi, han]);
  return pack(cells.sort((a, b) => a[0] - b[0]), advances, Math.round(up * EM), Math.round(down * EM));
}

function pack(cells, advances, up, down) {
  const put = (n, fill) => { const v = new DataView(new ArrayBuffer(n)); fill(v); return new Uint8Array(v.buffer); };
  // cmap 형식 4: 256자마다 한 구간, 내용이 같은 구간은 글리프 배열을 나눠 쓴다
  const lists = [...new Set(cells.map((c) => c[1]))], n = cells.length + 1, body = 16 + n * 8, len = body + lists.length * 512;
  const cmap = put(12 + len, (v) => {
    v.setUint16(2, 1); v.setUint16(4, 3); v.setUint16(6, 1); v.setUint32(8, 12);
    let at = 12; const w = (x) => { v.setUint16(at, x); at += 2; }, pow = 2 ** Math.floor(Math.log2(n));
    [4, len, 0, n * 2, pow * 2, Math.log2(pow), (n - pow) * 2].forEach(w);
    for (const [hi] of cells) w(hi * 256 + (hi === 0xff ? 254 : 255)); w(0xffff); w(0);
    for (const [hi] of cells) w(hi * 256); w(0xffff);
    for (let i = 0; i < cells.length; i++) w(0); w(1);
    cells.forEach(([, list], i) => w((n - i) * 2 + lists.indexOf(list) * 512)); w(0);
    for (const list of lists) for (const g of list) w(g);
  });
  const count = advances.length;
  const tables = {
    'OS/2': put(96, (v) => { v.setUint16(0, 4); v.setInt16(2, EM / 2); v.setUint16(4, 400); v.setUint16(6, 5); v.setUint16(62, 0x40); v.setUint16(64, 0x20); v.setUint16(66, 0xffff); v.setInt16(68, up); v.setInt16(70, -down); v.setUint16(74, up); v.setUint16(76, down); v.setInt16(86, EM / 2); v.setInt16(88, EM * 0.7); }),
    cmap, glyf: new Uint8Array(4),
    head: put(54, (v) => { v.setUint32(0, 0x10000); v.setUint32(12, 0x5f0f3cf5); v.setUint16(16, 3); v.setUint16(18, EM); v.setInt16(40, EM); v.setInt16(42, up); v.setInt16(38, -down); v.setUint16(46, 8); v.setInt16(48, 2); }),
    hhea: put(36, (v) => { v.setUint32(0, 0x10000); v.setInt16(4, up); v.setInt16(6, -down); v.setUint16(10, EM); v.setUint16(34, count); }),
    hmtx: put(count * 4, (v) => advances.forEach((a, i) => v.setUint16(i * 4, a))),
    loca: new Uint8Array((count + 1) * 2),
    maxp: put(32, (v) => { v.setUint32(0, 0x10000); v.setUint16(4, count); }),
    name: put(6, (v) => v.setUint16(4, 6)),
    post: put(32, (v) => v.setUint32(0, 0x30000)),
  };
  const tags = Object.keys(tables).sort((a, b) => (a < b ? -1 : 1)), pad = (x) => (x + 3) & ~3, pow = 8;
  let at = 12 + tags.length * 16; const out = new Uint8Array(tags.reduce((s, t) => s + pad(tables[t].length), at)), v = new DataView(out.buffer);
  v.setUint32(0, 0x10000); v.setUint16(4, tags.length); v.setUint16(6, pow * 16); v.setUint16(8, 3); v.setUint16(10, (tags.length - pow) * 16);
  tags.forEach((t, i) => { const rec = 12 + i * 16; [...t].forEach((c, k) => v.setUint8(rec + k, c.charCodeAt(0))); v.setUint32(rec + 8, at); v.setUint32(rec + 12, tables[t].length); out.set(tables[t], at); at += pad(tables[t].length); });
  return out;
}

const made = new Map();
/** 글꼴 하나의 폭 글꼴. g: 캔버스 그리개, installed: 그 이름으로 그릴 수 있음, widths: 잰 폭 표(없는 글꼴일 때) */
export function measuredFont(g, family, bold, italic, installed, widths, small = new Set(ALWAYS)) {
  // 이 기기에 없고 잰 폭도 없는 글꼴은 모두 같은 비슷한 글꼴로 그리니 한 번만 잰다
  const key = `${installed || tableKey(family) ? family : cssFamily(family).slice(quote(family).length)}|${bold}|${italic}|${installed}|${[...small].sort()}`; if (made.has(key)) return made.get(key);
  const row = !installed && widths && (widths[`${tableKey(family)}${bold ? 'Bold' : ''}`] || widths[tableKey(family)]);
  let width, box;
  g.font = cssFont(SIZE, family, bold, italic); if ('fontKerning' in g) g.fontKerning = 'none';
  const own = row && new Map(Object.entries(row.w).flatMap(([w, list]) => [...list].map((c) => [c, Number(w)])));
  if (row) width = (c) => { const n = c.charCodeAt(0); return own.get(c) ?? (n >= 0xac00 && n <= 0xd7a3 ? row.hangul : (n >= 0x3000 && n <= 0x9fff) || n >= 0xff01 ? row.cjk : g.measureText(c).width / SIZE); };
  else width = (c) => g.measureText(c).width / SIZE;
  const m = g.measureText('가'), known = !installed && BOX.find(([re]) => re.test(family));
  box = known ? [known[1], known[2]] : [m.fontBoundingBoxAscent / SIZE || 0.9, m.fontBoundingBoxDescent / SIZE || 0.25];
  const bytes = widthFont(width, ...box, small); made.set(key, bytes); return bytes;
}
/** 글꼴이 새로 들어오면(내 글꼴 폴더, 대체 글꼴) 다시 잰다 */
export const forgetFonts = () => made.clear();
