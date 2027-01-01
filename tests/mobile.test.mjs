// 안드로이드 화면(src/mobile)에서 화면 없이 볼 수 있는 것: 화면 자판, 나눠 읽기, 이름 알아내기, 쪽 비우기, 시험 기록
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readSoft, setupSoftInput, PAD } from '../src/mobile/soft-input.js';
import { readCopy, putCopy, toBase64, fromBase64, mimeOf, pickMime } from '../src/mobile/native.js';
import { isMobileApp } from '../src/platform.js';
import { withExt } from '../src/mobile/name.js';
import { evict, keepAround } from '../src/mobile/evict.js';
import { setupTouch } from '../src/mobile/touch.js';
import { mediaExts } from '../src/media/formats.js';

let pass = 0; const ok = (n, f) => { f(); pass++; console.log('  ✓', n); };

ok('친 글은 앞의 빈칸을 떼고 넣는다', () => assert.deepEqual(readSoft(`${PAD}한글`), { back: 0, text: '한글' }));
ok('칸이 비면 지우기 한 번', () => assert.deepEqual(readSoft(''), { back: 1, text: '' }));
ok('빈칸 두 번을 마침표로 바꾸면 하나 지우고 넣는다', () => assert.deepEqual(readSoft('. '), { back: 1, text: '. ' }));
ok('빈칸 하나는 글이다', () => assert.deepEqual(readSoft(`${PAD} `), { back: 0, text: ' ' }));

{ // 편집기처럼 칸을 비우는 받는 곳과 함께 돌려 본다
  class El extends EventTarget { value = ''; setSelectionRange() {} }
  const ta = new El(), got = [];
  const docTarget = new EventTarget(); globalThis.document = docTarget;
  globalThis.KeyboardEvent = class extends Event { constructor(t, o) { super(t, o); this.key = o.key; } };
  ta.addEventListener('keydown', (e) => got.push(`<${e.key}>`));
  ta.addEventListener('input', (e) => { if (e.isComposing) return; const t = ta.value; ta.value = ''; if (t) got.push(t); });
  ta.addEventListener('compositionend', (e) => { got.push(e.data); ta.value = ''; });
  setupSoftInput(ta);
  const fire = (type, more = {}) => { // 화면에서는 문서가 먼저 잡고 칸이 나중에 받는다
    const make = () => Object.assign(new Event(type), more);
    const cap = make(); Object.defineProperty(cap, 'target', { value: ta }); docTarget.dispatchEvent(cap); ta.dispatchEvent(make());
  };
  ta.dispatchEvent(new Event('focus'));
  ok('잡으면 빈칸을 채워 둔다', () => assert.equal(ta.value, PAD));
  ta.value = PAD + 'a'; fire('input', { isComposing: false });
  ta.value = ''; fire('input', { isComposing: false });
  ok('글자와 지우기가 차례로 간다', () => { assert.deepEqual(got, ['a', '<Backspace>']); assert.equal(ta.value, PAD); });
  got.length = 0; ta.value = PAD + '하'; fire('input', { isComposing: true });
  ok('조합하는 동안은 건드리지 않는다', () => { assert.equal(ta.value, PAD + '하'); assert.deepEqual(got, []); });
  fire('compositionend', { data: '한' });
  ok('조합이 끝나면 다시 빈칸', () => { assert.equal(ta.value, PAD); assert.deepEqual(got, ['한']); });
  delete globalThis.document;
}

{
  const all = new Uint8Array(4_000_001).map((_, i) => i * 7), log = [];
  const bridge = { read: (p, at, n) => { log.push(at); return toBase64(all.subarray(at, at + n)); }, drop: (p) => log.push(`drop ${p}`) };
  const got = await readCopy('/x', all.length, () => {}, bridge);
  ok('큰 문서를 나눠 읽고 사본을 지운다', () => { assert.ok(Buffer.compare(got, all) === 0); assert.equal(log.length, 4); assert.equal(log.at(-1), 'drop /x'); });
  await assert.rejects(readCopy('/x', 10, () => {}, { read: () => '', drop: () => log.push('drop2') }));
  ok('읽다 멈춰도 사본을 지운다', () => assert.equal(log.at(-1), 'drop2'));
  ok('base64 되돌리기', () => assert.deepEqual([...fromBase64(toBase64(new Uint8Array([0, 255, 3])))], [0, 255, 3]));
}
{
  // iOS의 다리는 답을 나중에 준다(#372). 같은 일이 그대로 되어야 한다
  const all = new Uint8Array(2_000_000).map((_, i) => i * 3), parts = [];
  const later = { read: async (p, at, n) => toBase64(all.subarray(at, at + n)), drop: async () => {}, begin: async () => '/t', write: async (p, part) => { parts.push(part); } };
  const got = await readCopy('/y', all.length, () => {}, later);
  ok('답을 나중에 주는 다리로도 나눠 읽는다', () => assert.ok(Buffer.compare(got, all) === 0));
  const at = await putCopy(all, 'a.bin', later);
  ok('답을 나중에 주는 다리로도 나눠 쓴다', () => { assert.equal(at, '/t'); assert.ok(Buffer.compare(Buffer.concat(parts.map((x) => Buffer.from(fromBase64(x)))), all) === 0); });
  globalThis.DuruApple = {};
  ok('iOS 다리가 있으면 모바일 앱이다', () => assert.equal(isMobileApp(), true));
  delete globalThis.DuruApple;
  ok('다리가 없으면 모바일 앱이 아니다', () => assert.equal(isMobileApp(), false));
}
ok('이름 끝이 없으면 앞머리로 안다', () => {
  assert.equal(withExt('공문', new Uint8Array([0x25, 0x50, 0x44, 0x46])), '공문.pdf');
  assert.equal(withExt('공문', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0])), '공문.hwp');
  assert.equal(withExt('공문', Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), Buffer.alloc(26), Buffer.from('mimetypeapplication/hwp+zip')])), '공문.hwpx');
  assert.equal(withExt('공문.HWP', new Uint8Array(4)), '공문.HWP'); assert.equal(withExt('뭐지', new Uint8Array(4)), '뭐지');
});
ok('파일 종류 이름', () => { assert.equal(mimeOf('a.PDF'), 'application/pdf'); assert.equal(mimeOf('a.zzz'), 'application/octet-stream'); });

