// 변환 순서를 정하는 부분. 화면·플랫폼과 떨어져 있어 Node에서 가짜 io로 시험한다.
//
// 방식
//   auto     한글이 있으면 한글로(정품과 같은 PDF), 없거나 그 파일을 못 열면 오픈두루가 직접
//   hangul   설치된 한글로만 (hwp2pdf-plus와 같음)
//   openduru 오픈두루가 직접 (rhwp로 그려서 인쇄 → PDF)
//
// items: [{ id, name, path?, file? }]   path: 앱(파일 경로), file: 브라우저(File)
// options: {
//   mode, overwrite, outDir, useSaved,          // hwp2pdf-plus 옵션
//   quality: 'vector' | 'image', dpi,           // 오픈두루 직접 변환 품질
//   merge: { enabled, bookmarks, duplex, outPath, outName }
// }
// io (플랫폼마다 다름):
//   plan(paths, {outDir, overwrite}) → [{src, pdf, skip}]     (앱)
//   hangulConvert(jobs, useSaved, onProgress) → {ok, fail, skip, fatal, cancelled}   (앱, 한글 있을 때)
//   cancelHangul()
//   stage(item) → path, cleanupStaged()   (앱: 끌어 놓은 파일처럼 경로를 모르는 파일을 임시 폴더에 써서 한글이 열 수 있게)
//   tempDir() → dir, cleanupTemp(dir), join(dir, name)
//   read(item) → Uint8Array, readPath(path) → Uint8Array, writePath(path, bytes)
//   renderSelf(bytes, name, {quality, dpi, check}) → Uint8Array   check()가 오류를 던지면 그 쪽에서 멈춘다
//   rasterizePdf(pdfBytes, name, {dpi}) → Uint8Array   (한글이 만든 PDF를 이미지 PDF로)
//   save(bytes, suggestedName) → bool          (브라우저: 내려받기)
//   mergePdfs(items, opts) → {bytes}

import { APP_NAME } from '../app-name.js';
import { Stopped } from '../ui/work.js';
export const MODES = ['auto', 'hangul', 'openduru'];

const isHwpx = (name) => /\.hwpx$/i.test(name);
const pdfName = (name) => String(name).split(/[\\/]/).pop().replace(/\.(hwpx?|odt)$/i, '') + '.pdf';

/** 이 파일을 어느 방식으로 바꿀지 */
export function chooseMethod(name, mode, status) {
  const hangulOk = !!(status && status.installed);
  if (mode === 'openduru') return 'openduru';
  if (/\.odt$/i.test(name)) return status?.odt ? 'hangul' : 'openduru'; // 한글이 아니라 한컴 ODT 편집기가 바꾼다
  if (mode === 'hangul') return 'hangul';
  if (!hangulOk) return 'openduru';
  if (isHwpx(name) && status.hwpxLikely === false) return 'openduru';
  return 'hangul';
}

/** 화면에 적는 이름. ODT는 한글이 아니라 한컴오피스의 ODT 편집기가 바꾼다 */
export const hancomName = (name) => (/\.odt$/i.test(name) ? '한컴' : '한글');

export function mergedDefaultName(items) {
  if (!items.length) return '합친 문서.pdf';
  const stem = pdfName(items[0].name).replace(/\.pdf$/, '');
  return items.length === 1 ? `${stem}.pdf` : `${stem} 외 ${items.length - 1}건.pdf`;
}

