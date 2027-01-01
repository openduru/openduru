// 영어 화면: 표의 짝이 맞는지(docs/I18N.md)
import test from 'node:test';
import assert from 'node:assert/strict';
import { pairBad, transform } from '../tools/i18n/core.mjs';
import { gather, table } from '../tools/i18n/extract.mjs';
import { fill, langOf } from '../src/i18n/index.js';

test('자리 표시와 태그가 한국어와 같다', () => { const { all } = gather(), en = table(); assert.deepEqual([...all.keys()].filter((k) => k in en && pairBad(k, en[k])), []); });
test('쓰지 않는 영어가 남지 않았다', () => { const { all } = gather(); assert.deepEqual(Object.keys(table()).filter((k) => !all.has(k)), []); });
test('한국어 기기만 한국어, 고른 것이 먼저', () => { assert.deepEqual([langOf(null, 'ko-KR'), langOf(null, 'ja'), langOf('ko', 'en-US'), langOf('en', 'ko')], ['ko', 'en', 'ko', 'en']); });
test('하나와 여럿', () => { assert.equal(fill('{0} {0|file|files}', [1]), '1 file'); assert.equal(fill('{0} {0|file|files}', ['1,000']), '1,000 files'); });
test('글을 표에서 찾게 바꾼다', () => { const r = transform("const a = `사진 ${n}장`;", 'src/a.js'); assert.match(r.code, /__t\("사진 \{0\}장", \(n\)\)/); });
