// 변환 순서 시험: 가짜 io로 방식 고르기, 한글 실패 시 오픈두루로 대신하기, 건너뛰기, 합치기, 취소
import assert from 'node:assert/strict';
import { chooseMethod, runConversion, mergedDefaultName } from '../src/convert/convert-engine.js';

const hangul2022 = { installed: true, hwpxLikely: true };
const hangul2018 = { installed: true, hwpxLikely: false };
const none = { installed: false };

assert.equal(chooseMethod('a.hwp', 'auto', hangul2022), 'hangul');
assert.equal(chooseMethod('a.hwpx', 'auto', hangul2018), 'openduru');
// ODT는 한컴 ODT 편집기가 있을 때만 한컴 방식. '한글'을 골라도 없으면 두루두루가 바꾼다
assert.deepEqual([['auto', true], ['hangul', true], ['openduru', true], ['auto', false], ['hangul', false]].map(([m, odt]) => chooseMethod('a.odt', m, { ...hangul2022, odt })), ['hangul', 'hangul', 'openduru', 'openduru', 'openduru']);
assert.equal(chooseMethod('a.hwp', 'auto', hangul2018), 'hangul');
assert.equal(chooseMethod('a.hwp', 'auto', none), 'openduru');
assert.equal(chooseMethod('a.hwp', 'openduru', hangul2022), 'openduru');
assert.equal(chooseMethod('a.hwpx', 'hangul', hangul2018), 'hangul');
assert.equal(mergedDefaultName([{ name: '가.hwp' }, { name: '나.hwp' }]), '가 외 1건.pdf');
console.log('  ✓ 방식 고르기(자동·한글·오픈두루, 옛 한글의 HWPX)');

function fakeIo({ hangulFail = [], fatal = null, existing = [] } = {}) {
  const log = { written: {}, hangulJobs: [], rendered: [], saved: [], cleaned: [] };
  const io = {
    log,
    plan: async (paths, { outDir, overwrite }) => paths.map((p) => {
      const pdf = (outDir ? outDir + '/' + p.split('/').pop() : p).replace(/\.hwpx?$/, '.pdf');
      return { src: p, pdf, skip: !overwrite && existing.includes(pdf) };
    }),
    hangulConvert: async (jobs, useSaved, onProgress) => {
      log.hangulJobs.push(...jobs.map((j) => j.src));
      log.useSaved = useSaved;
      if (fatal) return { ok: 0, fail: 0, skip: 0, fatal };
      let ok = 0;
      jobs.forEach((j, index) => {
        if (j.skip) return onProgress({ index, state: 'skip' });
        onProgress({ index, state: 'busy' });
        if (hangulFail.includes(j.src)) return onProgress({ index, state: 'fail', message: '열지 못함' });
        log.written[j.pdf] = new TextEncoder().encode('HANGUL:' + j.src);
        ok++;
        onProgress({ index, state: 'done' });
      });
      return { ok };
    },
    tempDir: async () => '/tmp/od',
    cleanupTemp: async (d) => log.cleaned.push(d),
    join: (d, n) => `${d}/${n}`,
    read: async (it) => new TextEncoder().encode(it.path || it.name),
    readPath: async (p) => log.written[p],
    writePath: async (p, b) => { log.written[p] = b; },
    renderSelf: async (bytes, name) => { log.rendered.push(name); return new TextEncoder().encode('SELF:' + name); },
    save: async (b, n) => { log.saved.push(n); return true; },
    mergePdfs: async (parts, opts) => ({ bytes: new TextEncoder().encode(parts.map((p) => new TextDecoder().decode(p.bytes)).join('|')), pages: parts.length, opts }),
  };
  return io;
}
const items = (names) => names.map((n, i) => ({ id: String(i), name: n.split('/').pop(), path: n }));
const track = () => { const s = {}; return { s, onItem: (id, st) => { s[id] = st; } }; };

