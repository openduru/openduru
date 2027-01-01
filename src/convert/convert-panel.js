// "PDF로 변환" 창. hwp2pdf-plus 화면의 기능을 모두 옮기고 오픈두루 기능을 더했다.
//
// hwp2pdf-plus에서 옮긴 것: 끌어다 놓기 · [파일 추가] · 폴더(하위 폴더 포함) · 중복 제거 · 파일별 상태(대기/변환 중/완료/실패/건너뜀)
//   · Delete 키로 목록에서 빼기 · [목록 비우기] · 기존 PDF 덮어쓰기 · 출력 폴더 선택 · 한글에 저장된 PDF 설정 사용
//   · 진행 표시(도는 원)와 n/N · 로그 · 끝나면 이 창으로 포커스 되돌리기
// 더한 것: 한글 설치 점검 · 변환 방식(자동/한글/오픈두루) · 한 PDF로 합치기(책갈피·양면 빈 쪽) · 순서 바꾸기
//   · 취소 · 열린 파일 중에서 고르기
//
// 쓰는 법:  openConvertPanel({ openHwp })   openHwp(bytes, name) → HwpAdapter
import { runConversion, chooseMethod, hancomName, mergedDefaultName } from './convert-engine.js';
import { askChoice } from '../ui/dialog.js';
export { askChoice };
import { createIo, isApp, isWindowsApp } from './platform-io.js';
import { applyIcons } from '../ui/icons.js';
import { spin } from '../ui/work.js';
import { hwpFlags, DISTRIBUTED_WARNING } from './hwp-flags.js';
import { APP_NAME } from '../app-name.js';

// 마지막으로 고른 옵션은 창을 닫거나 앱을 다시 켜도 그대로 (이 기기에만 저장)
const PREF_KEY = 'openduru.convert.options.v1';
const PREF_FIELDS = ['mode', 'quality', 'imgq', 'dpi', 'overwrite', 'useOut', 'useSaved', 'merge', 'bookmarks', 'duplex'];
function loadPrefs() { try { return JSON.parse(localStorage.getItem(PREF_KEY)) || {}; } catch { return {}; } }
function storePrefs(p) { try { localStorage.setItem(PREF_KEY, JSON.stringify(p)); } catch { /* 저장 못 해도 동작은 같음 */ } }

const STATE_LABEL = { idle: '대기', busy: '변환 중', done: '완료', fail: '실패', skip: '건너뜀', cancel: '취소됨' };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const isHwpName = (n) => /\.(hwpx?|odt)$/i.test(n);
let seq = 0;

/**
 * 배포용 문서 경고. 'continue'(계속 만들기) · 'skip'(배포용 문서 빼고) · 'cancel'을 돌려준다.
 * 작성자가 인쇄를 제한했을 수 있으니 알리고, 사용자가 책임을 지고 계속할지 고르게 한다.
 */
export function askDistributed(names, { canSkip = false, action = 'PDF로 만들기' } = {}) {
  return new Promise((resolve) => {
    const back = document.createElement('div');
    back.className = 'odc-backdrop odc-ask';
    const list = names.slice(0, 8).map((n) => `<li>${esc(n)}</li>`).join('') + (names.length > 8 ? `<li>외 ${names.length - 8}개</li>` : '');
    back.innerHTML = `<div class="odc-dialog odc-askbox" role="alertdialog" aria-modal="true" aria-labelledby="odc-ask-t" tabindex="-1">
      <h2 id="odc-ask-t">배포용 문서</h2>
      <p>${esc(DISTRIBUTED_WARNING)}</p>
      <ul>${list}</ul>
      <footer>
        <button data-a="cancel">취소</button>
        ${canSkip ? '<button data-a="skip">배포용 문서 빼고</button>' : ''}
        <button class="primary" data-a="continue">확인하고 ${esc(action)}</button>
      </footer></div>`;
    const done = (a) => { back.remove(); resolve(a); };
    back.addEventListener('click', (e) => { const b = e.target.closest('[data-a]'); if (b) done(b.dataset.a); });
    back.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); done('cancel'); } });
    document.body.appendChild(back);
    back.querySelector('[data-a="cancel"]').focus();
  });
}


