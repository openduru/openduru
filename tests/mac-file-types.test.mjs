// 맥의 파일 연결이 src/formats.json과 맞는지
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { CONF, IOS, macFileTypes, iosFileTypes } from '../tools/mac/file-types.mjs';

test('tauri.macos.conf.json의 파일 연결이 formats.json과 같다(다르면 node tools/mac/file-types.mjs)', () => {
  const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8')).bundle.fileAssociations;
  assert.deepEqual(read(CONF), macFileTypes());
  assert.deepEqual(read(IOS), iosFileTypes());
  // 형식마다 UTI 표(tools/ios/utis.json, iOS 시뮬레이터에서 tools/ios/utis.swift로 잰다)가 있어야 iOS 공유 창에 뜬다
  const uti = JSON.parse(fs.readFileSync(new URL('../tools/ios/utis.json', import.meta.url), 'utf8'));
  assert.deepEqual(Object.keys(uti).sort(), macFileTypes().map((t) => t.ext[0]).sort(), 'utis.json');
  assert.ok(iosFileTypes().every((t) => t.contentTypes?.length || t.exportedType));
  assert.ok(macFileTypes().some((t) => t.ext[0] === 'hwp' && t.rank === 'Default'));
  assert.ok(macFileTypes().some((t) => t.ext[0] === 'txt' && t.rank === 'Alternate'));
});
