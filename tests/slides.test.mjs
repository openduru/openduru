// 파워포인트: 정품 파워포인트가 잰 줄 자리(tests/fixtures/office)와 견주기, 그리기, 찾기, 고친 뒤 저장
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas';
import init, { Deck } from '../vendor/openduru-slides/slides.js';
import { serve } from '../src/slides/jobs.js';
import { DeckSession } from '../src/slides/session.js';
import { cellsOf, measuredFont, tableKey } from '../src/slides/metrics.js';
import { applyEffects, assetsOf, paintSlide } from '../src/slides/paint.js';
import { findOnSlide, piecesOf, textBoxes, through } from '../src/slides/text.js';
import { isSlides } from '../src/slides/names.js';
import { readZip, writeZip } from '../src/tools/zip.js';

await init({ module_or_path: fs.readFileSync('vendor/openduru-slides/slides_bg.wasm') });
const widths = JSON.parse(fs.readFileSync('src/slides/widths.json', 'utf8')), g = createCanvas(8, 8).getContext('2d'), DIR = 'tests/fixtures/office/pptx/';
const read = (n) => new Uint8Array(fs.readFileSync(DIR + n));
const spawn = () => { const run = serve(Deck); return { ask: async (op, args) => run(op, args), close() {} }; };
/** 이 컴퓨터에 어떤 글꼴이 있든 오피스에서 잰 폭으로 연다 */
async function open(bytes) {
  const s = new DeckSession(spawn), r = await s.open(bytes), list = [], cells = cellsOf(r.text);
  for (const n of new Set([...r.fonts, '맑은 고딕'])) for (const [b, i] of [[false, false], [true, false], [false, true], [true, true]]) list.push([n, b, i, measuredFont(g, n, b, i, false, widths, cells), false]);
  list.push(['맑은 고딕', false, false, list.at(-4)[3], true]); await s.fonts(list); return { s, deck: r.deck };
}
const PT = 0.75, files = fs.readdirSync(DIR).filter((n) => n.endsWith('.pptx'));

test('이름과 오류', async () => {
  assert.ok(['가.pptx', '가.PPTM', '가.ppsx', '가.ppt'].every(isSlides) && !isSlides('가.docx')); assert.equal(tableKey('맑은 고딕'), 'MalgunGothic');
  const why = async (b) => (await new DeckSession(spawn).open(b).then(() => null, (e) => e.message));
  assert.match(await why(new Uint8Array([1, 2, 3])), /PPTX\)가 아닙니다/); assert.match(await why(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0])), /깨진/);
  assert.match(await why(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0])), /PPT 파일은/);
});

test('줄이 정품 파워포인트와 같은 곳에서 바뀌고 같은 자리에 놓인다', async () => {
  let lines = 0, far = 0; const worst = [];
  for (const n of files) {
    const want = JSON.parse(fs.readFileSync(DIR + n.replace('.pptx', '.json'), 'utf8')), { s, deck } = await open(read(n));
    assert.equal(deck.slides.length, want.slideCount, n);
    for (const w of want.slides) {
      const boxes = textBoxes(await s.draw(w.index - 1)), flat = (list) => list.flatMap((x) => [x, ...flat(x.items || x.children || [])]);
      for (const sh of flat(w.shapes)) {
        const real = sh.textInfo?.lines?.filter((l) => l.text.trim()); if (!real?.length || sh.name === '세로쓰기') continue; // 글자를 쌓는 세로쓰기는 따로 본다
        const mine = boxes.map(({ p }) => p.lines.map((l) => ({ ...l, runs: l.runs.filter((r) => r.end - r.start === r.text.length) })).filter((l) => l.runs.some((r) => r.text.trim()))).filter((ls) => ls.length === real.length && ls.every((l, i) => l.runs.map((r) => r.text).join('').trim() === real[i].text.replace(/[\r\v]/g, '').trim()));
        assert.ok(mine.length, `${n} '${sh.name}'의 줄 나눔이 정품과 달라요: ${real.map((l) => l.text).join(' | ')}`);
        if (sh.rotation || real[0].boundLeft == null) continue;
        // 같은 글이 든 상자가 여럿이면 가장 가까운 것과 견준다
        const gap = (ls) => Math.max(...ls.map((l, i) => Math.max(Math.abs(Math.min(...l.runs.filter((r) => r.text.trim()).map((r) => r.x)) * PT - real[i].boundLeft), Math.abs(l.y * PT - real[i].boundTop)))), d = Math.min(...mine.map(gap));
        lines += real.length; if (d > 1.5) { far += real.length; worst.push(`${n} ${sh.name} ${d.toFixed(1)}pt`); }
      }
    }
    s.close();
  }
  console.log(`정품과 견준 줄 ${lines}개, 1.5pt 넘게 다른 줄 ${far}개`, worst.join(', ')); assert.ok(lines >= 80); assert.ok(far <= 4, worst.join('\n'));
});

