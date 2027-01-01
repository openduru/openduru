// PDF 도구·용량 줄이기 창. 모양은 "PDF로 변환" 창(.odc-*)과 같은 틀을 쓰고, 이 파일만의 칸은 .odt-*.
// ctx = {
//   current(): { name, kind:'pdf'|'hwp', ext, path, getBytes() } | null   지금 연 문서
//   openResult(bytes, name, path)   만든 PDF를 새 탭으로 열기
//   openHwp(bytes, name) → HwpAdapter   (용량 줄인 한글 문서를 다시 열어 확인)
//   selectedPages(): number[] | null      PDF 쪽 목록에서 고른 쪽(0부터)
//   notify(msg), status(msg)
// }
import { either } from '../i18n/index.js';
import { numberBox } from '../ui/number-box.js';
import { readPath, saveBytes, isApp, writeOver } from '../platform.js';
import { askChoice, askPassword, dialog, esc } from '../ui/dialog.js';
export { askPassword, dialog, esc };
import { mergePdfFiles, pdfToImages, imagesToPdf, parsePageRange, mimeOfName, isEncryptedPdf } from './pdf-tools.js';
import { encryptPdf } from './pdf-encrypt.js';
import { applyIcons, icon } from '../ui/icons.js';
import { writeZip } from './zip.js';

const kb = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(n >= 100 * 1024 * 1024 ? 0 : 1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);
const baseOf = (name) => String(name).replace(/\.[^.]+$/, '');
const tauri = () => window.__TAURI__;

export { TOOLS } from './tool-list.js';

/** 파일 고르기. 앱은 열기 대화상자(경로까지), 웹은 파일 입력. → [{ name, bytes, path? }] (취소면 []) */
export async function pickFiles({ exts, multiple = true, title = '파일 고르기', label = '파일', most }) {
  const t = tauri();
  if (t?.dialog?.open && t?.fs?.readFile) {
    const r = await t.dialog.open({ multiple, title, filters: [{ name: label, extensions: exts }] });
    if (!r) return [];
    const paths = Array.isArray(r) ? r : [r];
    const out = [];
    for (const p of paths) out.push({ name: p.split(/[\\/]/).pop(), bytes: await readPath(p, most), path: p });
    return out;
  }
  return new Promise((resolve) => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.multiple = multiple; inp.accept = exts.map((e) => `.${e}`).join(',');
    inp.style.display = 'none';
    inp.onchange = async () => {
      const files = [...inp.files];
      inp.remove();
      resolve(await Promise.all(files.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }))));
    };
    inp.oncancel = () => { inp.remove(); resolve([]); };
    document.body.appendChild(inp);
    inp.click();
  });
}

/** 여러 파일 저장: 앱은 폴더를 골라 그 안에, 웹은 zip 하나로 내려받기. 저장했으면 { dir? , zip? } */
async function saveMany(files, zipName, job) {
  const t = tauri();
  if (t?.dialog?.open && t?.fs?.writeFile) {
    const dir = await t.dialog.open({ directory: true, multiple: false, title: '저장할 폴더 고르기' });
    if (!dir || typeof dir !== 'string') return null;
    job.check();
    const sep = dir.includes('\\') ? '\\' : '/';
    const paths = files.map((f) => `${dir.replace(/[\\/]$/, '')}${sep}${f.name}`);
    if (t.fs.exists) {
      let same = 0;
      for (const p of paths) if (await t.fs.exists(p).catch(() => false)) same++;
      if (same) {
        const a = await askChoice({ title: '같은 이름의 파일', text: `고른 폴더에 같은 이름의 파일이 ${same}개 있습니다. 덮어쓰시겠습니까?`, buttons: [{ a: 'cancel', label: '취소' }, { a: 'ok', label: '덮어쓰기', danger: true }] });
        if (a !== 'ok') return null;
      }
    }
    for (let i = 0; i < files.length; i++) { job.check(); await writeOver(paths[i], files[i].bytes); } // 멈춰도 파일 하나는 끝까지 쓴다
    return { dir };
  }
  const zip = await job.wait(writeZip(files.map((f) => ({ name: f.name, data: f.bytes, method: 0 }))));
  return (await saveBytes(zip, zipName)) ? { zip: zipName } : null;
}

const FOOT = (primary, pic) => `<footer><div class="odc-progress"><div class="odc-bar"><i></i></div><div class="odc-ptext"></div></div>
  <button data-act="close">닫기</button><button class="primary" data-act="go" data-icon="${pic}">${esc(primary)}</button></footer>`;

// ---------------------------------------------------------------- 파일 고르는 칸(모든 도구 공통)
// 'PDF로 변환' 창과 같은 모양: 비어 있으면 [열린 파일에서 고르기 | ○○ 열기] 두 단추와 끌어다 놓기 안내,
// 고르면 목록(여러 개면 ↑↓✕, 하나면 바꾸기·✕). 항목: 열린 문서 { name, path, cur } · 파일 { name, bytes, path? }
const extOf = (name) => (String(name).split('.').pop() || '').toLowerCase();
function pickerHtml({ multi, thumbs = false, open = true, openSub, loadLabel, loadSub, dropHint }) {
  return `<div class="odc-list odt-pickbox ${thumbs ? 'odt-pics' : multi ? 'odt-files' : 'odt-one'}" tabindex="0" aria-label="${esc(loadLabel)}">
      <div class="odc-empty">
        <div class="odc-pick">
          ${open ? `<button class="odc-pickbtn" data-act="pickopen" data-icon="pages"><b>열린 파일에서 고르기</b></button>
          <span class="odc-pick-sep" aria-hidden="true"></span>` : ''}
          <button class="odc-pickbtn" data-act="pick" data-icon="open"><b>${esc(loadLabel)}</b></button>
        </div>
        <span class="odc-empty-hint">${esc(dropHint)}</span>
      </div>
      <ul></ul>
      <div class="odc-drop" hidden>여기에 놓기</div>
    </div>${multi ? `
    <div class="odc-listbar">${open ? '<button data-act="pickopen" data-icon="pages">열린 파일 추가</button>' : ''}<button data-act="pick" data-icon="addfile">파일 추가</button><span class="grow"></span><span class="odt-count odc-count"></span></div>` : ''}`;
}

