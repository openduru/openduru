// 개인 정보 찾기·가리기와 쓰기 암호
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import init, { HwpDocument } from '@rhwp/core';
import { KINDS, scan, hide, places, cover } from '../src/edit/privacy-ops.js';
import { makeLock, opens, readLock, putLock } from '../src/write-lock.js';
import { DocOps, at } from '../src/edit/doc-ops.js';
import { addMemo } from '../src/edit/insert-ops.js';
await init({ module_or_path: readFileSync(new URL('../vendor/rhwp-core/rhwp_bg.wasm', import.meta.url)) });

const all = new Set(KINDS.map((k) => k[0])), found = (t, w) => scan(t, all, w).map((h) => `${h.kind}:${h.text}`);
// 셈이 맞는 지어낸 번호만 쓴다
assert.deepEqual(found('번호 900101-1234568, 전화 010-1234-5678'), ['rrn:900101-1234568', 'mobile:010-1234-5678']);
assert.deepEqual(found('991332-1234567'), [], '없는 날짜는 주민등록번호가 아니다');
assert.deepEqual(found('9001011234567 상품 번호'), [], '붙여 쓴 숫자는 끝자리까지 맞아야 한다');
assert.deepEqual(found('900101-5234567'), ['alien:900101-5234567']);
assert.deepEqual(found('02-123-4567 / (031) 123-4567 / 070-1234-5678'), ['phone:02-123-4567', 'phone:(031) 123-4567', 'phone:070-1234-5678']);
assert.deepEqual(found('jaram.kim@example.co.kr로 보내기'), ['email:jaram.kim@example.co.kr']);
assert.deepEqual(found('카드 4111-1111-1111-1111, 4111-1111-1111-1112'), ['card:4111-1111-1111-1111']);
assert.deepEqual(found('국민은행 123456-01-123456'), ['account:123456-01-123456']);
assert.deepEqual(found('문서 번호 123456-01-123456'), []);
assert.deepEqual(found('면허 11-12-123456-01 여권 M12345678'), ['license:11-12-123456-01', 'passport:M12345678']);
assert.deepEqual(found('생년월일: 2010년 3월 5일'), ['birth:2010년 3월 5일']);
assert.deepEqual(found('2010년 3월 5일 행사'), [], '날짜만으로는 생년월일이 아니다');
assert.deepEqual(found('전주시 완산구 홍산로 12-3, 101동 202호'), ['address:전주시 완산구 홍산로 12-3, 101동 202호']);
assert.deepEqual(found('접속 192.168.0.1 버전 1.2.3.4.5'), ['ip:192.168.0.1']);
assert.deepEqual(found('김자람 학생과 김자람', ['김자람']), ['mine:김자람', 'mine:김자람']);

const part = { how: 'part', mark: '*' };
assert.equal(hide('rrn', '900101-1234568', {}), '******-*******');
assert.equal(hide('rrn', '900101-1234568', part), '900101-*******');
assert.equal(hide('mobile', '010-1234-5678', part), '010-****-5678');
assert.equal(hide('phone', '02-123-4567', part), '02-***-4567');
assert.equal(hide('email', 'jaram@example.com', part), 'ja***@example.com');
assert.equal(hide('card', '4111-1111-1111-1111', part), '4111-****-****-1111');
assert.equal(hide('mine', '김자람', part), '김**');
assert.equal(hide('mine', '김자람', { how: 'text', text: '(지움)' }), '(지움)');

// 본문·표·머리말·각주·메모에 넣고 가린 뒤 저장하고 다시 연다
{
  const doc = HwpDocument.createEmpty(); doc.createBlankDocument();
  const ops = new DocOps(doc), say = (n) => `전화 010-1234-000${n} 끝`;
  let p = ops.insert({ sec: 0, para: 0, off: 0, cell: null }, say(1));
  doc.createHeaderFooter(0, true, 0); doc.insertTextInHeaderFooter(0, true, 0, 0, 0, say(2));
  const note = JSON.parse(doc.insertFootnote(0, 0, 2)); doc.insertTextInFootnote(0, note.paraIdx ?? 0, note.controlIdx, 0, 1, say(3));
  p = ops.split(at(p, 0, ops.len(at(p, 0, 0)))); p = ops.insert(p, '메모를 달 글');
  addMemo(ops, at(p, p.para, 0), at(p, p.para, 2), '도담', say(4));
  p = ops.split(p); const t = ops.table(p, 1, 1);
  ops.insert(t.cell ? t : ops.cellStart(t, 0), say(5));
  ops.layoutChanged();
  const list = places(ops), hits = list.flatMap((place) => scan(place.text, all).map((h) => ({ ...h, place })));
  assert.deepEqual(hits.map((h) => h.text.slice(-1)).sort(), ['1', '2', '3', '4', '5'], JSON.stringify(list.map((x) => [x.where, x.text])));
  assert.equal(cover(ops, hits, { how: 'all', mark: '●' }), 5);
  doc.refreshPreview(new Uint8Array(0));
  for (const b of [doc.exportHwpx(), doc.exportHwp()]) {
    const d = new HwpDocument(b), again = places(new DocOps(d));
    assert.equal(again.flatMap((x) => scan(x.text, all)).length, 0); assert.ok(again.filter((x) => x.text.includes('●●●-●●●●-●●●●')).length >= 5);
    d.free();
  }
  // 쓰기 암호
  const plain = doc.exportHwpx(), lock = await makeLock('abcd1234'), locked = await putLock(plain, lock);
  assert.equal(await readLock(plain), null); assert.deepEqual(await readLock(locked), lock);
  assert.ok(await opens(lock, 'abcd1234')); assert.ok(!(await opens(lock, 'abcd1235')));
  assert.deepEqual(await readLock(await putLock(locked, lock)), lock, '두 번 적어도 하나');
  const d = new HwpDocument(locked); assert.equal(d.pageCount(), doc.pageCount()); d.free(); doc.free();
}
// 정품 한글이 적은 값(암호 abcd1234)
assert.ok(await opens({ salt: '5u9H9jTOzJrUzLexdOaE4g==', hash: 'wBLE8PMVXGG5fpvXzLRAjQ==', rounds: 1024 }, 'abcd1234'));
console.log('개인 정보 가리기와 쓰기 암호 통과');