{
  const v = { adapter: { svgCache: new Map(), viewCache: new Map(), plainCache: new Map() }, current: 10, visible: new Set([10, 11, 14]), rendered: new Map(), pageEls: [] };
  for (let i = 0; i < 20; i++) { v.pageEls.push({ innerHTML: '<svg>' }); v.rendered.set(i, 1); v.adapter.svgCache.set(i, 'x'); v.adapter.viewCache.set(i, 'x'); v.adapter.plainCache.set(i, 'x'); }
  const n = evict(v, keepAround(false));
  ok('지금 쪽 둘레와 보이는 쪽만 남긴다', () => { assert.deepEqual([...v.rendered.keys()], [8, 9, 10, 11, 12, 14]); assert.deepEqual([...v.adapter.svgCache.keys()], [8, 9, 10, 11, 12, 14]); assert.equal(v.adapter.viewCache.size, 6); assert.equal(v.adapter.plainCache.size, 6); assert.equal(n, 14); assert.ok(!v.pageEls[0].innerHTML.includes('svg')); });
}
ok('쪽 그림을 담는 곳의 이름이 엔진 쪽과 같다', () => {
  const doc = fs.readFileSync(new URL('../src/hwp-doc.js', import.meta.url), 'utf8'), used = /\[(a\.\w+(?:, a\.\w+)*)\]/.exec(fs.readFileSync(new URL('../src/mobile/evict.js', import.meta.url), 'utf8'))[1];
  assert.deepEqual(used.split(', ').map((x) => x.slice(2)).sort(), [...new Set([...doc.matchAll(/this\.(\w+Cache) = new Map/g)].map((m) => m[1]))].sort());
});
ok('고를 파일의 종류: 사진만, 소리만, PDF만 아니면 모두 보인다', () => {
  assert.equal(pickMime('.png,.jpg,.JPEG'), 'image/*'); assert.equal(pickMime('image/png, image/webp'), 'image/*'); assert.equal(pickMime('.mp3,.wav'), 'audio/*'); assert.equal(pickMime('.pdf'), 'application/pdf');
  assert.equal(pickMime('.hwp,.hwpx'), '*/*'); assert.equal(pickMime('.pdf,.png'), '*/*'); assert.equal(pickMime(''), '*/*');
});
ok('앱 이름: 한국어는 두루두루, 그 밖에는 OpenDuru. 식별자는 그대로', () => {
  const xml = (d) => fs.readFileSync(new URL(`../src-tauri/android/res/${d}/strings.xml`, import.meta.url), 'utf8'), conf = JSON.parse(fs.readFileSync(new URL('../src-tauri/tauri.android.conf.json', import.meta.url), 'utf8'));
  assert.ok(xml('values').includes('app_name">OpenDuru<')); assert.ok(xml('values-ko').includes('app_name">두루두루<')); assert.equal(conf.identifier, 'com.openduru.app');
});
{ // 손가락: 가짜 화면으로 두드려 본다(두 손가락은 mobile-zoom.test.mjs)
  class Box extends EventTarget { style = {}; scrollBy() {} getBoundingClientRect() { return { left: 0, right: 400, top: 0, bottom: 800, width: 400 }; } contains() { return true; } closest() { return null; } }
  class Ev extends Event { constructor(t, { bubbles, cancelable, ...o }) { super(t, { bubbles: true, cancelable: true }); Object.assign(this, o); } }
  globalThis.PointerEvent = Ev;
  const page = new Box(), scroll = new Box(), log = []; const editing = true;
  page.addEventListener('pointerdown', (e) => log.push(`down ${e.clientX}`)); globalThis.document = { elementFromPoint: () => page, createElement: () => ({ style: {}, setAttribute() {}, classList: { add() {}, remove() {} } }), body: { append() {} } };
  setupTouch({ viewer: { scrollEl: scroll, pagesEl: page, adapter: {}, scale: 0.5 }, editing: () => editing, floor: () => 0.5, onZoom: () => {}, onTap: () => {}, onPress: () => log.push('자판') });
  const on = (type, o) => { const e = new Ev(type, { pointerType: 'touch', isPrimary: true, clientX: 50, clientY: 60, ...o }); Object.defineProperty(e, 'isTrusted', { value: true }); Object.defineProperty(e, 'target', { value: page }); scroll.dispatchEvent(e); return e; };
  on('pointerdown'); on('pointerup'); const end = on('touchend', { touches: [] });
  ok('고칠 때 두드리면 커서를 놓고, 초점을 뺏는 마우스 흉내를 막는다', () => { assert.deepEqual(log, ['down 50', '자판']); assert.ok(end.defaultPrevented); });
  ok('다음 손가락에는 막은 것이 남지 않는다', () => { on('pointerdown'); assert.ok(!on('touchend', { touches: [] }).defaultPrevented); on('pointercancel'); });
  delete globalThis.document;
}
ok('화면이 부르는 함수는 코틀린에 모두 있다', () => {
  const kt = fs.readFileSync(new URL('../src-tauri/android/DuruBridge.kt', import.meta.url), 'utf8'), js = ['native', 'media', 'sound', 'back', 'host'].map((f) => fs.readFileSync(new URL(`../src/mobile/${f}.js`, import.meta.url), 'utf8')).join('\n');
  const has = new Set([...kt.matchAll(/@JavascriptInterface\s+fun (\w+)/g)].map((m) => m[1]));
  for (const [, f] of js.matchAll(/(?:bridge\(\)\??|\bbridge\??|\bb)\.(\w+)\(/g)) if (!['subarray', 'toBase64', 'click'].includes(f)) assert.ok(has.has(f), f);
});
ok('안드로이드 앱은 윈도우 쪽 권한을 받지 않는다', () => {
  const cap = (f) => JSON.parse(fs.readFileSync(new URL(`../src-tauri/capabilities/${f}.json`, import.meta.url), 'utf8'));
  assert.ok(!cap('default').platforms.includes('android')); assert.deepEqual(cap('mobile').permissions, []);
});
ok('안드로이드 XML의 설명글에 --가 없다(있으면 앱 빌드가 멈춘다)', () => {
  const dir = new URL('../src-tauri/android/', import.meta.url), files = fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith('.xml'));
  assert.ok(files.length >= 5);
  for (const f of files) for (const [, c] of fs.readFileSync(new URL(f.replace(/\\/g, '/'), dir), 'utf8').matchAll(/<!--([\s\S]*?)-->/g)) assert.ok(!c.includes('--') && !c.endsWith('-'), f);
});
ok('사본 없이 읽을 형식이 보기의 형식과 같다', () => {
  const kt = fs.readFileSync(new URL('../src-tauri/android/DuruBridge.kt', import.meta.url), 'utf8'), list = /val MEDIA = setOf\(([^)]+)\)/.exec(kt)[1];
  assert.deepEqual([...list.matchAll(/"(\w+)"/g)].map((m) => m[1]).sort(), mediaExts().sort());
  const swift = fs.readFileSync(new URL('../src-tauri/ios/DuruBridge.swift', import.meta.url), 'utf8'), ios = /static let media: Set<String> = \[([^\]]+)\]/.exec(swift)[1];
  assert.deepEqual([...ios.matchAll(/"(\w+)"/g)].map((m) => m[1]).sort(), mediaExts().sort(), 'iOS');
});
ok('안드로이드 화면 글은 해요체를 쓰지 않고, 줄마다 설명을 달지 않는다(docs/BRAND.md 3절)', () => {
  const dir = new URL('../', import.meta.url), files = ['mobile.html', ...fs.readdirSync(new URL('src/mobile/', dir)).filter((f) => f.endsWith('.js')).map((f) => `src/mobile/${f}`), 'src-tauri/android/MainActivity.kt'];
  for (const f of files) for (const [n, l] of fs.readFileSync(new URL(f, dir), 'utf8').split('\n').entries()) if (!/^\s*(\/\/|\*|\/\*|<!--)/.test(l)) assert.doesNotMatch(l.replace(/\/\/ .*$/, ''), /[어아에예세해게네까]요[.'"`!?<]/, `${f}:${n + 1}`);
  assert.doesNotMatch(fs.readFileSync(new URL('src/mobile/home.js', dir), 'utf8'), /note|<small/);
});
ok('iOS 다리는 스위프트에 없는 인쇄와 새 다리를 없다고 답한다', () => {
  const g = { window: {}, document: {}, setTimeout };
  new Function('window', 'document', 'setTimeout', fs.readFileSync(new URL('../src-tauri/ios/bridge.js', import.meta.url), 'utf8'))(g.window, g.document, setTimeout);
  assert.equal(g.window.DuruApple.print, undefined); assert.equal(g.window.DuruApple.printView, undefined);
  for (const fn of ['useLang', 'saveBeside', 'shelfOver']) assert.equal(g.window.DuruApple[fn], undefined, fn);
  assert.equal(typeof g.window.DuruApple.openLink, 'function');
});
console.log(`안드로이드 화면 ${pass}가지 통과`);
