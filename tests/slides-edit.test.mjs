// 파워포인트 고치기: 글, 모양, 도형, 표, 슬라이드, 되돌리기, 저장한 파일의 속, 화면에서 누른 자리
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import init, { Deck } from '../vendor/openduru-slides/slides.js';
import { serve } from '../src/slides/jobs.js';
import { DeckSession } from '../src/slides/session.js';
import { BULLETS, DeckEditor, newCells } from '../src/slides/editor.js';
import { cellsOf, measuredFont } from '../src/slides/metrics.js';
import { angleTo, caretAt, corners, editBoxes, EMU, frameOf, inside, lookAt, marksOf, pickAt, placeAt, placed, rectOf, resize, snapMove, stepText } from '../src/slides/shapes.js';
import { readZip } from '../src/tools/zip.js';

await init({ module_or_path: fs.readFileSync('vendor/openduru-slides/slides_bg.wasm') });
const widths = JSON.parse(fs.readFileSync('src/slides/widths.json', 'utf8')), g = createCanvas(8, 8).getContext('2d');
const spawn = () => { const run = serve(Deck); return { ask: async (op, args) => run(op, args), close() {} }; };
const fontList = (names, cells) => { const list = []; for (const n of names) for (const [b, i] of [[false, false], [true, false], [false, true], [true, true]]) list.push([n, b, i, measuredFont(g, n, b, i, false, widths, cells), false]); list.push(['맑은 고딕', false, false, list.at(-4)[3], true]); return list; };
/** 화면 없는 어댑터: SlidesAdapter가 고치기에 내주는 것만 */
async function open(name, make = spawn) {
  const bytes = new Uint8Array(fs.readFileSync(`tests/fixtures/office/pptx/${name}`)), session = new DeckSession(make), r = await session.open(bytes.slice()), names = [...new Set([...r.fonts, '맑은 고딕'])], cells = cellsOf(r.text);
  await session.fonts(fontList(names, cells)); const seen = [], told = [], a = { session, slides: r.deck.slides, size: { width: r.deck.widthEmu / EMU, height: r.deck.heightEmu / EMU }, dirty: false, edits: 0, forget() {}, swap: async (next) => { if (next !== session) await next.fonts(a.session.given); a.session = next; await a.reread(); }, reread: async () => { a.slides = (await a.session.call('snapshot')).slides; }, learn: async (t) => { if (newCells(t, cells)) await session.fonts(fontList(names, cells)); } };
  const ed = new DeckEditor(a, { onChange: (c) => seen.push(c), onBad: (m) => told.push(m) }); return { a, ed, session, seen, told, bytes, draw: (i = 0) => session.draw(i) };
}
const words = async (s, story) => (await s.call('story', { story })).paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('¶');
const parts = async (b) => new Map((await readZip(b)).map((e) => [e.name, Buffer.from(e.data).toString('utf8')]));

