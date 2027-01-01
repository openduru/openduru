// 수식과 한자 시험. 저장한 뒤 다시 열어서도 본다.
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const pkgDir = process.env.RHWP_PKG || createRequire(import.meta.url).resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const { default: init, HwpDocument } = await import(pathToFileURL(pkgDir + 'rhwp.js').href);
const { blankBytes } = await import('../src/sample-content.js');
const { DocOps, at } = await import('../src/edit/doc-ops.js');
const E = await import('../src/edit/equation-ops.js'), H = await import('../src/edit/hanja-ops.js');
globalThis.measureTextWidth = (font, text) => { const px = Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]); let w = 0; for (const ch of text) w += ch.charCodeAt(0) > 0x2e80 ? px : px * 0.55; return w; };
await init({ module_or_path: fs.readFileSync(pkgDir + 'rhwp_bg.wasm') });
let pass = 0;
const P = (para, off = 0) => ({ sec: 0, para, off, cell: null });
const ok = (name, got, want = true) => { assert.deepEqual(got === undefined ? null : got, want, name); pass++; };

// ---------------- 한자 ----------------
const d = new H.Hanja(fs.readFileSync(new URL('../public/hanja/hanja.txt', import.meta.url), 'utf8'));
ok('국가', d.lookup('국가').map((x) => x.h).includes('國家'));
ok('집 가', d.lookup('가').find((x) => x.h === '家').t, '집 가');
ok('두음법칙', ['녀', '로', '량', '국', '니', '래'].map(H.initialSound), ['여', '노', '양', '국', '이', '내']);
ok('한글로', ['國家', '女子', '男女', '家', '老人', '學校生活'].map((s) => d.toHangul(s)), ['국가', '여자', '남녀', '가', '노인', '학교생활']);
ok('소리 여럿', d.sounds('金', true), ['금', '김']);
ok('새김', d.byMeaning('집가').map((x) => x.h).includes('家'));
ok('소리로 찾기', d.byMeaning('학').map((x) => x.h).includes('學'));
ok('완성형', [H.isKs('家'), H.isKs('㐀')], [true, false]);
ok('커서 앞 낱말', H.wordsAt(d, '우리 국가는', 5).words[0], [3, 5]);
ok('가운데 커서', H.wordsAt(d, '국가', 1).words.map((w) => w.join()), ['0,2', '0,1']);
ok('한자 앞', H.wordsAt(d, '이 國家는', 4), { kind: 'han', words: [[2, 4]] });
ok('바꿀 것 없음', H.wordsAt(d, 'abc', 2), null);
ok('차례로', [H.nextWord(d, '우리 학교 생활', 0, 8), H.nextWord(d, '우리 학교 생활', 5, 8)], [[0, 2], [6, 8]]);

for (const ext of ['hwpx', 'hwp']) {
  const doc = new HwpDocument(blankBytes(HwpDocument, ext)), ops = new DocOps(doc);
  ops.insert(P(0), '우리 국가는 큰 학교');
  ops.applyChar(P(0, 3), P(0, 5), { bold: true });
  let c = H.swapText(ops, P(0), 3, 5, '國家(국가)');
  ok(`${ext} 한자`, [ops.text(P(0)), c.off, ops.charProps(P(0, 7)).bold, ops.charProps(P(0, 11)).bold], ['우리 國家(국가)는 큰 학교', 9, true, false]);
  ok(`${ext} 한글로`, [H.allToHangul(ops, d, P(0, 0), P(0, ops.len(P(0)))), ops.text(P(0))], [1, '우리 국가(국가)는 큰 학교']);

  // ---------------- 수식 ----------------
  c = E.addEquation(ops, P(0, 2), { script: '1 over 2', fontSize: 1200, color: '#ff0000' });
  ok(`${ext} 넣은 뒤`, c.off, 3);
  c = E.addEquation(ops, c, { script: 'x ^{2}' });
  const got = () => E.equations(ops, P(0)).map((e) => [e.offset, e.script, e.fontSize, E.fromColor(e.color)]);
  ok(`${ext} 두 수식`, got(), [[2, '1 over 2', 1200, '#ff0000'], [3, 'x ^{2}', 1000, '#000000']]);
  ok(`${ext} 앞뒤`, [E.equationAt(ops, P(0, 3)).offset, E.equationAt(ops, P(0, 3), 1).offset, E.equationAt(ops, P(0, 9))], [2, 3, null]);
  E.setEquation(ops, P(0), E.equationAt(ops, P(0, 4)).control, { script: 'sqrt {y}', fontSize: 1000, color: '#0000ff' });
  ok(`${ext} 고침`, got()[1], [3, 'sqrt {y}', 1000, '#0000ff']);
  // 표 칸 안: 둘을 넣고 뒤의 것만 고친다
  const t = ops.table(ops.split(P(0, ops.len(P(0)))), 2, 2);
  c = ops.insert(t, '값 '); c = E.addEquation(ops, c, { script: 'a' }); c = E.addEquation(ops, c, { script: 'b over c' }); c = ops.insert(c, ' 끝');
  const inCell = (o, p) => E.equations(o, p).map((e) => [e.offset, e.script]);
  ok(`${ext} 칸 안`, inCell(ops, t), [[2, 'a'], [3, 'b over c']]);
  E.setEquation(ops, t, E.equationAt(ops, at(t, t.para, 4)).control, { script: 'sum _{i=1} ^{n} i', fontSize: 1400, color: '#000000' });
  ok(`${ext} 칸 안 고침`, inCell(ops, t), [[2, 'a'], [3, 'sum _{i=1} ^{n} i']]);
  const back = new DocOps(new HwpDocument(new Uint8Array(ext === 'hwp' ? doc.exportHwp() : doc.exportHwpx())));
  ok(`${ext} 다시 열기`, [E.equations(back, P(0)).map((e) => e.script), inCell(back, t), back.text(t)], [['1 over 2', 'sqrt {y}'], [[2, 'a'], [3, 'sum _{i=1} ^{n} i']], ops.text(t)]);
  if (process.env.OUT) fs.writeFileSync(`${process.env.OUT}/eq.${ext}`, ext === 'hwp' ? doc.exportHwp() : doc.exportHwpx());
  if (process.env.OUT) fs.writeFileSync(`${process.env.OUT}/eq-${ext}.svg`, doc.renderPageSvg(0));
  if (ext === 'hwp') for (const [name, list] of E.PALETTE) for (const [n, , look] of list) assert.match(E.preview(ops, look, 1000, '#000000'), /<svg[\s\S]*<(text|path|line)/, `${name} ${n}`);
}
ok('도구 넣기', E.putTool('x + ', 4, 4, '{} over {}'), ['x + {} over {}', 5]);
ok('고른 글 담기', E.putTool('x + y', 0, 5, 'sqrt {}'), ['sqrt {x + y}', 12]);
ok('첨자', E.putTool('x', 1, 1, '^{}'), ['x^{}', 3]);
ok('다음 빈칸', E.nextHole('{} over {}', 1), 9);
console.log(`수식·한자 ${pass}개 통과`);
