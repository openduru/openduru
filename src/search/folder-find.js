// 폴더 안의 문서를 그 안에 적힌 글로 찾는 창. 모두 이 PC 안에서 읽는다.
import { either } from '../i18n/index.js';
import './folder-find.css';
import { dialog, esc } from '../tools/tools-panel.js';
import { readPath, isApp } from '../platform.js';
import { docParas, makeQuery, search, Locked } from './doc-text.js';

const LAST = 'openduru-folder-find', DOC = /\.(hwpx?|odt|docx|pdf)$/i, BIG = 200 * 1024 * 1024;
const last = () => { try { return JSON.parse(localStorage.getItem(LAST) || '{}'); } catch { return {}; } };
let kept = null; // 창을 닫았다 열어도 마지막 결과를 보여 준다

async function byEngine(bytes, q) {
  const [{ HwpDocument }, { initHwp }] = await Promise.all([import('@rhwp/core'), import('../hwp-doc.js')]); await initHwp();
  const doc = new HwpDocument(bytes);
  try {
    let count = 0, line = null;
    for (const w of q.words) {
      const hits = JSON.parse(doc.searchAllText(w, false, true)); if (!hits.length) return null;
      count += hits.length; line ??= ['', w, ''];
    }
    return count ? { count, lines: [line] } : null;
  } finally { doc.free(); }
}
async function byPdf(bytes) {
  const { pdfjs } = await import('../pdfjs.js'), task = pdfjs.getDocument({ data: bytes });
  try {
    const pdf = await task.promise, out = [];
    for (let p = 1; p <= pdf.numPages; p++) { const { items } = await (await pdf.getPage(p)).getTextContent(); out.push(items.map((x) => x.str + (x.hasEOL ? ' ' : '')).join('')); }
    return out;
  } catch (e) { if (e?.name === 'PasswordException') throw new Locked('암호가 걸린 문서'); throw e; } finally { task.destroy(); }
}

