// PDF 페이지 편집: 돌리기, 여러 페이지를 골라 지우기·따로 저장, 다른 파일 붙이기, 되돌리기.
// '페이지 지우기'나 '페이지 선택 저장'을 누르면 고르는 상태가 되어 페이지마다 왼쪽 위에 체크 칸이 생긴다.
import { numberBox } from './ui/number-box.js';

const PASTE = ['pdf', 'png', 'jpg', 'jpeg', 'bmp', 'gif', 'webp'];
const extOf = (n) => (/\.([^.]+)$/.exec(n)?.[1] || '').toLowerCase();

export function setupPdfPages({ $, viewer, current, busy, notify, status, afterEdit, afterMark = () => {}, repaint = () => {}, saveBytes, fileStem, fmtErr }) {
  const TASK = {
    delete: { verb: '지우기', button: $('pdf-delete'), ask: '지울 페이지를 눌러 고르십시오.' },
    save: { verb: '저장', button: $('pdf-extract'), ask: '새 PDF로 저장할 페이지를 눌러 고르십시오.' },
  };
  let task = null; // 'delete' | 'save' | null
  let last = null; // Shift로 이어 고를 때의 시작

  const cells = () => [...viewer.pageEls, ...document.querySelectorAll('.thumb')];
  function paint() {
    const a = current(), n = a ? a.selected.size : 0;
    document.body.classList.toggle('pdf-picking', !!task);
    $('pdf-pick').hidden = !task;
    for (const k of Object.keys(TASK)) TASK[k].button.setAttribute('aria-pressed', String(task === k));
    $('sel-count').textContent = n;
    if (!a) return;
    for (const k of ['pdf', 'mk']) { $(`${k}-undo`).disabled = !a.canUndo; $(`${k}-redo`).disabled = !a.canRedo; }
    for (const el of cells()) {
      const on = a.selected.has(Number(el.dataset.index));
      el.classList.toggle('selected', on);
      if (task) { el.setAttribute('role', 'checkbox'); el.setAttribute('aria-checked', String(on)); el.setAttribute('aria-label', `${Number(el.dataset.index) + 1}페이지`); el.tabIndex = 0; }
      else if (el.getAttribute('role') === 'checkbox') { for (const k of ['role', 'aria-checked', 'aria-label', 'tabindex']) el.removeAttribute(k); }
    }
    if (!task) return;
    const all = n === a.pageCount();
    $('pdf-pick-all').querySelector('span:last-child').textContent = all ? '모두 풀기' : '모두 고르기';
    const go = $('pdf-pick-go');
    go.textContent = n ? `${n}개 ${TASK[task].verb}` : TASK[task].verb;
    go.classList.toggle('danger', task === 'delete');
    go.disabled = !n || (task === 'delete' && all);
    $('pdf-pick-say').textContent = task === 'delete' && all ? '모든 페이지를 지울 수 없습니다.' : n ? '' : TASK[task].ask;
  }

  const locked = () => { if (!current()?.locked) return false; notify(current().locked); return true; };
  function start(kind, keep = false) {
    const a = current();
    if (!a || locked()) return;
    if (task === kind) { stop(); return; }
    if (!task && !keep && a.selected.size < 2) a.selected.clear(); // Ctrl·Shift로 미리 여러 개 고른 것은 그대로 잇는다
    task = kind; last = null;
    paint();
  }
  function stop() { if (!task) return; task = null; current()?.selected.clear(); paint(); }
  function toggle(i, range = false) {
    const a = current(), on = !a.selected.has(i);
    if (range && last != null) for (let k = Math.min(last, i); k <= Math.max(last, i); k++) a.selected.add(k);
    else if (on) a.selected.add(i); else a.selected.delete(i);
    last = i;
    paint();
  }
  const indexAt = (t) => { const el = t.closest?.('.page, .thumb'); return el?.dataset.index == null ? null : Number(el.dataset.index); };
  /** 고르는 중이면 누른 페이지를 고르거나 풀고 true */
  function click(e) {
    if (!task) return false;
    const i = indexAt(e.target);
    if (i == null) return false;
    toggle(i, e.shiftKey);
    return true;
  }
  viewer.pagesEl.addEventListener('click', click);

  async function go() {
    const a = current(), list = a.picked();
    if (!list.length || !task) return;
    if (task === 'delete') {
      if (list.length >= a.pageCount()) { notify('모든 페이지를 지울 수 없습니다.'); return; }
      a.remove(list); task = null;
      afterEdit(`페이지 ${list.length}개를 지웠습니다`, Math.max(0, list[0] - 1));
      return;
    }
    busy(true, '새 PDF 만드는 중');
    try {
      const bytes = await a.build(list);
      if (await saveBytes(bytes, `${fileStem()}_${list.length}페이지.pdf`)) { status(`고른 페이지 ${list.length}개를 새 PDF로 저장했습니다`); stop(); }
    } catch (e) { notify(`저장하지 못했습니다.\n${fmtErr(e)}`); } finally { busy(false); }
  }
  function all() {
    const a = current(); if (!a) return;
    if (a.selected.size === a.pageCount()) a.selected.clear();
    else for (let i = 0; i < a.pageCount(); i++) a.selected.add(i);
    paint();
  }
  function rotate(deg) {
    const a = current(); if (!a || locked()) return;
    const s = a.selected.size ? a.picked() : [viewer.current];
    a.rotate(s, deg);
    afterEdit(`페이지 ${s.length}개를 ${deg < 0 ? '왼쪽' : '오른쪽'}으로 돌렸습니다`, s[0]);
  }
  /** 되돌리기·다시 실행. 한 일이 없으면 false */
  function undo(redo = false) {
    const a = current(); if (!a) return false;
    const was = a.pageCount(), shape = () => JSON.stringify([a.entries.map(({ marks: _, edits: __, ...e }) => e), a.forms]), old = shape(), words = () => a.entries.map((e) => JSON.stringify(e.edits || [])), said = words();
    if (!(redo ? a.redo() : a.undo())) return false;
    task = null; afterMark(false);
    if (shape() === old) { const now = words(), pages = now.flatMap((x, i) => (x === said[i] ? [] : [i])); if (pages.length) repaint(pages); afterMark(true); status(redo ? '다시 실행했습니다' : '되돌렸습니다'); return true; }
    const n = a.pageCount() - was;
    afterEdit(`${redo ? '다시 실행했습니다' : '되돌렸습니다'}${n ? ` (페이지 ${Math.abs(n)}개 ${n > 0 ? '돌아옴' : '빠짐'})` : ''}`);
    return true;
  }

  // ---------------- 다른 파일 붙이기 ----------------
  function askPlace(files) {
    return new Promise((done) => {
      import('./tools/tools-panel.js').then(({ dialog, esc }) => {
        const n = current().pageCount(), names = files.map((f) => f.name);
        const d = dialog('다른 파일 붙이기', `<p class="odt-hint">${esc(names[0])}${names.length > 1 ? ` 등 ${names.length}개` : ''} 파일을 넣을 자리</p>
          <div class="odp-place" role="radiogroup" aria-label="넣을 자리">
            <label><input type="radio" name="at" value="first" /> 맨 앞</label>
            <label><input type="radio" name="at" value="last" checked /> 맨 뒤</label>
            <label><input type="radio" name="at" value="after" /> ${numberBox({ class: 'odp-n', min: 1, max: n, value: viewer.current + 1, 'aria-label': '몇 페이지 뒤' })} 페이지 뒤 <small>(모두 ${n}페이지)</small></label>
          </div>
          <footer><button data-act="close">취소</button><button class="primary" data-act="go">붙이기</button></footer>`);
        if (!d) { done(null); return; }
        const num = d.$('.odp-n'), pick = (v) => { d.$(`[name="at"][value="${v}"]`).checked = true; };
        num.onfocus = () => pick('after');
        num.oninput = () => pick('after');
        let at = null;
        const ok = () => {
          const v = d.box.querySelector('[name="at"]:checked').value, k = Number(num.value);
          if (v === 'after' && !(Number.isInteger(k) && k >= 1 && k <= n)) { notify(`1부터 ${n} 사이의 페이지 번호를 적으십시오.`); num.focus(); return; }
          at = v === 'first' ? 0 : v === 'last' ? n : k;
          d.close();
        };
        d.$('[data-act="go"]').onclick = ok;
        d.box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && e.target.tagName !== 'BUTTON') { e.preventDefault(); ok(); } });
        d.onclose = () => done(at);
        d.$('[name="at"]:checked').focus();
      });
    });
  }
  async function attach(files) {
    const a = current();
    const good = files.filter((f) => PASTE.includes(extOf(f.name)));
    if (!good.length) { notify('PDF나 그림 파일(JPG·PNG·BMP·GIF·WEBP)을 고르십시오.'); return; }
    const at = await askPlace(good);
    if (at == null || current() !== a) return;
    busy(true, '붙이는 중');
    try {
      const list = [];
      for (const f of good) {
        let bytes = new Uint8Array(await f.arrayBuffer());
        if (extOf(f.name) !== 'pdf') {
          const [{ imagesToPdf }, { convertImage }] = await Promise.all([import('./tools/pdf-tools.js'), import('./tools/tools-panel.js')]);
          bytes = await imagesToPdf([{ name: f.name, bytes }], { convert: convertImage });
        }
        try { list.push(...await a.load(bytes, f.name)); }
        catch (e) { throw new Error(e.needPassword ? `${f.name}: 암호가 걸린 PDF는 붙일 수 없습니다.` : `${f.name}: ${fmtErr(e)}`); }
      }
      a.insert(list, at);
      task = null;
      afterEdit(`파일 ${good.length}개에서 페이지 ${list.length}개를 ${at === 0 ? '맨 앞에' : at + list.length === a.pageCount() ? '맨 뒤에' : `${at}페이지 뒤에`} 붙였습니다`, at);
      if (good.length < files.length) notify('PDF와 그림 파일만 붙였습니다.');
      const put = [...new Set(list.map((e) => a.sources[e.src]))], marks = (await Promise.all(put.map((s) => s.pdf.getOutline().catch(() => null)))).some((o) => o?.length), form = put.some((s) => s.form);
      if (marks || form) notify(`저장하면 붙인 PDF의 ${marks && form ? '책갈피는 빠지고 입력 칸은 글로 바뀝니다' : marks ? '책갈피는 빠집니다' : '입력 칸은 글로 바뀝니다'}.`);
    } catch (e) { notify(`붙이지 못했습니다.\n${e.message || e}`); } finally { busy(false); }
  }

  $('pdf-rot-left').onclick = () => rotate(-90);
  $('pdf-rot-right').onclick = () => rotate(90);
  $('pdf-delete').onclick = () => start('delete');
  $('pdf-extract').onclick = () => start('save');
  $('pdf-undo').onclick = () => undo();
  $('pdf-redo').onclick = () => undo(true);
  $('pdf-pick-all').onclick = all;
  $('pdf-pick-go').onclick = go;
  $('pdf-pick-cancel').onclick = stop;
  $('pdf-merge').onclick = () => { if (!locked()) $('merge-input').click(); };
  $('merge-input').onchange = (e) => { const files = [...e.target.files]; e.target.value = ''; if (files.length) attach(files); };
  window.addEventListener('keydown', (e) => {
    if (!task || e.isComposing || document.querySelector('.odc-backdrop')) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); stop(); }
    else if ((e.key === ' ' || e.key === 'Enter') && e.target.getAttribute?.('role') === 'checkbox') { e.preventDefault(); e.stopPropagation(); toggle(indexAt(e.target), e.shiftKey); }
  }, true);

  return {
    paint, click, all, undo,
    /** 문서를 바꾸거나 닫을 때 */
    leave() { task = null; paint(); },
    /** Delete 글쇠: 고르는 중이면 지우고, 아니면 고른 페이지를 든 채 고르기를 켠다 */
    del() { if (task === 'delete') { go(); return; } start('delete', true); },
  };
}
