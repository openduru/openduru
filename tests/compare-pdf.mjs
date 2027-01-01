// 정품 비교 시험 (클린룸): 정품 한글로 저장한 PDF와 오픈두루(rhwp)의 쪽 나눔을 글자로 비교한다.
// tests/fixtures/real/ 에서 같은 이름의 .hwp(x)와 .pdf 짝을 찾아,
//  1) 쪽 수가 같은지
//  2) 오픈두루 쪽마다 그 글이 정품의 같은 쪽에 있는지(글자쌍 기준)
// 를 본다. 쪽이 하나 밀리면 그 뒤 모든 쪽의 점수가 떨어지므로 쪽 나눔 차이를 바로 찾는다.
// 실행: node tests/compare-pdf.mjs            (기준 미달이면 실패)
//       node tests/compare-pdf.mjs --report   (쪽별 점수만 출력)
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const pkgDir = require.resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const { default: init, HwpDocument } = await import(pathToFileURL(pkgDir + 'rhwp.js').href);
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');

globalThis.measureTextWidth = (font, text) => {
  const px = Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]);
  let w = 0; for (const ch of text) w += ch.charCodeAt(0) > 0x2e80 ? px : px * 0.55; return w;
};
await init({ module_or_path: fs.readFileSync(pkgDir + 'rhwp_bg.wasm') });

const REPORT = process.argv.includes('--report');
const MIN_PAGE_SCORE = 0.8; // 쪽마다 최소 글 겹침
const dir = path.join(path.dirname(new URL(import.meta.url).pathname), 'fixtures', 'real');
const norm = (s) => s.replace(/[\s\u00a0\r\n]+/g, '').replace(/[·∙•‧ㆍ]/g, '·');
const grams = (s) => { const m = new Set(); for (let i = 0; i + 1 < s.length; i++) m.add(s.slice(i, i + 2)); return m; };
// 오픈두루 쪽 글의 글자쌍 중 정품 같은 쪽에도 있는 비율.
// 정품 PDF는 그림자 글자를 여러 번 넣거나 순서를 바꿔 담기도 해서, 순서·횟수는 보지 않는다.
function score(ours, theirs) {
  const A = grams(norm(ours)), B = grams(norm(theirs));
  if (!A.size) return B.size ? 0 : 1;
  let hit = 0;
  for (const g of A) if (B.has(g)) hit++;
  return hit / A.size;
}

let failures = 0, pairs = 0;
if (!fs.existsSync(dir)) { console.log('비교할 정답 PDF가 없어 건너뜀'); process.exit(0); }
for (const f of fs.readdirSync(dir).filter((x) => /\.hwpx?$/i.test(x))) {
  const pdfPath = path.join(dir, f.replace(/\.hwpx?$/i, '.pdf'));
  if (!fs.existsSync(pdfPath)) continue;
  pairs++;
  const sidecar = path.join(dir, f.replace(/\.hwpx?$/i, '.compare.json'));
  const ignore = new Set(fs.existsSync(sidecar) ? JSON.parse(fs.readFileSync(sidecar, 'utf8')).ignorePages || [] : []);
  const doc = new HwpDocument(new Uint8Array(fs.readFileSync(path.join(dir, f))));
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(pdfPath)) }).promise;
  const ours = doc.pageCount();
  const theirs = pdf.numPages;
  console.log(`${f}: 정품 ${theirs}쪽, 오픈두루 ${ours}쪽`);
  const n = Math.max(ours, theirs);
  const low = [];
  for (let i = 0; i < n; i++) {
    // 표·글상자 안 글까지 모두 담은 그려진 글 조각을 쓴다(getPageText는 본문만 준다)
    const a = i < ours ? JSON.parse(doc.getPageTextLayout(i)).runs.map((r) => r.text).join('') : '';
    let b = '';
    if (i < theirs) {
      const tc = await (await pdf.getPage(i + 1)).getTextContent();
      b = tc.items.map((it) => it.str).join('');
    }
    // 내용이 거의 없는 쪽(빈 쪽, 쪽 번호만)은 비교하지 않는다
    if (norm(a).length < 8 && norm(b).length < 8) continue;
    if (ignore.has(i + 1)) continue;
    const s = score(a, b);
    if (REPORT || s < MIN_PAGE_SCORE) console.log(`  ${i + 1}쪽 ${(s * 100).toFixed(0)}%`);
    if (s < MIN_PAGE_SCORE) low.push(i + 1);
  }
  if (low.length) { failures++; console.log(`  ✗ 글이 크게 다른 쪽: ${low.join(', ')}`); }
  else console.log('  ✓ 내용이 있는 모든 쪽의 글이 정품과 같은 쪽에 있음');
  if (ours !== theirs) console.log(`  ! 쪽 수 차이 ${theirs - ours} (빈 쪽 차이일 수 있음)`);
}
if (!pairs) console.log('비교할 정답 PDF가 없어 건너뜀');
process.exit(failures && !REPORT ? 1 : 0);
