// 압축 파일: 이름과 풀 자리, 엔진(wasm)으로 열기·풀기·묶기, 일꾼이 죽었을 때
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { isArchive, stemOf, volumeName, isLaterVolume, safePath, safePart, planExtract, groupByFolder, showName } from '../src/archive/names.js';
import { ArchiveClient, pack, whyText } from '../src/archive/client.js';
import { dropPlan } from '../src/drop.js';
import init, { Archive, Packer } from '../vendor/openduru-archive/archive.js';

const root = new URL('../', import.meta.url), file = (n) => new Uint8Array(fs.readFileSync(new URL(`tests/fixtures/archive/${n}`, root)));

test('압축 파일 이름', () => {
  for (const n of ['과제.zip', '붙임.EGG', '자료.tar.gz', '묶음.7z.001', 'a.alz']) assert.ok(isArchive(n), n);
  for (const n of ['안내.hwpx', '표.xlsx', 'a.001', '집.zip.hwp']) assert.ok(!isArchive(n), n);
  assert.deepEqual(['과제.tar.gz', '붙임.part01.rar', '묶음.zip.001', '큰.vol1.egg', '글.egg'].map(stemOf), ['과제', '붙임', '묶음', '큰', '글']);
  assert.equal(volumeName('묶음.part02.rar', 1), '묶음.part01.rar'); assert.equal(volumeName('묶음.part09.rar', 10), '묶음.part10.rar');
  assert.deepEqual([1, 2, 3, 101, 102].map((n) => volumeName('a.rar', n)), ['a.rar', 'a.r00', 'a.r01', 'a.r99', 'a.s00']);
  assert.equal(volumeName('a.a03', 1), 'a.alz'); assert.equal(volumeName('a.alz', 2), 'a.a00'); assert.equal(volumeName('a.7z.003', 4), 'a.7z.004'); assert.equal(volumeName('a.zip', 2), null);
  assert.deepEqual(['a.r00', 'a.rar', 'a.part2.rar', 'a.zip', 'a.7z.002'].map(isLaterVolume), [true, false, true, false, true]);
});

test('끌어다 놓기', () => {
  const p = dropPlan([{ name: '묶음.7z.001' }, { name: '묶음.7z.002' }, { name: '안내.hwp' }], 'home');
  assert.equal(p.act, 'open'); assert.deepEqual(p.open.map((f) => f.name), ['묶음.7z.001', '안내.hwp']);
});

test('풀 자리는 늘 새 폴더 안이다', () => {
  assert.equal(safePath('../../evil.txt'), 'evil.txt'); assert.equal(safePath('C:\\Windows\\a.txt'), 'Windows/a.txt'); assert.equal(safePath('/etc/passwd'), 'etc/passwd');
  assert.equal(safePath('a/./b/../../c.txt'), 'a/b/c.txt'); assert.equal(safePath('....//x '), 'x'); assert.equal(safePart('CON.txt'), '_CON.txt'); assert.equal(safePart('com1'), '_com1');
  assert.equal(safePart('a.txt:Zone.Identifier'), 'a.txt_Zone.Identifier', '윈도우의 숨은 딸린 자료로 쓰지 못하게');
  assert.equal(safePart('안내\u202Etxt.exe'), '안내txt.exe', '글자 방향을 뒤집어 확장자를 속이지 못하게');
  assert.equal(safePart('끝점... '), '끝점'); assert.equal(safePart('나'.repeat(300) + '.hwpx').length, 180);
  const e = (name, more) => ({ name, size: 1, dir: false, link: false, ...more });
  const list = [e('묶음/a.txt'), e('묶음/A.TXT'), e('묶음/b', { dir: true }), e('묶음/b'), e('묶음/바로가기', { link: true }), e('묶음/setup.exe'), e('__MACOSX/묶음/._a.txt'), e('묶음/.DS_Store'), e('..')];
  const p = planExtract(list, list.map((_, i) => i));
  assert.deepEqual(p.files.map((f) => f.path), ['묶음/a.txt', '묶음/A (2).TXT', '묶음/b (2)']); assert.equal(p.top, '묶음');
  assert.deepEqual(p.skipped.map((s) => s.why), ['link', 'program', 'name']);
  const q = planExtract([e('a'), e('a/b.txt')], [0, 1]); assert.deepEqual([q.files.map((f) => f.path), q.dirs, q.top], [['a', 'a (2)/b.txt'], ['a (2)'], null], '파일과 폴더 이름이 같을 때');
  const deny = JSON.parse(fs.readFileSync(new URL('src-tauri/capabilities/default.json', root))).permissions.find((x) => x.identifier === 'fs:scope').deny.map((d) => d.path).filter((x) => x.startsWith('**/*.'));
  for (const d of deny) assert.deepEqual(planExtract([e(`x${d.slice(4)}`)], [0]).skipped.map((s) => s.why), ['program'], `${d}: 앱이 못 쓰는 종류는 미리 알린다`);
});

test('폴더별 목록', () => {
  const g = groupByFolder([{ name: '10반/나.hwp' }, { name: '2반/가.hwp' }, { name: '2반/', dir: true }, { name: '안내.hwp' }, { name: '빈 폴더/', dir: true }, { name: '__MACOSX/x' }]);
  assert.deepEqual(g.map((x) => [x.dir, x.files.map((f) => f.name)]), [['', ['안내.hwp']], ['2반', ['가.hwp']], ['10반', ['나.hwp']], ['빈 폴더', []]]);
  assert.equal(g[1].files[0].i, 1); assert.equal(showName('가'.normalize('NFD')), '가');
});