/** 열린 문서 고르기 창. multi면 여러 개(체크), 아니면 하나(라디오). → 고른 문서 배열 */
function chooseOpenDocs(docs, { multi, emptyText }) {
  return new Promise((resolve) => {
    const back = document.createElement('div');
    back.className = 'odc-backdrop odc-ask';
    const type = multi ? 'checkbox' : 'radio';
    const hasCur = docs.some((x) => x.current);
    back.innerHTML = `<div class="odc-dialog odc-askbox odc-openlist" role="dialog" aria-modal="true" aria-labelledby="odt-open-t" tabindex="-1">
      <h2 id="odt-open-t">열린 파일에서 고르기</h2>
      ${docs.length ? `${multi && docs.length > 1 ? '<label class="chk odc-all"><input type="checkbox" data-all> 모두 고르기</label>' : ''}<ul>${docs.map((x, i) => `<li><label class="chk"><input type="${type}" name="odt-open" data-i="${i}" ${x.current || (!hasCur && (!multi || docs.length === 1) && i === 0) ? 'checked' : ''}> <span class="nm">${esc(x.name)}</span>${x.dirty ? '  <small>(저장 안 함)</small>' : ''}</label></li>`).join('')}</ul>` : `<p>${esc(emptyText)}</p>`}
      <footer><button data-a="cancel">취소</button>${docs.length ? '<button class="primary" data-a="ok">고르기</button>' : ''}</footer></div>`;
    const done = (ok) => {
      const picked = ok ? [...back.querySelectorAll('input[data-i]:checked')].map((x) => docs[Number(x.dataset.i)]) : [];
      back.remove();
      resolve(picked);
    };
    back.addEventListener('change', (e) => { if (e.target.matches('[data-all]')) back.querySelectorAll('input[data-i]').forEach((x) => { x.checked = e.target.checked; }); });
    back.addEventListener('click', (e) => { const b = e.target.closest('[data-a]'); if (b) done(b.dataset.a === 'ok'); });
    back.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(false); } });
    document.body.appendChild(back);
    (back.querySelector('[data-a="ok"]') || back.querySelector('[data-a="cancel"]')).focus();
  });
}

const thumbHtml = (f) => (f.thumb ? `<img src="${f.thumb}" alt="" draggable="false">` : f.thumb === '' ? icon('picture', 28) : '');
/** 목록에 보일 작은 그림(data URL). 방향 정보를 따라 바로 선다 */
async function smallImage(bytes, mime, most = 280) {
  const bmp = await createImageBitmap(new Blob([bytes], { type: mime })), k = Math.min(1, most / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height); bmp.close?.();
  const url = c.toDataURL('image/jpeg', 0.8); c.width = 0; return url;
}

/**
 * 파일 고르는 칸을 붙인다.
 * cfg = { multi, thumbs(그림이면 줄 대신 작은 그림으로 늘어놓기), exts, label, title, open(문서 고르기 허용), openKinds(['pdf'] 등), badMsg, meta(item)→문구, onChange(items) }
 * 돌려줌: { items, add(list), set(list), draw() }
 */
function attachPicker(d, ctx, cfg) {
  const box = d.$('.odt-pickbox');
  const items = [];
  const ok = (name) => cfg.exts.includes(extOf(name));
  const meta = (it) => (cfg.meta ? cfg.meta(it) : it.cur ? '열린 문서' : it.bytes ? kb(it.bytes.length) : '');
  let sel = -1;
  const draw = () => {
    box.querySelector('.odc-empty').hidden = items.length > 0;
    const ul = box.querySelector('ul');
    if (cfg.multi) {
      if (cfg.thumbs) ul.innerHTML = items.map((f, i) => `<li class="${i === sel ? 'sel' : ''}" data-i="${i}" title="${esc(f.path || f.name)}"><span class="odt-th">${thumbHtml(f)}</span><b>${i + 1}</b>
        <span class="odt-row-btns"><button data-mv="-1" aria-label="${esc(f.name)} 앞으로" title="앞으로" ${i ? '' : 'disabled'}>←</button><button data-mv="1" aria-label="${esc(f.name)} 뒤로" title="뒤로" ${i < items.length - 1 ? '' : 'disabled'}>→</button><button data-rm aria-label="${esc(f.name)} 빼기" title="빼기">✕</button></span></li>`).join('');
      else ul.innerHTML = items.map((f, i) => `<li class="${i === sel ? 'sel' : ''}" data-i="${i}"><span class="odt-no">${i + 1}</span><span class="nm" title="${esc(f.path || f.name)}">${esc(f.name)}</span><span class="mt">${esc(meta(f))}</span>
        <span class="odt-row-btns"><button data-mv="-1" aria-label="위로" title="위로">↑</button><button data-mv="1" aria-label="아래로" title="아래로">↓</button><button data-rm aria-label="빼기" title="목록에서 빼기">✕</button></span></li>`).join('');
      const c = d.$('.odt-count'); if (c) c.textContent = items.length ? `${items.length}개` : '';
      const bar = d.$('.odc-listbar'); if (bar) bar.hidden = !items.length;
    } else {
      const f = items[0];
      ul.innerHTML = f ? `<li class="sel"><span class="nm" title="${esc(f.path || f.name)}">${esc(f.name)}</span><span class="fd">${esc(meta(f))}</span>
        <span class="odt-row-btns"><button data-act="pick" data-icon="open" title="다른 파일 열기">${either('바꾸기', 'Change')}</button><button data-act="unpick" aria-label="빼기" title="빼기">✕</button></span></li>` : '';
    }
    applyIcons(ul);
  };
  // 작은 그림은 하나씩 만든다. 큰 사진 여러 장을 한꺼번에 풀면 메모리가 모자란다
  let making = false;
  const makeThumbs = async () => {
    if (making) return; making = true;
    for (let f; d.back.isConnected && (f = items.find((x) => x.thumb === undefined));) {
      f.thumb = await smallImage(f.bytes, mimeOfName(f.name)).catch(() => '');
      const at = ul0.querySelector(`li[data-i="${items.indexOf(f)}"] .odt-th`); if (at) at.innerHTML = thumbHtml(f);
    }
    making = false;
  };
  const ul0 = box.querySelector('ul');
  const changed = () => { d.stop(); draw(); if (cfg.thumbs) makeThumbs(); cfg.onChange?.(items); }; // 하던 일의 파일이 바뀌면 그 일은 멈춘다
  const add = (list) => {
    const good = list.filter((f) => ok(f.name));
    if (good.length < list.length) ctx.notify(cfg.badMsg);
    if (!good.length) return;
    if (cfg.multi) {
      const have = new Set(items.map((x) => (x.path || x.name).toLowerCase()));
      for (const f of good) { const k = (f.path || f.name).toLowerCase(); if (!have.has(k) || !f.path) { items.push(f); have.add(k); } }
    } else items.splice(0, items.length, good[0]);
    changed();
  };
  const fromDoc = (doc) => ({ name: doc.name, path: doc.path || null, cur: doc });
  const pickOpen = async () => {
    const docs = (ctx.openDocs ? ctx.openDocs() : [ctx.current()].filter(Boolean)).filter((x) => (cfg.openKinds || cfg.exts).includes(x.kind));
    const kinds = (cfg.openKinds || cfg.exts).map((x) => x.toUpperCase()).join('·');
    const picked = await chooseOpenDocs(docs, { multi: cfg.multi, emptyText: `열어 둔 ${kinds} 문서가 없습니다.` });
    d.box.focus();
    if (picked.length) add(picked.map(fromDoc));
  };
  d.box.addEventListener('click', async (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (d.busy && act !== 'unpick') return;
    if (act === 'pick') add(await pickFiles({ exts: cfg.exts, multiple: !!cfg.multi, label: cfg.label, title: cfg.title }));
    else if (act === 'pickopen') pickOpen();
    else if (act === 'unpick') { items.length = 0; changed(); }
  });
  box.querySelector('ul').addEventListener('click', (e) => {
    if (!cfg.multi || (d.busy && !e.target.closest('[data-rm]'))) return;
    const li = e.target.closest('li'); if (!li) return;
    const i = Number(li.dataset.i);
    const mv = e.target.closest('[data-mv]');
    if (mv) { const j = i + Number(mv.dataset.mv); if (j >= 0 && j < items.length) { [items[i], items[j]] = [items[j], items[i]]; sel = j; } changed(); const b = ul0.querySelector(`li[data-i="${sel}"] [data-mv="${mv.dataset.mv}"]`); (b?.disabled ? ul0.querySelector(`li[data-i="${sel}"] button:not(:disabled)`) : b)?.focus(); }
    else if (e.target.closest('[data-rm]')) { items.splice(i, 1); sel = -1; changed(); }
    else { sel = i; draw(); }
  });
  // 끌어다 놓기(웹·브라우저 파일)
  let dragTimer = 0;
  const drop = box.querySelector('.odc-drop');
  box.addEventListener('dragover', (e) => { if (d.busy) return; e.preventDefault(); e.stopPropagation(); drop.hidden = false; clearTimeout(dragTimer); dragTimer = setTimeout(() => { drop.hidden = true; }, 220); });
  box.addEventListener('drop', async (e) => {
    e.preventDefault(); e.stopPropagation(); drop.hidden = true;
    if (d.busy) return;
    const files = [...(e.dataTransfer?.files || [])].slice(0, cfg.multi ? 200 : 1);
    add(await Promise.all(files.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }))));
  });
  // 앱: 탐색기에서 끌어 놓은 경로
  d.dropPaths = async (paths) => {
    if (d.busy) return;
    const t = tauri();
    const list = [];
    let picked = 0;
    for (const p of paths.slice(0, 200)) {
      const name = p.split(/[\\/]/).pop();
      if (!ok(name)) { list.push({ name }); continue; }
      if (!cfg.multi && picked >= 1) continue;
      try {
        list.push({ name, path: p, bytes: await readPath(p) });
        picked++;
      } catch (e) {
        ctx.notify(`${name} 파일을 읽지 못했습니다.\n${e?.message || e}`);
      }
    }
    if (list.length) add(list);
  };
  applyIcons(d.box);
  draw();
  return { items, add, set: (list) => { items.splice(0, items.length, ...list); changed(); }, draw, fromDoc };
}