test('글을 갈아 넣으면 옆 글자의 모양을 따르고, 문단을 넘어 지우고, 줄과 문단을 나눈다', async () => {
  const { a, ed, session } = await open('03-bullets.pptx'), story = a.slides[0].shapes.at(-1).textStories[0].id;
  const r = await ed.type(0, story, 2, 15, '가나\n다\u000b라😀'); assert.equal(r.at, 10); assert.equal(r.style.fontFamily, '맑은 고딕'); assert.equal((await words(session, story)).slice(0, 15), '첫 가나¶다\n라😀중항목 가');
  await ed.type(0, story, 10, 10, 'ㅎ'); await ed.type(0, story, 10, 11, '한', {}, true); await ed.type(0, story, 11, 11, '글', {}, true); assert.match(await words(session, story), /라😀한글중/); // 짜는 대로 넣은 것이 되돌리기 하나
  assert.equal(await ed.undo(), 0); assert.match(await words(session, story), /라😀중항목/); await ed.undo(); assert.match(await words(session, story), /^첫 번째 가상 대항목¶하위 중항목 가¶/); assert.equal(await ed.undo(), null); assert.equal(ed.canUndo, false);
  await ed.redo(); const xml = (await parts(await session.save())).get('ppt/slides/slide1.xml'); assert.match(xml, /<a:t>다<\/a:t><\/a:r><a:br>/); assert.match(xml, /buAutoNum type="arabicPeriod"\/><\/a:pPr><a:r><a:rPr[^>]*><a:solidFill><a:srgbClr val="222222"/); // 번호와 색이 새 문단에도
});
test('빈 문단에 치면 앞 글자의 모양을 이어 쓰고, 눌러 둔 모양을 입힌다', async () => {
  const { a, ed, session } = await open('01-text.pptx'), story = a.slides[0].shapes[0].textStories[0].id, end = a.slides[0].shapes[0].textStories[0].length - 1;
  const r = await ed.type(0, story, end, end, '\n'), q = await ed.type(0, story, r.at, r.at, '끝', { like: r.style, style: { bold: false } }, true); assert.equal(q.style.fontSizePt, 36); const last = (await session.call('story', { story })).paragraphs.at(-1).runs[0]; assert.deepEqual([last.text, last.style.fontSizePt, last.style.bold, last.style.color], ['끝', 36, false, '#183060']);
});
test('안 되는 일은 묶음을 통째로 되돌리고 까닭을 우리말로 알린다', async () => {
  const { a, ed, session } = await open('07-table.pptx'), slide = a.slides[0].id, [title, table] = a.slides[0].shapes, story = title.textStories[0].id, was = await words(session, story);
  await assert.rejects(ed.do(0, [['type', { story, from: 0, to: 1, text: 'X' }], ['addRow', { slide, shape: table.id, at: 0 }]]), /합친 칸/); assert.equal(await words(session, story), was); assert.equal(a.dirty, false); assert.deepEqual(await session.call('canUndo'), [false, true]);
  await ed.type(0, `story:${table.id}:table:1:1`, 0, 0, '고친 '); assert.equal(await words(session, `story:${table.id}:table:1:1`), '고친 가상 물품 A');
});
test('도형: 옮기고, 칠하고, 넣고, 차례를 바꾸고, 지운다. 다른 부분은 그대로 저장된다', async () => {
  const { a, ed, session, bytes, seen, told } = await open('06-shapes.pptx'), slide = a.slides[0].id, one = a.slides[0].shapes[1], n = a.slides[0].shapes.length;
  await ed.do(0, [['rect', { slide, shape: one.id, rect: rectOf({ ...frameOf(one), x: 10, w: 300 }) }], ['fill', { slide, shape: one.id, color: '#ff0000' }], ['rotate', { slide, shape: one.id, degrees: 30 }], ['stroke', { slide, shape: one.id, stroke: { color: '#00ff00', widthPt: 3 } }]]);
  let s = a.slides[0].shapes[1]; assert.deepEqual([frameOf(s).x, frameOf(s).w, s.rotationDeg, s.resolvedFillColor], [10, 300, 30, '#FF0000']); assert.deepEqual(seen.at(-1), { slides: [0], order: false });
  const [{ shapeId }] = await ed.do(0, [['addShape', { slide, draft: { name: '새 도형', geometry: 'star5', rect: { x: 0, y: 0, width: 900000, height: 900000 }, fill: '#123456', text: '', style: { color: '#ffffff' }, textAnchor: 'ctr' } }]]); await ed.type(0, `story:${shapeId}:0`, 0, 0, '별'); await ed.do(0, [['order', { slide, shape: shapeId, to: 'back' }]]); assert.equal(a.slides[0].shapes[0].id, shapeId);
  const png = createCanvas(4, 4).toBuffer('image/png').toString('base64'); await ed.do(0, [['addPicture', { slide, draft: { name: '그림', rect: { x: 0, y: 0, width: 95250, height: 95250 }, contentType: 'image/png', mediaBase64: png } }]]); await ed.do(0, [['removeShape', { slide, shape: a.slides[0].shapes.find((x) => x.name === '원_그림자').id }]]); assert.equal(a.slides[0].shapes.length, n + 1);
  const x = await parts(bytes), y = await parts(await session.save()), xml = y.get('ppt/slides/slide1.xml'); assert.deepEqual([...x.keys()].filter((k) => !y.has(k)), []); assert.deepEqual([...x].filter(([k, d]) => y.get(k) !== d).map(([k]) => k).filter((k) => !/^(\[Content_Types\]\.xml|ppt\/slides\/(_rels\/)?slide1\.xml(\.rels)?)$/.test(k)), []); assert.match(xml, /prst="star5"/); assert.match(xml, /<p:pic>/); assert.doesNotMatch(xml, /원_그림자/); assert.deepEqual(told, []);
});
test('슬라이드: 넣고, 복제하고, 옮기고, 지우고, 되돌린다', async () => {
  const { a, ed, session, seen } = await open('10-chart.pptx'), ids = a.slides.map((s) => s.id), layout = (await session.call('layouts')).find((l) => l.layoutType === 'obj').partPath;
  await ed.do(0, [['addSlide', { at: 1, layout }]], { order: true }); assert.equal(a.slides.length, 4); assert.deepEqual(a.slides[1].shapes.map((s) => s.placeholder.placeholderType).slice(0, 1), ['title']); assert.deepEqual(seen.at(-1), { slides: null, order: true });
  await ed.do(0, [['copySlide', { slide: ids[0], at: 1 }]], { order: true }); await ed.do(0, [['moveSlide', { slide: ids[0], at: 4 }]], { order: true }); assert.equal(a.slides.at(-1).id, ids[0]); await ed.do(0, [['deleteSlide', { slide: ids[1] }]], { order: true }); assert.equal(a.slides.length, 4);
  const again = await new DeckSession(spawn).open(await session.save()); assert.equal(again.deck.slides.length, 4); for (let i = 0; i < 4; i++) await ed.undo(); assert.deepEqual(a.slides.map((s) => s.id), ids); assert.equal(await ed.undo(), null);
});
test('엔진이 멈춰도 고친 것과 되돌린 것이 그대로 살아난다', async () => {
  let boom = false; const { a, ed, session } = await open('01-text.pptx', () => { const run = serve(Deck); return { ask: async (op, args) => { if (boom) { boom = false; throw Object.assign(new Error('멈춤'), { code: 'crash' }); } return run(op, args); }, close() {} }; }), story = a.slides[0].shapes[0].textStories[0].id;
  await ed.type(0, story, 0, 0, '하나 '); await ed.type(0, story, 3, 3, '둘 '); await ed.undo(); await ed.settle(); boom = true; await ed.type(0, story, 3, 3, '셋 '); assert.match(await words(session, story), /^하나 셋 가상/); await ed.undo(); assert.match(await words(session, story), /^하나 가상/);
});
test('저장이 안 되는 문서면 처음 고칠 때 알리고 되돌린다', async () => {
  const { a, ed, session, told } = await open('01-text.pptx'), story = a.slides[0].shapes[0].textStories[0].id; session.save = async () => { throw new Error('안 됨'); };
  await ed.type(0, story, 0, 0, '하나 '); await ed.settle(); assert.match(told[0], /보기만/); assert.equal(a.dirty, false); assert.match(await words(session, story), /^가상/);
});
test('처음 치는 글자는 폭을 다시 재어 그 자리에 놓인다', async () => {
  const { a, ed, session, draw } = await open('01-text.pptx'), story = a.slides[0].shapes[0].textStories[0].id, wide = async () => { const [b] = editBoxes(await draw()), l = b.p.lines[0]; return l.caretStops[1].x - l.caretStops[0].x; };
  await session.call('edit', { list: [['type', { story, from: 0, to: 0, text: 'ї' }]] }); const before = await wide(); await a.learn('ї'); const after = await wide(); g.font = '700 48px "맑은 고딕", "Malgun Gothic", sans-serif'; assert.notEqual(before, after); assert.ok(Math.abs(after - g.measureText('ї').width) < 1, `${after}`); assert.ok(ed);
});

