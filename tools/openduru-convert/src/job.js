// 변환 순서. 화면·플랫폼과 떨어져 있어 Node에서 가짜 io로 시험한다(tests/job.test.mjs).
//
// io: {
//   read(path) → Uint8Array, write(path, bytes), tempPath(name) → path, remove(path)
//   open(bytes, name) → adapter (pageCount, pageSize, svg, renderPage, missingFonts?, dispose)
//   printText(adapter) → Uint8Array   글자 PDF (WebView2 PrintToPdf)
//   printImage(adapter, {dpi, title}) → Uint8Array   이미지 PDF
//   countPages(bytes) → number, merge(parts, opts) → {bytes, pages}
//   emit(obj), heartbeat(index)
// }
// job: { items: [{ index, src, pdf, skip, kind, distributed, problem }], options: { quality, dpi, distribution, merge } }

const stem = (p) => String(p).split(/[\\/]/).pop().replace(/\.(hwpx?)$/i, '');
const name = (p) => String(p).split(/[\\/]/).pop();

export async function runJob(job, io) {
  const o = { quality: 'text', dpi: 200, distribution: 'skip', merge: null, ...job.options };
  const sum = { ok: 0, fail: 0, skip: 0 };
  const parts = [];
  const total = job.items.length;

  for (const it of job.items) {
    io.heartbeat(it.index);
    const base = { event: 'file', index: it.index, total, src: it.src, pdf: o.merge ? null : it.pdf };
    if (it.skip) { sum.skip++; io.emit({ ...base, status: 'skip', reason: 'exists', message: '같은 이름의 PDF가 있어 건너뜀' }); continue; }
    if (it.problem) { sum.fail++; io.emit({ ...base, status: 'fail', reason: it.problem.reason, error: it.problem.message }); continue; }
    if (it.distributed && o.distribution !== 'allow') {
      sum.skip++;
      io.emit({ ...base, status: 'skip', reason: 'distribution', message: '작성자가 인쇄를 제한한 배포용 문서라 건너뜀(--distribution allow로 만들 수 있음)' });
      continue;
    }
    const started = Date.now();
    const warnings = [];
    if (it.distributed) warnings.push('배포용 문서: 사용자가 확인하고 만든 PDF');
    let adapter = null;
    try {
      const bytes = await io.read(it.src);
      adapter = await io.open(bytes, name(it.src));
      const pages = adapter.pageCount();
      if (!pages) throw Object.assign(new Error('쪽이 하나도 없는 문서입니다'), { reason: 'empty' });
      let quality = o.quality;
      let pdf;
      if (quality === 'text') {
        try { pdf = await io.printText(adapter); }
        catch (e) {
          warnings.push(`글자 PDF로 만들지 못해 이미지 PDF로 만듦: ${e.message || e}`);
          quality = 'image';
        }
      }
      if (!pdf) pdf = await io.printImage(adapter, { dpi: o.dpi, title: stem(it.src) });
      const got = await io.countPages(pdf);
      if (got !== pages) warnings.push(`쪽 수가 다릅니다: 엔진 ${pages}쪽, PDF ${got}쪽`);
      let missingFonts = [];
      try { missingFonts = adapter.missingFonts ? adapter.missingFonts() : []; } catch { /* 선택 기능 */ }
      let substFonts = [];
      try { substFonts = adapter.substitutedFonts ? adapter.substitutedFonts() : []; } catch { /* 선택 기능 */ }
      const other = missingFonts.filter((f) => !substFonts.includes(f));
      if (other.length) warnings.push(`이 PC에 없는 글꼴(비슷한 글꼴로 대신 그림): ${other.join(', ')}`);
      if (o.merge) parts.push({ name: name(it.src), bytes: pdf });
      else await io.write(it.pdf, pdf);
      sum.ok++;
      io.emit({ ...base, status: 'ok', quality, pages: got, bytes: pdf.length, ms: Date.now() - started, warnings, missingFonts, substFonts });
    } catch (e) {
      sum.fail++;
      io.emit({ ...base, status: 'fail', reason: e.reason || 'render', error: e.message || String(e), ms: Date.now() - started, warnings });
    } finally {
      try { adapter && adapter.dispose && adapter.dispose(); } catch { /* 이미 해제 */ }
    }
  }

  let output = null;
  if (o.merge) {
    if (!parts.length) io.emit({ event: 'merged', output: null, pages: 0, parts: 0, message: '합칠 PDF가 없습니다' });
    else {
      const { bytes, pages } = await io.merge(parts, { bookmarks: o.merge.bookmarks !== false, duplex: !!o.merge.duplex, title: stem(o.merge.out) });
      await io.write(o.merge.out, bytes);
      output = o.merge.out;
      io.emit({ event: 'merged', output, pages, parts: parts.length, bytes: bytes.length });
    }
  }
  const exitCode = sum.fail ? 2 : (o.merge && !output && total ? 2 : 0);
  return { ...sum, output, exitCode };
}