{ // 자동: 한글 있는 PC, 한 파일은 한글이 못 열어 오픈두루가 대신
  const io = fakeIo({ hangulFail: ['/d/b.hwp'] });
  const t = track();
  const r = await runConversion({ items: items(['/d/a.hwp', '/d/b.hwp', '/d/c.hwpx']), options: { mode: 'auto' }, status: hangul2022, io, onItem: t.onItem });
  assert.deepEqual(io.log.hangulJobs, ['/d/a.hwp', '/d/b.hwp', '/d/c.hwpx']);
  assert.deepEqual(io.log.rendered, ['b.hwp']);
  assert.equal(new TextDecoder().decode(io.log.written['/d/b.pdf']), 'SELF:b.hwp');
  assert.deepEqual([r.ok, r.fail, r.skip], [3, 0, 0]);
  assert.deepEqual(t.s, { 0: 'done', 1: 'done', 2: 'done' });
  console.log('  ✓ 자동: 한글로 변환하고, 한글이 못 연 파일은 오픈두루가 대신');
}

{ // 한글로만: 실패는 실패로, 저장된 PDF 설정 옵션 전달
  const io = fakeIo({ hangulFail: ['/d/b.hwp'] });
  const r = await runConversion({ items: items(['/d/a.hwp', '/d/b.hwp']), options: { mode: 'hangul', useSaved: true }, status: hangul2022, io });
  assert.deepEqual([r.ok, r.fail], [1, 1]);
  assert.equal(io.log.useSaved, true);
  assert.deepEqual(io.log.rendered, []);
  console.log('  ✓ 한글로만: 실패는 그대로 실패, "한글 PDF 설정 사용" 전달');
}

{ // 한글 없는 PC + 건너뛰기 + 출력 폴더
  const io = fakeIo({ existing: ['/out/a.pdf'] });
  const t = track();
  const logs = [];
  const r = await runConversion({ items: items(['/d/a.hwp', '/d/b.hwpx']), options: { mode: 'auto', outDir: '/out' }, status: none, io, onItem: t.onItem, onLog: (m) => logs.push(m) });
  assert.ok(logs.some((m) => /건너뜀: a\.hwp, 같은 이름의 PDF가 있습니다 \(\/out\/a\.pdf\)/.test(m)), logs.join('\n'));
  assert.deepEqual(io.log.hangulJobs, []);
  assert.deepEqual(io.log.rendered, ['b.hwpx']);
  assert.ok(io.log.written['/out/b.pdf']);
  assert.deepEqual([r.ok, r.skip], [1, 1]);
  assert.equal(t.s[0], 'skip');
  console.log('  ✓ 한글 없는 PC: 오픈두루가 변환, 출력 폴더, 있는 PDF는 건너뜀');
}

{ // 한글 시작 실패(자동) → 전부 오픈두루로
  const io = fakeIo({ fatal: '한글을 시작하지 못했습니다' });
  const r = await runConversion({ items: items(['/d/a.hwp', '/d/b.hwp']), options: { mode: 'auto' }, status: hangul2022, io });
  assert.deepEqual(io.log.rendered, ['a.hwp', 'b.hwp']);
  assert.equal(r.ok, 2);
  console.log('  ✓ 한글이 안 뜨면(자동) 전부 오픈두루가 변환');
}

{ // 합치기: 목록 순서 유지(한글·오픈두루 섞여도), 임시 폴더 정리
  const io = fakeIo();
  const r = await runConversion({
    items: items(['/d/1.hwpx', '/d/2.hwp', '/d/3.hwpx']),
    options: { mode: 'auto', merge: { enabled: true, outPath: '/d/모음.pdf', duplex: true } },
    status: hangul2018, io,
  });
  assert.deepEqual(io.log.hangulJobs, ['/d/2.hwp']);
  assert.equal(new TextDecoder().decode(io.log.written['/d/모음.pdf']), 'SELF:1.hwpx|HANGUL:/d/2.hwp|SELF:3.hwpx');
  assert.equal(r.output, '/d/모음.pdf');
  assert.deepEqual(io.log.cleaned, ['/tmp/od']);
  console.log('  ✓ 합치기: 한글·오픈두루 결과를 목록 순서대로 하나로, 임시 폴더 지움');
}

