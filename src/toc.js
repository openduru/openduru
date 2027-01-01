// 목차 탐색: 긴 문서의 제목 목록을 만들고, 누르면 그 자리로 간다.
// - PDF: 문서에 든 책갈피(목차)를 쓴다.
// - HWP·HWPX: 개요 번호가 있으면 그것을, 없으면 쪽마다 글자 배치를 보고 "제목 같은 문단"을 고른다.
//   (번호 모양 "제1장", "Ⅰ.", "1.", "가." 와 본문보다 큰 글자·굵은 글자를 함께 본다)

const ROMAN = 'ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩⅪⅫ';
// [정규식, 단계]. 앞에 있을수록 높은 단계.
const PATTERNS = [
  [/^제\s*\d+\s*[편부]/, 1],
  [/^제\s*\d+\s*장/, 1],
  [new RegExp(`^[${ROMAN}]+\\s*[.．]?\\s`), 1],
  [/^(?:I|II|III|IV|V|VI|VII|VIII|IX|X)\s*[.．]\s/, 1],
  [/^제\s*\d+\s*절/, 2],
  [/^\d{1,2}\s*[.．]\s*\S/, 2],
  [/^[가나다라마바사아자차카타파하]\s*[.．]\s*\S/, 3],
  [/^\d{1,2}\s*\)\s*\S/, 4],
  [/^\(\d{1,2}\)\s*\S/, 4],
  [/^[□■◆◇○●▶▷]\s*\S/, 3],
];
// 제목이 아닌 흔한 줄: 쪽 번호, 날짜, 표의 칸 머리 같은 짧은 숫자
const NOT_TITLE = /^[-–—\s\d./()]+$|^\d{4}\s*[.년]/;

// 번호 모양의 종류(PATTERNS 자리+1). 0이면 번호 없음.
function patternKind(text) {
  for (let k = 0; k < PATTERNS.length; k++) if (PATTERNS[k][0].test(text)) return k + 1;
  return 0;
}
const STRONG_KINDS = 4; // 제n편·장, 로마 숫자: 언제나 맨 위 단계

function median(nums) {
  if (!nums.length) return 0;
  const a = [...nums].sort((x, y) => x - y);
  return a[Math.floor(a.length / 2)];
}

/**
 * pages: [[{ text, x, y, w, h, fontSize, bold, paraIdx, secIdx, parentParaIdx? }...], ...] (쪽마다 글자 조각)
 * → [{ title, level(1~4), page, rect:{x,y,width,height} }]
 */
