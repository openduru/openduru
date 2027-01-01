// 엔진 0041: 변경 기록을 지키고, 남기고, 두 형식으로 저장한다.
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const pkgDir = process.env.RHWP_PKG || createRequire(import.meta.url).resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const { default: init, HwpDocument } = await import(pathToFileURL(pkgDir + 'rhwp.js').href);
const { blankBytes } = await import('../src/sample-content.js');
globalThis.measureTextWidth = (font, text) => { const px = Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]); let w = 0; for (const ch of text) w += ch.charCodeAt(0) > 0x2e80 ? px : px * 0.55; return w; };
await init({ module_or_path: fs.readFileSync(pkgDir + 'rhwp_bg.wasm') });
const DAY = '2026,12,27,9,30', J = JSON.parse;
let pass = 0;
const same = (a, b, note) => { assert.deepEqual(a, b, note); pass++; };
const whole = (d) => Array.from({ length: d.getParagraphCount(0) }, (_, p) => d.getTextRange(0, p, 0, d.getParagraphLength(0, p))).join('|');
const choose = (bytes, all) => {
  const ids = all ? J(HwpDocument.trackedChanges(bytes)).map((c) => c.id) : [];
  const d = HwpDocument.openTrackedChoice(bytes, undefined, JSON.stringify(ids)), text = whole(d); d.free(); return text;
};
const both = (d) => [['hwp', d.exportHwp()], ['hwpx', d.exportHwpx()]];
const keep = (bytes) => HwpDocument.openKeepingTracks(bytes, undefined, 540);
const made = (text) => { const d = new HwpDocument(blankBytes(HwpDocument, 'hwpx')); d.insertTextLogical(0, 0, 0, text); return d; };

for (const from of ['hwp', 'hwpx']) {
  const seed = made('하나 둘 셋'), d = new HwpDocument(from === 'hwp' ? seed.exportHwp() : seed.exportHwpx()); seed.free();
  d.setTrackRecording(true, 540);
  same(d.trackMark(0, 0, '', 3, 5, false, 'delete', '자람', DAY), true);
  d.insertTextLogical(0, 0, 5, '넷 ');
  same(d.trackMark(0, 0, '', 5, 7, false, 'insert', '자람', DAY), true);
  same(d.trackMark(0, 0, '', 5, 7, false, 'insert', '자람', '2027,1,1,0,0'), false, '이미 적힌 글은 그대로');
  d.splitParagraph(0, 0, 8);
  same(d.trackMark(0, 0, '', 8, 8, true, 'insert', '도담 & <둘>', DAY), true);
  const ranges = J(d.trackedRanges()), state = J(d.trackState());
  same(ranges.map((r) => [r.from, r.to, r.end, r.ins, r.del, r.text]), [[3, 5, false, 0, 1, '둘 '], [5, 7, false, 2, 0, '넷 '], [8, 8, true, 3, 0, '']]);
  same(state.authors, ['자람', '도담 & <둘>']);
  for (const [name, bytes] of both(d)) {
    const note = `${from}→${name}`;
    same(choose(bytes, true), '하나 넷 셋|', note);
    same(choose(bytes, false), '하나 둘 셋', note);
    const again = keep(bytes);
    same(whole(again), '하나 둘 넷 셋|', note); same(J(again.trackedRanges()), ranges, note); same(J(again.trackState()), state, note);
    again.insertTextLogical(0, 0, 0, '앞'); // 고친 뒤에도 기록이 따라 움직인다
    for (const [next, out] of both(again)) { same(choose(out, true), '앞하나 넷 셋|', `${note}→${next}`); same(choose(out, false), '앞하나 둘 셋', `${note}→${next}`); }
    again.free();
  }
  d.free();
}
{ // 스타일과 글자 모양을 바꿔도 기록이 남는다
  const d = made('하나 둘 셋'); d.trackMark(0, 0, '', 3, 5, false, 'delete', '자람', DAY);
  const pick = () => J(d.trackedRanges()).map((r) => [r.from, r.to, r.del]), before = pick();
  d.applyStyle(0, 0, 1); same(pick(), before); d.applyCharFormat(0, 0, 0, 6, '{"bold":true}'); same(pick(), before);
  assert.match(d.renderPageSvg(0), /D02828/i); pass++;
  const look = J(d.getCharPropertiesAt(0, 0, 4)); same([look.underline, look.strikethrough, look.textColor.toLowerCase()], [false, false, '#000000'], '모양을 물으면 기록의 색과 줄은 빼고 준다');
  d.free();
}
{ // 다 정리한 문서에는 기록이 남지 않고 '추적 중'만 남는다
  const d = made('하나 둘'); d.setTrackRecording(true, 540); d.trackMark(0, 0, '', 0, 2, false, 'insert', '자람', DAY);
  same(d.tidyTracks(), false); d.trackMark(0, 0, '', 0, 4, true, 'clear', '자람', DAY); same(d.tidyTracks(), true);
  same([J(d.trackState()).recording, J(d.trackState()).entries.length], [true, 0]);
  for (const [name, bytes] of both(d)) { same(HwpDocument.trackedChanges(bytes), '[]', name); const o = keep(bytes); same(J(o.trackState()).recording, true, name); o.free(); }
  d.free();
}
if (process.env.OD_TRK) { // 정품이 만든 문서로 볼 때(저장소에 없음)
  for (const name of ['t.hwp', 't.hwpx', 'u.hwp', 'u.hwpx', 'v.hwp', 'v.hwpx']) {
    const bytes = new Uint8Array(fs.readFileSync(`${process.env.OD_TRK}/${name}`)), records = (b) => J(HwpDocument.trackedChanges(b)).map(({ date, ...c }) => c), list = records(bytes), d = keep(bytes), ranges = J(d.trackedRanges());
    console.log('==', name, whole(d)); console.log(JSON.stringify(ranges));
    for (const edited of [false, true]) {
      if (edited) { d.insertTextLogical(0, 0, 0, 'Z'); d.trackMark(0, 0, '', 0, 1, false, 'clear', '', ''); }
      for (const [kind, out] of both(d)) {
        const note = `${name}→${kind} ${edited ? '고침' : '그대로'}`;
        fs.writeFileSync(`${process.env.OD_TRK}/kept-${name.replace('.', '-')}-${+edited}.${kind}`, out);
        same(records(out), list, note);
        for (const all of [true, false]) same(choose(out, all), (edited ? 'Z' : '') + choose(bytes, all), note);
        if (!edited) { const o = keep(out); same(J(o.trackedRanges()), ranges, note); o.free(); }
      }
    }
    d.free();
  }
}
console.log(`engine-0041: ${pass}개 통과`);