// ---------------------------------------------------------------- 합치기
function toolMerge(ctx) {
  const d = dialog('PDF 합치기', `${pickerHtml({ multi: true,  loadLabel: '합칠 PDF 열기', dropHint: '또는 여기에 끌어다 놓기' })}
    <div class="odc-opts"><label class="chk"><input type="checkbox" class="odt-bm" checked /> 파일마다 책갈피 달기</label>
    <label class="chk"><input type="checkbox" class="odt-open" checked /> 합친 뒤 열어 보기</label></div>${FOOT('합쳐서 저장', 'merge')}`);
  const picker = attachPicker(d, ctx, { multi: true, exts: ['pdf'], label: 'PDF 문서', title: '합칠 PDF 고르기', badMsg: 'PDF만 합칠 수 있습니다.' });
  const files = picker.items;
  const cur = ctx.current();
  if (cur?.kind === 'pdf') picker.add([picker.fromDoc(cur)]);
  d.$('[data-act="go"]').onclick = async () => {
    if (files.length < 2) { ctx.notify('PDF를 두 개 이상 넣으십시오.'); return; }
    const bookmarks = d.$('.odt-bm').checked, count = files.length;
    await d.work(async (job) => {
      job.progress(0.05, '합치는 중');
      const items = [];
      for (const f of [...files]) items.push({ name: f.name, bytes: f.cur ? await job.wait(f.cur.getBytes()) : f.bytes });
      const r = await job.wait(mergePdfFiles(items, { bookmarks, onProgress: (k) => job.progress(0.1 + 0.8 * k, '합치는 중') }));
      job.progress(1, `${r.pages}쪽으로 합쳤습니다`);
      const name = `${baseOf(items[0].name)}_합침.pdf`;
      const saved = await saveBytes(r.bytes, name);
      if (saved) {
        ctx.status(`PDF ${count}개를 ${r.pages}쪽으로 합쳐 저장했습니다`);
        if (!job.stopped && d.$('.odt-open').checked) { d.close(); ctx.openResult(r.bytes, saved.path ? saved.path.split(/[\\/]/).pop() : name, saved.path || null); return; }
      }
    }, (e) => ctx.notify(`합치지 못했습니다.\n${e.message || e}`));
  };
  return d;
}

