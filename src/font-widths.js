// 엔진의 폭 표에 없는 글꼴은 이 창에서 그 글꼴로 잰 폭을 엔진에 알려 준다.
// 알려 주지 않으면 엔진은 영문을 모두 반 칸으로 잡고 그 폭에 맞춰 그려서, M은 눌리고 I는 두꺼운 기둥이 된다.
// 글꼴(대체 글꼴 포함)을 모두 불러온 뒤에 부른다. 잰 폭은 창을 닫을 때까지 엔진이 기억한다.

/** 잴 글자: 라틴 글자, 문장 부호, 자주 쓰는 기호. 한글은 '가'의 폭을 모든 글자에 쓴다 */
const RANGES = [[0x20, 0x7e], [0xa1, 0xff], [0x2010, 0x2027], [0x2030, 0x203b]];

function widths(ctx, chain, weight) {
  ctx.font = `${weight} 1000px ${chain}`;
  const w = (c) => Math.max(0, Math.min(8000, Math.round(ctx.measureText(c).width)));
  return { ranges: RANGES.map(([a, b]) => [a, Array.from({ length: b - a + 1 }, (_, i) => w(String.fromCharCode(a + i)))]), hangul: w('가') };
}

/** names 가운데 엔진이 폭을 모르는 글꼴을 재어 등록한다. 새로 등록한 이름들 */
export function registerWidths(HwpDocument, names) {
  const done = [];
  if (typeof document === 'undefined') return done; // 시험(node)에는 잴 화면이 없다
  let ctx = null;
  for (const name of new Set(names)) {
    const chain = name && HwpDocument.fontChainWithoutWidths?.(name);
    if (!chain) continue;
    ctx ||= document.createElement('canvas').getContext('2d');
    const regular = widths(ctx, chain, 'normal'), bold = widths(ctx, chain, 'bold');
    // 굵은 모양이 따로 없는 글꼴은 폭이 같다. 그때는 굵게 표를 주지 않아 정품처럼 획만 덧그린다.
    const own = JSON.stringify(bold.ranges) !== JSON.stringify(regular.ranges);
    if (HwpDocument.registerFontWidths(JSON.stringify({ name, regular: regular.ranges, bold: own ? bold.ranges : null, hangul: regular.hangul }))) done.push(name);
  }
  return done;
}