// 진짜 Worker 대신 같은 일을 하는 것. 일꾼 코드(worker.js)와 부르는 꼴이 같다
await init({ module_or_path: fs.readFileSync(new URL('vendor/openduru-archive/archive_bg.wasm', root)) });
let crash = 0, born = 0;
const spawn = () => {
  born++;
  let arc, packer;
  const w = { terminate() { w.dead = true; }, async postMessage({ id, op, ...d }) {
    await null;
    const say = (data) => { if (!w.dead) w.onmessage({ data: { id, ...data } }); };
    try {
      if (op === 'open') { arc = new Archive(d.parts, d.name, d.password ?? undefined, d.one, d.all, d.charset || ''); say({ ok: { format: arc.format, cut: arc.cut, solid: arc.solid, entries: arc.list() } }); }
      if (op === 'each') { if (crash-- > 0) { say({ dead: true, error: { code: 'crash', message: '' } }); return; } arc.each(new Uint32Array(d.want), d.password ?? undefined, (i, bytes, e) => { say({ one: i, bytes, error: e ? { code: e.code, message: e.message } : null }); return true; }); say({ ok: true }); }
      if (op === 'packStart') { packer = new Packer(d.kind, d.level, d.password ?? undefined, d.oldLock); say({ ok: true }); }
      if (op === 'packAdd') { packer.add(d.name, d.bytes ?? undefined, new Float64Array(d.when)); say({ ok: true }); }
      if (op === 'packEnd') say({ ok: packer.finish() });
    } catch (e) { say({ error: { code: e.code || 'damaged', message: e.message } }); }
  } };
  return w;
};
const open = (names, opts = {}) => new ArchiveClient(async () => [].concat(names).map(file), [].concat(names)[0], { spawn, ...opts });
const text = (b) => new TextDecoder().decode(b);

test('형식마다 같은 내용', async () => {
  for (const [names, pw, format] of [['cp949.zip', null, 'ZIP'], ['mac.zip', null, 'ZIP'], ['aes.zip', '비밀1234', 'ZIP'], ['hidden.7z', 'pw1234', '7Z'], ['plain.tar.gz', null, 'TAR.GZ'], ['plain.lzh', null, 'LZH'], ['plain.cab', null, 'CAB'], [['split.alz', 'split.a00'], null, 'ALZ'], [['split.vol1.egg', 'split.vol2.egg'], null, 'EGG']]) {
    const a = await open(names).open(pw);
    assert.equal(a.format, format);
    const i = a.entries.findIndex((e) => showName(e.name) === '과제 묶음/붙임1. 계획(안).csv');
    assert.ok(i >= 0, `${names}: ${a.entries.map((e) => e.name)}`);
    assert.equal(text(await a.read(i)), '이름,점수\n하늘,90\n', String(names));
  }
});

test('까닭을 알린다', async () => {
  const code = (p) => p.then(() => 'ok', (e) => { assert.ok(/(다|시오)\.$/.test(whyText(e)), e.code); return e.code; });
  assert.equal(await code(open('hidden.7z').open()), 'password'); assert.equal(await code(open('hidden.7z').open('틀림')), 'wrong-password');
  assert.equal(await code(open('split.vol1.egg').open()), 'volumes'); assert.equal(await code(open('rarfile-LICENSE.txt').open()), 'unknown');
  const locked = await open('oldlock.zip').open(); assert.equal(await code(locked.read(0)), 'password'); locked.password = '틀림'; assert.equal(await code(locked.read(0)), 'wrong-password'); locked.password = 'pw1234'; assert.equal((await locked.read(0)).length, 6600);
  assert.equal(await code((await open('bomb.zip', { limit: { one: 1 << 20, all: 1 << 20 } }).open()).read(0)), 'too-big'); assert.equal(await code((await open('liar.zip').open()).read(0)), 'damaged');
  const rar = await open('rar5-psw.rar').open(); assert.match(whyText(await rar.read(0).catch((e) => e)), /암호가 걸린 RAR/);
});

test('일꾼이 죽으면 새로 띄워 이어 간다', async () => {
  const a = await open('cp949.zip').open(), n = born; crash = 1;
  await assert.rejects(a.read(0), { code: 'crash' });
  assert.equal((await a.read(0)).length, 6600); assert.equal(born, n + 1);
});

test('묶고 다시 열기', async () => {
  for (const opts of [{}, { kind: '7z' }, { password: '비밀 1' }, { password: 'pw1', oldLock: true, level: 'best' }, { kind: 'tar' }, { kind: 'tgz' }, { kind: '7z', password: '비밀' }]) {
    const list = [{ name: '사진/', bytes: null, time: 0 }, { name: '사진/가을 운동회.txt', bytes: new TextEncoder().encode('만세'), time: new Date(2026, 9, 2, 10, 30).getTime() }];
    const z = await pack(async () => list.shift() || null, { ...opts, spawn });
    const a = await new ArchiveClient(async () => [z.slice()], 'x', { spawn }).open(opts.password ?? null), e = a.entries.find((x) => !x.dir);
    assert.equal(e.name, '사진/가을 운동회.txt'); assert.equal(e.locked, !!opts.password); assert.equal(text(await a.read(a.entries.indexOf(e))), '만세');
    assert.equal(new Date(e.time).getTime(), new Date(2026, 9, 2, 10, 30).getTime(), '고친 때가 그대로');
  }
});

test('이용 조건 글을 함께 싣는다', () => {
  const n = fs.readFileSync(new URL('public/archive/NOTICES.txt', root), 'utf8');
  for (const k of ['rar-reader', 'unegg', 'unalz', 'sevenz-rust2', 'zip 9', 'Andres Mejia']) assert.ok(n.includes(k), k);
});