// ---------------------------------------------------------------- PDF → 그림
function toolPdfToImages(ctx) {
  const cur = ctx.current();
  const d = dialog('PDF → 이미지', `${pickerHtml({  loadLabel: '바꿀 PDF 열기', dropHint: '또는 여기에 끌어다 놓기' })}
    <div class="odc-opts odt-grid">
      <label>쪽 <input class="odt-range" placeholder="비우면 모든 쪽 (예: 1-3, 5)" /></label>
      <label>형식 <select class="odt-fmt"><option value="png">PNG</option><option value="jpeg">JPG</option></select></label>
      <label>해상도 <select class="odt-dpi"><option value="96">96 dpi (화면)</option><option value="150" selected>150 dpi</option><option value="200">200 dpi</option><option value="300">300 dpi (인쇄)</option></select></label>
    </div>${FOOT('이미지로 저장', 'pdf2img')}`);
  const showPages = pageField(d, () => picker.items);
  const picker = attachPicker(d, ctx, { exts: ['pdf'], label: 'PDF 문서', title: '바꿀 PDF 고르기', badMsg: 'PDF 파일을 고르십시오.', onChange: () => showPages(), meta: (f) => (f.cur ? '열린 문서(고친 내용 포함)' : kb(f.bytes.length)) });
  if (cur?.kind === 'pdf') picker.add([picker.fromDoc(cur)]);
  const sel = ctx.selectedPages?.();
  const src0 = picker.items[0];
  if (src0?.cur?.current && sel && sel.length && sel.length < (ctx.pageCount?.() || Infinity)) d.$('.odt-range').value = compactRange(sel);
  showPages();
  d.$('[data-act="go"]').onclick = async () => {
    const src = picker.items[0];
    if (!src) { ctx.notify('바꿀 PDF를 고르십시오.'); return; }
    await d.work(async (job) => {
      const bytes = src.cur ? await job.wait(src.cur.getBytes()) : src.bytes;
      if (await isEncryptedPdf(bytes)) throw new Error('암호가 걸린 PDF는 바꿀 수 없습니다.');
      const { pdfjs } = await import('../pdfjs.js');
      const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
      const count = doc.numPages; doc.loadingTask.destroy();
      const pages = parsePageRange(d.$('.odt-range').value, count);
      const imgs = await pdfToImages(bytes, {
        pages, format: d.$('.odt-fmt').value, dpi: Number(d.$('.odt-dpi').value), baseName: baseOf(src.name),
        onProgress: (f) => job.progress(f * 0.9, `${Math.round(f * pages.length)} / ${pages.length}쪽 그리는 중`),
      });
      job.progress(0.95, '저장하는 중');
      const r = await saveMany(imgs, `${baseOf(src.name)}_이미지.zip`, job);
      if (r) {
        const total = imgs.reduce((n, f) => n + f.bytes.length, 0);
        ctx.status(`이미지 ${imgs.length}개를 ${r.dir ? r.dir : r.zip}에 저장했습니다`);
        job.progress(1, `이미지 ${imgs.length}개(${kb(total)})를 저장했습니다`);
      } else job.progress(0, '');
    }, (e) => ctx.notify(`이미지로 바꾸지 못했습니다.\n${e.message || e}`));
  };
  return d;
}
/** 손가락으로 쓰는 화면: 쪽 번호를 적는 대신 쪽 그림을 넘기며 고른다. 고른 것은 숨긴 칸(.odt-range)에 적어 하는 일은 PC와 같다 */
function pageField(d, items) {
  if (!document.body.classList.contains('touch')) return () => {};
  const range = d.$('.odt-range'), label = range.closest('label'), go = d.$('[data-act="go"]'), holder = document.createElement('div');
  holder.hidden = true; d.$('.odt-pickbox').after(holder);
  let turn = 0, pick = null, src = null, last = null;
  const drop = () => { pick?.dispose(); src?.close(); pick = src = null; holder.replaceChildren(); holder.hidden = true; label.hidden = false; go.disabled = false; };
  const old = d.onclose; d.onclose = () => { turn++; drop(); old?.(); };
  return async () => {
    const my = ++turn, it = items()[0]; drop(); if (!it || (last && last !== it)) range.value = ''; last = it; if (!it) return;
    try {
      const bytes = it.cur ? await it.cur.getBytes() : it.bytes, { pagePick, pdfPages } = await import('../ui/page-pick.js'), got = await pdfPages(bytes);
      if (my !== turn) { got.close(); return; }
      src = got; label.hidden = true;
      const n = got.count, tell = (p) => { range.value = p.size === n ? '' : compactRange([...p].sort((a, b) => a - b)); go.disabled = !p.size; };
      let first; try { first = parsePageRange(range.value, n); } catch { first = parsePageRange('', n); }
      pick = pagePick({ src: got, picked: new Set(first), onChange: tell }); tell(pick.picked);
      holder.append(pick.el); holder.hidden = false; pick.refresh();
    } catch (e) { if (my === turn) { console.warn('쪽 그림', e); drop(); } } // 암호가 걸렸거나 깨진 PDF는 저장할 때 까닭을 알린다
  };
}
function compactRange(list) {
  const out = [];
  for (let i = 0; i < list.length; i++) {
    let j = i;
    while (j + 1 < list.length && list[j + 1] === list[j] + 1) j++;
    out.push(i === j ? `${list[i] + 1}` : `${list[i] + 1}-${list[j] + 1}`);
    i = j;
  }
  return out.join(', ');
}

// ---------------------------------------------------------------- 그림 → PDF
export async function convertImage(bytes, mime) {
  const bmp = await createImageBitmap(new Blob([bytes], { type: mime })); // 방향 정보(EXIF)를 따라 돌려 준다
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  const g = c.getContext('2d');
  const jpg = mime === 'image/jpeg';
  if (jpg) { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); }
  g.drawImage(bmp, 0, 0); bmp.close?.();
  const outMime = jpg ? 'image/jpeg' : 'image/png';
  const blob = await new Promise((r) => c.toBlob(r, outMime, 0.92));
  return { bytes: new Uint8Array(await blob.arrayBuffer()), mime: outMime };
}
function toolImagesToPdf(ctx) {
  const d = dialog('이미지 → PDF', `${pickerHtml({ multi: true, thumbs: true, open: false, loadLabel: 'PDF로 묶을 그림 열기', dropHint: '또는 여기에 끌어다 놓기' })}
    <div class="odc-opts odt-grid">
      <label>쪽 크기 <select class="odt-size"><option value="a4auto" selected>A4 (그림 방향에 맞춰)</option><option value="a4">A4 세로</option><option value="letter">레터</option><option value="image">그림 크기 그대로</option></select></label>
      <label>여백 <select class="odt-margin"><option value="0">없음</option><option value="10" selected>10mm</option><option value="20">20mm</option></select></label>
      <label class="chk"><input type="checkbox" class="odt-open" checked /> 만든 뒤 열어 보기</label>
    </div>${FOOT('PDF로 저장', 'img2pdf')}`);
  const picker = attachPicker(d, ctx, { multi: true, thumbs: true, exts: ['jpg', 'jpeg', 'png', 'bmp', 'gif', 'webp'], label: '그림', title: '그림 고르기', badMsg: '그림 파일(JPG·PNG·BMP·GIF·WEBP)만 넣을 수 있습니다.' });
  d.$('[data-act="go"]').onclick = async () => {
    const files = picker.items.map((f) => ({ ...f, mime: mimeOfName(f.name) })).filter((f) => f.mime);
    if (!files.length) { ctx.notify('그림을 하나 이상 넣으십시오.'); return; }
    await d.work(async (job) => {
      const bytes = await job.wait(imagesToPdf(files, { pageSize: d.$('.odt-size').value, margin: Number(d.$('.odt-margin').value), convert: convertImage, onProgress: (n) => job.progress((n / files.length) * 0.9, `${Math.min(n + 1, files.length)} / ${files.length}쪽 만드는 중`) }));
      job.progress(1, `${files.length}쪽 PDF(${kb(bytes.length)})`);
      const name = `${baseOf(files[0].name)}${files.length > 1 ? `_외${files.length - 1}` : ''}.pdf`;
      const saved = await saveBytes(bytes, name);
      if (saved) {
        ctx.status(`그림 ${files.length}개로 PDF를 만들었습니다`);
        if (!job.stopped && d.$('.odt-open').checked) { d.close(); ctx.openResult(bytes, saved.path ? saved.path.split(/[\\/]/).pop() : name, saved.path || null); return; }
      }
    }, (e) => ctx.notify(`PDF를 만들지 못했습니다.\n${e.message || e}`));
  };
  // 사진 보기의 도구 모음에서 온 사진
  if (ctx.files?.length) import('../photo/files.js').then(async ({ readPhoto }) => picker.add(await Promise.all(ctx.files.map(async (f) => ({ name: f.name, path: f.path, bytes: await readPhoto(f) }))))).catch((e) => ctx.notify(`사진을 읽지 못했습니다.\n${e.message || e}`));
  return d;
}

