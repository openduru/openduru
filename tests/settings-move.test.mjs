// 설정 옮기기와 내 도구
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({ load: (url, ctx, next) => (url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, ctx)) });
const { settingsToFile, settingsFromFile, fits } = await import('../src/ui/settings-file.js');
const { comboOf, cleanTools, usedBy, badCombo } = await import('../src/ui/my-tools.js');
const store = new Map([['openduru.papers', '[{"name":"내 용지","w":100,"h":200}]'], ['openduru.recent', '[{"path":"비밀"}]'], ['openduru.signs', '["data:"]']]);
const file = settingsToFile({ theme: 'dark', fontDir: 'D:/글꼴', save: { bak: true, alsoDir: 'D:/자료' } }, { getItem: (k) => store.get(k) ?? null }), text = new TextDecoder().decode(file);
assert.ok(!/비밀|data:|D:\//.test(text), '최근 문서·서명·폴더 자리는 담지 않는다');
const back = settingsFromFile(file); assert.equal(back.settings.theme, 'dark'); assert.equal(back.settings.save.bak, true); assert.equal(back.more['openduru.papers'], store.get('openduru.papers'));
assert.throws(() => settingsFromFile(new TextEncoder().encode('{"a":1}')), /설정 파일이 아닙니다/);
assert.deepEqual(settingsFromFile(new TextEncoder().encode('{"openduru":"settings","settings":{},"more":{"openduru.recent":"[]","openduru.papers":"{"}}')).more, {}, '모르는 이름과 깨진 값은 받지 않는다');
assert.ok(fits({ kind: 'select', options: [['a', 'x']] }, 'a')); assert.ok(!fits({ kind: 'select', options: [['a', 'x']] }, 'b')); assert.ok(!fits({ kind: 'check' }, 'true'));
const key = (code, m = '') => comboOf({ code, ctrlKey: m.includes('c'), altKey: m.includes('a'), shiftKey: m.includes('s') });
assert.equal(key('KeyK', 'cs'), 'Ctrl+Shift+K'); assert.equal(key('KeyK'), null); assert.equal(key('KeyK', 's'), null); assert.equal(key('F9'), 'F9'); assert.equal(key('Digit3', 'ca'), 'Ctrl+Alt+3');
assert.ok(badCombo('Ctrl+C')); assert.equal(usedBy('Ctrl+L'), '다시 찾기(다음)'); assert.equal(usedBy('Ctrl+Alt+Shift+9'), '');
assert.deepEqual(cleanTools({ bar: ['a', 'a', 3], keys: { 'Ctrl+Shift+K': 'x', K: 1, 'Ctrl+C': 'y', '<b>': 'z' } }), { bar: ['a'], keys: { 'Ctrl+Shift+K': 'x' } });
console.log('설정 옮기기와 내 도구 통과');