test('그림과 글: 모든 시험 파일을 그리고, 정품 그림과 크게 다르지 않다', async () => {
  const off = [];
  for (const n of files) {
    const { s, deck } = await open(read(n));
    for (let i = 0; i < deck.slides.length; i++) {
      const list = await s.draw(i), art = new Map(); for (const id of assetsOf(list)) art.set(id, await loadImage(Buffer.from(await s.media(id))));
      const real = await loadImage(DIR + n.replace('.pptx', `.slide${i + 1}.png`)), k = 480 / list.width, W = 480, H = Math.round(list.height * k), c = createCanvas(W, H), q = c.getContext('2d'); q.setTransform(k, 0, 0, k, 0, 0);
      paintSlide(q, list, { canvas: createCanvas, image: (id) => art.get(id), k });
      // 글꼴 모양은 컴퓨터마다 달라 흐리게 줄인 그림끼리 견준다
      const small = (im) => { const d = createCanvas(48, 27), e = d.getContext('2d'); e.imageSmoothingQuality = 'high'; e.drawImage(im, 0, 0, 48, 27); return e.getImageData(0, 0, 48, 27).data; };
      const mid = createCanvas(W, H); mid.getContext('2d').drawImage(real, 0, 0, W, H);
      const a = small(c), b = small(mid); let sum = 0; for (let j = 0; j < a.length; j++) if (j % 4 < 3) sum += Math.abs(a[j] - b[j]); const d = sum / (48 * 27 * 3); if (d > 6) off.push(`${n} ${i + 1}: ${d.toFixed(1)}`);
    }
    s.close();
  }
  assert.deepEqual(off, []);
});
test('찾기와 글 조각', async () => {
  const { s } = await open(read('02-wrap.pptx')), list = await s.draw(0), hits = findOnSlide(list, { q: '평균 수온은' });
  assert.equal(hits.length, 3, '줄이 바뀌는 낱말도 찾는다'); assert.equal(hits[0].rects.length, 2); assert.match(hits[0].context, /평균 수온은/);
  assert.equal(findOnSlide(list, { q: 'test-a20' }).length, 3); assert.equal(findOnSlide(list, { q: 'test-a20', caseSensitive: true }).length, 0); assert.equal(findOnSlide(list, { q: '없는 글' }).length, 0);
  const p = piecesOf(list)[0]; assert.match(p.s, /줄 바꿈/); assert.ok(p.x > 50 && p.x < 60 && p.y > 480 && p.ux === 1 && p.vy === 1);
  const at = through([{ x: 0, y: 0, w: 10, h: 10, transform: { rotationDeg: 90 } }], 5, 0).map(Math.round); assert.deepEqual(at, [10, 5]);
  s.close();
});
test('그림 효과', () => {
  assert.deepEqual([...applyEffects(Uint8ClampedArray.of(255, 0, 0, 200), [{ kind: 'grayscale' }, { kind: 'alpha', amount: 0.5 }])], [76, 76, 76, 100]);
  assert.deepEqual([...applyEffects(Uint8ClampedArray.of(255, 255, 255, 255, 1, 2, 3, 255), [{ kind: 'colorChange', from: '#ffffff', to: '#ffffff00' }])], [255, 255, 255, 0, 1, 2, 3, 255]);
});
test('고치고 저장하면 고친 슬라이드만 바뀐다. 엔진이 멈춰도 되살린다', async () => {
  const src = read('09-master.pptx'), { s, deck } = await open(src), story = deck.slides[0].shapes[2].textStories[0].id;
  await s.call('edit', { list: [['type', { story, from: 0, to: 0, text: '새 글 ' }]] });
  const out = await s.save(), a = await readZip(src), b = await readZip(out), key = (z) => new Map(z.map((e) => [e.name, Buffer.from(e.data).toString('base64')])), x = key(a), y = key(b);
  assert.deepEqual([...x.keys()].sort(), [...y.keys()].sort()); assert.deepEqual([...x].filter(([n, d]) => y.get(n) !== d).map(([n]) => n), ['ppt/slides/slide1.xml']);
  assert.match(findOnSlide(await s.draw(0), { q: '새 글 마스터' })[0].context, /^새 글 마스터/); s.close();
  let n = 0; const flaky = () => { const run = serve(Deck); return { ask: async (op, args) => { if (op === 'draw' && !n++) throw Object.assign(new Error('멈춤'), { code: 'crash' }); return run(op, args); }, close() {} }; };
  const t = new DeckSession(flaky); await t.open(src.slice()); await t.fonts([['맑은 고딕', false, false, measuredFont(g, '맑은 고딕', false, false, false, widths), true]]); await t.call('edit', { list: [['type', { story, from: 0, to: 0, text: '되살린 글 ' }]] });
  assert.equal(findOnSlide(await t.draw(0), { q: '되살린 글' }).length, 1); t.close();
});