export function openConvertPanel({ openHwp, initialFiles = [], openDocs = () => [], fontNote = () => null } = {}) {
  const app = isApp();
  const winApp = isWindowsApp();
  const log = (m) => { const t = new Date().toTimeString().slice(0, 8); logEl.value += `[${t}] ${m}\n`; logEl.scrollTop = logEl.scrollHeight; };
  const io = createIo({ openHwp, onLog: (m) => log(m) });
  let items = []; // { id, name, path?, file?, folder, state, msg }
  let status = { installed: false };
  let checked = false;
  let busy = false;
  let abort = null;
  let outDir = null;
  let selected = new Set();

  const back = document.createElement('div');
  back.className = 'odc-backdrop';
  back.innerHTML = `
  <div class="odc-dialog" role="dialog" aria-modal="true" aria-labelledby="odc-title" tabindex="-1">
    <header><h2 id="odc-title">한글·워드 → PDF</h2><button class="odc-x" data-act="close" aria-label="닫기">✕</button></header>
    <div class="odc-status"${winApp ? '' : ' hidden'}><span class="odc-status-text">한글 확인 중</span>
      <button class="link" data-act="recheck">다시 점검</button></div>
    <div class="odc-list" tabindex="0" aria-label="변환할 파일 목록">
      <div class="odc-empty">
        <div class="odc-pick">
          <button class="odc-pickbtn" data-act="addopen" data-icon="pages"><b>열린 파일에서 고르기</b></button>
          <span class="odc-pick-sep" aria-hidden="true"></span>
          <button class="odc-pickbtn" data-act="add" data-icon="open"><b>변환할 파일 열기</b></button>
        </div>
        <span class="odc-empty-hint">또는 여기에 끌어다 놓기</span>
      </div>
      <ul></ul>
    </div>
    <div class="odc-listbar">
      <button data-act="add" data-icon="addfile">파일 추가</button>
      ${app ? '<button data-act="addfolder" data-icon="folderadd">폴더 추가</button>' : ''}
      <button data-act="addopen" data-icon="pages">열린 파일 추가</button>
      <span class="odc-sep" aria-hidden="true"></span>
      <button data-act="remove" data-icon="remove">빼기</button><button data-act="clear" data-icon="clear">비우기</button>
      <span class="odc-sep" aria-hidden="true"></span>
      <button data-act="up" title="고른 파일을 위로" aria-label="위로" data-icon="up"></button><button data-act="down" title="고른 파일을 아래로" aria-label="아래로" data-icon="down"></button>
      <span class="grow"></span>
      <span class="odc-count"></span>
    </div>
    <div class="odc-opts odc-grid">
      <div class="odc-cell"${winApp ? '' : ' hidden'}><label class="odc-mode"${winApp ? '' : ' hidden'}>변환 방식
        <select name="mode">
          <option value="auto">자동</option>
          <option value="hangul">한글 PDF 인쇄 사용</option>
          <option value="openduru">${APP_NAME} 변환 사용</option>
        </select></label></div>
      <div class="odc-cell"><label>${winApp ? 'PDF 종류' : '그림 해상도'}
        <select name="quality" aria-label="PDF 종류"${winApp ? '' : ' hidden'}>
          ${winApp ? '<option value="vector">글자 PDF (글자 선택·검색 가능)</option>' : ''}
          <option value="image">이미지 PDF (쪽을 그림으로)</option>
        </select>
        <select name="imgq" aria-label="그림 화질"><option value="standard">그림 표준 (300ppi)</option><option value="original">그림 원본 그대로</option></select>
        <select name="dpi" title="이미지 PDF 해상도"><option value="150">150 dpi</option><option value="200" selected>200 dpi</option><option value="300">300 dpi</option></select></label></div>
      <div class="odc-cell"${app ? '' : ' hidden'}><label class="chk"><input type="checkbox" name="overwrite"> 기존 PDF 덮어쓰기</label></div>
      <div class="odc-cell">${winApp ? '<label class="chk"><input type="checkbox" name="useSaved"> 한글의 최근 인쇄 설정 쓰기</label>' : ''}</div>
      <div class="odc-cell">${app ? `<label class="chk"><input type="checkbox" name="useOut"> 출력 폴더 선택</label>
        <span class="odc-out"><button data-act="pickout" data-icon="open" disabled>폴더 선택</button><span class="odc-outpath">선택한 폴더 없음</span></span>` : ''}</div>
      <div class="odc-cell"><label class="chk odc-merge"><input type="checkbox" name="merge"> 하나의 PDF로 출력하기 (목록 순서대로)</label>
        <span class="odc-mergeopts" hidden>
          <label class="chk"><input type="checkbox" name="bookmarks" checked> 파일마다 책갈피</label>
          <label class="chk"><input type="checkbox" name="duplex"> 양면 인쇄용 빈 쪽</label>
        </span></div>
    </div>
    <footer>
      <div class="odc-progress"><div class="odc-bar"><i></i></div><div class="odc-pline"><span class="odc-mark" data-s="idle" aria-hidden="true"><svg viewBox="0 0 20 20"><circle class="ring" cx="10" cy="10" r="8.5"/><circle class="fill" cx="10" cy="10" r="8.5"/><path class="check" d="M6 10.4l2.7 2.7L14.2 7.5"/><path class="cross" d="M7 7l6 6M13 7l-6 6"/></svg></span><span class="odc-ptext">준비됨</span></div></div>
      <button data-act="cancel" hidden>취소</button>
      <button class="primary" data-act="start" data-icon="topdf"><span>PDF 변환</span></button>
    </footer>
    <details class="odc-logwrap"><summary>로그</summary><textarea class="odc-log" readonly></textarea></details>
    <div class="odc-drop" hidden>여기에 놓기</div>
  </div>`;
  document.body.appendChild(back);
  applyIcons(back);
  const dlg = back.querySelector('.odc-dialog');
  const $ = (s) => dlg.querySelector(s);
  const ul = $('.odc-list ul');
  const logEl = $('.odc-log');
  const opt = (n) => dlg.querySelector(`[name="${n}"]`);
  const unlisten = [];

  // 저장해 둔 옵션 되살리기
  const prefs = loadPrefs();
  for (const name of PREF_FIELDS) {
    const el = opt(name);
    if (!el || !(name in prefs)) continue;
    if (el.type === 'checkbox') el.checked = !!prefs[name];
    else if ([...el.options].some((o) => o.value === String(prefs[name]))) el.value = String(prefs[name]);
  }
  if (app && prefs.outDir) outDir = prefs.outDir;
  function savePrefs() {
    const p = {};
    for (const name of PREF_FIELDS) { const el = opt(name); if (el) p[name] = el.type === 'checkbox' ? el.checked : el.value; }
    // 한글이 없어 방식 고르기를 숨겼을 때는 예전에 고른 방식을 그대로 둔다
    if ($('.odc-mode').hidden) p.mode = prefs.mode ?? 'auto';
    if (outDir) p.outDir = outDir;
    storePrefs(p);
  }

  // ---------- 한글 점검 ----------
  async function check() {
    $('.odc-status-text').textContent = '한글 확인 중';
    try { status = await io.status(); } catch (e) { status = { installed: false, summary: `점검 실패: ${e.message || e}` }; }
    checked = true;
    if (status.installed) log(`한글 점검: ${status.product || '버전 모름'} ${status.fileVersion || ''}, HWPX ${status.hwpxLikely ? '가능' : '불가(추정)'}, Hancom PDF 프린터 ${status.hancomPdfPrinter ? '있음' : '없음'}, ODT ${status.odt ? '가능' : '불가'}`);
    // 한글이 없으면 "한글 PDF 인쇄 사용"은 고를 수 없고, 자동도 오픈두루로 바꾼다
    opt('mode').querySelector('option[value="hangul"]').disabled = !status.installed;
    if (!status.installed && opt('mode').value === 'hangul') opt('mode').value = 'auto';
    render();
  }
  /** 위쪽 안내: 고른 방식에 따라 문구와 색이 바뀐다 */
  function showStatus() {
    if (!checked) return;
    const box = $('.odc-status');
    const mode = opt('mode').value;
    const hangul = status.installed && mode !== 'openduru';
    box.classList.toggle('ok', !!hangul);
    let t;
    if (hangul) {
      t = `${status.product || '한글'}(으)로 변환합니다.`;
      if (status.hwpxLikely === false) t += `  HWPX는 ${APP_NAME}로 변환합니다.`;
      if (status.securityModule === false) t += " 파일마다 한글의 '접근 허용' 창이 뜰 수 있습니다.";
    } else {
      t = (!status.installed && status.supportedOs !== false ? '한글이 설치되어 있지 않습니다.  ' : '')
        + `한컴 글꼴은 무료 대체 글꼴로 변환합니다.`;
    }
    $('.odc-status-text').textContent = t;
  }

  // ---------- 목록 ----------
  function addItems(list) {
    const have = new Set(items.map((i) => (i.path || `${i.name}:${i.file?.size}`).toLowerCase()));
    let n = 0;
    for (const it of list) {
      const key = (it.path || `${it.name}:${it.file?.size}`).toLowerCase();
      if (have.has(key) || !isHwpName(it.name)) continue;
      have.add(key);
      items.push({ id: `f${++seq}`, state: 'idle', msg: '', ...it });
      n++;
    }
    if (n) { log(`${n}개 파일을 추가했습니다. (총 ${items.length}개)`); if (!busy) setMark('idle'); }
    render();
  }
  const fromPaths = (paths) => paths.map((p) => {
    const parts = p.split(/[\\/]/);
    return { path: p, name: parts.pop(), folder: parts.join(p.includes('\\') ? '\\' : '/') };
  });
  async function addPaths(paths) {
    if (!paths.length) return;
    const found = await io.collect(paths, items.filter((i) => i.path).map((i) => i.path));
    addItems(fromPaths(found));
  }
  function addFiles(files) { addItems([...files].map((file) => ({ file, name: file.name, folder: '' }))); }

  function methodOf(it) {
    if (!it.path && !app) return 'openduru';
    return chooseMethod(it.name, opt('mode').value, status);
  }

  let noted = '';
  /** 목록에 열어 둔 문서가 있으면 없는 글꼴을 알린다 */
  function drawFonts() {
    const docs = openDocs().filter((d) => d.missing?.length && items.some((i) => (d.path ? i.path === d.path : i.name === d.name))), names = [...new Set(docs.flatMap((d) => d.missing))], key = names.join();
    if (key === noted) return; noted = key; dlg.querySelector('.font-note')?.remove();
    const el = fontNote(names); if (el) $('.odc-opts').before(el);
  }
  function render() {
    drawFonts();
    showStatus();
    $('.odc-empty').hidden = items.length > 0;
    ul.innerHTML = items.map((it) => `
      <li data-id="${it.id}" class="${selected.has(it.id) ? 'sel' : ''}">
        <span class="nm" title="${esc(it.path || it.name)}">${esc(it.name)}</span>
        <span class="fd">${esc(it.folder || '')}</span>
        <span class="mt">${!app ? '' : methodOf(it) === 'hangul' ? hancomName(it.name) : APP_NAME}</span>
        <span class="st st-${it.state}" title="${esc(it.msg || '')}">${STATE_LABEL[it.state]}</span>
      </li>`).join('');
    if (!busy) $('.odc-count').textContent = items.length ? `${items.length}개` : '';
    const merge = opt('merge').checked;
    $('.odc-mergeopts').hidden = !merge;
    const go = $('[data-act="start"]'); go.querySelector('span').textContent = merge ? '합쳐서 PDF 하나로' : 'PDF 변환';
    go.disabled = !busy && !items.length; spin(go, busy);
    for (const b of dlg.querySelectorAll('[data-act="add"],[data-act="addfolder"],[data-act="addopen"],[data-act="up"],[data-act="down"]')) b.disabled = busy;
    $('.odc-listbar').hidden = !items.length;
    for (const el of dlg.querySelectorAll('.odc-opts select, .odc-opts input')) el.disabled = busy;
    const useOut = opt('useOut');
    if (useOut) {
      $('[data-act="pickout"]').disabled = busy || !useOut.checked || merge;
      useOut.disabled = busy || merge;
      $('.odc-outpath').textContent = merge ? '합칠 때 고르기' : (!useOut.checked ? '선택한 폴더 없음' : (outDir || '선택한 폴더 없음'));
    }
    if (opt('useSaved')) opt('useSaved').disabled = busy || !status.installed || opt('mode').value === 'openduru';
    opt('dpi').hidden = opt('quality').value !== 'image';
    opt('imgq').hidden = opt('quality').value === 'image' || opt('mode').value === 'hangul';
  }

  // 진행 표시 원: 대기 = 빈 원, 변환 중 = 도는 원, 끝 = 녹색 체크(실패가 있으면 빨간 ×). 목록이 바뀌면 다시 빈 원.
  function setMark(s) {
    const m = $('.odc-mark');
    if (m && m.dataset.s !== s) m.dataset.s = s;
  }

  function setState(id, state, msg) {
    const it = items.find((i) => i.id === id);
    if (!it) return;
    it.state = state; it.msg = msg || '';
    const li = ul.querySelector(`li[data-id="${id}"]`);
    if (li) {
      const st = li.querySelector('.st');
      st.className = `st st-${state}`; st.textContent = STATE_LABEL[state]; st.title = it.msg;
      if (state === 'busy') li.scrollIntoView({ block: 'nearest' });
    }
    const finished = items.filter((i) => ['done', 'fail', 'skip', 'cancel'].includes(i.state)).length;
    $('.odc-bar i').style.width = `${items.length ? (finished / items.length) * 100 : 0}%`;
    $('.odc-bar').classList.toggle('run', busy && finished < items.length);
    $('.odc-count').textContent = `${finished} / ${items.length}`;
    if (state === 'busy') $('.odc-ptext').textContent = `변환 중 (${finished + 1}/${items.length}): ${it.name}`;
  }

  function move(delta) {
    const idx = items.map((it, i) => (selected.has(it.id) ? i : -1)).filter((i) => i >= 0);
    if (!idx.length) return;
    if (delta < 0 && idx[0] === 0) return;
    if (delta > 0 && idx[idx.length - 1] === items.length - 1) return;
    const order = delta < 0 ? idx : idx.reverse();
    for (const i of order) { const [x] = items.splice(i, 1); items.splice(i + delta, 0, x); }
    render();
  }
  /** 하던 변환을 멈춘다. 쓰고 있던 파일은 다 쓰거나 아예 쓰지 않는다 */
  function halt() { if (!busy || abort?.signal.aborted) return; abort?.abort(); io.cancelHangul?.(); $('.odc-ptext').textContent = '멈추는 중'; log('취소하는 중'); }
  function removeSelected() { if (!selected.size) return; halt(); items = items.filter((i) => !selected.has(i.id)); selected.clear(); render(); }

  // ---------- 변환 ----------
  async function start() {
    if (busy || !items.length) return;
    const merge = opt('merge').checked;
    const options = {
      mode: opt('mode').value,
      quality: opt('quality').value,
      imgq: opt('imgq').value,
      dpi: Number(opt('dpi').value),
      overwrite: opt('overwrite').checked,
      useSaved: !!(opt('useSaved') && opt('useSaved').checked),
      outDir: opt('useOut') && opt('useOut').checked ? outDir : null,
      merge: { enabled: merge, bookmarks: opt('bookmarks').checked, duplex: opt('duplex').checked },
    };
    if (opt('useOut') && opt('useOut').checked && !merge && !outDir) { alert('출력 폴더를 선택하십시오.'); return; }
    // 배포용 문서: 작성자가 인쇄를 막았을 수 있다. 알리고, 계속하면 오픈두루가 직접 만든다(한글은 거부함)
    let runItems = items;
    for (const it of items) delete it.forceMethod;
    const dist = [];
    for (const it of items) {
      if (!/\.hwp$/i.test(it.name)) continue;
      try { if (hwpFlags(await io.read(it))?.distributed) dist.push(it); } catch { /* 읽지 못하면 그대로 */ }
    }
    if (dist.length) {
      const a = await askDistributed(dist.map((i) => i.name), { canSkip: dist.length < items.length });
      if (a === 'cancel') return;
      if (a === 'skip') runItems = items.filter((i) => !dist.includes(i));
      else for (const it of dist) it.forceMethod = 'openduru';
      log(a === 'skip' ? `배포용 문서 ${dist.length}개를 빼고 변환합니다.` : `배포용 문서 ${dist.length}개는 ${APP_NAME}로 변환합니다.`);
    }
    // 창에 끌어 놓은 파일은 원래 폴더를 알 수 없어, 합치지 않을 때는 저장할 폴더를 한 번 묻는다
    if (app && !merge && !options.outDir && items.some((i) => !i.path)) {
      const d = await io.pickFolder('PDF를 저장할 폴더');
      if (!d) return;
      options.stagedOutDir = d;
      log(`출력 폴더: ${d}`);
    }
    if (merge) {
      const name = mergedDefaultName(items);
      if (app) {
        const p = await io.pickSavePath(name);
        if (!p) return;
        options.merge.outPath = p;
      } else options.merge.outName = name;
    }
    const wasFront = document.hasFocus();
    busy = true; abort = new AbortController();
    $('[data-act="cancel"]').hidden = false;
    $('.odc-bar').classList.add('run');
    for (const it of items) { it.state = 'idle'; it.msg = ''; }
    render();
    $('.odc-ptext').textContent = '변환 준비 중';
    setMark('run');
    try {
      const r = await runConversion({ items: runItems, options, status, io, onItem: setState, onLog: log, signal: abort.signal });
      setMark(r.fail || (r.cancelled && !r.ok) ? 'fail' : r.ok ? 'ok' : 'idle');
      $('.odc-ptext').textContent = `완료 ${r.ok}, 실패 ${r.fail}, 건너뜀 ${r.skip}${r.cancelled ? ', 취소됨' : ''}${r.output ? ` · ${r.output.split(/[\\/]/).pop()}` : ''}`;
    } catch (e) {
      log(`오류: ${e.message || e}`);
      setMark('fail');
      $('.odc-ptext').textContent = e.message || String(e);
    } finally {
      await io.dispose();
      busy = false; abort = null;
      $('[data-act="cancel"]').hidden = true;
      $('.odc-bar').classList.remove('run');
      if (!back.isConnected) return; // 변환하다가 닫았다
      render();
      if (io.notifyDone) io.notifyDone(wasFront);
      if (document.hasFocus()) dlg.focus();
    }
  }

  /** 열어 둔 한글 문서 탭에서 골라 넣는다 */
  function pickOpenDocs() {
    const docs = openDocs();
    const back2 = document.createElement('div');
    back2.className = 'odc-backdrop odc-ask';
    const rows = docs.map((d, i) => `<li><label class="chk"><input type="checkbox" data-i="${i}" ${d.current ? 'checked' : ''}> <span class="nm">${esc(d.name)}</span>${d.dirty ? '  <small>(고친 내용 빠짐)</small>' : ''}</label></li>`).join('');
    back2.innerHTML = `<div class="odc-dialog odc-askbox odc-openlist" role="dialog" aria-modal="true" aria-labelledby="odc-open-t" tabindex="-1">
      <h2 id="odc-open-t">열린 파일에서 고르기</h2>
      ${docs.length ? `<label class="chk odc-all"><input type="checkbox" data-all> 모두 고르기</label><ul>${rows}</ul>` : '<p>열어 둔 한글 문서가 없습니다.</p>'}
      <footer><button data-a="cancel">취소</button>${docs.length ? '<button class="primary" data-a="ok">넣기</button>' : ''}</footer></div>`;
    const done = (ok) => {
      if (ok) {
        const picked = [...back2.querySelectorAll('input[data-i]:checked')].map((x) => docs[Number(x.dataset.i)]);
        const withPath = picked.filter((d) => d.path && app);
        const noPath = picked.filter((d) => !(d.path && app));
        if (withPath.length) addItems(fromPaths(withPath.map((d) => d.path)));
        if (noPath.length) addFiles(noPath.map((d) => new File([d.bytes], d.name)));
      }
      back2.remove(); dlg.focus();
    };
    back2.addEventListener('click', (e) => {
      if (e.target.matches('input[data-all]')) { back2.querySelectorAll('input[data-i]').forEach((x) => { x.checked = e.target.checked; }); return; }
      const b = e.target.closest('[data-a]'); if (b) done(b.dataset.a === 'ok');
    });
    back2.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(false); } });
    document.body.appendChild(back2);
    (back2.querySelector('[data-a="ok"]') || back2.querySelector('[data-a="cancel"]')).focus();
  }

  function close() {
    halt();
    unlisten.forEach((u) => { try { u(); } catch { /* 이미 해제 */ } });
    document.removeEventListener('keydown', onKey, true);
    back.remove();
  }

  // ---------- 이벤트 ----------
  dlg.addEventListener('click', async (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    const li = e.target.closest('li[data-id]');
    if (li && !act) {
      const id = li.dataset.id;
      if (e.ctrlKey || e.metaKey) selected.has(id) ? selected.delete(id) : selected.add(id);
      else if (e.shiftKey && selected.size) {
        const ids = items.map((i) => i.id);
        const last = ids.indexOf([...selected].pop()), cur = ids.indexOf(id);
        ids.slice(Math.min(last, cur), Math.max(last, cur) + 1).forEach((x) => selected.add(x));
      } else selected = new Set([id]);
      render();
      return;
    }
    switch (act) {
      case 'close': close(); break;
      case 'recheck': check(); break;
      case 'add':
        if (app) addPaths(await io.pickFiles());
        else { const inp = Object.assign(document.createElement('input'), { type: 'file', multiple: true, accept: '.hwp,.hwpx,.odt' }); inp.onchange = () => addFiles(inp.files); inp.click(); }
        break;
      case 'addfolder': { const d = await io.pickFolder('HWP·HWPX를 모을 폴더'); if (d) addPaths([d]); break; }
      case 'clear': halt(); items = []; selected.clear(); setMark('idle'); render(); log('목록을 비웠습니다.'); break;
      case 'remove': removeSelected(); if (!busy) setMark('idle'); break;
      case 'up': move(-1); break;
      case 'down': move(1); break;
      case 'pickout': { const d = await io.pickFolder('PDF를 저장할 폴더'); if (d) { outDir = d; log(`출력 폴더: ${d}`); render(); savePrefs(); } break; }
      case 'start': start(); break;
      case 'cancel': halt(); break;
      case 'addopen': pickOpenDocs(); break;
      default: break;
    }
  });
  dlg.addEventListener('change', (e) => { if (e.target.name) { render(); savePrefs(); } });
  function onKey(e) {
    if (!document.body.contains(back)) return;
    if (document.querySelector('.odc-ask')) return; // 배포용 문서 확인 창이 키를 받는다
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
    else if (e.key === 'Delete' && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || '')) { e.preventDefault(); removeSelected(); }
  }
  document.addEventListener('keydown', onKey, true);

  // 끌어다 놓기: 앱은 Tauri가 주는 경로로(폴더 포함), 브라우저는 File로
  let dragTimer = 0;
  const showDrop = (on) => { $('.odc-drop').hidden = !on; };
  dlg.addEventListener('dragover', (e) => { if (busy) return; e.preventDefault(); showDrop(true); clearTimeout(dragTimer); dragTimer = setTimeout(() => showDrop(false), 220); });
  dlg.addEventListener('drop', async (e) => {
    e.preventDefault(); e.stopPropagation(); showDrop(false);
    if (busy) return;
    const files = await filesFromDrop(e.dataTransfer);
    if (files.length) addFiles(files);
  });

  // initialFiles: 경로(문자열) 또는 File
  if (initialFiles.length) {
    const paths = initialFiles.filter((f) => typeof f === 'string');
    const files = initialFiles.filter((f) => typeof f !== 'string');
    if (paths.length && app) addPaths(paths);
    if (files.length) addFiles(files);
  }
  render();
  check();
  dlg.focus();
  return { close, addPaths, addFiles, get items() { return items; } };
}

// 끌어 놓은 것에서 파일을 꺼낸다. 폴더를 놓으면 하위 폴더까지 HWP·HWPX를 모은다.
async function filesFromDrop(dt) {
  if (!dt) return [];
  const entries = [...(dt.items || [])].map((i) => (i.webkitGetAsEntry ? i.webkitGetAsEntry() : null)).filter(Boolean);
  if (!entries.length) return [...(dt.files || [])];
  const out = [];
  const readAll = (reader) => new Promise((resolve) => {
    const acc = [];
    const next = () => reader.readEntries((batch) => { if (!batch.length) resolve(acc); else { acc.push(...batch); next(); } }, () => resolve(acc));
    next();
  });
  async function walk(entry) {
    if (entry.isFile) {
      if (isHwpName(entry.name)) out.push(await new Promise((r) => entry.file(r, () => r(null))));
    } else if (entry.isDirectory) {
      const kids = await readAll(entry.createReader());
      kids.sort((a, b) => a.name.localeCompare(b.name, 'ko'));
      for (const k of kids) await walk(k);
    }
  }
  for (const e of entries) await walk(e);
  return out.filter(Boolean);
}
