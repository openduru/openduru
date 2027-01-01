// convert-engine이 쓰는 io를 플랫폼에 맞게 만든다.
// - 윈도우 앱(Tauri): 파일 경로로 읽고 쓰기, 한글 자동화(Rust), WebView2 바로 PDF 저장
// - 브라우저(웹 데모)·안드로이드: 오픈두루 자체 변환(이미지 PDF)과 내려받기
import { readPath, writeOver } from '../platform.js';
import { mergePdfs } from './merge.js';
import { printAdapterToPdf, IMAGES_STANDARD } from './print-layout.js';
import { rasterAdapterToPdf } from './raster-pdf.js';
import { APP_NAME } from '../app-name.js';

export const tauri = () => (typeof window !== 'undefined' ? window.__TAURI__ : undefined);
export const isApp = () => !!(tauri() && tauri().core);
export const isWindowsApp = () => isApp() && /Windows/i.test(navigator.userAgent);

const sep = (p) => (p.includes('\\') ? '\\' : '/');

/**
 * openHwp(bytes, name) → 오픈두루 HwpAdapter (pageCount, pageSize, svg, renderPage, dispose)
 * onLog(msg)
 */
export function createIo({ openHwp, onLog = () => {} }) {
  const t = tauri();
  let printTemp = null;
  let printSeq = 0;
  let vectorBroken = false;

  async function printRun(wMm, hMm) {
    if (!printTemp) printTemp = await t.core.invoke('pdf_temp_dir');
    const path = `${printTemp}${sep(printTemp)}part-${printSeq++}.pdf`;
    await t.core.invoke('webview_print_pdf', { path, widthMm: wMm, heightMm: hMm });
    return readPath(path);
  }

  const io = {
    // ---- 공통 ----
    mergePdfs,
    async renderSelf(bytes, name, { quality = 'vector', dpi = 200, onPage, check, imgq = 'standard' } = {}) {
      const adapter = await openHwp(bytes, name);
      try {
        return await io.adapterPdf(adapter, { quality, dpi, title: name.replace(/\.(hwpx?|odt)$/i, ''), onPage, check, imgq });
      } finally {
        try { adapter.dispose(); } catch { /* 이미 해제 */ }
      }
    },
    /** 이미 연 한글 문서(고친 내용 포함) → PDF. 윈도우 앱은 글자 PDF, 안 되면 이미지 PDF */
    // imgq: 'standard'(그림을 쪽에 놓인 크기 기준 300ppi·JPEG로, 한글처럼 가벼움) | 'original'(그림 원본 그대로)
    async adapterPdf(adapter, { quality = 'vector', dpi = 200, title, onPage, check, imgq = 'standard' } = {}) {
      if (quality === 'vector' && isWindowsApp() && !vectorBroken) {
        try {
          return await printAdapterToPdf(adapter, printRun, { merge: mergePdfs, images: imgq === 'original' ? null : IMAGES_STANDARD, check });
        } catch (e) {
          if (e.code === 'stopped') throw e; // 사람이 멈췄다
          vectorBroken = true;
          onLog(`글자 PDF로 저장하지 못해 이미지 PDF로 저장합니다: ${e.message || e}`);
        }
      }
      return rasterAdapterToPdf(adapter, { dpi, title, onPage: (...a) => { check?.(); onPage?.(...a); } });
    },
    async rasterizePdf(bytes, name, { dpi = 200, check } = {}) {
      const { pdfjs } = await import('../pdfjs.js');
      const { rasterPdfBytes } = await import('./raster-pdf.js');
      return rasterPdfBytes(pdfjs, bytes, { dpi, onPage: check, title: name.replace(/\.(hwpx?|odt)$/i, '') });
    },
    async read(item) {
      if (item.file) return new Uint8Array(await item.file.arrayBuffer());
      return readPath(item.path);
    },
    async save(bytes, suggestedName) {
      if (t && t.dialog && t.fs) {
        const path = await t.dialog.save({ defaultPath: suggestedName, filters: [{ name: 'PDF 문서', extensions: ['pdf'] }] });
        if (!path) return false;
        await writeOver(path, bytes);
        return true;
      }
      if (window.duruSave) return window.duruSave(bytes, suggestedName); // 안드로이드
      if (window.claude && typeof window.claude.use === 'function') {
        const dl = await window.claude.use('downloads').catch(() => null);
        if (dl) {
          try { await dl.save({ filename: suggestedName, data: new Blob([bytes], { type: 'application/pdf' }) }); return true; }
          catch (e) { if (e && e.code === 'declined') return false; throw e; }
        }
      }
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
      const a = Object.assign(document.createElement('a'), { href: url, download: suggestedName });
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      return true;
    },
    async dispose() {
      if (printTemp) { await t.core.invoke('pdf_temp_cleanup', { dir: printTemp }).catch(() => {}); printTemp = null; }
    },
  };

  if (isApp()) {
    Object.assign(io, {
      plan: (paths, { outDir, overwrite }) => t.core.invoke('hwp_plan', { sources: paths, options: { outDir, overwrite } }),
      async hangulConvert(jobs, useSaved, onProgress) {
        const batchId = `b${Date.now()}`;
        io.currentBatch = batchId;
        const un = await t.event.listen('hwp-convert-progress', (e) => { if (e.payload.batchId === batchId) onProgress(e.payload); });
        // 변환하는 동안 오픈두루 창을 앞으로 끌어올리거나 포커스를 가져오지 않는다(다른 창에서 하던 일을 그대로 하게).
        // 한글 창은 숨겨서 연다(hangul.rs). 끝나면 작업 표시줄 단추만 깜빡여 알린다(notifyDone).
        // 오픈두루가 앞 창이면 그동안 다른 프로그램이 앞으로 나오지 못하게 잠근다(다른 창을 쓰고 있으면 아무것도 안 함)
        const front = document.hasFocus();
        if (front) await t.core.invoke('focus_lock', { lock: true }).catch(() => {});
        try { return await t.core.invoke('hangul_convert', { batchId, jobs, useSaved }); }
        finally {
          un(); io.currentBatch = null;
          if (front) await t.core.invoke('focus_lock', { lock: false }).catch(() => {});
        }
      },
      cancelHangul: () => io.currentBatch && t.core.invoke('hangul_cancel', { batchId: io.currentBatch }),
      tempDir: () => t.core.invoke('pdf_temp_dir'),
      cleanupTemp: (dir) => t.core.invoke('pdf_temp_cleanup', { dir }),
      join: (dir, name) => `${dir}${sep(dir)}${name}`,
      // 창에 끌어 놓은 파일은 경로를 알 수 없어 임시 폴더에 원래 이름으로 써 둔다(한글이 열 수 있게)
      staged: [],
      async stage(item) {
        const dir = await t.core.invoke('pdf_temp_dir');
        io.staged.push(dir);
        const path = `${dir}${sep(dir)}${item.name}`;
        await t.fs.writeFile(path, new Uint8Array(await item.file.arrayBuffer()));
        return path;
      },
      async cleanupStaged() {
        for (const d of io.staged.splice(0)) await t.core.invoke('pdf_temp_cleanup', { dir: d }).catch(() => {});
      },
      readPath: (path) => readPath(path),
      writePath: writeOver,
      status: () => t.core.invoke('hangul_status'),
      collect: (paths, already) => t.core.invoke('hwp_collect', { paths, already }),
      pickFiles: async () => {
        const r = await t.dialog.open({ multiple: true, filters: [{ name: '한글 문서', extensions: ['hwp', 'hwpx', 'odt'] }] });
        return r ? (Array.isArray(r) ? r : [r]) : [];
      },
      pickFolder: async (title) => {
        const r = await t.dialog.open({ directory: true, title });
        return Array.isArray(r) ? r[0] : r;
      },
      pickSavePath: (name) => t.dialog.save({ defaultPath: name, filters: [{ name: 'PDF 문서', extensions: ['pdf'] }] }),
      // 끝났을 때: 오픈두루를 보고 있지 않으면 작업 표시줄 단추만 깜빡인다(창을 앞으로 가져오지 않음)
      // wasFront: 변환을 시작할 때 오픈두루가 앞 창이었는지. 그랬으면 포커스를 되찾고, 아니면 깜빡임만.
      // 끝날 때 앞 창이 다른 프로그램(예: 사용자가 옮겨 간 다른 창)이면 절대 앞으로 나오지 않고 깜빡이기만 한다.
      // 앞 창이 한글이거나 비어 있을 때만(한글이 포커스를 가져간 경우) 시작할 때 앞 창이었으면 되찾는다(0.3.1 의견 6).
      notifyDone: async (wasFront) => {
        try {
          const w = t.window?.getCurrentWindow?.();
          if (!w || (await w.isFocused())) return;
          const owner = await t.core.invoke('foreground_owner').catch(() => 'other');
          if (wasFront && (owner === 'hangul' || owner === 'none')) await w.setFocus();
          else await w.requestUserAttention(2);
        } catch { /* 권한 없음: 알리지 않음 */ }
      },
    });
  } else {
    io.status = async () => ({ supportedOs: false, installed: false, summary: `변환 방식: ${APP_NAME} (이미지 PDF)` });
  }
  return io;
}