test('누른 자리: 글, 칠한 도형, 테두리, 선, 빈 곳, 돌린 도형, 바탕의 글', async () => {
  const { a, draw } = await open('06-shapes.pptx'), l = await draw(), s = placed(a.slides[0], l), at = (x, y) => { const h = pickAt(s, l, x, y); return h && [h.shape.name, h.text, h.edge]; };
  assert.deepEqual(at(187, 190), ['네모_단색', true, false]); assert.deepEqual(at(100, 230), ['네모_단색', false, false]); assert.deepEqual(at(81, 200), ['네모_단색', false, true]); assert.deepEqual(at(330, 191), ['연결선_직선', false, true]); assert.equal(at(1270, 700), null); assert.deepEqual(at(900, 60), ['제목', true, false]); // 칠하지 않은 글상자는 빈 데도 글
  const turned = s.shapes.find((x) => x.name === '네모_회전25'), f = frameOf(turned), b = editBoxes(l).find((x) => x.p.shapeId === turned.id), c = caretAt(b, 0), [x, y] = [(c[0][0] + c[1][0]) / 2, (c[0][1] + c[1][1]) / 2]; assert.equal(placeAt(b, x, y), 0); assert.ok(c[1][0] < c[0][0], '커서도 기운다'); const [u, v] = inside(f, ...corners(f)[2]); assert.ok(Math.abs(u - f.x - f.w) < 1e-6 && Math.abs(v - f.y - f.h) < 1e-6);
  const m = await open('09-master.pptx'), ml = await m.draw(), ms = placed(m.a.slides[0], ml); assert.equal(pickAt(ms, ml, 1160, 55), null); const lent = ms.shapes.filter((q) => q.lent); assert.ok(lent.length && lent.every((q) => q.width > 0)); assert.equal(m.a.slides[0].shapes[0].width, 0);
});
test('화살표로 옮기기와 고른 글', async () => {
  const { a, ed, draw, session } = await open('02-wrap.pptx'), story = a.slides[0].shapes.at(-1).textStories[0].id; await ed.type(0, story, 0, 0, '가😀 나라 '); const b = editBoxes(await draw()).find((x) => x.p.storyId === story), text = await words(session, story), go = (at, k, o = {}) => stepText(b, at, k, { text, ...o }).at;
  assert.deepEqual([go(1, 'ArrowRight'), go(3, 'ArrowLeft'), go(0, 'ArrowLeft'), go(0, 'ArrowRight', { word: true }), go(6, 'ArrowLeft', { word: true })], [3, 1, 0, 4, 4]);
  const [l1, l2] = b.p.lines; assert.ok(l2, '두 줄 이상'); assert.equal(go(l1.start, 'End'), l1.end); const down = stepText(b, 2, 'ArrowDown', { text }); assert.ok(down.at >= l2.start && down.at <= l2.end); assert.equal(stepText(b, down.at, 'ArrowUp', { text, want: down.want }).at <= l1.end, true); assert.equal(marksOf(b, l1.end - 1, l2.start + 1).length, 2); assert.equal(lookAt(b, 1).fontFamily, '맑은 고딕');
});
test('크기 바꾸기, 돌리기, 붙이기', () => {
  const f = { x: 100, y: 100, w: 200, h: 100, turn: 0 }; assert.deepEqual(resize(f, 'se', 400, 250), { x: 100, y: 100, w: 300, h: 150, turn: 0 }); assert.deepEqual(resize(f, 'nw', 50, 150), { x: 50, y: 150, w: 250, h: 50, turn: 0 }); assert.deepEqual(resize(f, 'e', 500, 0, true), { x: 100, y: 50, w: 400, h: 200, turn: 0 });
  const t = { ...f, turn: 40 }, r = resize(t, 'se', 420, 330), p = corners(t)[0], q = corners(r)[0]; assert.ok(Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-6, '맞은편 귀는 제자리'); assert.ok(Math.hypot(corners(r)[2][0] - 420, corners(r)[2][1] - 330) < 1e-6);
  assert.equal(angleTo(f, 200, 0), 0); assert.equal(angleTo(f, 400, 150), 90); assert.equal(angleTo(f, 330, 20, true), 45); const s = snapMove(f, [{ x: 500, y: 300, w: 50, h: 50, turn: 0 }], { width: 1280, height: 720 }, 198, 3, 5); assert.equal(s.dx, 200); assert.deepEqual(s.lines[0], ['x', 500]);
});
test('도형 복사: 똑같이 그려지는 것만 붙이고, 사라질 모양이 있으면 없던 일로 한다', async () => {
  const seen = {}; for (const f of ['01-text', '05-autofit', '06-shapes', '08-picture', '11-group']) {
    const { a, ed } = await open(`${f}.pptx`); for (const s of a.slides[0].shapes) { const n = a.slides[0].shapes.length, clip = await ed.take(0, [s]); if (!clip) { seen[s.name] = false; continue; } try { const [id] = await ed.put(0, clip, 190500), made = a.slides[0].shapes.find((x) => x.id === id); assert.deepEqual([made.x, made.width, a.slides[0].shapes.length], [s.x + 190500, s.width, n + 1]); seen[s.name] = true; await ed.undo(); } catch (e) { assert.match(e.message, /똑같이 복사할 수 없습니다/); seen[s.name] = false; } assert.equal(a.slides[0].shapes.length, n, s.name); }
  }
  if (process.env.SHOW) console.log(seen);
  for (const n of ['본문상자', '네모_단색', '화살표', '네모_회전25', '둥근네모_회전음수', '연결선_직선', '그림_원본']) assert.equal(seen[n], true, n); for (const n of ['둥근네모_그러데이션', '원_그림자', '그림_자르기', '그림_투명도50', '겹침_2_중간', '묶음_도형']) assert.equal(seen[n], false, n);
});
test('도형 여럿을 다른 슬라이드에 붙이고, 되돌리기 한 번에 없어지고, 저장된다', async () => {
  const { a, ed, session } = await open('09-master.pptx'), from = a.slides[0].shapes.filter((s) => s.width), clip = await ed.take(0, from), n = a.slides[1].shapes.length; await ed.put(1, clip, 0); assert.equal(a.slides[1].shapes.length, n + from.length); assert.match((await parts(await session.save())).get('ppt/slides/slide2.xml'), new RegExp(from[0].name));
  await ed.undo(); assert.equal(a.slides[1].shapes.length, n); assert.equal(ed.canUndo, false);
});
test('찾아 바꾸기: 모든 슬라이드와 표, 모양은 그대로, 되돌리기 한 번', async () => {
  const { a, ed, session } = await open('07-table.pptx'), table = a.slides[0].shapes.at(-1).id, one = `story:${table}:table:1:1`, was = await words(session, one), look = (await session.call('story', { story: one })).paragraphs[0].runs[0].style; const r = await ed.replace('가상', '새로운'); assert.ok(r.done > 1); assert.equal(r.slides, 1); assert.equal(await words(session, one), was.replaceAll('가상', '새로운')); assert.deepEqual((await session.call('story', { story: one })).paragraphs[0].runs[0].style, look);
  assert.deepEqual(await ed.replace('없는 글', 'x'), { done: 0, slides: 0 }); await ed.undo(); assert.equal(await words(session, one), was); assert.equal(ed.canUndo, false);
});