/** open(파일, 찾은 말, 대소문자): 결과를 눌렀을 때 */
export function folderFind({ open, notify }) {
  const now = last(), api = dialog('문서 찾기', `
    <div class="ff">
      <div class="ff-row"><button data-act="dir">찾을 폴더 고르기…</button><span class="ff-dir"></span></div>
      <div class="ff-row"><input name="q" type="text" placeholder="문서 안에 적힌 글" aria-label="찾을 글" spellcheck="false" autocomplete="off"/><button class="primary" data-act="find">찾기</button></div>
      <div class="ff-row ff-opt"><label><input type="checkbox" name="deep"/> 안쪽 폴더까지</label><label><input type="checkbox" name="all"/> 띄어 적은 낱말이 모두 있는 문서</label><label><input type="checkbox" name="space"/> 띄어쓰기 무시</label><label><input type="checkbox" name="matchCase"/> 대소문자 구분</label></div>
      <div class="ff-row ff-opt" role="group" aria-label="문서 종류"><label><input type="checkbox" name="hwp"/> ${either('한글', 'HWP')}</label><label><input type="checkbox" name="docx"/> 워드</label><label><input type="checkbox" name="pdf"/> PDF</label></div>
      <div class="ff-say" role="status"></div><ul class="ff-list"></ul><details class="ff-skip" hidden><summary></summary><ul></ul></details>
    </div>`, { wide: true });
  const $ = (s) => api.$(s), field = (n) => $(`[name=${n}]`), say = $('.ff-say'), ul = $('.ff-list'), skip = $('.ff-skip');
  let dir = now.dir || null, web = null, run = 0, hits = [];
  for (const [k, base] of [['deep', true], ['all', false], ['space', false], ['matchCase', false], ['hwp', true], ['docx', true], ['pdf', true]]) field(k).checked = now[k] ?? base;
  const showDir = () => { $('.ff-dir').textContent = web ? `문서 ${web.length}개` : isApp() && dir ? dir : '폴더 없음'; $('.ff-dir').title = dir || ''; };
  async function pick() {
    if (isApp()) { const d = await window.__TAURI__.dialog.open({ directory: true, multiple: false, title: '문서를 찾을 폴더 고르기', ...(dir ? { defaultPath: dir } : {}) }); if (typeof d === 'string') dir = d; }
    else await new Promise((done) => { const i = document.createElement('input'); i.type = 'file'; i.webkitdirectory = true; i.onchange = () => { web = [...i.files].filter((f) => DOC.test(f.name)); done(); }; i.oncancel = done; i.click(); });
    showDir(); field('q').focus();
  }
  const add = (r) => {
    const li = document.createElement('li');
    li.innerHTML = `<button><b>${esc(r.file.name)}</b><small>${esc(r.file.where)}${r.file.time ? ` · ${new Date(r.file.time).toLocaleDateString('ko-KR')}` : ''} · ${r.count ? `${r.count}곳` : '파일 이름'}</small>${r.lines.map((l) => `<span>${esc(l[0])}<mark>${esc(l[1])}</mark>${esc(l[2])}</span>`).join('')}</button>`;
    li.firstChild.onclick = async () => { const f = r.file; api.close(); await open({ ...f, bytes: f.path ? null : new Uint8Array(await f.blob.arrayBuffer()) }, r.count ? r.lines[0][1] : '', field('matchCase').checked); };
    ul.append(li);
  };
  const showSkip = (list) => { skip.hidden = !list.length; skip.querySelector('summary').textContent = `읽지 못한 문서 ${list.length}개`; skip.querySelector('ul').innerHTML = list.slice(0, 300).map(([n, why]) => `<li>${esc(n)} <small>${esc(why)}</small></li>`).join(''); };
  async function find() {
    if (run) { run = 0; return; } // 찾는 중에 누르면 멈춘다
    const text = field('q').value.trim();
    if (!text) { say.textContent = '찾을 글을 적으십시오.'; field('q').focus(); return; }
    if (isApp() ? !dir : !web) { await pick(); if (isApp() ? !dir : !web) return; }
    const opt = Object.fromEntries(['deep', 'all', 'space', 'matchCase', 'hwp', 'docx', 'pdf'].map((k) => [k, field(k).checked])), mine = run = Date.now(), button = $('[data-act=find]');
    try { localStorage.setItem(LAST, JSON.stringify({ ...opt, ...(isApp() ? { dir } : {}) })); } catch { /* 기억하지 못해도 된다 */ }
    button.textContent = '멈추기'; ul.innerHTML = ''; hits = []; showSkip([]); say.textContent = '문서를 모으는 중';
    const q = makeQuery(text, opt), bad = [], kind = (n) => (/\.(hwpx?|odt)$/i.test(n) ? opt.hwp : /\.docx$/i.test(n) ? opt.docx : opt.pdf);
    let files, n = 0;
    try {
      files = isApp() ? (await window.__TAURI__.core.invoke('doc_list', { dir, deep: opt.deep })).map((f) => ({ path: f.path, name: f.path.split(/[\\/]/).pop(), where: f.path.slice(dir.length).replace(/^[\\/]/, '').split(/[\\/]/).slice(0, -1).join(' › ') || '고른 폴더', size: f.size, time: f.time }))
        : web.filter((f) => opt.deep || f.webkitRelativePath.split('/').length <= 2).map((f) => ({ blob: f, name: f.name, where: f.webkitRelativePath.split('/').slice(0, -1).join(' › '), size: f.size, time: f.lastModified })).sort((a, b) => b.time - a.time);
      files = files.filter((f) => kind(f.name));
      for (const f of files) {
        if (run !== mine || !api.back.isConnected) break;
        if (n++ % 5 === 0) { say.textContent = `${n} / ${files.length} 살펴보는 중 · ${hits.length}개 찾음`; await new Promise((r) => setTimeout(r)); }
        let got = null;
        try {
          if (f.size > BIG) throw new Error('너무 큰 문서');
          const bytes = f.path ? await readPath(f.path) : new Uint8Array(await f.blob.arrayBuffer());
          if (/\.pdf$/i.test(f.name)) got = search(await byPdf(bytes), q);
          else { const paras = await docParas(bytes); got = paras ? search(paras, q) : await byEngine(bytes, q); }
        } catch (e) { bad.push([f.name, e instanceof Locked ? e.message : '깨졌거나 모르는 문서']); }
        if (!got && search([f.name], q)) got = { count: 0, lines: [] };
        if (got) { hits.push({ file: f, ...got }); if (hits.length <= 500) add(hits.at(-1)); }
      }
    } catch (e) { console.error('문서 찾기', e); say.textContent = '폴더를 읽지 못했습니다.'; button.textContent = '찾기'; run = 0; return; }
    const stopped = run !== mine; run = 0; button.textContent = '찾기'; showSkip(bad);
    say.textContent = `${stopped ? `${n}개까지 보고 멈췄습니다.  ` : `문서 ${files.length}개에서 `}${hits.length ? `${hits.length}개를 찾았습니다.${hits.length > 500 ? ' (앞의 500개 표시)' : ''}` : '찾지 못했습니다.'}`;
    kept = { text, hits, say: say.textContent, bad, web };
  }
  api.box.addEventListener('click', (e) => { const a = e.target.closest('[data-act]')?.dataset.act; if (a === 'dir') pick(); else if (a === 'find') find(); });
  field('q').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && !run) { e.preventDefault(); find(); } });
  api.onclose = () => { run = 0; };
  if (kept) { web = kept.web; hits = kept.hits; field('q').value = kept.text; say.textContent = kept.say; hits.slice(0, 500).forEach(add); showSkip(kept.bad); }
  showDir(); field('q').focus(); field('q').select();
}