// ---------------------------------------------------------------- 암호
function toolEncrypt(ctx) {
  const cur = ctx.current();
  const d = dialog('PDF 암호 설정', `${pickerHtml({  loadLabel: '암호를 걸 PDF 열기', dropHint: '또는 여기에 끌어다 놓기' })}
    <div class="odc-opts odt-grid">
      <label>암호 <input type="password" class="odt-pw" autocomplete="new-password" /></label>
      <label>암호 확인 <input type="password" class="odt-pw2" autocomplete="new-password" /></label>
    </div>
    <div class="odc-opts">
      <span class="odt-sub">허용할 일</span>
      <label class="chk"><input type="checkbox" class="odt-print" checked /> 인쇄</label>
      <label class="chk"><input type="checkbox" class="odt-copy" checked /> 글자 복사</label>
      <label class="chk"><input type="checkbox" class="odt-edit" checked /> 고치기</label>
    </div>
    <p class="odt-hint">암호를 잊으면 문서를 열 수 없습니다.</p>${FOOT('암호 걸어 저장', 'lock')}`);
  const picker = attachPicker(d, ctx, { exts: ['pdf'], label: 'PDF 문서', title: '암호를 걸 PDF 고르기', badMsg: 'PDF 파일을 고르십시오.', meta: (f) => (f.cur ? '열린 문서(고친 내용 포함)' : kb(f.bytes.length)) });
  if (cur?.kind === 'pdf') picker.add([picker.fromDoc(cur)]);
  d.$('[data-act="go"]').onclick = async () => {
    const src = picker.items[0];
    const pw = d.$('.odt-pw').value, pw2 = d.$('.odt-pw2').value;
    if (!src) { ctx.notify('암호를 걸 PDF를 고르십시오.'); return; }
    if (!pw) { ctx.notify('암호를 넣으십시오.'); d.$('.odt-pw').focus(); return; }
    if (pw !== pw2) { ctx.notify('두 암호가 다릅니다.'); d.$('.odt-pw2').focus(); return; }
    await d.work(async (job) => {
      job.progress(0.3, '암호화하는 중');
      const bytes = src.cur ? await job.wait(src.cur.getBytes()) : src.bytes;
      const out = await encryptPdf(bytes, { userPw: pw, perms: { print: d.$('.odt-print').checked, copy: d.$('.odt-copy').checked, edit: d.$('.odt-edit').checked } });
      // 바로 다시 열어 암호로 열리는지 확인한다
      const { pdfjs } = await import('../pdfjs.js');
      const check = await pdfjs.getDocument({ data: out.slice(), password: pw }).promise;
      const pages = check.numPages; check.loadingTask.destroy();
      job.progress(1, `암호를 걸었습니다 (${pages}쪽, ${kb(out.length)})`);
      const saved = await saveBytes(out, `${baseOf(src.name)}_암호.pdf`);
      if (saved) { ctx.status('암호를 건 PDF를 새 파일로 저장했습니다'); d.$('.odt-pw').value = d.$('.odt-pw2').value = ''; }
    }, (e) => ctx.notify(`암호를 걸지 못했습니다.\n${e.message || e}`));
  };
  setTimeout(() => d.$('.odt-pw').focus(), 0);
  return d;
}

