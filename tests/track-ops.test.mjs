// 변경 내용 추적: 넣고 지운 것을 적고, 저장했다 다시 열어도 같고, 정리하면 글이 맞는지 본다.
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const pkgDir = process.env.RHWP_PKG || createRequire(import.meta.url).resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const { default: init, HwpDocument } = await import(pathToFileURL(pkgDir + 'rhwp.js').href);
const { blankBytes } = await import('../src/sample-content.js'), { TrackOps } = await import('../src/edit/track-ops.js'), { at } = await import('../src/edit/doc-ops.js');
const { replaceHits, findAll } = await import('../src/edit/find-ops.js'), { changeText } = await import('../src/edit/text-tools.js');
globalThis.measureTextWidth = (font, text) => { const px = Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]); let w = 0; for (const ch of text) w += ch.charCodeAt(0) > 0x2e80 ? px : px * 0.55; return w; };
await init({ module_or_path: fs.readFileSync(pkgDir + 'rhwp_bg.wasm') });
let pass = 0; const same = (a, b, note) => { assert.deepEqual(a, b, note); pass++; };
const O = { sec: 0, para: 0, off: 0, cell: null }, pos = (para, off) => ({ ...O, para, off });
const whole = (ops, p = O) => Array.from({ length: ops.paraCount(p) }, (_, k) => ops.text(at(p, k, 0))).join('|');
const made = (text, who = '자람') => { const d = new HwpDocument(blankBytes(HwpDocument, 'hwpx')), ops = new TrackOps(d, () => who); ops.insert(O, text); return ops; };
const look = (ops) => ops.changes().map((c) => `${c.kind === 'insert' ? '+' : '-'}${c.text}`);
/** 저장한 두 형식을 모두 받거나 되돌린 글, 그리고 앱에서 그대로 정리한 글이 모두 같은지 */
function ends(ops, yes, no, note) {
  for (const all of [true, false]) {
    for (const bytes of [ops.doc.exportHwp(), ops.doc.exportHwpx()]) {
      const ids = all ? JSON.parse(HwpDocument.trackedChanges(bytes)).map((c) => c.id) : [], d = HwpDocument.openTrackedChoice(bytes, undefined, JSON.stringify(ids));
      same(whole(new TrackOps(d)), all ? yes : no, `${note} 파일 ${all}`); d.free();
      const k = new TrackOps(HwpDocument.openKeepingTracks(bytes, undefined, 540)); same(look(k), look(ops), `${note} 다시 열기`); same(k.recording, true);
      k.resolve(k.changes(), all); same([whole(k), k.changes().length, k.tracked, k.recording], [all ? yes : no, 0, false, true], `${note} 앱 ${all}`); k.doc.free();
    }
  }
}