export async function runConversion({ items, options, status, io, onItem = () => {}, onLog = () => {}, signal }) {
  const o = { mode: 'auto', overwrite: false, useSaved: false, quality: 'vector', dpi: 200, merge: {}, ...options };
  // 배포용 문서처럼 방식을 정해 둔 항목(forceMethod)은 그 방식으로
  const methodOf = (it) => it.forceMethod || chooseMethod(it.name, o.mode, status);
  const merge = !!(o.merge && o.merge.enabled);
  const summary = { ok: 0, fail: 0, skip: 0, cancelled: false, output: null };
  const aborted = () => !!(signal && signal.aborted);
  const check = () => { if (aborted()) throw new Stopped(); };
  const set = (it, state, msg) => onItem(it.id, state, msg);
  // 앱에서 경로를 모르는 파일(창에 끌어 놓은 파일)은 임시 폴더에 써 두고 경로로 다룬다
  const staged = new Set();
  const unstage = async () => {
    for (const it of items) if (staged.has(it.id)) delete it.path;
    if (staged.size && io.cleanupStaged) await io.cleanupStaged().catch(() => {});
  };
  if (io.stage) {
    for (const it of items) if (!it.path && it.file) {
      it.path = await io.stage(it);
      staged.add(it.id);
    }
  }
  const hasPaths = items.every((it) => it.path);
  if (staged.size && !merge && !o.outDir && !o.stagedOutDir) {
    await unstage();
    throw new Error('출력 폴더를 고르십시오.');
  }

  if (o.mode === 'hangul' && !(status && status.installed)) {
    throw new Error(`한글이 설치되어 있지 않습니다. 변환 방식을 "자동"이나 "${APP_NAME}"로 바꾸십시오.`);
  }
  if (!hasPaths && items.some((it) => methodOf(it) === 'hangul')) {
    throw new Error('한글로 변환은 윈도우 앱에서만 할 수 있습니다.');
  }

  // 파일마다 결과 PDF를 어디에 둘지
  let temp = null;
  const target = new Map(); // id → { pdf, skip }
  if (hasPaths) {
    if (merge) {
      temp = await io.tempDir();
      items.forEach((it, i) => target.set(it.id, { pdf: io.join(temp, `${String(i).padStart(4, '0')}.pdf`), skip: false }));
    } else {
      const normal = items.filter((it) => !staged.has(it.id));
      const loose = items.filter((it) => staged.has(it.id));
      const p1 = normal.length ? await io.plan(normal.map((it) => it.path), { outDir: o.outDir || null, overwrite: !!o.overwrite }) : [];
      const p2 = loose.length ? await io.plan(loose.map((it) => it.path), { outDir: o.outDir || o.stagedOutDir, overwrite: !!o.overwrite }) : [];
      normal.forEach((it, i) => target.set(it.id, p1[i]));
      loose.forEach((it, i) => target.set(it.id, p2[i]));
    }
  }

  const logSkip = (it) => {
    const pdf = target.get(it.id)?.pdf;
    onLog(`건너뜀: ${it.name}, 같은 이름의 PDF가 있습니다${pdf ? ` (${pdf})` : ''}.`);
  };
  const results = new Map(); // id → Uint8Array (합칠 때 / 브라우저)
  const done = new Set();
  items.forEach((it) => set(it, 'idle'));

  // 1) 한글로 바꿀 파일들: 한글을 한 번만 띄워 차례로
  const viaHangul = items.filter((it) => methodOf(it) === 'hangul');
  const fallback = [];
  if (viaHangul.length) {
    const jobs = viaHangul.map((it) => ({ src: it.path, ...target.get(it.id) }));
    onLog(`한글로 변환: ${viaHangul.length}개`);
    const sum = await io.hangulConvert(jobs, !!o.useSaved, (p) => {
      const it = viaHangul[p.index];
      if (!it) return;
      if (p.state === 'busy') set(it, 'busy', `${hancomName(it.name)}로 변환 중`);
      else if (p.state === 'done') { done.add(it.id); summary.ok++; set(it, 'done', `${hancomName(it.name)}로 변환함`); }
      else if (p.state === 'skip') { done.add(it.id); summary.skip++; set(it, 'skip', p.message || '건너뜀'); logSkip(it); }
      else if (p.state === 'cancel') set(it, 'cancel', '취소됨');
      else if (p.state === 'fail') {
        if (o.mode === 'auto') { fallback.push(it); onLog(`${it.name}: ${hancomName(it.name)} 변환 실패(${p.message || ''})  → ${APP_NAME}로 변환`); }
        else { done.add(it.id); summary.fail++; set(it, 'fail', p.message || '실패'); onLog(`실패: ${it.name} — ${p.message || ''}`); }
      }
    });
    if (sum && sum.cancelled) summary.cancelled = true;
    if (sum && sum.fatal) {
      onLog(sum.fatal);
      for (const it of viaHangul) if (!done.has(it.id) && !fallback.includes(it)) {
        if (o.mode === 'auto') fallback.push(it);
        else { done.add(it.id); summary.fail++; set(it, 'fail', sum.fatal); }
      }
    }
    // 이미지 PDF를 골랐으면 한글이 만든 PDF를 쪽 그림으로 바꾼다(한글의 "이미지로 인쇄"는 자동화로 켜지지 않음)
    if (o.quality === 'image' && io.rasterizePdf && !summary.cancelled) {
      for (const it of viaHangul) {
        const t = target.get(it.id);
        if (!done.has(it.id) || !t || t.skip || results.has(it.id)) continue;
        try {
          set(it, 'busy', '이미지 PDF로 바꾸는 중');
          const img = await io.rasterizePdf(await io.readPath(t.pdf), it.name, { dpi: o.dpi, check }); check();
          if (merge) results.set(it.id, img); else await io.writePath(t.pdf, img);
          set(it, 'done', `${hancomName(it.name)}로 변환 · 이미지 PDF`);
        } catch (e) {
          if (aborted()) { summary.ok--; summary.cancelled = true; set(it, 'cancel', '취소됨'); break; }
          summary.ok--; summary.fail++;
          set(it, 'fail', `이미지 PDF로 바꾸지 못함: ${e.message || e}`);
        }
      }
    }
    if (merge && !summary.cancelled) {
      for (const it of viaHangul) if (done.has(it.id) && !results.has(it.id)) {
        try { results.set(it.id, await io.readPath(target.get(it.id).pdf)); } catch (e) { summary.ok--; summary.fail++; set(it, 'fail', `PDF를 읽지 못함: ${e.message}`); }
      }
    }
  }

  // 2) 오픈두루가 직접 바꿀 파일들 (+ 자동 모드에서 한글이 못 연 파일)
  const viaSelf = items.filter((it) => (methodOf(it) === 'openduru' && !done.has(it.id)) || fallback.includes(it));
  for (const it of viaSelf) {
    if (aborted() || summary.cancelled) { summary.cancelled = true; set(it, 'cancel', '취소됨'); continue; }
    const t = target.get(it.id);
    if (t && t.skip) { summary.skip++; set(it, 'skip', '같은 이름의 PDF가 있어 건너뜀'); logSkip(it); continue; }
    set(it, 'busy', `${APP_NAME}가 변환 중`);
    try {
      const src = await io.read(it);
      const pdf = await io.renderSelf(src, it.name, { quality: o.quality, dpi: o.dpi, imgq: o.imgq || 'standard', check });
      check(); // 멈췄으면 파일을 쓰지 않는다
      if (merge) results.set(it.id, pdf);
      else if (t) await io.writePath(t.pdf, pdf);
      else if (!(await io.save(pdf, pdfName(it.name)))) { summary.skip++; set(it, 'skip', '저장 안 함'); continue; }
      summary.ok++;
      set(it, 'done', fallback.includes(it) ? `${APP_NAME}가 변환함(${hancomName(it.name)} 실패)` : `${APP_NAME}가 변환함`);
    } catch (e) {
      if (aborted()) { summary.cancelled = true; set(it, 'cancel', '취소됨'); continue; }
      summary.fail++;
      set(it, 'fail', e.message || String(e));
      onLog(`실패: ${it.name} — ${e.message || e}`);
    }
  }

  // 3) 합치기: 목록 순서대로
  if (aborted()) summary.cancelled = true;
  try {
    if (merge && !summary.cancelled) {
      const parts = items.filter((it) => results.has(it.id)).map((it) => ({ name: it.name, bytes: results.get(it.id) }));
      if (!parts.length) onLog('합칠 PDF가 없습니다.');
      else {
        if (parts.length < items.length) onLog(`${items.length - parts.length}개는 변환하지 못해 빼고 합쳤습니다.`);
        const title = (o.merge.outName || mergedDefaultName(items)).replace(/\.pdf$/i, '');
        const { bytes, pages } = await io.mergePdfs(parts, { bookmarks: o.merge.bookmarks !== false, duplex: !!o.merge.duplex, title, onProgress: check }); check();
        if (o.merge.outPath) { await io.writePath(o.merge.outPath, bytes); summary.output = o.merge.outPath; }
        else if (await io.save(bytes, o.merge.outName || mergedDefaultName(items))) summary.output = o.merge.outName || mergedDefaultName(items);
        onLog(`${parts.length}개 파일을 ${pages}쪽짜리 PDF 하나로 합쳤습니다.`);
      }
    }
  } finally {
    if (temp) await io.cleanupTemp(temp).catch(() => {});
    await unstage();
  }
  onLog(`변환 종료: 완료 ${summary.ok}, 실패 ${summary.fail}, 건너뜀 ${summary.skip}${summary.cancelled ? ', 취소됨' : ''}`);
  return summary;
}
