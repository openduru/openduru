// 한컴 수식 글꼴(HyhwpEQ, 새 문서는 HancomEQN)이 없는 PC에서도 수식이 읽히게 한다.
// rhwp는 수식의 영문자·숫자·기호를 이 글꼴의 사설 글자 번호(U+E034 = 숫자 1, U+E0E5 = 기울인 a …)로 그린다.
// 다른 글꼴로 그리면 엉뚱한 글자가 나온다(예: "×100"의 100). 글꼴이 이 PC에 없으면 글자 번호를 원래 글자로
// 풀고 수학·명조 글꼴로 그린다. 자리는 엔진이 놓은 그대로다.
// 글자 번호 표는 rhwp(MIT) src/renderer/equation/hancom_glyphs.rs의 표를 그대로 따른다.
// (이음오피스 studio-plugin/equation-fonts.mjs의 같은 생각을 참고해 새로 썼다.)

const GLYPH_FONTS = /^\s*['"]?(hyhwpeq|hancomeqn)['"]?\s*(,|$)/i;
const FALLBACK = "'Latin Modern Math', 'STIX Two Math', 'Cambria Math', 'Times New Roman', 'Noto Serif', serif";

const GLYPHS = (() => {
  const m = new Map();
  const put = (code, text, italic = false) => m.set(code, { text, italic });
  for (let i = 0; i < 26; i++) {
    put(0xe000 + i, String.fromCharCode(65 + i)); // 기운 대문자: 엔진이 이미 비스듬히(shear) 그린다
    put(0xe0e5 + i, String.fromCharCode(97 + i), true); // 기운 소문자: 글꼴 자체가 기울어 있어 italic로 그린다
  }
  put(0xe03d, '0');
  for (let d = 1; d <= 9; d++) put(0xe033 + d, String(d));
  for (const [code, text] of [
    [0xe053, '.'], [0xe048, '+'], [0xe046, '\u2212'], [0xe047, '='], [0xe04f, ':'], [0xe055, '<'], [0xe056, '>'],
    [0xe052, ','], [0xe044, '('], [0xe045, ')'], [0xe050, "'"], [0xe042, '%'], [0xe067, '\u2211'], [0xe068, '\u220f'],
  ]) put(code, text);
  [...'ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ'].forEach((c, i) => put(0xe085 + i, c));
  [...'αβγδεζηθικλμνξοπρστυφχψω'].forEach((c, i) => put(0xe09d + i, c, true));
  return m;
})();

/** 글자 번호를 원래 글자로. 바뀐 것이 없으면 null. */
export function decodeEquationGlyphs(text) {
  let found = false;
  let italic = false;
  let out = '';
  for (const ch of text) {
    const g = GLYPHS.get(ch.codePointAt(0));
    if (!g) { out += ch; continue; }
    found = true;
    italic ||= g.italic;
    out += g.text;
  }
  return found ? { text: out, italic } : null;
}

const present = new Map();
/** 캔버스에 직접 묻는다: 이 글꼴의 사설 글자 몇 개의 폭이 대체 글꼴과 다르면 이 PC에 있다. */
export function equationFontPresent(family) {
  if (present.has(family)) return present.get(family);
  let ok = false;
  try {
    const c = document.createElement('canvas').getContext('2d');
    const glyphs = ['\ue034', '\ue0e5', '\ue0ed', '\ue0f1', '\ue047'];
    const widths = (font) => { c.font = font; return glyphs.map((g) => c.measureText(g).width).join(','); };
    ok = widths(`64px "${family}", monospace`) !== widths('64px monospace')
      || widths(`64px "${family}", serif`) !== widths('64px serif');
  } catch { ok = false; }
  present.set(family, ok);
  return ok;
}

/** 이 PC에 한컴 수식 글꼴이 없으면, SVG 안 수식 글자를 원래 글자와 대체 글꼴로 바꾼다. */
export function equationFallback(svg, isPresent = equationFontPresent) {
  if (!/font-family="(?:&apos;|')?(?:HyhwpEQ|HancomEQN)/i.test(svg)) return svg;
  return svg.replace(/<text\b([^>]*)>([^<]*)<\/text>/g, (whole, attrs, body) => {
    const fam = /font-family="([^"]*)"/.exec(attrs);
    if (!fam) return whole;
    const famText = fam[1].replace(/&apos;|&quot;/g, "'");
    const m = GLYPH_FONTS.exec(famText);
    if (!m) return whole;
    const family = /hancomeqn/i.test(m[1]) ? 'HancomEQN' : 'HyhwpEQ';
    if (isPresent(family)) return whole;
    const d = decodeEquationGlyphs(body);
    if (!d) return whole;
    let a = attrs.replace(/font-family="[^"]*"/, `font-family="${FALLBACK.replace(/'/g, '&apos;')}"`);
    if (d.italic && !/font-style=/.test(a)) a += ' font-style="italic"';
    return `<text${a}>${d.text}</text>`;
  });
}