{ // 치기, 지우기, 이어 지우기, 문단 나누기와 합치기
  const ops = made('하나 둘 셋\n넷 다섯\n여섯'); ops.setRecording(true);
  same(ops.replaceShort(pos(0, 3), 1, '').off, 3); // Backspace: 커서는 지운 글 앞
  same([whole(ops), look(ops)], ['하나 둘 셋|넷 다섯|여섯', ['-둘']]);
  same(ops.deleteForward(pos(0, 4), 1).off, 5); // Delete: 지운 글 뒤로
  let p = ops.replaceShort(pos(0, 5), 0, '새'); p = ops.replaceShort(at(p, 0, p.off - 1), 1, '샘'); same(p.off, 6); // 한글 조합: 내가 방금 넣은 글은 바로 바뀐다
  p = ops.insert(p, '물 '); p = ops.replaceShort(at(p, 0, p.off - 1), 1, ''); same([whole(ops).split('|')[0], look(ops)], ['하나 둘 샘물셋', ['-둘 ', '+샘물']]);
  p = ops.split(pos(1, 1)); same([p.para, look(ops).at(-1)], [2, '+¶']);
  p = ops.mergeBack(p); same([p.para, p.off, look(ops).length], [1, 1, 2]); // 내가 나눈 문단은 정말 합친다
  p = ops.mergeBack(pos(2, 0)); same([p.para, p.off, ops.paraCount(O)], [1, 4, 3]); // 원래 문단은 적기만 한다
  same(ops.mergeForward(pos(1, 4)).para, 2);
  same(look(ops), ['-둘 ', '+샘물', '-¶']);
  ends(ops, '하나 샘물셋|넷 다섯여섯', '하나 둘 셋|넷 다섯|여섯', '치기'); ops.doc.free();
}
{ // 여러 문단 지우기와 여러 줄 넣기, 섞인 자리 지우기
  const ops = made('가나다\n라마바\n사아자\n차카타'); ops.setRecording(true);
  const p = ops.insert(ops.deleteRange(pos(0, 1), pos(2, 2)), '1\n2'); same([p.para, p.off], [1, 1]);
  same(look(ops), ['+1¶2', '-나다¶라마바¶사아']);
  ends(ops, '가1|2자|차카타', '가나다|라마바|사아자|차카타', '여러 줄');
  ops.deleteRange(pos(0, 0), pos(4, 1)); // 내가 넣은 것은 사라지고 나머지는 지운 것으로
  same([whole(ops), look(ops)], ['가나다|라마바|사아자|차카타', ['-가나다¶라마바¶사아자¶차']]);
  ends(ops, '카타', '가나다|라마바|사아자|차카타', '섞인 자리'); ops.doc.free();
}
{ // 남이 넣은 글은 지워도 남고, 추적을 끄면 새 글에 기록이 붙지 않는다
  const ops = made('바탕'); ops.setRecording(true); ops.insert(pos(0, 2), '도담글'); ops.who = () => '도담';
  ops.deleteRange(pos(0, 2), pos(0, 4)); same(look(ops), ['-도담', '+글']);
  ends(ops, '바탕글', '바탕', '두 사람');
  ops.setRecording(false); ops.insert(pos(0, 3), '새'); ops.insert(pos(0, 6), '끝'); same([whole(ops), look(ops)], ['바탕도새담글끝', ['-도', '-담', '+글']]); ops.doc.free();
}
{ // 되돌리기: 고친 것만 돌아가고 켜 둔 것은 그대로
  const ops = made('하나'), snap = ops.snapshot(); ops.setRecording(true); ops.deleteRange(pos(0, 0), pos(0, 1)); ops.restore(snap);
  same([ops.recording, ops.tracked, look(ops)], [true, false, []]); ops.doc.free();
}
{ // 표 칸 안, 복사해 붙이기, 찾아 바꾸기, 글자 바꾸기
  const ops = made('앞 글 앞'); let q = ops.table(pos(0, 5), 2, 2); q = ops.cellStart(q, 0); ops.insert(q, '칸 글'); ops.setRecording(true);
  ops.insert(ops.deleteRange(at(q, 0, 0), at(q, 0, 1)), '새'); same(look(ops), ['+새', '-칸']);
  ops.copy(pos(0, 0), pos(0, 1)); ops.pasteInternal(pos(0, 5)); same(look(ops)[0], '+앞');
  const hits = findAll(ops, { q: '앞' }).filter((h) => !h.p.cell); same(hits.length, 3); replaceHits(ops, hits, '뒤쪽');
  same([ops.text(O), ops.shownText(O).replaceAll('\uFFFC', '')], ['뒤쪽앞 글 뒤쪽앞뒤쪽', '뒤쪽 글 뒤쪽뒤쪽']); same(findAll(ops, { q: '앞' }).length, 0);
  ops.doc.free();
  const o = made('ab cd'); o.setRecording(true); changeText(o, pos(0, 0), pos(0, 5), 'word'); same(whole(o), 'Ab Cdab cd'); ends(o, 'Ab Cd', 'ab cd', '글자 바꾸기'); o.doc.free();
}
{ // 함수 이름이 값에 가려지지 않는다. 화면이 바뀐 뒤에도 모든 함수가 그대로 있어야 한다
  const { TrackOps } = await import('../src/edit/track-ops.js'), { DocOps } = await import('../src/edit/doc-ops.js');
  const ops = made('나무 hello'); ops.layoutChanged(); try { ops.rect?.(pos(0, 2)); } catch { /* 화면 없이 */ } ops.layoutChanged();
  const names = [TrackOps, DocOps].flatMap((c) => Object.entries(Object.getOwnPropertyDescriptors(c.prototype)).filter(([, d]) => typeof d.value === 'function').map(([n]) => n));
  same(names.filter((n) => typeof ops[n] !== 'function' || (n !== 'constructor' && Object.hasOwn(ops, n))), []);
  same(ops.shownText(pos(0, 0)), '나무 hello'); ops.doc.free();
}
{ // 기록하지 않는 일: 차례 바꾸기와 개인 정보 가리기는 옛 글을 남기지 않는다
  const { sortParagraphs } = await import('../src/edit/text-tools.js'), { cover } = await import('../src/edit/privacy-ops.js');
  const ops = made('다\n가\n나'); ops.setRecording(true); ops.traced = false; sortParagraphs(ops, pos(0, 0), pos(2, 1), {}); same([whole(ops), look(ops), ops.traced], ['가|나|다', [], false]); ops.doc.free();
  const o = made('전화 010-1234-5678 끝'); o.setRecording(true); cover(o, [{ place: { p: pos(0, 0) }, from: 3, to: 16, kind: 'phone', text: '010-1234-5678' }], {}); same([/\d/.test(whole(o)), look(o)], [false, []]); o.doc.free();
}
if (process.env.OD_TRK) for (const n of ['t', 'u', 'v']) for (const ext of ['hwp', 'hwpx']) for (const how of ['ApplyAll', 'CancelAll']) { // 정품이 만든 문서(저장소에 없음)
  const ops = new TrackOps(HwpDocument.openKeepingTracks(new Uint8Array(fs.readFileSync(`${process.env.OD_TRK}/${n}.${ext}`)), undefined, 540));
  ops.resolve(ops.changes(), how === 'ApplyAll');
  const text = []; for (let k = 0; k < ops.paraCount(O); k++) { const q = pos(k, 0); text.push(ops.text(q).replaceAll('\uFFFC', '')); for (let c = 0; c < 4; c++) { const cell = { ...q, cell: { ppi: k, path: [{ controlIndex: 0, cellIndex: c, cellParaIndex: 0 }] } }; try { text.push(ops.text(cell)); } catch { break; } } }
  const flat = (s) => s.replace(/\s*\r?\n\s*/g, '\n').trim(); same(flat(text.join('\n')), flat(fs.readFileSync(`${process.env.OD_TRK}/${n}-${how}.txt`, 'utf8').replace(/^\uFEFF/, '')), `${n}.${ext} ${how}`); ops.doc.free();
}
console.log(`track-ops: ${pass}개 통과`);
