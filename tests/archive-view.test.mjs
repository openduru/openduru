// 압축 탭: 폴더로 보기, 풀 자리 정하기, 설정 읽기, 탐색기 메뉴가 화면과 앱(러스트)에서 같은지
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { crumbs, makeTree, rowsOf, under } from '../src/archive/tree.js';
import { ARCHIVE_BASE, archiveOptions, MENU_ITEMS, skipTest } from '../src/archive/options.js';
import { planExtract } from '../src/archive/names.js';
import { entryName, outNames } from '../src/archive/native.js';

const e = (name, size = 1, more) => ({ name, size, packed: size, dir: name.endsWith('/'), link: false, time: '2026-10-02T10:30:00', ...more });
const list = [e('과제/10반/나.hwp', 5), e('과제/2반/가.hwp', 3), e('과제/2반/'), e('안내.pdf', 9), e('빈 폴더/'), e('__MACOSX/x'), e('\u1100\u1161.txt', 2)];
const names = (o) => rowsOf(makeTree(list), o).map((r) => r.name);

test('폴더로 들어가며 본다', () => {
  assert.deepEqual(names({}), ['과제', '빈 폴더', '가.txt', '안내.pdf'], '폴더가 위, 맥이 넣은 파일은 감추고 풀어 쓴 이름은 합친다');
  assert.deepEqual(names({ dir: '과제' }), ['2반', '10반'], '사람이 읽는 차례');
  const t = makeTree(list); assert.deepEqual([t.get('과제').size, t.get('과제').count, t.get('').count], [8, 2, 4]);
  assert.deepEqual(under(t, '과제/2반').sort(), [1, 2]); assert.deepEqual(crumbs('과제/2반'), [['과제', '과제'], ['2반', '과제/2반']]);
  assert.deepEqual(names({ dir: '없는 폴더' }), names({}));
});
test('찾기와 한꺼번에 보기, 차례', () => {
  assert.deepEqual(rowsOf(makeTree(list), { query: '가' }).map((r) => [r.name, r.from]), [['가.hwp', '과제/2반'], ['가.txt', '']]);
  assert.deepEqual(names({ flat: true }), ['가.hwp', '가.txt', '나.hwp', '안내.pdf']);
  assert.deepEqual(names({ flat: true, by: 'size', down: true }), ['안내.pdf', '나.hwp', '가.hwp', '가.txt']);
  const many = Array.from({ length: 60000 }, (_, i) => e(`반${i % 300}/파일 ${i}.txt`)), t = performance.now();
  assert.equal(rowsOf(makeTree(many), { flat: true }).length, 60000); assert.ok(performance.now() - t < 4000);
});
test('고른 폴더에서부터 풀고, 프로그램은 설정에 따른다', () => {
  const p = planExtract(list, [1], { strip: '과제' }); assert.deepEqual(p.files.map((f) => f.path), ['2반/가.hwp']);
  assert.equal(planExtract([e('a.exe')], [0]).files.length, 0); assert.equal(planExtract([e('a.exe')], [0], { programs: true }).files.length, 1);
  assert.deepEqual(planExtract([e('과제/../../밖.txt')], [0], { strip: '과제' }).files.map((f) => f.path), ['밖.txt'], '폴더 밖으로 나가지 못한다');
});
test('설정: 모르는 값은 처음 값으로', () => {
  const o = archiveOptions({ where: '몰라', same: 'over', skip: ['*.tmp', 3], openAfter: 'x', items: ['zip'], items07: true });
  assert.deepEqual([o.where, o.same, o.skip, o.openAfter, o.items], ['smart', 'over', ['*.tmp'], true, ['zip']]); assert.deepEqual(archiveOptions({ items: ['zip', 'pdf'] }).items, ['zip', 'pdf', 'play', 'add', 'view'], '0.7.0 전에 고른 목록에는 새 항목을 한 번 보탠다');
  const skip = skipTest(['*.tmp', 'node_modules', ' ', 'a?.log']); assert.deepEqual(['x/a.TMP', 'p/node_modules/z.js', 'ab.log', 'abc.log', 'tmp'].map(skip), [true, true, true, false, false]);
  assert.equal(skipTest([])('무엇이든'), false);
});
test('탐색기 메뉴: 화면의 목록과 등록하는 목록이 같다', () => {
  const rs = fs.readFileSync(new URL('../src-tauri/src/shell/plan.rs', import.meta.url), 'utf8');
  const items = [...rs.matchAll(/Item \{ id: "(\w+)", title: \["([^"]+)", "([^"]+)"\], on: On::(\w+), base: (true|false) \}/g)];
  assert.deepEqual(items.map((m) => [m[1], m[5] === 'true']), MENU_ITEMS.map((i) => [i[0], i[2]]));
  for (const [k, m] of items.entries()) assert.equal(MENU_ITEMS[k][1].replace('OpenDuru', '두루두루'), m[2]);
  const job = fs.readFileSync(new URL('../src/archive/job.js', import.meta.url), 'utf8');
  for (const [id] of MENU_ITEMS) if (!['open', 'play', 'add', 'view', 'pdf'].includes(id)) assert.ok(job.includes(`'${id}'`), `${id}: 작은 창이 하는 일`);
});
test('압축 탭의 단추마다 할 일이 있고, 설정마다 칸이 있다', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8'), view = fs.readFileSync(new URL('../src/archive/view.js', import.meta.url), 'utf8'), page = fs.readFileSync(new URL('../src/ui/settings-page.js', import.meta.url), 'utf8');
  const cmds = view.slice(view.indexOf('const cmds = {'), view.indexOf('/** 지금 쓸 수 있는 단추'));
  for (const [, c] of html.matchAll(/data-arc="([^"]+)"/g)) if (c !== 'settings') assert.match(cmds, new RegExp(`(^|[\\s,{'])${c}'?[:,]`), c);
  for (const k of Object.keys(ARCHIVE_BASE)) if (!['tree', 'items', 'items07'].includes(k)) assert.ok(page.includes(`'${k}'`), k);
});
test('두 번 누르기는 dblclick에 기대지 않는다', () => {
  // 첫 누름에 줄을 새로 그린다. 크롬(윈도우 앱의 화면)은 누르던 줄이 없어지면 dblclick을 보내지 않아 폴더도 파일도 열리지 않는다
  const view = fs.readFileSync(new URL('../src/archive/view.js', import.meta.url), 'utf8');
  assert.doesNotMatch(view, /addEventListener\('dblclick'/); assert.match(view, /e\.detail === 2 && n === pressed/);
});
test('나눠 담기: 생길 수 있는 조각의 자리를 모두 살피고 묻는다', () => {
  assert.deepEqual(outNames('a.zip'), ['a.zip', 'a.zip.001']);
  const few = outNames('a.zip', 1e6, [{ name: '가.bin', size: 25e5 }]); assert.ok(few.includes('a.zip.003') && few.length < 10, `${few.length}`);
  assert.equal(outNames('a.zip', 1, [{ name: 'a', size: 1e9 }]).at(-1), 'a.zip.999');
  const ui = fs.readFileSync(new URL('../src/archive/pack-ui.js', import.meta.url), 'utf8');
  assert.doesNotMatch(ui, /\.001`/, '첫 조각만 보면 뒤의 조각을 묻지 않고 덮어쓴다');
});
test('잠근 ZIP에 넣기 전에 암호를 묻는다', () => {
  const view = fs.readFileSync(new URL('../src/archive/view.js', import.meta.url), 'utf8'), add = view.slice(view.indexOf('async function addPaths'), view.indexOf('async function add('));
  assert.ok(add.indexOf('unlock(me') > 0 && add.indexOf('unlock(me') < add.indexOf('await edit('));
});
test('앱을 지우는 길마다 탐색기 등록을 치운다', () => {
  // 메뉴와 연결은 앱이 적으므로 설치 프로그램이 저절로 치우지 못한다. 치우는 단계가 있는 설치 파일만 만든다
  const conf = JSON.parse(fs.readFileSync(new URL('../src-tauri/tauri.conf.json', import.meta.url), 'utf8')), hooks = fs.readFileSync(new URL('../src-tauri/nsis/hooks.nsh', import.meta.url), 'utf8');
  assert.deepEqual(conf.bundle.targets, ['nsis']);
  assert.match(hooks.slice(hooks.indexOf('!macro NSIS_HOOK_PREUNINSTALL')), /--shell-unregister/);
});

test('맥에서 묶음에 넣는 이름은 붙인 꼴(NFC)이고, 다른 기기는 그대로다', () => {
  const nfd = '한글이름.txt'.normalize('NFD');
  assert.equal(entryName(nfd), /Mac/.test(navigator.platform) ? '한글이름.txt' : nfd);
  assert.equal(entryName('a/b.txt'), 'a/b.txt');
});
