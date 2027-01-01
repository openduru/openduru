// openduru-convert 화면 쪽: 창은 보이지 않고, Rust가 준 작업을 오픈두루와 같은 코드로 변환한다.
// 글자 PDF = 오픈두루 "PDF로 변환 → 오픈두루 방식 → 글자 PDF"와 같은 길(인쇄용 SVG → WebView2 PrintToPdf)
// 이미지 PDF = 같은 SVG를 그림으로(dpi) → PDF
import './shared/polyfills.js';
import { initHwp, HwpAdapter } from './shared/hwp-doc.js';
import { loadSubstitutes, substituted } from './shared/font-subst.js';
import { printAdapterToPdf } from './shared/convert/print-layout.js';
import { rasterAdapterToPdf } from './shared/convert/raster-pdf.js';
import { mergePdfs } from './shared/convert/merge.js';
import { PDFDocument } from 'pdf-lib';
import { runJob } from './job.js';
import engineInfo from './engine-info.json';

// 보이지 않는 창에서는 requestAnimationFrame이 멈출 수 있다(인쇄 준비가 그것을 기다린다).
if (document.hidden || window.__OD_HIDDEN__) {
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => {
    let done = false;
    const run = (t) => { if (!done) { done = true; cb(t ?? performance.now()); } };
    raf(run);
    setTimeout(() => run(performance.now()), 20);
    return 0;
  };
}

const t = window.__TAURI__;
const invoke = (cmd, args, opts) => t.core.invoke(cmd, args, opts);

async function main() {
  const job = await invoke('job');
  try {
    await initHwp();
  } catch (e) {
    await invoke('finish', { summary: { ok: 0, fail: 0, skip: 0, exitCode: 3, fatal: `엔진을 시작하지 못했습니다: ${e.message || e}` } });
    return;
  }
  if (job.check) {
    await invoke('finish', { summary: { ok: 0, fail: 0, skip: 0, exitCode: 0, check: { engine: engineInfo, userAgent: navigator.userAgent } } });
    return;
  }
  let seq = 0;
  const io = {
    read: async (path) => new Uint8Array(await invoke('read_file', { path })),
    write: (path, bytes) => invoke('write_file', bytes, { headers: { 'x-path': encodeURIComponent(path) } }),
    open: async (bytes, name) => {
      const a = new HwpAdapter(bytes, name);
      // PC에 없는 한컴 글꼴은 무료 대체 글꼴(폭을 정품 배치에 맞춘 OFL 글꼴)로: 줄바꿈·쪽 나눔이 정품과 같아지게
      if (job.options.substFonts !== false) {
        try {
          if ((await loadSubstitutes(a.missingFonts())).length) a.refreshAfterFonts();
        } catch (e) { console.warn('대체 글꼴', e); }
        // 이 문서에서 무료 대체 글꼴로 그린 이름(JSON substFonts)
        a.substitutedFonts = () => a.missingFonts().filter((f) => substituted.has(f));
      }
      return a;
    },
    printText: (adapter) => printAdapterToPdf(adapter, async (wMm, hMm) => {
      const path = await invoke('temp_path', { name: `part-${seq++}.pdf` });
      await invoke('print_pdf', { path, widthMm: wMm, heightMm: hMm });
      const bytes = new Uint8Array(await invoke('read_file', { path }));
      await invoke('remove_temp', { path }).catch(() => {});
      return bytes;
    }, { merge: mergePdfs }),
    printImage: (adapter, opts) => rasterAdapterToPdf(adapter, opts),
    countPages: async (bytes) => (await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false })).getPageCount(),
    merge: mergePdfs,
    emit: (obj) => invoke('emit', { event: obj }),
    heartbeat: (index) => invoke('heartbeat', { index }),
  };
  let summary;
  try {
    await invoke('emit', { event: { event: 'start', engine: engineInfo, total: job.items.length, quality: job.options.quality } });
    summary = await runJob(job, io);
  } catch (e) {
    summary = { ok: 0, fail: 0, skip: 0, exitCode: 3, fatal: e.message || String(e) };
  }
  await invoke('finish', { summary });
}

main().catch((e) => invoke('finish', { summary: { ok: 0, fail: 0, skip: 0, exitCode: 3, fatal: e.message || String(e) } }));
