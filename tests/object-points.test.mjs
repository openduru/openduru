// 끌어서 돌리기, 자유선, 점 고치기, 연결선, 그림 자르기의 셈과 저장
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { DocOps } from '../src/edit/doc-ops.js';
import { addShape } from '../src/edit/page-ops.js';
import { angleTo, cropOf, cropTo, dropPoint, followLinks, innerSize, isClosed, link, movePoint, nearSegment, nearSite, pointsOf, setEnds, setPoints, simplify } from '../src/edit/object-points.js';
import { firstLook, forgetLook, rememberLook } from '../src/edit/shape-first.js';

globalThis.measureTextWidth = (font, text) => { const px = Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]); let w = 0; for (const c of text) w += c.charCodeAt(0) > 0x2e80 ? px : px * 0.55; return w; };
const dir = process.env.OD_PKG || createRequire(import.meta.url).resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const engine = await import(pathToFileURL(`${dir}/rhwp.js`).href);
await engine.default({ module_or_path: fs.readFileSync(`${dir}/rhwp_bg.wasm`) });
const parse = (s) => (typeof s === 'string' ? JSON.parse(s) : s);
const HERE = { sec: 0, para: 0, off: 0, cell: null };
const fresh = () => { const doc = engine.HwpDocument.createEmpty(); doc.createBlankDocument(); const ops = new DocOps(doc); ops.insert(HERE, '도형'); return ops; };
const props = (ops) => (o) => parse(ops.doc.getShapeProperties(o.sec, o.para, o.ctrl));
const set = (ops) => (o, v) => ops.doc.setShapeProperties(o.sec, o.para, o.ctrl, JSON.stringify(v));
const list = (ops, page = 0) => parse(ops.doc.getPageControlLayout(page)).controls.map((c) => ({ kind: c.type, sec: c.secIdx, para: c.paraIdx, ctrl: c.controlIdx, path: null, page, x: c.x, y: c.y, w: c.w, h: c.h, ...(c.x1 !== undefined && { ends: [{ x: c.x1, y: c.y1 }, { x: c.x2, y: c.y2 }] }) }));
const near = (a, b, msg, by = 1.5) => assert.ok(Math.abs(a - b) <= by, `${msg}: ${a} ≈ ${b}`);

