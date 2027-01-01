// 윈도우 11 새 메뉴: 꾸러미 설명서와 앱, 메뉴 부품이 같은 이름을 쓰는가
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { familyOf, fourPart } from '../tools/shellmenu/family.mjs';
const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'), xml = read('src-tauri/crates/shellmenu/pack/AppxManifest.xml'), com = read('src-tauri/crates/shellmenu/src/com.rs'), plan = read('src-tauri/src/shell/plan.rs');

test('꾸러미 이름', () => {
  assert.equal(familyOf('<Identity Name="x" Publisher="CN=Microsoft Corporation, O=Microsoft Corporation, L=Redmond, S=Washington, C=US"'), 'x_8wekyb3d8bbwe', '윈도우가 셈하는 것과 같다');
  assert.ok(read('src-tauri/src/shell/mod.rs').includes(`"${familyOf(xml)}"`), '만든 사람을 바꾸면 FAMILY도 바꾼다');
  assert.deepEqual(['0.7.0-preview1', '0.7.0'].map(fourPart), ['0.7.0.1', '0.7.0.1000']);
});
test('메뉴 부품의 번호와 값 이름', () => {
  const id = /from_u128\(0x([0-9a-f_]+)\)/.exec(com)[1].replaceAll('_', '-'), m = /^(.{8})-(.{4})-(.{4})-(.{4})-(.{12})$/.exec(id); assert.ok(m);
  assert.equal(xml.match(new RegExp(id, 'g')).length, 3);
  const sets = /SETS: \[&str; 6\] = (\[[^\]]+\])/; assert.deepEqual(JSON.parse(sets.exec(plan)[1]), JSON.parse(sets.exec(read('src-tauri/crates/shellmenu/src/menu.rs'))[1]));
  assert.ok(read('src-tauri/crates/shellmenu/src/start.rs').includes('Software\\OpenDuru\\Menu') && plan.includes('Software\\OpenDuru\\Menu'));
});
