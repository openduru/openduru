// 워드 고치기: 커서 자리 셈하기, 엔진과 말하기, 엔진이 멈췄을 때 되살리기
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { readLine, lineAt, caretRect, offAt, hitLine, hit, beside, rectsOf, readCell, blockOf, inBlock, edgeAt } from '../src/word/layout.js';
import { pack, unpack, WordSession } from '../src/word/session.js';
import { trim } from '../src/word/layout.js';

// [문단, 처음, 위, 높이, 기준선, 크기, x들, 글, 그림들] (pt)
const L = (para, from, top, xs, text) => readLine([para, from, top, 12, top + 10, 10, xs, text, []]);
const lines = [L(0, 0, 0, [0, 10, 20], '가나'), L(0, 2, 12, [0, 10], '다'), L(1, 0, 24, [0], ''), L(2, 0, 36, [0, 30, 60], '라마')];

test('두 줄의 경계에서는 뒷줄, 줄 끝을 눌렀으면 앞줄', () => {
  assert.equal(lineAt(lines, [0, 2]).from, 2);
  assert.equal(lineAt(lines, [0, 2], true).from, 0);
  assert.equal(caretRect(lines, [0, 1]).x, 10 * (96 / 72));
  assert.equal(caretRect(lines, [9, 0]), null);
});
test('줄 간격이 넓어도 커서는 글자 높이만큼만 선다', () => {
  // 크기 10, 줄 높이 30, 기준선은 위에서 10
  const wide = [readLine([0, 0, 0, 30, 10, 10, [0, 10], '가', []])], c = caretRect(wide, [0, 1]), px = 96 / 72;
  assert.ok(c.y >= 0 && c.y + c.height <= 13 * px && c.height >= 10 * px, JSON.stringify(c));
  assert.equal(caretRect([L(0, 0, 0, [0, 10], '가')], [0, 1]).height, 12 * px, '좁은 줄은 줄 높이를 넘지 않는다');
});
test('누른 자리에서 가까운 글자 사이를 찾는다', () => {
  assert.equal(offAt(lines[3], 45), 1);
  assert.equal(hitLine(lines, 5, 26 * 96 / 72).para, 1);
  assert.deepEqual(hit(lines, 1000, 0), { p: [0, 2], eol: true });
  assert.equal(hit([], 0, 0), null);
});
test('위아래 줄로 옮긴다', () => {
  assert.equal(beside(lines, lines[0], 0, 1), lines[1]);
  assert.equal(beside(lines, lines[3], 0, -1), lines[2]);
  assert.equal(beside(lines, lines[0], 0, -1), null);
});
test('고른 글은 줄마다 한 네모, 빈 문단도 보인다', () => {
  const r = rectsOf(lines, [0, 1], [2, 1]);
  assert.equal(r.length, 4);
  assert.ok(r[2].width > 0);
  assert.deepEqual(rectsOf(lines, [0, 1], [0, 1]), []);
});
test('표의 칸: 네모로 고르기, 합친 칸은 통째로, 선 잡기', () => {
  // [문단, 밖으로 나간 수, x, y, w, h, 표, 줄, 칸, 줄 수, 칸 수, 표의 줄 수, 표의 칸 수] (pt). 둘째 줄은 두 칸이 합쳐져 있다
  const c = [[1, 0, 0, 0, 30, 12, 7, 0, 0, 1, 1, 2, 3], [2, 0, 30, 0, 30, 12, 7, 0, 1, 1, 1, 2, 3], [3, 0, 60, 0, 30, 12, 7, 0, 2, 1, 1, 2, 3], [4, 0, 0, 12, 60, 12, 7, 1, 0, 1, 2, 2, 3], [5, 0, 60, 12, 30, 12, 7, 1, 2, 1, 1, 2, 3]].map(readCell);
  const p = 96 / 72, one = (k) => [c[k]];
  const g = blockOf(one(1), one(4), c);
  assert.deepEqual([g.r0, g.r1, g.c0, g.c1], [0, 2, 0, 3]); // 합친 칸이 걸려 왼쪽 끝까지 넓어진다
  assert.equal(inBlock(c, g).length, 5);
  assert.equal(blockOf(one(0), one(0), c), null);
  assert.equal(inBlock(c, blockOf(one(0), one(1), c)).length, 2);
  const e = edgeAt(c, 30 * p, 5, 3);
  assert.deepEqual([e.axis, e.line], ['x', 1]);
  assert.equal(edgeAt(c, 10, 12 * p, 3).axis, 'y');
  assert.equal(edgeAt(c, 15 * p, 6 * p, 3), null);
});
test('그림을 자를 때 마주 보는 변과 겹치지 않는다', () => {
  assert.deepEqual(trim([0, 0, 0.5, 0], 0, 0.9), [0.48, 0, 0.5, 0]);
  assert.deepEqual(trim([0.2, 0, 0, 0], 0, -1), [0, 0, 0, 0]);
});
test('묶고 풀기', () => {
  const r = unpack(pack({ op: '가' }, new Uint8Array([1, 2])));
  assert.deepEqual([r.a, [...r.bin]], [{ op: '가' }, [1, 2]]);
});