test('그림 폴더의 이름이 대문자로 적힌 파일과 무늬 채움', async () => {
  const files = await readZip(read('08-picture.pptx')), dec = new TextDecoder(), enc = new TextEncoder();
  const turned = await writeZip(files.map((f) => ({ name: f.name.replace('ppt/media/', 'ppt/Media/'), data: f.data }))), { s, deck } = await open(turned); let seen = 0;
  for (let i = 0; i < deck.slides.length; i++) for (const id of assetsOf(await s.draw(i))) { assert.ok((await s.media(id)).length > 0, id); seen++; }
  assert.ok(seen > 0, '그림이 하나도 없다');
  const patt = (prst) => `<a:pattFill prst="${prst}"><a:fgClr><a:srgbClr val="000000"/></a:fgClr><a:bgClr><a:srgbClr val="FFFFFF"/></a:bgClr></a:pattFill>`, shapes = await readZip(read('06-shapes.pptx'));
  for (const [prst, ink] of [['pct50', '#808080'], ['dkUpDiag', null]]) {
    let put = 0; const made = await writeZip(shapes.map((f) => (/^ppt\/slides\/slide1\.xml$/.test(f.name) ? { name: f.name, data: enc.encode(dec.decode(f.data).replace(/(<p:spPr\b[^>]*>(?:(?!<\/p:spPr>)[\s\S])*?<\/a:prstGeom>)<a:solidFill>[\s\S]*?<\/a:solidFill>/, (_, a) => { put++; return a + patt(prst); })) } : { name: f.name, data: f.data })));
    assert.equal(put, 1); const got = await (await open(made)).s.draw(0), fills = got.primitives.filter((p) => p.kind === 'shape').map((p) => p.fill?.color?.toUpperCase());
    assert.ok(ink ? fills.includes(ink) : fills.includes('#000000') && fills.includes('#FFFFFF'), `${prst}: ${fills}`);
  }
});