test('각도는 위가 0이고 Shift는 15도씩', () => {
  const o = { x: 0, y: 0, w: 100, h: 100 };
  assert.equal(angleTo(o, 50, -20), 0); assert.equal(angleTo(o, 200, 50), 90); assert.equal(angleTo(o, -50, 50), 270);
  assert.equal(angleTo(o, 70, -20, 15), 15);
});
test('돌린 그림의 겉 상자에서 제 크기를 되찾는다', () => {
  for (const deg of [0, 20, 44, 45, 46, 90, 135, 200, 330]) {
    const r = (deg * Math.PI) / 180, c = Math.abs(Math.cos(r)), s = Math.abs(Math.sin(r)), v = innerSize(200 * c + 100 * s, 200 * s + 100 * c, deg, 2);
    near(v.w, 200, `${deg}도 너비`, 0.01); near(v.h, 100, `${deg}도 높이`, 0.01);
  }
});
test('자유선은 굽은 곳만 남기고 두 끝은 지킨다', () => {
  const straight = Array.from({ length: 50 }, (_, i) => ({ x: i, y: 0 })), bent = [...straight, ...Array.from({ length: 50 }, (_, i) => ({ x: 50, y: i }))];
  assert.equal(simplify(straight).length, 2);
  const s = simplify(bent); assert.equal(s.length, 3); assert.deepEqual(s.at(-1), bent.at(-1));
});
test('점 옮기기·지우기는 닫힌 도형의 첫 점과 끝 점을 함께 다룬다', () => {
  const sq = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]].map(([x, y]) => ({ x, y }));
  assert.ok(isClosed(sq));
  const m = movePoint(sq, 0, { x: -5, y: 0 }); assert.deepEqual(m[0], m[4]); assert.ok(isClosed(m));
  assert.ok(isClosed(dropPoint(sq, 0))); assert.equal(dropPoint(sq, 0).length, 4);
  assert.equal(dropPoint(dropPoint(sq, 1), 1), null);
  assert.equal(nearSegment(sq, 5, 1).i, 0);
});
test('연결 자리는 가까운 변의 가운데', () => {
  const o = { x: 0, y: 0, w: 100, h: 50 };
  assert.equal(nearSite([o], 98, 26, 5).at, 1); assert.equal(nearSite([o], 50, 60, 12).at, 2); assert.equal(nearSite([o], 300, 60, 12), null);
});
test('그림 자르기는 그림의 배율을 지키고, 되살릴 수 있다', () => {
  const P = { originalWidth: 1000, originalHeight: 500, cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 }, o = { x: 10, y: 10, w: 200, h: 100 };
  const c = cropTo(P, o, { x: 60, y: 10, w: 150, h: 100 });
  assert.equal(c.props.cropLeft, 250); assert.equal(c.at.w, 150);
  const back = cropTo({ ...P, ...c.props }, c.at, { x: -100, y: 10, w: 310, h: 100 });
  assert.equal(back.props.cropLeft, 0); near(back.at.w, 200, '되살린 너비', 0.5);
  assert.equal(cropOf({ ...P, cropTop: 250 }).Top, 0.5);
  assert.equal(cropTo(P, o, { x: 60, y: 10, w: 1, h: 100 }), null);
});
test('새 도형의 처음 모양: 그림 채우기와 선 도형의 채우기는 빼고 적는다', () => {
  const m = new Map(), store = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
  assert.equal(firstLook('rectangle', store), null);
  rememberLook({ lineType: 2, borderColor: 255, fillType: 'solid', fillBgColor: 1, width: 9 }, store);
  assert.deepEqual(firstLook('rectangle', store), { lineType: 2, borderColor: 255, fillType: 'solid', fillBgColor: 1 });
  assert.deepEqual(firstLook('line', store), { lineType: 2, borderColor: 255 });
  forgetLook(store); assert.equal(firstLook('line', store), null);
});
test('다각형의 점을 고치면 저장했다 열어도 같다', () => {
  const ops = fresh();
  addShape(ops, HERE, 'polygon', 7500, 7500, false, { points: [[0, 0], [100, 0], [100, 100], [0, 0]].map(([x, y]) => ({ x, y })) });
  ops.layoutChanged();
  const o = list(ops)[0], pts = pointsOf(ops, o);
  assert.equal(pts.length, 4);
  setPoints(ops, o, movePoint(pts, 1, { x: pts[1].x + 60, y: pts[1].y - 20 })); ops.layoutChanged();
  const now = list(ops)[0], p2 = pointsOf(ops, now);
  near(p2[1].x, pts[1].x + 60, '옮긴 점 x'); near(p2[1].y, pts[1].y - 20, '옮긴 점 y'); near(p2[2].x, pts[2].x, '그대로인 점');
  for (const save of ['exportHwp', 'exportHwpx']) { const again = new DocOps(new engine.HwpDocument(ops.doc[save]())); near(pointsOf(again, list(again)[0])[1].x, p2[1].x, save); }
});
test('연결선은 이은 도형을 옮기면 따라가고, 저장해도 이어져 있다', () => {
  const ops = fresh(), P = props(ops), S = set(ops);
  const a = addShape(ops, HERE, 'rectangle', 7500, 5000), b = addShape(ops, HERE, 'rectangle', 7500, 5000);
  S(b, { horzOffset: 22500, vertOffset: 15000 });
  const c = addShape(ops, HERE, 'connector-straight', 5000, 5000); ops.layoutChanged();
  const find = (r) => list(ops).find((v) => v.ctrl === r.ctrl), A = find(a), B = find(b);
  setEnds(ops, find(c), P(c), { x: A.x + A.w, y: A.y + A.h / 2 }, { x: B.x + B.w / 2, y: B.y }); ops.layoutChanged();
  link(ops, { props: P, set: S }, find(c), { o: A, at: 1 }, { o: B, at: 0 });
  const ends = () => find(c).ends;
  near(ends()[0].x, A.x + A.w, '시작 x'); near(ends()[1].y, B.y, '끝 y');
  S(b, { horzOffset: P(b).horzOffset + 7500 }); ops.layoutChanged(); followLinks(ops, 0, list(ops), P);
  near(ends()[1].x, B.x + B.w / 2 + 100, '따라간 끝 x'); near(ends()[0].x, A.x + A.w, '그대로인 시작 x');
  for (const save of ['exportHwp', 'exportHwpx']) { const doc = new engine.HwpDocument(ops.doc[save]()), q = parse(doc.getShapeProperties(0, c.para, c.ctrl)); assert.ok(q.startSubjectID && q.endSubjectID, save); assert.deepEqual([q.startSubjectIndex, q.endSubjectIndex], [1, 0]); }
  ops.doc.deleteShapeControl(0, b.para, b.ctrl); ops.layoutChanged();
  const line = list(ops).find((v) => v.kind === 'line'); followLinks(ops, 0, list(ops), P);
  assert.equal(P(line).endSubjectID || 0, 0); assert.ok(P(line).startSubjectID);
});

test('개체가 다른 문단으로 옮겨진 직후 옛 자리로 그려도 쪽 그리기가 멈추지 않는다', async () => {
  const { ObjectSelect } = await import('../src/edit/object-select.js');
  const node = () => ({ style: {}, classList: { add() {} } }), old = globalThis.document;
  globalThis.document = { createElement: node };
  try {
    const ops = fresh(), sel = new ObjectSelect({}), made = [];
    sel.attach(ops);
    for (const kind of ['image', 'shape']) {
      sel.sel = { kind, sec: 0, para: 0, ctrl: 7, path: null, page: 0, x: 1, y: 1, w: 10, h: 10 };
      assert.throws(() => sel.propsOf(sel.sel)); // 그 자리에는 개체가 없다
      sel.paint(0, { appendChild: (m) => made.push(m) }, (v) => `${v}%`, { width: 100, height: 100 });
    }
    assert.equal(made.length, 2);
  } finally { globalThis.document = old; }
});
