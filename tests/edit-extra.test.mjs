// 여러 자리 정렬, 일어·간체 바꾸기, 한글로 한자 찾기, 개체 종류 찾기, 개체 모양 담기, 끼워 넣어 셀 붙이기의 셈
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const pkgDir = process.env.RHWP_PKG || createRequire(import.meta.url).resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const { default: init, HwpDocument } = await import(pathToFileURL(pkgDir + 'rhwp.js').href);
const { orderBy, fieldsOf, sortParagraphs, CHANGES, changeText } = await import('../src/edit/text-tools.js');
const { DocOps } = await import('../src/edit/doc-ops.js');
const { findAll, controlKinds, nextControl } = await import('../src/edit/find-ops.js');
const { takeShape, giveShape } = await import('../src/edit/shape-copy.js');
const { Hanja } = await import('../src/edit/hanja-ops.js');
globalThis.measureTextWidth = (font, text) => text.length * Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]);
await init({ module_or_path: fs.readFileSync(pkgDir + 'rhwp_bg.wasm') });

assert.deepEqual(fieldsOf('가,나,,다', ','), ['가', '나', '', '다']); assert.deepEqual(fieldsOf('가,;,나', ',;', true), ['가', '나']); assert.deepEqual(fieldsOf('가 나', '\t'), ['가 나']);
const rows = [['학교', '여자', '12'], ['학교', '남자', '3'], ['가게', '남자', ''], ['학교', '남자', '20']], by = (...s) => s.map(([at, k = 'text', desc = false]) => ({ at, by: k, desc }));
assert.deepEqual(orderBy(rows, by([0], [1], [2, 'number'])), [2, 1, 3, 0]); assert.deepEqual(orderBy(rows, by([0, 'text', true], [2, 'number', true])), [3, 0, 1, 2]); assert.deepEqual(orderBy(rows, by([2, 'number'])), [1, 0, 3, 2], '빈 것은 뒤로');
assert.deepEqual(orderBy([['높이'], ['길이'], ['넓게'], ['가게']], by([0]), { back: true }), [3, 2, 1, 0]);

assert.equal(CHANGES.kata('ひらがな ゔゝ 가A'), 'ヒラガナ ヴヽ 가A'); assert.equal(CHANGES.hira('カタカナー ヴヾヷ'), 'かたかなー ゔゞヷ');

const doc = HwpDocument.createEmpty(); doc.createBlankDocument(); const ops = new DocOps(doc), P = (para, off = 0) => ({ sec: 0, para, off, cell: null });
let p = ops.insert(P(0), '학교,부산,여자\n학교,서울,남자\n가게,서울,남자');
const lines = () => [0, 1, 2].map((i) => ops.text(P(i)));
assert.ok(sortParagraphs(ops, P(0), P(2, 3), { spots: by([1], [3]), cut: ',' })); assert.deepEqual(lines(), ['가게,서울,남자', '학교,서울,남자', '학교,부산,여자']);
assert.equal(changeText(ops, P(0), P(0, 2), (s) => s.replace('가', '나')), 1); assert.equal(ops.text(P(0)).slice(0, 2), '나게');

const d = new Hanja(fs.readFileSync(new URL('../public/hanja/hanja.txt', import.meta.url), 'utf8'));
p = ops.insert(P(2, ops.len(P(2))), ' 學校와 女子');
const read = (t) => { const r = d.toHangul(t); return r.length === t.length ? r : t; };
assert.equal(findAll(ops, { q: '학교' }).length, 2); const hits = findAll(ops, { q: '학교', read }); assert.equal(hits.length, 3); assert.equal(ops.text(hits[2].p, hits[2].p.off, 2), '學校'); assert.equal(findAll(ops, { q: '여자', read }).length, 2);

const r = JSON.parse(doc.createShapeControl(JSON.stringify({ sectionIdx: 0, paraIdx: 1, charOffset: 0, width: 8000, height: 5000, shapeType: 'rectangle' })));
const kinds = controlKinds(ops); assert.ok(kinds.some((k) => k.id === 'gso:사각형' && k.name === '사각형')); assert.equal(nextControl(ops, P(0), 'gso:사각형').para, r.paraIdx);
const S = JSON.parse(doc.getShapeProperties(0, r.paraIdx, r.controlIdx)), all = { line: true, size: true, shadow: true, fill: true, effect: true };
const got = takeShape({ ...S, borderColor: 255 }, { ...all, size: false }, 'shape'); assert.equal(got.borderColor, 255); assert.ok('fillBgColor' in got && 'shadowType' in got && !('width' in got) && !('horzOffset' in got) && !('description' in got));
assert.ok(!('fillBgColor' in giveShape(got, 'image')) && 'borderColor' in giveShape(got, 'image')); assert.ok(!('arrowEnd' in giveShape(got, 'shape')) && 'arrowEnd' in giveShape(got, 'line'));
console.log('편집 더하기 통과');