// ---------------------------------------------------------------- 용량 줄이기
function kindOf(name) { const e = (name.split('.').pop() || '').toLowerCase(); return e === 'pdf' ? 'pdf' : e === 'hwpx' ? 'hwpx' : e === 'hwp' ? 'hwp' : null; }
function toolShrink(ctx) {
  const d = dialog('용량 줄이기', `
    <div class="odc-list odt-one" tabindex="0" aria-label="줄일 파일">
      <div class="odc-empty">
        <div class="odc-pick">
          <button class="odc-pickbtn" data-act="pickopen" data-icon="pages"><b>열린 파일에서 고르기</b></button>
          <span class="odc-pick-sep" aria-hidden="true"></span>
          <button class="odc-pickbtn" data-act="pick" data-icon="open"><b>줄일 파일 열기</b></button>
        </div>
        <span class="odc-empty-hint">또는 여기에 끌어다 놓기</span>
      </div>
      <ul></ul>
      <div class="odc-drop" hidden>여기에 놓기</div>
    </div>
    <div class="odc-opts odt-grid">
      <label>목표 용량 ${numberBox({ class: 'odt-target', min: 0.1, step: 0.1 })}
        <select class="odt-unit" aria-label="단위"><option value="MB">MB</option><option value="KB">KB</option></select></label>
      <button data-act="try" data-icon="shrink">줄여 보기</button>
    </div>
    <div class="odt-levels"><table><thead><tr><th></th><th>단계</th><th>용량</th><th>바뀌는 것</th></tr></thead><tbody></tbody></table></div>
    <div class="odt-preview" hidden></div>
    ${FOOT('새 파일로 저장', 'save')}`, { wide: true });
  applyIcons(d.box);
  let src = null;
  let results = [];
  let chosen = -1;
  const release = () => { for (const r of results) r?.res?.preview?.from?.close?.(); };
  d.onclose = release;
  const targetBytes = () => Number(d.$('.odt-target').value) * (d.$('.odt-unit').value === 'KB' ? 1024 : 1024 * 1024);
  const showSrc = (size) => {
    d.$('.odt-one .odc-empty').hidden = !!src;
    d.$('.odt-one ul').innerHTML = src ? `<li class="sel"><span class="nm" title="${esc(src.path || src.name)}">${esc(src.name)}</span>
      <span class="fd">${size ? kb(size) : ''}${src.kind && src.kind !== 'pdf' && src.cur ? '  · 저장된 파일 기준 (고친 내용 빠짐)' : ''}${src.kind === 'pdf' && src.cur ? '  · 열린 문서 (고친 내용 포함)' : ''}</span>
      <span class="odt-row-btns"><button data-act="pick" data-icon="open" title="다른 파일 열기">${either('바꾸기', 'Change')}</button><button data-act="unpick" aria-label="빼기" title="빼기">✕</button></span></li>` : '';
    applyIcons(d.$('.odt-one ul'));
  };
  let srcBytes = null;
  const reset = () => { release(); results = []; chosen = -1; d.$('tbody').innerHTML = ''; d.$('.odt-preview').hidden = true; d.progress(0, ''); };
  const setSrc = async (next) => {
    if (next && !kindOf(next.name)) { ctx.notify('PDF·HWP·HWPX만 줄일 수 있습니다.'); return; }
    d.stop(); const mine = src = next; srcBytes = null; reset(); showSrc();
    if (!src) return;
    const got = src.cur ? await src.cur.getBytes() : src.bytes; if (src !== mine) return;
    srcBytes = got;
    showSrc(srcBytes.length);
    // 처음 목표: 지금 크기의 절반. 1MB보다 작으면 KB로
    const half = srcBytes.length * 0.5;
    if (half < 1024 * 1024) { d.$('.odt-unit').value = 'KB'; d.$('.odt-target').value = Math.max(1, Math.round(half / 1024)); }
    else { d.$('.odt-unit').value = 'MB'; d.$('.odt-target').value = Math.round((half / 1024 / 1024) * 10) / 10; }
  };
  const fromDoc = (doc) => ({ name: doc.name, path: doc.path, cur: doc, kind: kindOf(doc.name) });
  const pickOpen = () => {
    const docs = (ctx.openDocs ? ctx.openDocs() : [ctx.current()].filter(Boolean)).filter((x) => kindOf(x.name));
    const back2 = document.createElement('div');
    back2.className = 'odc-backdrop odc-ask';
    const hasCur = docs.some((x) => x.current);
    back2.innerHTML = `<div class="odc-dialog odc-askbox odc-openlist" role="dialog" aria-modal="true" aria-labelledby="odt-open-t" tabindex="-1">
      <h2 id="odt-open-t">열린 파일에서 고르기</h2>
      ${docs.length ? `<ul>${docs.map((x, i) => `<li><label class="chk"><input type="radio" name="odt-open" data-i="${i}" ${x.current || (!hasCur && i === 0) ? 'checked' : ''}> <span class="nm">${esc(x.name)}</span></label></li>`).join('')}</ul>` : '<p>열어 둔 문서가 없습니다.</p>'}
      <footer><button data-a="cancel">취소</button>${docs.length ? '<button class="primary" data-a="ok">고르기</button>' : ''}</footer></div>`;
    const done = (ok) => {
      const x = back2.querySelector('input[data-i]:checked');
      back2.remove(); d.box.focus();
      if (ok && x) setSrc(fromDoc(docs[Number(x.dataset.i)]));
    };
    back2.addEventListener('click', (e) => { const b = e.target.closest('[data-a]'); if (b) done(b.dataset.a === 'ok'); });
    back2.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(false); } });
    document.body.appendChild(back2);
    (back2.querySelector('[data-a="ok"]') || back2.querySelector('[data-a="cancel"]')).focus();
  };
  d.box.addEventListener('click', async (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (d.busy && act !== 'unpick') return;
    if (act === 'pick') {
      const [f] = await pickFiles({ exts: ['pdf', 'hwp', 'hwpx'], multiple: false, label: 'PDF·한글 문서' });
      if (f) setSrc({ ...f, kind: kindOf(f.name) });
    } else if (act === 'pickopen') pickOpen();
    else if (act === 'unpick') setSrc(null);
  });
  // 끌어다 놓기: 파일 하나
  const list = d.$('.odt-one');
  let dragTimer = 0;
  list.addEventListener('dragover', (e) => { if (d.busy) return; e.preventDefault(); e.stopPropagation(); d.$('.odt-one .odc-drop').hidden = false; clearTimeout(dragTimer); dragTimer = setTimeout(() => { d.$('.odt-one .odc-drop').hidden = true; }, 220); });
  list.addEventListener('drop', async (e) => {
    e.preventDefault(); e.stopPropagation(); d.$('.odt-one .odc-drop').hidden = true;
    const f = e.dataTransfer?.files?.[0];
    if (f && !d.busy) setSrc({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()), kind: kindOf(f.name) });
  });
  d.dropPath = async (path) => { // 앱: 탐색기에서 끌어 놓은 경로
    if (d.busy) return;
    const name = path.split(/[\\/]/).pop();
    const kind = kindOf(name);
    if (!kind) { ctx.notify('PDF·HWP·HWPX만 줄일 수 있습니다.'); return; }
    const t = tauri();
    try {
      setSrc({ name, path, bytes: await readPath(path), kind });
    } catch (e) {
      ctx.notify(`${name} 파일을 읽지 못했습니다.\n${e?.message || e}`);
    }
  };
  showSrc();
  const drawRows = (target) => {
    const tb = d.$('tbody');
    tb.innerHTML = results.map((r, i) => {
      if (!r) return '';
      const fits = r.res && r.res.bytes.length <= target;
      const size = r.err ? `<span class="odt-err">${esc(r.err)}</span>` : `${kb(r.res.bytes.length)} <span class="odt-pct">(${Math.round((r.res.bytes.length / srcBytes.length) * 100)}%)</span>${fits ? ' <span class="odt-ok">목표 이하</span>' : ''}`;
      const lost = r.res ? lostText(r) : '';
      return `<tr class="${i === chosen ? 'sel' : ''}${r.err ? ' bad' : ''}" data-i="${i}"><td><input type="radio" name="odt-lv" ${i === chosen ? 'checked' : ''} ${r.err ? 'disabled' : ''} aria-label="${esc(r.level.label)}" /></td>
        <td class="nm">${esc(r.level.label)}</td><td class="num">${size}</td><td class="odt-lost">${lost}</td></tr>`;
    }).join('');
  };
  const lostText = (r) => {
    const { level, res } = r;
    if (level.raster) return esc(r.desc);
    const same = res.dedup?.count ? `같은 그림 ${res.dedup.count}개는 하나로 합침(${kb(res.dedup.bytes)} 줄임)` : '';
    if (!level.quality) return `화질 그대로${same ? `. ${same}` : ''}`;
    if (!res.changed.length) return same || '줄일 그림 없음';
    const big = res.changed.reduce((a, c) => (c.before.w * c.before.h > a.before.w * a.before.h ? c : a));
    const fmt = res.changed.filter((c) => c.before.mime !== c.after.mime).length;
    const fit = level.ppi && (src.kind === 'hwp' || src.kind === 'hwpx') ? ` 또는 쪽에 놓인 크기의 ${level.ppi}ppi` : '';
    return `그림 ${res.changed.length}개: 긴 변 최대 ${level.maxEdge}px${fit}, 화질 ${Math.round(level.quality * 100)}%. 가장 큰 그림 ${big.before.w}×${big.before.h} → ${big.after.w}×${big.after.h}${fmt ? `. ${fmt}개는 JPG로 바꿈` : ''}${same ? `. ${same}` : ''}`;
  };
  const showPreview = async (i) => {
    const box = d.$('.odt-preview');
    const r = results[i];
    if (!r?.res?.preview) { box.hidden = false; box.innerHTML = `<p class="odt-hint">${r?.level?.raster ? esc(r.desc) : r?.level?.quality ? '줄인 그림이 없습니다.' : '그림은 그대로입니다.'}</p>`; return; }
    const { previewPair } = await import('./shrink-codec.js');
    const p = await previewPair(r.res.preview.from, r.res.preview.toBytes, r.res.preview.mime);
    box.hidden = false;
    box.innerHTML = `<div class="odt-pv-title">가장 큰 그림의 가운데를 원래 크기로 비교 <span class="odt-sub">${esc(r.res.preview.key)}</span></div>
      <div class="odt-pv"><figure><img src="${p.before}" alt="줄이기 전" /><figcaption>지금</figcaption></figure><figure><img src="${p.after}" alt="줄인 뒤" /><figcaption>${esc(r.level.label)}</figcaption></figure></div>`;
  };
  d.$('tbody').addEventListener('click', (e) => {
    const tr = e.target.closest('tr'); if (!tr || tr.classList.contains('bad')) return;
    chosen = Number(tr.dataset.i);
    drawRows(targetBytes());
    showPreview(chosen);
  });
  d.$('[data-act="try"]').onclick = async () => {
    if (!src || !srcBytes) { ctx.notify('줄일 문서를 고르십시오.'); return; }
    if (!src.kind) { ctx.notify('PDF·HWP·HWPX만 줄일 수 있습니다.'); return; }
    const target = targetBytes();
    if (!(target > 0)) { ctx.notify('목표 용량을 넣으십시오.'); return; }
    await d.work(async (job) => {
      const { shrinkDocument, levelsFor, describeLevel } = await import('./shrink.js');
      const { browserCodec } = await import('./shrink-codec.js');
      job.check(); reset();
      const { kind } = src, bytes = srcBytes, levels = levelsFor(kind);
      let met = false;
      for (let k = 0; k < levels.length; k++) {
        const level = levels[k];
        if (level.raster && met) break; // 그림 단계로 목표를 맞췄으면 쪽 전체를 그림으로 바꾸는 단계는 보지 않는다
        job.progress(k / levels.length, `${level.label} 단계 계산 중`);
        const r = { level, desc: describeLevel(level, kind) };
        try {
          r.res = await shrinkDocument(bytes, kind, level, browserCodec, (f) => job.progress((k + f) / levels.length));
        } catch (e) { r.err = e.message || String(e); }
        if (job.stopped) { r.res?.preview?.from?.close?.(); job.check(); }
        results[k] = r;
        if (r.res && r.res.bytes.length <= target && chosen < 0) { chosen = k; met = true; }
        drawRows(target);
      }
      const best0 = results.reduce((m, r) => (r?.res && (!m || r.res.bytes.length < m.res.bytes.length) ? r : m), null);
      const imgs = best0 ? best0.res.changed.length : 0;
      if (best0 && best0.res.bytes.length > srcBytes.length * 0.9) {
        // 그림이 작거나 적어 줄일 것이 거의 없는 문서
        drawRows(target);
        d.progress(1, imgs ? `더 줄일 수 없는 문서입니다. (가장 작은 용량 ${kb(best0.res.bytes.length)})` : '줄일 그림이 없습니다.');
        if (chosen < 0) { chosen = results.indexOf(best0); drawRows(target); }
        if (chosen >= 0) showPreview(chosen);
        return;
      }
      if (chosen < 0) {
        // 목표에 못 미치면 가장 작은 것을 고른다
        let best = -1;
        results.forEach((r, i) => { if (r?.res && (best < 0 || r.res.bytes.length < results[best].res.bytes.length)) best = i; });
        chosen = best;
        d.progress(1, best >= 0 ? `목표 용량까지 줄이지 못했습니다. (가장 작은 용량 ${kb(results[best].res.bytes.length)})` : '줄이지 못했습니다.');
      } else d.progress(1, `${results[chosen].level.label} 단계에서 목표 용량 이하가 됩니다.`);
      drawRows(target);
      if (chosen >= 0) showPreview(chosen);
    }, (e) => ctx.notify(`줄이지 못했습니다.\n${e.message || e}`));
  };
  d.$('[data-act="go"]').onclick = async () => {
    const r = results[chosen];
    if (!r?.res) { ctx.notify('먼저 "줄여 보기"를 누르십시오.'); return; }
    const from = src, bytes = srcBytes;
    await d.work(async (job) => {
      // 줄인 한글 문서는 다시 열어 쪽 수가 같은지 본다
      if (from.kind !== 'pdf' && ctx.openHwp) {
        job.progress(0.5, '줄인 문서를 다시 열어 확인하는 중');
        const before = await ctx.openHwp(bytes.slice(), from.name);
        const after = await ctx.openHwp(r.res.bytes.slice(), from.name);
        const [a, b] = [before.pageCount(), after.pageCount()];
        before.dispose?.(); after.dispose?.(); job.check();
        if (a !== b) {
          const go = await askChoice({ title: '줄인 문서 확인', text: `줄인 문서의 쪽 수가 다릅니다(${a}쪽 → ${b}쪽). 저장하시겠습니까?`, buttons: [{ a: 'cancel', label: '저장 안 함', primary: true }, { a: 'save', label: '그래도 저장' }] });
          if (go !== 'save') { job.progress(0, ''); return; }
        }
      }
      job.check();
      const ext = from.name.split('.').pop();
      const saved = await saveBytes(r.res.bytes, `${baseOf(from.name)}_줄임.${ext}`, { originalPath: from.path || from.cur?.path || null, originalBytes: bytes });
      if (saved) {
        ctx.status(`${from.name}: ${kb(bytes.length)} → ${kb(r.res.bytes.length)} (${r.level.label}) 새 파일로 저장했습니다`);
        job.progress(1, `${kb(bytes.length)} → ${kb(r.res.bytes.length)}로 줄여 새 파일로 저장했습니다`);
      } else job.progress(0, '');
    }, (e) => ctx.notify(`저장하지 못했습니다.\n${e.message || e}`));
  };
  return d;
}

