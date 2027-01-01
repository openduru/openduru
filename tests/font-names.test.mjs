// 대체 글꼴 저장 시험: 이 PC에 없는 한컴 글꼴(예: HY헤드라인M)을 무료 대체 글꼴로 보여 준 문서를
// HWP·HWPX로 저장하고 다시 열어도, 문서 안의 글꼴 이름은 원래 이름 그대로여야 한다.
// 대체 글꼴은 창 안에서 문서 이름으로 FontFace만 등록하므로(src/font-subst.js) 엔진 쪽 이름은 바뀌지 않는다.
// 여기서는 대체 글꼴처럼 폭이 다른 상태로 줄 계산을 시킨 뒤 저장해 본다.
// tests/fixtures/real/ 에 HWP·HWPX가 있으면(저장소에는 올리지 않음) 그 문서들도 함께 본다.
// 실행: npm test
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readCfb } from '../src/tools/cfb.js';
const require = createRequire(import.meta.url);
const pkgDir = require.resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const { default: init, HwpDocument } = await import(pathToFileURL(pkgDir + 'rhwp.js').href);
const { buildSample } = await import('../src/sample-content.js');
const MAP = JSON.parse(fs.readFileSync(new URL('../src/font-subst-map.json', import.meta.url), 'utf8'));

// 대체 글꼴로 보여 줄 때처럼 대체 대상 글꼴은 폭을 조금 다르게 준다(이름과는 상관없어야 함)
globalThis.measureTextWidth = (font, text) => {
  const px = Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]);
  const k = Object.keys(MAP).some((n) => font.includes(n)) ? 0.97 : 1;
  let w = 0; for (const ch of text) w += (ch.charCodeAt(0) > 0x2e80 ? px : px * 0.55) * k; return w;
};
await init({ module_or_path: fs.readFileSync(pkgDir + 'rhwp_bg.wasm') });

/** HWP DocInfo의 글꼴 이름 기록(FACE_NAME, 태그 19): 이름|대체 이름 */
function hwpFaces(bytes) {
  const cfb = readCfb(bytes);
  const get = (n) => cfb.entries.find((e) => e.name === n)?.data;
  let di = Buffer.from(get('DocInfo'));
  if (get('FileHeader')[36] & 1) di = zlib.inflateRawSync(di);
  const out = [];
  for (let o = 0; o + 4 <= di.length;) {
    const h = di.readUInt32LE(o); o += 4;
    let size = h >>> 20;
    if (size === 0xfff) { size = di.readUInt32LE(o); o += 4; }
    if ((h & 0x3ff) === 19) {
      const r = di.subarray(o, o + size);
      const len = r.readUInt16LE(1);
      let s = r.subarray(3, 3 + len * 2).toString('utf16le');
      if (r[0] & 0x80) { const p = 4 + len * 2; s += '|' + r.subarray(p + 2, p + 2 + r.readUInt16LE(p) * 2).toString('utf16le'); }
      out.push(s);
    }
    o += size;
  }
  return out;
}
/** HWPX header.xml의 글꼴 이름(hh:font face): 이름|대체 이름 */
function hwpxFaces(bytes) {
  const buf = Buffer.from(bytes);
  // 가운데 디렉터리에서 Contents/header.xml을 찾아 푼다
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  let p = buf.readUInt32LE(eocd + 16);
  const n = buf.readUInt16LE(eocd + 10);
  let xml = null;
  for (let i = 0; i < n; i++) {
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32);
    const name = buf.subarray(p + 46, p + 46 + nl).toString('utf8');
    const local = buf.readUInt32LE(p + 42);
    if (name === 'Contents/header.xml') {
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const data = buf.subarray(start, start + csize);
      xml = (method === 8 ? zlib.inflateRawSync(data) : data).toString('utf8');
      break;
    }
    p += 46 + nl + el + cl;
  }
  assert.ok(xml, 'header.xml');
  return [...xml.matchAll(/<hh:font\b([^>]*?)(?:\/>|>([\s\S]*?)<\/hh:font>)/g)].map((m) => {
    const face = /face="([^"]*)"/.exec(m[1])[1];
    const sub = /<hh:substFont\b[^>]*face="([^"]*)"/.exec(m[2] || '')?.[1];
    return sub ? `${face}|${sub}` : face;
  });
}
const faces = (b) => (b[0] === 0xd0 ? hwpFaces(b) : hwpxFaces(b));
const used = (d) => [...(JSON.parse(d.getDocumentInfo()).fontsUsed || [])].sort();
const base = (l) => l.map((s) => s.split('|')[0]);

let pass = 0;
const ok = (name, fn) => { fn(); pass++; console.log('  ✓', name); };

/** 열고 → (고친 뒤) 저장 → 다시 열기 → 한 번 더 저장. 글꼴 이름이 그대로인지 본다. */
function roundTrip(label, d, srcBytes) {
  const before = used(d);
  const f0 = srcBytes ? faces(srcBytes) : null;
  const srcExt = srcBytes ? (srcBytes[0] === 0xd0 ? 'hwp' : 'hwpx') : null;
  for (const ext of ['hwp', 'hwpx']) {
    const out = ext === 'hwp' ? d.exportHwp() : d.exportHwpx();
    const r = new HwpDocument(out);
    const f1 = faces(out);
    ok(`${label} → ${ext}: 쓴 글꼴 이름 그대로(${before.length}개)`, () => assert.deepEqual(used(r), before));
    if (f0) {
      ok(`${label} → ${ext}: 글꼴 목록 그대로(${f1.length}개)`, () => assert.deepEqual(srcExt === ext ? f1 : base(f1), srcExt === ext ? f0 : base(f0)));
    }
    const again = ext === 'hwp' ? r.exportHwp() : r.exportHwpx();
    ok(`${label} → ${ext} → 다시 저장: 글꼴 목록 그대로`, () => assert.deepEqual(faces(again), f1));
    r.free();
  }
  return before;
}

