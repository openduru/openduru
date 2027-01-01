// 앱 창과 탐색기 메뉴의 작은 창이 부를 수 있는 것: 쓰는 명령은 모두 있고, 작은 창에는 압축에 쓰는 것만 있다. 파일 권한은 앱이 다루는 형식과 맞다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const read = (f) => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'), lib = read('src-tauri/src/lib.rs');
const commands = (fn) => { const at = lib.indexOf(`fn ${fn}(`); assert.ok(at > 0, fn); const s = lib.slice(lib.indexOf('generate_handler![', at) + 18).replace(/\/\/.*|#\[[^\n]*/g, ''); return s.slice(0, s.indexOf(']')).split(',').map((x) => x.trim().split('::').pop()).filter(Boolean); };
/** 그 화면이 읽는 모든 파일(필요할 때 읽는 것 포함) */
function reach(from) {
  const seen = new Set(), go = (f) => { if (seen.has(f) || !/\.js$/.test(f)) return; seen.add(f); for (const [, m] of read(f).matchAll(/(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g)) go(path.join(path.dirname(f), m.split('?')[0])); };
  go(from); return [...seen];
}
const called = (files) => [...new Set(files.flatMap((f) => [...read(f).matchAll(/invoke(?:\?\.)?\(\s*'([a-z_:|]+)'/g)].map((m) => m[1])))].filter((c) => !c.startsWith('plugin:'));
const cap = (n) => JSON.parse(read(`src-tauri/capabilities/${n}.json`));

test('앱 창이 부르는 명령은 모두 있다', () => {
  const have = new Set(commands('handler')), all = called(reach('src/main.js')); assert.ok(all.length > 40);
  assert.deepEqual(all.filter((c) => !have.has(c) && c !== 'job_take'), []); assert.ok(!have.has('job_take'));
});
test('작은 창에는 압축에 쓰는 명령만 있다', () => {
  assert.deepEqual(commands('job_handler').sort(), ['arc_ask', 'arc_close', 'arc_place', 'arc_start', 'arc_stop', 'job_take', 'pack_list', 'show_folder']);
  const own = called(['src/archive/job.js', 'src/archive/extract.js', 'src/archive/pack-ui.js', 'src/archive/hash-ui.js', 'src/archive/native.js', 'src/archive/client.js']); assert.deepEqual(own.filter((c) => !commands('job_handler').includes(c)), ['arc_drag']); // 끌어내기는 압축 탭에만 있다
  const run = lib.slice(lib.indexOf('fn run_job')); assert.match(run.slice(0, run.indexOf('\n}\n')), /invoke_handler\(job_handler\(\)\)/);
});
test('파일 권한은 형식마다 적고, 지우기는 복구 사본과 임시 파일뿐이다', async () => {
  const { permissions } = cap('default'), of = (id) => permissions.find((p) => p.identifier === id)?.allow?.map((a) => a.path) || [];
  assert.deepEqual(permissions.filter((p) => typeof p === 'string' && p.startsWith('fs:')), [], '자리를 적지 않은 파일 권한은 없다'); 
  // fs:scope의 allow는 창을 가리지 않고 모든 창의 파일 권한에 더해진다. 작은 창에 적어도 앱 창이 넓어진다
  for (const f of fs.readdirSync('src-tauri/capabilities')) assert.equal(cap(f.replace('.json', '')).permissions.find((p) => p.identifier === 'fs:scope')?.allow, undefined, f);
  for (const id of ['read-file', 'write-file', 'rename', 'remove', 'mkdir']) assert.deepEqual(of(`fs:allow-${id}`).filter((p) => !/^\*\*\/\*\.[a-z0-9-]+$/.test(p) && !/^\$APPDATA\/(recovery|backup)(\/\*{1,2})?$/.test(p)), [], id);
  for (const id of ['write-file', 'rename']) assert.ok(of(`fs:allow-${id}`).includes('$APPDATA/backup/**'), `백업 ${id}`); // 백업은 임시 이름에 쓴 뒤 이름을 바꾼다
  assert.deepEqual(of('fs:allow-remove').sort(), ['$APPDATA/recovery/*', '**/*.openduru-tmp']);
  const { groups } = JSON.parse(read('src/formats.json')), { mediaExts } = await import('../src/media/formats.js'), may = (id, e) => of(`fs:allow-${id}`).includes(`**/*.${e}`);
  assert.deepEqual([...groups.flatMap((g) => g.exts.map((e) => e.ext)), ...mediaExts(), 'ttf', 'otf', 'ttc'].filter((e) => !may('read-file', e)), [], '여는 형식');
  const save = [...read('src/platform.js').matchAll(/extensions: \[([^\]]+)\]/g)].flatMap((m) => [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1])); assert.ok(save.length > 15);
  assert.deepEqual([...save, 'ppsm', 'potx', 'webp', 'bak', 'openduru-tmp'].filter((e) => !may('write-file', e) || !may('rename', e)), [], '만드는 형식');
  assert.deepEqual(['exe', 'lnk', 'ps1', 'bat', 'js', 'dll', 'json', 'ini'].filter((e) => may('write-file', e) || may('rename', e)), []);
});
test('떼어 낸 재생 목록 창은 파일을 건드리지 못하고 앱의 명령을 부르지 않는다', () => {
  assert.deepEqual([cap('list').windows, cap('list').permissions], [['list-*'], ['core:default', 'core:window:allow-start-dragging']]);
  assert.deepEqual(called(reach('src/media/list-window.js')), []);
});
test('창 밖에 그리는 메뉴 창은 보이고 숨기는 것만 한다', () => {
  assert.deepEqual([cap('pop').windows, cap('pop').permissions], [['pop-*'], ['core:default', 'core:window:allow-show', 'core:window:allow-hide', 'core:window:allow-set-focus']]);
  assert.deepEqual(called(reach('src/ui/menu-pop.js')), []);
});
test('ODT 도우미: 묶음에 들고, 앱과 표가 같다', () => {
  assert.equal(JSON.parse(read('src-tauri/tauri.windows.conf.json')).bundle.resources['odt/openduru-odt.exe'], 'odt/openduru-odt.exe');
  const mark = /MARK: &str = "([^"]+)"/.exec(read('src-tauri/crates/pdfconvert/src/odt.rs'))[1]; assert.ok(read('src-tauri/crates/pdfconvert/odt/openduru-odt.cs').includes(`"${mark}"`));
});
