// 안드로이드의 뒤로 가기: 화면마다 무엇부터 닫히는지. 휴대폰과 태블릿의 실제 차례(phoneSteps, tabletSteps)를 가짜 화면으로 눌러 본다.
import assert from 'node:assert/strict';
import { hear } from '../src/mobile/native.js';
import { backWay, showBack, phoneSteps, setupBack, tabletSteps } from '../src/mobile/back.js';

let pass = 0; const ok = async (n, f) => { await f(); pass++; console.log('  통과', n); };
globalThis.document = { body: {} };
const later = () => new Promise((r) => setTimeout(r));

/** on: 지금 떠 있는 것. 닫으면 하나씩 빠진다. windows: 겹쳐 뜬 창들(나중 것이 위) */
function screen(steps, start) {
  const s = { on: new Set(start.filter((x) => typeof x === 'string')), windows: start.find(Array.isArray) || [], deep: start.find((x) => typeof x === 'number') || 0, dirty: false, log: [], held: null };
  const is = (n) => () => s.on.has(n), off = (n) => () => { s.on.delete(n); s.log.push(n); };
  const shared = [{ name: '메뉴', open: is('메뉴'), close: off('메뉴') }, { name: '창', open: () => s.windows.length > 0, key: () => s.windows.at(-1), close: () => { s.log.push(s.windows.pop()); } }, { name: '발표', open: is('발표'), close: off('발표') }];
  const ask = () => new Promise((r) => { s.windows.push('저장할지 묻는 창'); s.answer = (v) => { s.windows.pop(); if (v) off('문서')(); r(); }; });
  const layers = steps({
    isSheet: is('아래 창'), sheetKey: () => '아래 창', closeSheet: off('아래 창'), isBusy: is('여는 중'), stopBusy: () => { if (s.on.has('취소')) off('여는 중')(); }, isWide: is('화면 가득'), unwide: off('화면 가득'), isFind: is('찾기'), closeFind: off('찾기'),
    isEdit: is('고치기'), stopEdit: off('고치기'), isPdfTool: is('PDF 도구'), dropPdfTool: off('PDF 도구'), isDeep: () => s.deep > 0, folderUp: () => { s.deep--; s.log.push('위 폴더'); },
    isDoc: is('문서'), closeDoc: () => (s.dirty ? ask() : off('문서')()), isTab: is('설정'), goHome: off('설정'), isUnsaved: is('저장 안 한 파일'), askUnsaved: off('저장 안 한 파일'),
  }, shared);
  s.sync = setupBack(layers, { holdBack: (v) => { s.held = v; } }); s.press = async () => { hear.back(); await later(); }; s.sync();
  return s;
}
const walk = async (steps, start, want) => { const s = screen(steps, start); for (const w of want) { assert.equal(s.held, true, `${w} 앞에서 앱이 받는다`); await s.press(); assert.equal(s.log.at(-1), w); } assert.equal(s.held, false, '다 닫으면 안드로이드에 맡긴다'); const n = s.log.length; await s.press(); assert.equal(s.log.length, n); };

const PHONE = [
  ['처음 화면', [], []],
  ['도구 화면에서 처음 화면으로', ['설정'], ['설정']],
  ['넣어 둔 파일에 저장 안 한 것이 있으면 나가기 전에 묻는다', ['설정', '저장 안 한 파일'], ['설정', '저장 안 한 파일']],
  ['설정의 옵션 메뉴', ['설정', '메뉴'], ['메뉴', '설정']],
  ['도구 창', ['설정', ['도구 창']], ['도구 창', '설정']],
  ['문서 보기 → 처음 화면', ['문서'], ['문서']],
  ['찾기 → 문서', ['문서', '찾기'], ['찾기', '문서']],
  ['글 고치기 → 보기 → 처음 화면', ['문서', '고치기'], ['고치기', '문서']],
  ['글 고치기의 옵션 창과 메뉴', ['문서', '고치기', '아래 창', '메뉴'], ['메뉴', '아래 창', '고치기', '문서']],
  ['쪽 고르기: 크게 보기 → 펼치기 → 도구 창 → 문서', ['문서', ['도구 창', '펼치기', '크게 보기']], ['크게 보기', '펼치기', '도구 창', '문서']],
  ['사진 편집: 옵션 → 편집 창 → 사진 보기', ['문서', ['사진 편집'], '메뉴'], ['메뉴', '사진 편집', '문서']],
  ['화면 가득 → 보기', ['문서', '화면 가득'], ['화면 가득', '문서']],
  ['발표 → 문서', ['문서', '발표'], ['발표', '문서']],
  ['압축 안의 폴더는 위 폴더로', ['문서', 2], ['위 폴더', '위 폴더', '문서']],
];
for (const [name, start, want] of PHONE) await ok(`휴대폰, ${name}`, () => walk(phoneSteps, start, want));
const TABLET = [
  ['찾기 → 탭', ['문서', '찾기'], ['찾기', '문서']], ['PDF 도구 → 탭', ['문서', 'PDF 도구'], ['PDF 도구', '문서']], ['메뉴 → 창 → 탭', ['문서', ['글자 모양'], '메뉴'], ['메뉴', '글자 모양', '문서']],
  ['화면 가득 → 탭', ['문서', '화면 가득'], ['화면 가득', '문서']], ['압축 안의 폴더', ['문서', 1], ['위 폴더', '문서']],
];
for (const [name, start, want] of TABLET) await ok(`태블릿, ${name}`, () => walk(tabletSteps, start, want));