// 1) 예제 문서에 대체 대상 글꼴을 입혀 본다
const doc = buildSample(HwpDocument);
const want = ['HY헤드라인M', '한양신명조', '휴먼명조'];
const ids = want.map((n) => doc.findOrCreateFontId(n));
ok('대체 대상 글꼴 3개 등록', () => assert.ok(ids.every((i) => i >= 0)));
for (let i = 0; i < want.length; i++) {
  const len = doc.getParagraphLength(0, i);
  doc.applyCharFormat(0, i, 0, Math.min(len, 20), JSON.stringify({ fontId: ids[i] }));
}
const u = roundTrip('예제', doc, null);
ok('예제: 원래 이름이 쓴 글꼴에 있음', () => assert.ok(want.every((n) => u.includes(n)), u.join(', ')));
ok('예제: 대체 글꼴 이름(OpenDuru …)은 문서에 없음', () => assert.ok(!u.some((n) => /^OpenDuru /.test(n))));

// 1-2) 글꼴 목록에서 고르기: 대체 글꼴이 있는 이름을 모두 고를 수 있고, 이름으로 입혀 저장해도 그 이름이 남는다
const { listFonts, findFonts, SUBST_FONTS } = await import('../src/font-list.js');
ok('글꼴 목록: 대체 글꼴이 있는 한글 이름이 모두 있음', () => assert.ok(Object.keys(MAP).filter((n) => /[가-힣]/.test(n)).every((n) => listFonts().includes(n))));
ok('글꼴 목록: 영문 이름은 목록에 없고 찾기로만', () => { assert.ok(!listFonts().some((n) => MAP[n] && !/[가-힣]/.test(n))); assert.deepEqual(findFonts(listFonts(), 'HYHeadLine'), ['HY헤드라인M']); assert.ok(findFonts(listFonts(), 'hcr batang').includes('함초롬바탕')); });
ok('글꼴 목록: 문서에 쓴 글꼴이 먼저, 겹치지 않음', () => { const l = listFonts(['휴먼명조', '내글꼴']); assert.deepEqual(l.slice(0, 2), ['휴먼명조', '내글꼴']); assert.equal(new Set(l).size, l.length); });
{
  const d = buildSample(HwpDocument), n = Math.min(SUBST_FONTS.length, d.getParagraphCount(0));
  let put = 0;
  for (let i = 0; i < d.getParagraphCount(0) && put < n; i++) {
    const len = d.getParagraphLength(0, i); if (!len) continue;
    d.applyCharFormat(0, i, 0, len, JSON.stringify({ fontName: SUBST_FONTS[put++] }));
  }
  const names = roundTrip(`고른 글꼴 ${put}개`, d, null);
  ok('고른 글꼴이 고른 이름 그대로', () => assert.ok(SUBST_FONTS.slice(0, put).every((x) => names.includes(x)), names.join(', ')));
  d.free();
}

// 2) 내 문서(있을 때만)
const dir = new URL('./fixtures/real/', import.meta.url);
for (const f of fs.existsSync(dir) ? fs.readdirSync(dir).filter((x) => /\.hwpx?$/i.test(x)) : []) {
  const bytes = new Uint8Array(fs.readFileSync(new URL(f, dir)));
  const d = new HwpDocument(bytes);
  d.replaceAll('의', '의', false); // 고친 문서처럼 다시 계산
  roundTrip(path.basename(f).slice(0, 20), d, bytes);
  d.free();
}
// 3) 글꼴 칸 표시: 원래 이름 그대로 + 작은 표시와 마우스를 올렸을 때의 글
const { fontLabel, fontTip } = await import('../src/ui/font-label.js');
const subs = new Map([['HY헤드라인M', 'OpenDuru Gothic 02']]);
const ctx = { subs, missing: ['HY헤드라인M', '어떤글꼴'] };
ok('글꼴 칸: 원래 이름을 그대로 보여 줌', () => assert.match(fontLabel('HY헤드라인M', ctx), /<span class="font-name">HY헤드라인M<\/span>/));
ok('글꼴 칸: 대체 글꼴이면 위 첨자 *와 까닭', () => { assert.match(fontLabel('HY헤드라인M', ctx), /<sup class="font-mark subst"[^>]*>\*<\/sup>/); assert.match(fontTip('HY헤드라인M', ctx), /^무료 대체 글꼴로 표시됩니다\.$/); });
ok('글꼴 칸: 대체 글꼴이 없으면 비슷한 글꼴 표시', () => assert.match(fontLabel('어떤글꼴', ctx), /font-mark similar/));
ok('글꼴 칸: 있는 글꼴은 표시 없음', () => assert.doesNotMatch(fontLabel('맑은 고딕', ctx), /font-mark/));
ok('글꼴 칸: 이름 속 기호는 글자로', () => assert.match(fontLabel('<b>', ctx), /&lt;b&gt;/));
console.log(`대체 글꼴 저장 시험 ${pass}개 통과`);