// ---------------------------------------------------------------- PDF → HWP
function toolPdfToHwp(ctx) {
  const cur = ctx.current();
  const d = dialog('PDF → 한글·워드', `
    <div class="odt-ways" role="radiogroup" aria-label="바꾸는 방식">
      <label><input type="radio" name="odt-way" value="edit" checked /><b>고치기 쉽게</b></label>
      <label><input type="radio" name="odt-way" value="look" /><b>모양 그대로</b></label>
    </div>
    <p class="odt-scan" hidden><label><input type="checkbox" checked /> 스캔한 쪽의 글자 읽기</label> </p>
    ${pickerHtml({  loadLabel: '가져올 PDF 열기', dropHint: '또는 여기에 끌어다 놓기' })}
    <div class="odc-opts odt-grid">
      <label>쪽 <input type="text" class="odt-range" placeholder="모두 (예: 1-3, 5)" /></label>
      <label>형식 <select class="odt-fmt"><option value="hwpx">한글 (HWPX)</option><option value="docx">워드 (DOCX)</option></select></label>
    </div>${FOOT('가져와서 열기', 'pdf2hwp')}`);
  const showPages = pageField(d, () => picker.items);
  const picker = attachPicker(d, ctx, { exts: ['pdf'], label: 'PDF 문서', title: '가져올 PDF 고르기', badMsg: 'PDF 파일을 고르십시오.', onChange: () => showPages() });
  if (cur?.kind === 'pdf') picker.add([picker.fromDoc(cur)]);
  d.$('.odt-fmt').onchange = () => { const word = d.$('.odt-fmt').value === 'docx', look = d.$('[name="odt-way"][value="look"]'); look.disabled = word; if (word) { d.$('[name="odt-way"][value="edit"]').checked = true; scanRow(); } }; // 모양 그대로는 한글 문서로만 된다
  const way = () => d.$('[name="odt-way"]:checked').value, scanRow = () => { const on = way() === 'edit'; d.$('.odt-scan').hidden = !on; };
  d.box.querySelectorAll('[name="odt-way"]').forEach((r) => r.addEventListener('change', scanRow));
  d.$('[data-act="go"]').onclick = async () => {
    const src = picker.items[0];
    if (!src) { ctx.notify('가져올 PDF를 고르십시오.'); return; }
    await d.work(async (job) => {
      job.progress(0.05, 'PDF를 읽는 중');
      let bytes = src.cur ? await job.wait(src.cur.getBytes()) : src.bytes;
      const { pdfjs } = await import('../pdfjs.js');
      const probe = await pdfjs.getDocument({ data: bytes.slice() }).promise;
      const count = probe.numPages; probe.loadingTask.destroy();
      const text = d.$('.odt-range').value.trim();
      const list = text ? parsePageRange(text, count) : null;
      if (text && !list.length) { job.progress(0, ''); ctx.notify('쪽 번호가 올바르지 않습니다. (예: 1-3, 5)'); return; }
      const n = list ? list.length : count;
      job.progress(0.1, `${n}쪽을 가져오는 중`);
      await new Promise((r) => setTimeout(r, 30)); // 진행 글이 보이게
      const fmt = d.$('.odt-fmt').value;
      if (!d.$('.odt-scan').hidden && d.$('.odt-scan input').checked) { const { readScans } = await import('../pdf/ocr.js'); bytes = await readScans(bytes, list, (k, all) => job.progress(0.05 + 0.25 * (k / all), `스캔한 ${all}쪽 가운데 ${k + 1}쪽의 글자를 읽는 중`)); }
      const easy = async () => { const run = fmt === 'docx' ? (await import('../convert/doc/app.js')).convertPdfTo : (b, _, o) => import('../convert/pdf-to-hwp/app.js').then((m) => m.convertPdf(b, { ...o, format: fmt })); return run(bytes, fmt, { pages: list, title: baseOf(src.name), progress: (f) => job.progress(0.1 + f * 0.85, f < 0.8 ? `${n}쪽 가운데 ${Math.max(1, Math.round(f / 0.8 * n))}쪽 읽는 중` : '문서를 만들고 줄을 맞추는 중') }); };
      let res, note = '';
      if (d.$('[name="odt-way"]:checked').value === 'edit') res = await easy();
      else {
        const { importPdfToHwp } = await import('../hwp-doc.js');
        try { res = await importPdfToHwp(bytes, { format: fmt, pages: list }); } catch { job.check(); res = await easy(); note = "'모양 그대로'로 바꿀 수 없어 '고치기 쉽게'로 바꿨습니다.  "; }
        if (!note) res.warnings = []; // 엔진 진단은 영어라 보여 주지 않는다
      }
      job.progress(1, `${res.pages}쪽을 가져왔습니다 (${kb(res.bytes.length)})`);
      await ctx.openResult(res.bytes, `${baseOf(src.name)}_가져옴.${fmt}`, null, { dirty: true });
      d.close();
      const made = fmt === 'docx' ? '워드' : '한글';
      if (res.warnings?.length) ctx.notify(`PDF를 ${made} 문서로 바꿨습니다.\n\n${res.warnings.map((w) => `· ${w}`).join('\n')}`);
      ctx.status(`${note}PDF를 ${made} 문서로 바꿨습니다`);
    }, (e) => ctx.notify(`가져오지 못했습니다.\n${e.message || e}`));
  };
  return d;
}