await ok('저장 안 한 것이 있으면 먼저 묻고, 묻는 창을 뒤로 닫으면 문서에 남는다. 다시 뒤로 가면 또 묻는다', async () => {
  const s = screen(phoneSteps, ['문서']); s.dirty = true;
  await s.press(); assert.deepEqual(s.windows, ['저장할지 묻는 창']); assert.equal(s.held, true);
  const [first] = [s.answer]; await s.press(); assert.equal(s.log.at(-1), '저장할지 묻는 창'); assert.ok(s.on.has('문서')); s.windows.push('x'); first(false); await later(); // 묻는 창이 닫혀 그 일이 끝난다
  await s.press(); assert.deepEqual(s.windows, ['저장할지 묻는 창']); s.answer(true); await later(); assert.ok(!s.on.has('문서')); s.sync(); assert.equal(s.held, false);
});
await ok('여는 동안에는 아무것도 닫지 않고 앱도 나가지 않는다', async () => { const s = screen(phoneSteps, ['여는 중']); assert.equal(s.held, true); await s.press(); assert.deepEqual(s.log, []); s.on.add('취소'); await s.press(); assert.deepEqual(s.log, ['여는 중'], '취소가 보이면 그만둔다'); s.sync(); assert.equal(s.held, false); });
await ok('빨리 두 번 눌러도 같은 것을 두 번 닫지 않는다', async () => { const s = screen(phoneSteps, ['문서']); s.dirty = true; hear.back(); hear.back(); await later(); assert.equal(s.windows.length + s.log.length, 1); });
await ok('다른 앱(내 파일)에서 열어 들어온 문서도 처음 화면을 거쳐 나간다', async () => { const s = screen(phoneSteps, []); assert.equal(s.held, false); s.on.add('여는 중'); s.sync(); s.on.delete('여는 중'); s.on.add('문서'); s.sync(); assert.equal(s.held, true); await s.press(); assert.equal(s.log.at(-1), '문서'); assert.equal(s.held, false); });
await ok('문서에서 뒤로: 처음에는 묻고, 정해 두면 그대로 하고, 압축 파일 안에서 연 것은 목록으로', async () => {
  for (const v of [null, 'ask', '이상한 값']) assert.equal(backWay(v, false), 'ask');
  assert.equal(backWay('close', false), 'close'); assert.equal(backWay('keep', false), 'keep'); for (const v of [null, 'close', 'keep']) assert.equal(backWay(v, true), 'up');
});
await ok('위 줄의 뒤로 단추: 안드로이드는 압축 파일 안에서 연 문서에서만, 웹과 아이폰은 문서마다', async () => {
  for (const android of [true, false]) for (const what of ['', 'home']) assert.equal(showBack(what, { android, under: null }), false);
  for (const what of ['hwp', 'archive', 'media']) { assert.equal(showBack(what, { android: true, under: null }), false); assert.equal(showBack(what, { android: true, under: {} }), true); assert.equal(showBack(what, { android: false, under: null }), true); }
});
console.log(`뒤로 가기 ${pass}가지 통과`);
