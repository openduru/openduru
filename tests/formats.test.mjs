// 형식 고르기: 목록이 바른지, 켜고 끄기와 탐색기 연결이 서로 맞는지
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { FORMATS, groupOf, formatOn, linked, openExts, linkedExts, setFormat, setLink, cleanFormats, openFilters, onlyFilters, groupLinked, setGroupLink, LINK_SETS, linkBase, linkEvery, linkSet, setLinked } from '../src/formats.js';
import { MEDIA } from '../src/media/formats.js';
import { ARCHIVE_EXTS } from '../src/archive/names.js';
import { isSlides } from '../src/slides/names.js';
import { isSheet } from '../src/sheet/names.js';
import { TOOLS, GROUPS, toolGroups } from '../src/tools/tool-list.js';
import { artExts, kindArt, kindSvg } from '../src/ui/kind-art.js';
import { logoSvg } from '../src/ui/brand-mark.js';

test('목록에 빠지거나 겹친 것이 없다', () => {
  const exts = FORMATS.flatMap((g) => g.exts.map((e) => e.ext)), ids = FORMATS.map((g) => g.id);
  assert.equal(new Set(exts).size, exts.length); assert.equal(new Set(ids).size, ids.length);
  for (const g of FORMATS) {
    assert.ok(g.title && g.does.endsWith('.') && /^OpenDuru\.[a-z]+$/.test(g.prog), g.id);
    assert.ok(fs.existsSync(`src/ui/icons/${g.icon}.svg`) || kindArt(g.icon), `${g.id}: 그림`);
    for (const e of g.exts) assert.ok(/^[a-z0-9]+$/.test(e.ext) && e.name, e.ext);
  }
  const html = fs.readFileSync('index.html', 'utf8');
  for (const id of [...TOOLS.map((t) => t.format).filter(Boolean), ...[...html.matchAll(/data-format="([^"]+)"/g)].map((m) => m[1])]) assert.ok(ids.includes(id), id);
});
test('형식마다 확장자가 적힌 그림이 있고, 탐색기 그림과 설치 목록이 빠지지 않는다', () => {
  const nsh = fs.readFileSync('src-tauri/nsis/file-icons.nsh', 'utf8'), icos = fs.readdirSync('src-tauri/icons/files').sort();
  for (const e of FORMATS.flatMap((g) => g.exts)) {
    const a = kindArt(e.ext); assert.ok(a.label.length <= 4 && a.color, e.ext);
    for (const small of [false, true]) assert.ok(!/undefined|NaN/.test(kindSvg(e.ext, small)), e.ext);
    assert.ok(nsh.includes(`openduru-${e.art || e.ext}-\${VERSION}.ico`), `${e.ext}: 설치 목록`);
  }
  assert.deepEqual(icos, artExts().map((x) => `${x}.ico`).sort(), 'node tools/brand/make.mjs를 다시 돌린다');
  assert.equal(kindArt('JPEG').label, 'JPG'); assert.equal(kindArt('exe'), undefined);
});
test('로고의 벡터 정본이 코드의 모양과 같다', () => assert.equal(fs.readFileSync('assets/logo.svg', 'utf8').trim(), logoSvg()));
test('보기와 압축이 여는 형식이 모두 들었다', () => {
  const of = (id) => FORMATS.find((g) => g.id === id).exts.map((e) => e.ext).sort();
  for (const [id, m] of [['photo', 'picture'], ['video', 'video'], ['sound', 'audio']]) assert.deepEqual(of(id), MEDIA.find((g) => g.id === m).formats.map((f) => f.ext).sort());
  for (const [id, is] of [['slides', isSlides], ['sheet', isSheet]]) assert.ok(of(id).every((x) => is(`가.${x}`)), id);
  assert.deepEqual(of('archive'), [...ARCHIVE_EXTS].sort());
});
test('파일 이름으로 묶음 찾기', () => {
  for (const [n, id] of [['안내.HWPX', 'hangul'], ['표.xls', 'sheet'], ['자료.tar.gz', 'archive'], ['묶음.7z.001', 'archive'], ['묶음.zip.003', 'archive'], ['a.001', undefined], ['사진.001.jpg', 'photo'], ['수업.mkv', 'video'], ['이름없음', undefined], ['폴더.zip/메모', undefined]]) assert.equal(groupOf(n)?.id, id, n);
});
test('켜고 끄기, 연결하기', () => {
  assert.ok(formatOn('archive')); assert.ok(linked('zip')); assert.ok(!linked('txt')); assert.ok(!linked('없음'));
  let s = setFormat(undefined, 'archive', false);
  assert.ok(!formatOn('archive', s)); assert.ok(!linked('zip', s), '끄면 연결도 없다'); assert.ok(!openExts(s).includes('zip')); assert.ok(!openFilters(s).some((f) => f.name === '압축 파일'));
  s = setFormat(setFormat(s, 'pdf', false), 'hangul', false); assert.ok(!formatOn('pdf', s) && !formatOn('hangul', s) && !linked('hwp', s), '한글과 PDF도 끌 수 있다');
  for (const id of ['archive', 'pdf', 'hangul']) s = setFormat(s, id, true); assert.deepEqual(s.off, []);
  s = setLink(setLink(s, 'egg', false), 'txt', true); assert.deepEqual(s.link, { egg: false, txt: true }); assert.ok(linkedExts(s).includes('txt') && !linkedExts(s).includes('egg'));
  assert.deepEqual(setLink(setLink(s, 'egg', true), 'txt', false).link, {}, '처음 값으로 돌아오면 적지 않는다');
  assert.deepEqual(cleanFormats({ off: ['sound', 'pdf', '몰라', 'sound'], link: { zip: false, exe: true, rar: 'x' } }), { off: ['sound', 'pdf'], link: { zip: false } });
  assert.deepEqual(cleanFormats(null), { off: [], link: {} });
});
test('확장자 연결을 묶음째 켜고 끄기', () => {
  let s = setGroupLink({ off: [], link: {} }, 'pdf', false); assert.ok(!linked('pdf', s) && !groupLinked('pdf', s) && formatOn('pdf', s), '열기는 그대로');
  assert.deepEqual(setGroupLink(s, 'pdf', true).link, {}, '켜면 처음 값으로');
  assert.ok(!groupLinked('text')); s = setGroupLink({ off: [], link: {} }, 'text', true); assert.ok(linked('txt', s) && linked('csv', s), '처음에 하나도 연결하지 않는 묶음은 모두 켠다');
  assert.deepEqual(onlyFilters('archive')[0].extensions, FORMATS.find((g) => g.id === 'archive').exts.map((e) => e.ext));
});
test('도구가 빠짐없이 묶음에 든다', () => {
  assert.equal(toolGroups(() => true).flatMap(([, t]) => t).length, TOOLS.length); assert.equal(GROUPS.length, 4);
});
test('여러 묶음을 한꺼번에 고르기', () => {
  const docs = LINK_SETS[0][1]; let s = linkSet({ off: [], link: {} }, docs, false); assert.ok(!setLinked(docs, s) && linked('mp4', s), '문서만 빠진다'); assert.deepEqual(linkSet(s, docs, true).link, {});
  s = linkEvery({ off: ['video'], link: {} }, true); assert.ok(linked('txt', s) && !linked('mp4', s) && !formatOn('video', s), '꺼 둔 형식은 켜지 않는다');
  assert.equal(linkedExts(linkEvery(s, false)).length, 0); assert.deepEqual(linkBase(s), { off: ['video'], link: {} });
  assert.ok(linked('wma') && linked('amr'));
});