export function headingsFromRuns(pages, { max = 400 } = {}) {
  // 1) 쪽마다 본문 문단(표 칸 안·머리말 제외)을 모은다
  const paras = [];
  const sizes = [];
  pages.forEach((runs, page) => {
    const byPara = new Map();
    for (const r of runs || []) {
      if (r.parentParaIdx != null || r.cellIdx != null) continue; // 표·글상자 안
      if (r.paraIdx == null || r.paraIdx >= 4294967295) continue; // 머리말·꼬리말
      const key = `${r.secIdx ?? 0}:${r.paraIdx}`;
      let p = byPara.get(key);
      if (!p) { p = { page, key, text: '', size: 0, boldChars: 0, chars: 0, x: r.x, y: r.y, x2: r.x + r.w, y2: r.y + r.h, lines: new Set() }; byPara.set(key, p); }
      const t = r.text || '';
      p.text += t;
      p.chars += t.length;
      if (r.bold) p.boldChars += t.length;
      p.size = Math.max(p.size, r.fontSize || 0);
      p.x = Math.min(p.x, r.x); p.y = Math.min(p.y, r.y);
      p.x2 = Math.max(p.x2, r.x + r.w); p.y2 = Math.max(p.y2, r.y + r.h);
      p.lines.add(Math.round(r.y));
      for (let k = 0; k < t.length; k++) sizes.push(r.fontSize || 0);
    }
    for (const p of byPara.values()) paras.push(p);
  });
  const body = median(sizes.filter((s) => s > 0)) || 10;

  // 2) 제목 같은 문단을 고른다
  const picked = [];
  const seen = new Set();
  for (const p of paras) {
    const text = p.text.replace(/\s+/g, ' ').trim();
    if (text.length < 2 || text.length > 70 || p.lines.size > 2 || NOT_TITLE.test(text)) continue;
    const big = p.size >= body * 1.18;
    const bold = p.boldChars >= p.chars * 0.6;
    const pat = patternKind(text);
    // 번호만 있는 긴 본문 문장("1. 이 규정은 …한다.")은 빼고, 크거나 굵거나 짧은 것만
    const sentence = /[다요음함임]\s*[.。]?$/.test(text) && text.length > 30;
    let ok = false;
    const bullet = pat === PATTERNS.length; // □ ○ 같은 글머리표는 본문보다 클 때만
    if (bullet) ok = big && !sentence;
    else if (pat && (big || bold || (!sentence && text.length <= 40))) ok = true;
    else if (!pat && big && (bold || p.size >= body * 1.35) && !sentence) ok = true;
    if (!ok) continue;
    const dupKey = `${text}|${p.page}`;
    if (seen.has(dupKey)) continue;
    seen.add(dupKey);
    picked.push({ title: text, pat, size: p.size, bold, page: p.page, rect: { x: p.x, y: p.y, width: p.x2 - p.x, height: p.y2 - p.y } });
  }
  // 쪽마다 위·아래 같은 자리에 되풀이되는 줄(쪽 머리 제목)은 뺀다
  const repeat = new Map();
  for (const h of picked) repeat.set(h.title, (repeat.get(h.title) || 0) + 1);
  const minPages = Math.max(3, pages.length * 0.3);
  let list = picked.filter((h) => repeat.get(h.title) < minPages);
  // 목차 쪽("Ⅱ. 근무성적평가 …… 2"): 끝에 쪽 번호가 붙은 줄이 한 쪽에 셋 넘게 있으면 그 쪽의 그런 줄은 뺀다
  const tocLines = new Map();
  for (const h of list) if (/\s\d{1,3}$/.test(h.title)) tocLines.set(h.page, (tocLines.get(h.page) || 0) + 1);
  list = list.filter((h) => !(/\s\d{1,3}$/.test(h.title) && tocLines.get(h.page) >= 3));

  // 3) 단계: 제n장·로마 숫자가 맨 위, 나머지 번호 모양은 문서에 먼저 나온 것이 윗단계(1) → 가. 처럼 문서마다 다르다)
  const order = [];
  for (const h of list) if (h.pat > STRONG_KINDS && !order.includes(h.pat)) order.push(h.pat);
  order.sort((a, b) => (a === 5 ? -1 : b === 5 ? 1 : 0)); // '제n절'은 다른 번호보다 위
  const noPatSizes = [...new Set(list.filter((h) => !h.pat).map((h) => Math.round(h.size)))].sort((a, b) => b - a);
  for (const h of list) {
    if (h.pat && h.pat <= STRONG_KINDS) h.level = PATTERNS[h.pat - 1][1];
    else if (h.pat) h.level = 2 + order.indexOf(h.pat);
    else h.level = 1 + Math.min(2, noPatSizes.indexOf(Math.round(h.size)));
  }
  // 쓰인 단계를 1부터 촘촘하게
  const used = [...new Set(list.map((h) => h.level))].sort((a, b) => a - b);
  for (const h of list) h.level = used.indexOf(h.level) + 1;
  if (list.length > max) list = list.filter((h) => h.level <= 2).slice(0, max);
  return list.map(({ title, level, page, rect }) => ({ title, level, page, rect }));
}

/** 엔진의 개요 번호 탐색 결과 → 목록 (없으면 빈 배열) */
export function outlineFromEngine(json) {
  try {
    const o = JSON.parse(json);
    const items = o.outline || o.items || [];
    return items.map((it) => ({
      title: String(it.title ?? '').trim(), number: String(it.number ?? '').trim(),
      level: Math.max(1, Math.min(10, it.level ?? 1)), // 엔진은 수준과 쪽을 1부터 센다
      page: Math.max(0, (it.page ?? 1) - 1),
      sec: it.section, para: it.paragraph,
    })).filter((x) => x.title);
  } catch { return []; }
}

/**
 * PDF 책갈피 → 목록. pdf: pdf.js 문서, pageOf(pageIndex 0부터) → 보이는 쪽 번호 또는 -1(지운 쪽)
 */
export async function outlineFromPdf(pdf, pageOf = (p) => p) {
  const outline = await pdf.getOutline().catch(() => null);
  if (!outline || !outline.length) return [];
  const out = [];
  const walk = async (items, level) => {
    for (const it of items) {
      if (out.length >= 2000) return;
      let page = -1;
      try {
        let dest = it.dest;
        if (typeof dest === 'string') dest = await pdf.getDestination(dest);
        if (Array.isArray(dest) && dest[0] != null) {
          const ref = dest[0];
          const idx = typeof ref === 'number' ? ref : await pdf.getPageIndex(ref);
          page = pageOf(idx);
        }
      } catch { /* 가리키는 곳을 모르면 쪽 없이 */ }
      out.push({ title: String(it.title || '').trim() || '(제목 없음)', level: Math.min(level, 6), page });
      if (it.items && it.items.length) await walk(it.items, level + 1);
    }
  };
  await walk(outline, 1);
  return out;
}