/** 글만 있는 가짜 엔진. die(q)가 참이면 멈춘다 */
const fake = (die = () => false) => {
  const all = [];
  return { all, spawn: async () => {
    let text = '', dead = false;
    const e = { call: async (b) => {
      const { a: q, bin } = unpack(b);
      if (dead || die(q, all.length)) { dead = true; throw new Error('DEAD'); }
      if (q.op === 'open') text = new TextDecoder().decode(bin.subarray(2));
      if (q.op === 'edit') { if (q.no) return pack({ error: '안 돼요' }); text += q.s; }
      return pack({ text }, q.op === 'save' ? new TextEncoder().encode(`PK${text}`) : undefined);
    }, close() {} };
    all.push(e);
    return e;
  } };
};
const doc = new TextEncoder().encode('PK처음');
test('엔진이 멈추면 되살려 앞의 고치기와 방금 한 고치기를 다시 한다', async () => {
  let once = true;
  const f = fake((q) => q.s === '다' && once && !(once = false)), s = new WordSession(f.spawn);
  await s.open(doc);
  for (const c of '가나다라') await s.ask({ op: 'edit', s: c });
  assert.equal(new TextDecoder().decode(await s.save()), 'PK처음가나다라');
  assert.equal(f.all.length, 2);
});
test('되풀이해 멈추게 하는 고치기는 빼고 알린다', async () => {
  const f = fake((q) => q.s === '나'), s = new WordSession(f.spawn);
  await s.open(doc);
  await s.ask({ op: 'edit', s: '가' });
  await assert.rejects(s.ask({ op: 'edit', s: '나' }), (e) => e.revived && /다시 시작/.test(e.message));
  await s.ask({ op: 'edit', s: '다' });
  await assert.rejects(s.ask({ op: 'edit', no: 1 }), /안 돼요/);
  assert.equal(new TextDecoder().decode(await s.save()), 'PK처음가다');
});
test('고치기가 쌓이면 문서를 떠 두고, 멈춰도 이어 간다', async () => {
  let kill = false;
  const f = fake((q, n) => kill && n === 1), s = new WordSession(f.spawn);
  await s.open(doc);
  for (let i = 0; i < 50; i++) await s.ask({ op: 'edit', s: '.' });
  await s.checkpoint();
  await s.ask({ op: 'edit', s: '끝' });
  kill = true;
  assert.equal(new TextDecoder().decode(await s.save()), `PK처음${'.'.repeat(50)}끝`);
});
test('워드 문서가 아니면 까닭을 알린다', async () => {
  await assert.rejects(new WordSession(fake().spawn).open(new Uint8Array([0xd0, 0xcf])), /암호/);
  await assert.rejects(new WordSession(fake().spawn).open(new Uint8Array([1, 2])), /DOCX/);
});