{ // 브라우저(경로 없음): 오픈두루만, 내려받기
  const io = fakeIo();
  const its = [{ id: 'a', name: '가.hwp', file: {} }, { id: 'b', name: '나.hwpx', file: {} }];
  const r = await runConversion({ items: its, options: { mode: 'auto', merge: { enabled: true } }, status: none, io });
  assert.deepEqual(io.log.saved, ['가 외 1건.pdf']);
  assert.equal(r.ok, 2);
  await assert.rejects(() => runConversion({ items: its, options: { mode: 'hangul' }, status: hangul2022, io }), /윈도우 앱에서만/);
  await assert.rejects(() => runConversion({ items: items(['/d/a.hwp']), options: { mode: 'hangul' }, status: none, io }), /설치되어 있지 않습니다/);
  console.log('  ✓ 웹 데모: 오픈두루로 변환해 내려받기, 한글 방식은 막고 이유 안내');
}

{ // 취소
  const io = fakeIo();
  const ac = new AbortController();
  ac.abort();
  const t = track();
  const r = await runConversion({ items: items(['/d/a.hwp']), options: { mode: 'openduru' }, status: none, io, onItem: t.onItem, signal: ac.signal });
  assert.equal(r.cancelled, true);
  assert.equal(t.s[0], 'cancel');
  console.log('  ✓ 취소');
}
{ // 앱에서 창에 끌어 놓은 파일(경로 없음): 임시로 써서 한글로, 고른 폴더에 저장, 임시 파일 정리
  const io = fakeIo();
  let n = 0, cleaned = 0;
  io.stage = async (it) => `/tmp/stage${n++}/${it.name}`;
  io.cleanupStaged = async () => { cleaned++; };
  const its = [{ id: 'a', name: '가.hwp', file: {} }, { id: 'b', name: '나.hwpx', file: {} }];
  await assert.rejects(() => runConversion({ items: its, options: { mode: 'auto' }, status: hangul2022, io }), /출력 폴더를 고르십시오/);
  assert.equal(cleaned, 1);
  const r = await runConversion({ items: its, options: { mode: 'auto', stagedOutDir: '/저장' }, status: hangul2022, io });
  assert.deepEqual(io.log.hangulJobs, ['/tmp/stage2/가.hwp', '/tmp/stage3/나.hwpx']);
  assert.ok(io.log.written['/저장/가.pdf'] && io.log.written['/저장/나.pdf']);
  assert.equal(r.ok, 2);
  assert.equal(cleaned, 2);
  assert.ok(!its[0].path, '임시 경로는 목록에 남기지 않음');
  console.log('  ✓ 끌어 놓은 파일: 임시로 써서 한글로 변환, 고른 폴더에 저장, 임시 파일 정리');
}
{ // 한글 방식 + 이미지 PDF: 한글이 만든 PDF를 쪽 그림으로 바꿔 같은 자리에 쓴다
  const io = fakeIo();
  io.rasterizePdf = async (bytes, name) => new TextEncoder().encode('IMG:' + new TextDecoder().decode(bytes));
  const r = await runConversion({ items: items(['/d/a.hwp']), options: { mode: 'hangul', quality: 'image' }, status: hangul2022, io });
  assert.equal(new TextDecoder().decode(io.log.written['/d/a.pdf']), 'IMG:HANGUL:/d/a.hwp');
  assert.equal(r.ok, 1);
  console.log('  ✓ 한글 방식 + 이미지 PDF: 한글 PDF를 쪽 그림으로');
}
console.log('변환 순서 시험 10개 통과');