// ---------------------------------------------------------------- PDF 쪽 편집(고를 PDF 정하기)
function toolPages(ctx) {
  const d = dialog('페이지 편집', `${pickerHtml({  loadLabel: '편집할 PDF 열기', dropHint: '또는 여기에 끌어다 놓기' })}
    <footer><button data-act="close">닫기</button><button class="primary" data-act="go" data-icon="pages">페이지 편집</button></footer>`);
  const picker = attachPicker(d, ctx, { exts: ['pdf'], label: 'PDF 문서', title: '편집할 PDF 고르기', badMsg: 'PDF 파일을 고르십시오.' });
  d.$('[data-act="go"]').onclick = async () => {
    const src = picker.items[0];
    if (!src) { ctx.notify('편집할 PDF를 고르십시오.'); return; }
    await d.work(async (job) => {
      if (src.cur?.activate) src.cur.activate();
      else await job.wait(ctx.openResult(src.bytes, src.name, src.path || null));
      d.close();
      ctx.pageEdit?.();
    }, (e) => ctx.notify(`열지 못했습니다.\n${e.message || e}`));
  };
  return d;
}

/** 글만 보여 주는 창(단축키 목록, 문서 정보, 오픈두루는) */
export function infoDialog(title, html, opts) {
  if (document.querySelector('.odt')) return null;
  return dialog(title, `<div class="odt-info">${html}</div><footer><button class="primary" data-act="close">닫기</button></footer>`, opts);
}

/** 도구 창 열기 */
export function openTool(id, ctx) {
  if (document.querySelector('.odt')) return null;
  if (id === 'pack') return import('../archive/pack-ui.js').then((m) => m.openPack(ctx));
  if (id === 'photos') return import('../photo/batch-ui.js').then((m) => m.openBatch(ctx));
  if (id === 'photo-hide') return import('../photo/edit-ui.js').then((m) => m.openEditor(ctx));
  if (id === 'album') return import('../photo/album-ui.js').then((m) => m.openAlbum(ctx));
  if (id === 'sound') return import('../sound/sound-ui.js').then((m) => m.openSound(ctx, ctx.files || []));
  if (id === 'pdf2hwp') return toolPdfToHwp(ctx);
  if (id === 'merge') return toolMerge(ctx);
  if (id === 'pdf2img') return toolPdfToImages(ctx);
  if (id === 'img2pdf') return toolImagesToPdf(ctx);
  if (id === 'encrypt') return toolEncrypt(ctx);
  if (id === 'shrink') return toolShrink(ctx);
  if (id === 'pages') return toolPages(ctx);
  return null;
}