test('글자를 치자마자 다른 탭으로 가거나 닫아도 그 문서에 들어가고 고친 것으로 안다', async () => {
  // 화면 없이 도는 만큼만 흉내 낸다
  registerHooks({ load: (url, ctx, next) => (/\.(ttf|otf|woff2?|css)$/.test(url) ? { format: 'module', source: 'export default ""', shortCircuit: true } : next(url, ctx)), resolve: (id, ctx, next) => (id.includes('?') ? { url: 'data:text/javascript,export default ""', shortCircuit: true } : next(id, ctx)) });
  const el = () => ({ classList: { add() {}, remove() {}, toggle() {} }, style: {}, setAttribute() {}, addEventListener(k, f) { (this.on ||= {})[k] = f; }, blur() {}, focus() {}, appendChild() {}, querySelectorAll: () => [], getBoundingClientRect: () => ({ top: 0, bottom: 0 }) });
  globalThis.document = { createElement: el, body: el(), addEventListener() {} }; globalThis.window ??= { addEventListener() {} };
  const { WordEditor } = await import('../src/word/word-editor.js'), { WordAdapter } = await import('../src/word/word-doc.js');
  const viewer = { pagesEl: el(), scrollEl: el(), visible: new Set(), pageEls: [], resync() {}, invalidate() {} }, said = [], ed = new WordEditor({ viewer, notify: (t) => said.push(t), onChange: (i) => i.away && said.push(i.away.name) });
  const open = (name) => {
    let free = []; const a = new WordAdapter(name); a.info = { start: [0, 0], stories: ['word/document.xml'] }; a.pages = [[100, 100, 1]]; a.body = 0; a.text = '';
    a.session = { asked: [], checkpoint() {}, ask: (q) => new Promise((ok) => { a.session.asked.push(q); free.push(() => { let to = q.to; for (const c of q.cmds || []) { a.text += c.text; to = [0, to[1] + c.text.length]; } ok({ a: { to, from: to, state: { len: 9 }, page: 0 }, bin: new Uint8Array() }); }); }) };
    a.step = async () => { while (!free.length) await new Promise((r) => setTimeout(r, 1)); free.shift()(); }; return a;
  };
  const one = open('하나'), two = open('둘'); ed.attach(one); ed.typeText('가'); await new Promise((r) => setTimeout(r, 5)); ed.typeText('나'); ed.setChar({ bold: true }); // '가'는 엔진에 가 있고 '나'는 기다린다
  assert.deepEqual([one.busy, one.dirty], [true, false]); ed.attach(two); ed.typeText('다'); const gone = one.idle(); await one.step(); await one.step(); await gone;
  assert.deepEqual([one.text, one.dirty, one.edits, one.busy, one.session.asked[1].to, one.place0.caret], ['가나', true, 2, false, [0, 1], [0, 2]]); assert.deepEqual(said, ['하나', '하나'], '떠난 문서의 고침 표시를 새로 그린다');
  await two.step(); await two.idle(); assert.deepEqual([two.text, ed.caret, one.text], ['다', [0, 1], '가나'], '새 탭의 글자는 새 문서에'); ed.attach(null); clearTimeout(ed.askTimer);
});

// 엔진을 빌드해 둔 곳에서는 진짜 엔진과도 말해 본다
const exe = ['odocx.exe', 'odocx'].map((n) => new URL(`../engines/target/release/${n}`, import.meta.url)).find((u) => existsSync(u));
test('진짜 엔진으로 새 문서를 만들어 고치고 저장한다', { skip: !exe && '워드 엔진을 빌드하지 않았음' }, async () => {
  const s = new WordSession(async () => {
    const p = spawn(fileURLToPath(exe), ['serve'], { stdio: ['pipe', 'pipe', 'ignore'] });
    let buf = Buffer.alloc(0), wait = null;
    const look = () => { if (wait && buf.length >= 8) { const n = 8 + buf.readUInt32LE(0) + buf.readUInt32LE(4); if (buf.length >= n) { const r = new Uint8Array(buf.subarray(0, n)); buf = buf.subarray(n); wait(r); wait = null; } } };
    p.stdout.on('data', (d) => { buf = Buffer.concat([buf, d]); look(); });
    return { call: (b) => new Promise((ok) => { wait = ok; p.stdin.write(b); look(); }), close: () => p.stdin.end() };
  });
  const { a } = await s.open();
  const at = a.info.start, r = await s.ask({ op: 'edit', from: at, to: at, cmds: [{ t: 'insert', text: 'ab' }, { t: 'split' }, { t: 'insert', text: 'c' }], view: [0] });
  assert.deepEqual(r.a.to, [at[0] + 1, 1]);
  assert.equal(readLine(r.a.lines[0][1][0]).text.join(''), 'ab');
  const docx = await s.save();
  s.close();
  assert.deepEqual([docx[0], docx[1]], [0x50, 0x4b]);
});