const ALL = 99999, drawn = (l) => l.map((p) => `${p.level}${p.bullet?.value || p.bullet?.scheme || '-'}`).join(' ');
const props = (xml) => [...xml.matchAll(/<a:p>(?:<a:pPr([^>]*?)(?:\/>|>(.*?)<\/a:pPr>))?/gs)].map(([, at = '', kids = '']) => [Number(/marL="(\d+)"/.exec(at)?.[1] ?? NaN), Number(/indent="(-?\d+)"/.exec(at)?.[1] ?? NaN), Number(/lvl="(\d)"/.exec(at)?.[1] ?? 0), [...kids.matchAll(/<a:(bu\w+)/g)].map((m) => m[1]).join()]);
test('글상자의 글머리표와 단계: 넣고, 들이고, 빼고, 되돌린다', async () => {
  const { a, ed, session, draw } = await open('01-text.pptx'), story = a.slides[0].shapes.at(-1).textStories[0].id, was = JSON.stringify(await ed.lists(0, story)), x0 = editBoxes(await draw()).find((b) => b.p.storyId === story).p.lines[0].x;
  await ed.list(0, [[story, 0, ALL]], BULLETS.bullet); assert.equal(drawn(await ed.lists(0, story)), '0• 0• 0• 0•'); await ed.list(0, [[story, 0, 0]], null, 1); assert.equal(drawn(await ed.lists(0, story)), '1• 0• 0• 0•');
  const p = editBoxes(await draw()).find((b) => b.p.storyId === story).p; assert.equal(p.lines[0].runs[0].text, '•'); assert.ok(x0 === undefined || p.lines[0].runs.at(-1).x > x0);
  let xml = (await parts(await session.save())).get('ppt/slides/slide1.xml'); assert.deepEqual(props(xml).slice(-4, -2), [[800100, -342900, 1, 'buFont,buChar'], [285750, -285750, 0, 'buFont,buChar']]); // 24pt와 18pt의 자리
  await ed.type(0, story, 3, 3, '\n'); assert.equal(drawn(await ed.lists(0, story)), '1• 1• 0• 0• 0•'); await ed.list(0, [[story, 0, 5]], BULLETS.number); assert.equal(drawn(await ed.lists(0, story)), '1arabicPeriod 1arabicPeriod 0• 0• 0•');
  await ed.list(0, [[story, 0, ALL]], BULLETS.none); await ed.list(0, [[story, 0, ALL]], null, -1); assert.equal(drawn(await ed.lists(0, story)), '0- 0- 0- 0- 0-'); xml = (await parts(await session.save())).get('ppt/slides/slide1.xml'); assert.deepEqual(props(xml).at(-1), [0, 0, 0, 'buNone']);
  while (await ed.undo() !== null); assert.equal(JSON.stringify(await ed.lists(0, story)), was);
});
test('내용 자리의 글머리표와 단계는 바탕을 따른다', async () => {
  const { a, ed, session } = await open('01-text.pptx'), layout = (await session.call('layouts')).find((l) => l.layoutType === 'obj').partPath; await ed.do(0, [['addSlide', { at: 0, layout }]], { order: true });
  const story = a.slides[0].shapes.at(-1).textStories[0].id; await ed.type(0, story, 0, 0, '하나\n둘\n셋'); await ed.list(0, [[story, 3, 3]], null, 1); await ed.list(0, [[story, 5, 5]], BULLETS.none); assert.equal(drawn(await ed.lists(0, story)), '0• 1• 0-');
  const of = async () => props([...(await parts(await session.save()))].find(([k, d]) => /slides\/slide\d+\.xml$/.test(k) && d.includes('하나'))[1]).slice(-3); assert.deepEqual(await of(), [[NaN, NaN, 0, ''], [NaN, NaN, 1, ''], [0, 0, 0, 'buNone']]); // 단계만 적고 자리는 물려받는다
  await ed.list(0, [[story, 5, 5]], BULLETS.bullet); const [one, , three] = await ed.lists(0, story); assert.deepEqual([three.hang.marginLeft, three.hang.indent], [one.hang.marginLeft, one.hang.indent]);
  for (let i = 0; i < 12; i++) await ed.list(0, [[story, 0, ALL]], null, 1); assert.equal(drawn(await ed.lists(0, story)), '8• 8• 8•'); for (let i = 0; i < 12; i++) await ed.list(0, [[story, 0, ALL]], null, -1); assert.equal(drawn(await ed.lists(0, story)), '0• 0• 0•');
});
test('글머리표 있는 도형을 복사한다', async () => {
  const { a, ed } = await open('01-text.pptx'), s = a.slides[0].shapes.at(-1), story = s.textStories[0].id; await ed.list(0, [[story, 0, ALL]], BULLETS.bullet); await ed.list(0, [[story, 0, 0]], BULLETS.number); await ed.list(0, [[story, 0, 0]], null, 2); await a.reread();
  const clip = await ed.take(0, [a.slides[0].shapes.at(-1)]), [id] = await ed.put(0, clip, 95250); assert.equal(JSON.stringify(await ed.lists(0, `story:${id}:0`)), JSON.stringify(await ed.lists(0, story)));
});
test('표의 칸에도 글머리표를 넣는다', async () => {
  const { a, ed, session } = await open('07-table.pptx'), story = `story:${a.slides[0].shapes[1].id}:table:1:1`; await ed.list(0, [[story, 0, 0]], BULLETS.bullet); assert.equal(drawn(await ed.lists(0, story)), '0•'); assert.match((await parts(await session.save())).get('ppt/slides/slide1.xml'), /<a:buFont typeface="Arial"\/><a:buChar char="•"\/>/);
});
test('줄 간격과 글의 위아래 자리: 바뀐 것만 적고, 복사와 되돌리기를 따른다', async () => {
  const { a, ed, session, draw, bytes } = await open('06-shapes.pptx'), slide = a.slides[0].id, one = a.slides[0].shapes[1], story = one.textStories[0].id, at = async () => editBoxes(await draw()).find((b) => b.p.storyId === story).p;
  await ed.do(0, [['rect', { slide, shape: one.id, rect: rectOf({ ...frameOf(one), h: 300 }) }]]); await ed.type(0, story, 0, one.textStories[0].length - 1, '하나\n둘\n셋'); const was = await at(), step = (p) => p.lines[2].y - p.lines[1].y; await ed.do(0, [['spacing', { story, from: 3, to: 6, share: 2 }]], { light: true });
  const now = await at(); assert.ok(step(now) > step(was) * 1.8 && step(now) < step(was) * 2.2); assert.deepEqual((await ed.lists(0, story)).map((p) => p.spacing), [null, 2, 2]);
  await ed.do(0, [['anchor', { slide, shape: one.id, to: 't' }]]); const top = await at(); await ed.do(0, [['anchor', { slide, shape: one.id, to: 'b' }]]); const low = await at(); assert.ok(low.lines[0].y > top.lines[0].y + 3); assert.equal(low.anchor, 'bottom');
  const xml = (await parts(await session.save())).get('ppt/slides/slide1.xml'), old = (await parts(bytes)).get('ppt/slides/slide1.xml'), n = (t, re) => (t.match(re) || []).length;
  assert.equal(n(xml, /<a:lnSpc><a:spcPct val="200000"\/><\/a:lnSpc>/g), 2); assert.match(xml, /<a:bodyPr[^>]* anchor="b"/); assert.equal(n(xml, /<a:bodyPr/g), n(old, /<a:bodyPr/g));
  const again = new DeckSession(spawn), r = await again.open(await session.save()); assert.ok(r.deck.slides[0].shapes.length); await ed.undo(); assert.equal((await at()).lines[0].y, top.lines[0].y); while (await ed.undo() !== null); assert.equal((await parts(await session.save())).get('ppt/slides/slide1.xml'), old);
});
test('새 표: 가운데에 넣고, 칸에 치고, 앞뒤로 되돌린다. 다른 부품은 그대로다', async () => {
  const { a, ed, bytes } = await open('06-shapes.pptx'), n = a.slides[0].shapes.length, first = a.slides[0].shapes[1]; await ed.do(0, [['rotate', { slide: a.slides[0].id, shape: first.id, degrees: 30 }]]);
  const id = await ed.table(0, 3, 4, '표 1'), t = a.slides[0].shapes.at(-1); assert.equal(t.id, id); assert.equal(a.slides[0].shapes.length, n + 1); assert.equal(a.slides[0].shapes[1].rotationDeg, 30); const f = frameOf(t); assert.ok(Math.abs(f.x + f.w / 2 - a.size.width / 2) < 1 && Math.abs(f.y + f.h / 2 - a.size.height / 2) < 1);
  const cells = editBoxes(await a.session.draw(0)).filter((b) => b.p.storyId.startsWith(`story:${id}:table:`)); assert.equal(cells.length, 12); await ed.type(0, cells[5].p.storyId, 0, 0, '가운데'); await ed.do(0, [['addRow', { slide: a.slides[0].id, shape: id, at: 2 }]]);
  const x = await parts(bytes), y = await parts(await a.session.save()); assert.deepEqual([...x].filter(([k, d]) => y.get(k) !== d).map(([k]) => k), ['ppt/slides/slide1.xml']); assert.match(y.get('ppt/slides/slide1.xml'), /<a:t>가운데<\/a:t>/); assert.equal((y.get('ppt/slides/slide1.xml').match(/<a:tr /g) || []).length, 4);
  await ed.undo(); await ed.undo(); assert.equal(a.slides[0].shapes.length, n + 1); assert.equal(await ed.undo(), 0); assert.equal(a.slides[0].shapes.length, n); await ed.undo(); assert.equal(a.slides[0].shapes[1].rotationDeg, 0); assert.equal(await ed.undo(), null); assert.equal(ed.canUndo, false);
  for (let i = 0; i < 4; i++) assert.equal(await ed.redo(), 0); assert.equal(await ed.redo(), null); assert.equal((await parts(await a.session.save())).get('ppt/slides/slide1.xml'), y.get('ppt/slides/slide1.xml')); for (let i = 0; i < 3; i++) await ed.undo(); await ed.do(0, [['rotate', { slide: a.slides[0].id, shape: a.slides[0].shapes[1].id, degrees: 10 }]]); assert.equal(await ed.redo(), null); ed.dispose();
});
test('발표자 메모를 넣고 고치고 되돌린다. 빈 제목의 커서는 가운데다', async () => {
  const { a, ed, session, draw } = await open('06-shapes.pptx'), slide = a.slides[0].id; await ed.do(0, [['notes', { slide, text: '첫 줄\n둘째 줄' }]]); assert.equal(a.slides[0].notes, '첫 줄\n둘째 줄');
  const again = await new DeckSession(spawn).open(await session.save()); assert.equal(again.deck.slides[0].notes, '첫 줄\n둘째 줄'); await ed.undo(); assert.ok(!a.slides[0].notes);
  const { blankSlides } = await import('../src/blank-office.js'), s = new DeckSession(spawn), r = await s.open(await blankSlides()); await s.fonts(fontList(['맑은 고딕'], cellsOf(r.text))); const [b] = editBoxes(await s.draw(0)); assert.ok(Math.abs(caretAt(b, 0)[0][0] - (b.p.x + b.p.w / 2)) < 1);
});
