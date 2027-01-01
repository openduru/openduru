// 스타일 옮기기·스타일마당, 그림 글머리표, 문단 띠, 최소 공백과 글꼴 빈칸
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { DocOps } from '../src/edit/doc-ops.js';
import * as F from '../src/edit/format-ops.js';
import * as S from '../src/edit/style-sets.js';
import { BANDS, addBand } from '../src/edit/band.js';
import { blankBytes } from '../src/sample-content.js';

globalThis.measureTextWidth = (font, text) => { const px = Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]); let w = 0; for (const c of text) w += c.charCodeAt(0) > 0x2e80 ? px : px * 0.55; return w; };
const dir = process.env.OD_PKG || createRequire(import.meta.url).resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const engine = await import(pathToFileURL(`${dir}/rhwp.js`).href), { HwpDocument } = engine;
await engine.default({ module_or_path: fs.readFileSync(`${dir}/rhwp_bg.wasm`) });
const HERE = { sec: 0, para: 0, off: 0, cell: null }, PNG = fs.readFileSync(new URL('../src-tauri/icons/32x32.png', import.meta.url));
const fresh = () => new DocOps(new HwpDocument(blankBytes(HwpDocument, 'hwpx')));
const again = (ops) => ['exportHwp', 'exportHwpx'].map((k) => [k, new DocOps(new HwpDocument(ops.doc[k]()))]);
const save = (name, ops) => { if (process.env.OUT) for (const k of ['hwp', 'hwpx']) fs.writeFileSync(`${process.env.OUT}/${name}.${k}`, k === 'hwp' ? ops.doc.exportHwp() : ops.doc.exportHwpx()); };
const named = (ops, n) => ops.styles().find((s) => s.name === n);

test('스타일마당은 바탕글·본문·개요만 바꾸고 글꼴은 그대로 둔다', () => {
  const ops = fresh(), font = F.styleDetail(ops, named(ops, '개요 1').id).charProps.fontFamilies;
  for (const set of S.SETS) assert.equal(S.wearSet(ops, set), 6, set.name);
  S.wearSet(ops, S.SETS[1]); save('sets', ops);
  for (const [k, o] of again(ops)) { const d = F.styleDetail(o, named(o, '개요 1').id); assert.equal(d.charProps.fontSize, 1600, k); assert.equal(d.paraProps.spacingBefore, 1400); assert.deepEqual(d.charProps.fontFamilies, font); assert.equal(d.paraProps.headType, 'Outline'); }
});
test('스타일을 파일로 내보내 다른 문서에 가져온다', () => {
  const a = fresh(), b = fresh(); S.wearSet(a, S.SETS[3]);
  F.createStyle(a, { name: '자람 제목', next: named(a, '본문').id }, { fontName: '함초롬돋움', fontSize: 2000, bold: true }, { alignment: 'center' });
  const items = S.stylesFromFile(S.stylesToFile(S.takeStyles(a))), n = b.styles().length;
  assert.deepEqual(S.giveStyles(b, items, 'keep'), { added: 1, changed: 0 }); assert.equal(b.styles().length, n + 1);
  const s = named(b, '자람 제목'), d = F.styleDetail(b, s.id); assert.equal(d.charProps.fontSize, 2000); assert.equal(d.paraProps.alignment, 'center'); assert.equal(d.charProps.fontFamily, '함초롬돋움'); assert.equal(s.nextStyleId, named(b, '본문').id);
  S.giveStyles(b, items, 'change'); assert.equal(F.styleDetail(b, named(b, '개요 1').id).charProps.fontSize, 1800);
  assert.throws(() => S.stylesFromFile(new TextEncoder().encode('{"a":1}'))); assert.throws(() => S.stylesFromFile(new Uint8Array([1, 2])));
});
test('스타일 차례를 바꿔도 그 스타일을 쓴 문단은 그대로다', () => {
  const ops = fresh(), p = ops.insert(HERE, '개요 문단'), id = named(ops, '개요 2').id; ops.applyStyle(p, p, id);
  assert.ok(ops.doc.moveStyle(id, 1)); assert.equal(named(ops, '개요 2').id, 1); assert.equal(ops.doc.moveStyle(0, 3), false, '바탕글은 옮기지 않는다');
  for (const [k, o] of again(ops)) { assert.equal(o.styleAt(HERE).name, '개요 2', k); assert.ok(o.styles().every((s) => s.type === 1 || s.nextStyleId < o.styles().length)); }
});
test('그림 글머리표를 넣어도 같은 글자 글머리표와 섞이지 않는다', () => {
  const ops = fresh(), p = ops.insert(HERE, '그림 글머리표'), id = F.pictureBullet(ops, PNG, 'png'); F.setHead(ops, p, p, { type: 'Bullet', id }); save('bullet', ops);
  for (const c of F.BULLETS) assert.notEqual(F.bulletId(ops, c), id);
  for (const [k, o] of again(ops)) assert.match(o.doc.renderPageSvg(0), /<image /, k);
});
test('문단 띠는 글 너비만 한 선 하나로 들어가고 다음 문단이 이어진다', () => {
  const ops = fresh(); let p = ops.insert(HERE, '위 문단');
  for (const [i, b] of BANDS.entries()) { p = addBand(ops, p, b, 42520, i % 2 ? 50 : 100); p = ops.insert(p, b[0]); assert.equal(ops.paraProps(p).alignment, ops.paraProps(HERE).alignment, '띠의 정렬이 다음 글로 이어지지 않는다'); } save('band', ops);
  for (const [k, o] of again(ops)) { const l = JSON.parse(o.doc.getPageControlLayout(0)).controls; assert.equal(l.length, BANDS.length, k); assert.ok(l.every((c) => JSON.parse(o.doc.getShapeProperties(c.secIdx ?? 0, c.paraIdx, c.controlIdx)).height > 0), '높이 0인 선은 정품이 그리지 않는다'); assert.ok(Math.abs(l[0].w * 75 - 42520) < 80, `${l[0].w}`); assert.equal(o.text({ ...HERE, para: o.doc.getParagraphCount(0) - 1 }), '네모 끝'); }
});
test('최소 공백과 글꼴에 어울리는 빈칸이 저장된다', () => {
  const ops = fresh(), p = ops.insert(HERE, '낱말 사이'); ops.applyPara(HERE, p, { condense: 30 }); ops.applyChar(HERE, p, { useFontSpace: true });
  for (const [k, o] of again(ops)) { assert.equal(o.paraProps(HERE).condense, 30, k); assert.equal(o.charProps(HERE).useFontSpace, true, k); }
});
