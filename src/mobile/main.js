// 휴대폰 화면: 처음 화면(PC 홈의 단추와 자주 쓰는 도구), 보기(넘기기·확대·찾기·쪽 목록·목차), 글 고치기와 저장.
// 엔진, 쪽 그리기(viewer.js), 편집기(edit/editor.js), 도구 창(tools/·convert/·archive/·photo/·sound/)은 윈도우 앱과 같은 것을 쓴다.
import { pickedLang, setLang } from '../i18n/index.js';
import '../polyfills.js';
import '../style.css';
import { CREDITS, LEGAL } from '../ui/credits.js';
import '../edit/edit.css';
import '../ui/number-box.css';
import './mobile.css';
import './touch.css';
import './zoom.css';
import './pick.css';
import { PageViewer } from '../viewer.js';
import { applyIcons, kindIcon, icon } from '../ui/icons.js';
import { hear, lookAt, printPdf, saveOver, setupNative, isAndroid } from './native.js';
import { forgetRead, keepRead, readAt } from '../ui/read-place.js';
import { setupTouch, editHow, fingerOn } from './touch.js';
import { sidePad, least, nearFit } from './zoom.js';
import { setupSlider } from './slider.js';
import { setupNumberBoxes } from '../ui/number-box.js';
import { setupPick } from './pick.js';
import { edgeHint } from './edge.js';
import { setupHost } from './host.js';
import { backWay, showBack, setupBack, phoneSteps } from './back.js';
import { drawMenu, APP } from './home.js';
import { isArchive, formatOf } from '../archive/names.js';
import { isSheet } from '../sheet/names.js';
import { isSlides } from '../slides/names.js';
import { isMedia } from '../media/formats.js';
import { isMd, isText } from '../text/names.js';
import { Shelf } from './shelf.js';
import { mediaTool } from '../media/host.js';
import { androidHost, mediaItem, shareMedia } from './media.js';
import { setupSoftInput } from './soft-input.js';
import { addTrial, trials, clearTrials, report, mark, takeLive, ended, away, mb, recordInput } from './trial.js';
import { evict, keepAround } from './evict.js';
import { withExt } from './name.js';
import { APP_NAME } from '../app-name.js';
import { watchTrouble } from '../ui/trouble.js';
import { copyKey, copyOf, dropRecovery, findRecovery, listRecovery, recoverNow, scheduleRecovery, stopRecovery } from '../recovery.js';

const $ = (id) => document.getElementById(id);
const dark = matchMedia('(prefers-color-scheme: dark)'), LOOK = 'openduru.mobile.look';
/** 뒤로 가기를 누르면: ask 묻기, close 닫기, keep 탭에 남기기 */
const BACK = 'openduru.mobile.back', BACKS = { ask: '묻고 닫기', close: '파일 닫기', keep: '탭에 남기기' }, backNow = () => (Object.hasOwn(BACKS, localStorage.getItem(BACK)) ? localStorage.getItem(BACK) : 'ask');
const look = () => localStorage.getItem(LOOK) || 'system';
const theme = () => { const now = look() === 'system' ? (dark.matches ? 'dark' : 'light') : look(); const root = document.documentElement; root.dataset.theme = now; if (root.classList.contains('on')) window.DuruAndroid?.useDark?.(now === 'dark'); };
dark.addEventListener('change', theme); theme();
applyIcons(); document.title = $('m-name').textContent = $('m-title-t').textContent = APP_NAME;
for (const el of document.querySelectorAll('.m-ic .ic, #m-bottom .ic, #m-nav .ic, #m-open .ic')) { el.setAttribute('width', 24); el.setAttribute('height', 24); }

const doc = { adapter: null, kind: '', name: '', under: null }; // kind: hwp | pdf | word | slides | archive | sheet | text | media. under: 압축 파일에서 연 문서면 그 압축 파일
window.__openduru = doc; watchTrouble(() => doc.kind); // 살펴보기용
const shelf = new Shelf(); // 열어 둔 파일들
const EMPTY = { adapter: null, arc: null, kind: '', name: '', uri: '', over: '', overAsked: false, under: null, fresh: false };
const PAGED = ['hwp', 'pdf', 'word', 'slides']; // 쪽으로 보는 것

// ---------------- 알림, 기다림, 창 ----------------
function toast(text, ms = 4000) { const t = $('m-toast'); t.textContent = text; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, ms); }
function busy(on, text = '여는 중') { $('m-busy').hidden = !on; $('m-busy-t').textContent = text; if (!on) { $('m-busy-page').hidden = true; $('m-busy-stop').hidden = true; } queueMicrotask(() => sync()); }
/** 큰 한글 문서를 여는 동안: 첫 쪽을 먼저 보이고, 몇 쪽까지 나누었는지 알리고, 그만둘 수 있게 한다 */
function openSteps() {
  const stop = new AbortController(); $('m-busy-stop').onclick = () => stop.abort();
  return { prepare: fonts, signal: stop.signal, onProgress: (n) => { if (!$('m-busy').hidden && n > 20) $('m-busy-t').textContent = `여는 중 · ${n}쪽`; },
    onFirst: async (a) => { $('m-busy-stop').hidden = false; const { peek } = await import('../ui/peek.js'); if (!$('m-busy').hidden) peek($('m-busy-page'), $('viewer'), a, 0); } };
}
const paint = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
const errText = (e) => (/[가-힣]/.test(e?.message || '') ? e.message : '문서를 읽지 못했습니다.');

/** 아래에서 올라오는 창. fill(box, close)이 속을 채운다. 뒤로 가기로도 닫힌다 → 닫을 때 준 값 */
let sheetClose = null;
async function sheet(fill) {
  sheetClose?.(null);
  const d = $('m-sheet'); d.replaceChildren();
  return new Promise((done) => {
    let open = true;
    const close = (v = null) => { if (!open) return; open = false; sheetClose = null; if (d.open) d.close(); done(v); setTimeout(sync, 0); };
    sheetClose = close;
    d.oncancel = (e) => { e.preventDefault(); close(); };
    d.onclick = (e) => { if (e.target === d) close(); };
    fill(d, close);
    d.showModal();
    sync();
  });
}
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const acts = (...b) => el('div', { className: 'm-acts' }, ...b.map(([label, run, primary]) => el('button', { type: 'button', textContent: label, className: primary === 'danger' ? 'danger' : primary ? 'primary' : '', onclick: run })));
const ask = (title, text, buttons) => sheet((d, close) => d.append(el('h2', { textContent: title }), el('p', { textContent: text }), acts(...buttons.map(([label, v, primary]) => [label, () => close(v), primary]))));
const askText = (title, text, { type = 'text', ok = '확인' } = {}) => sheet((d, close) => {
  const i = el('input', { type, autocomplete: 'off' });
  d.append(el('h2', { textContent: title }), el('p', { textContent: text }), i, acts(['취소', () => close(null)], [ok, () => close(i.value), true]));
  i.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); close(i.value); } };
  setTimeout(() => i.focus(), 60);
});

// ---------------- 뒤로 가기 ----------------
// 도구 창 → 아래 창 → 찾기 → 고치기 → 문서 차례로 하나씩 닫는다. 처음 화면에서 누르면 앱을 나간다(안드로이드가 한다).
const sync = setupBack(phoneSteps({
  isSheet: () => !!sheetClose, sheetKey: () => sheetClose, closeSheet: () => sheetClose(null),
  isBusy: () => !$('m-busy').hidden, stopBusy: () => { if (!$('m-busy-stop').hidden) $('m-busy-stop').click(); }, isWide: () => mediaWide, unwide: () => doc.arc.full(false),
  isFind: () => !$('m-findbar').hidden || !!pages.text?.finding(), closeFind: () => (pages.text?.finding() ? pages.text.closeFind() : closeFind()), isEdit: () => !!editor?.enabled, stopEdit: () => stopEdit(),
  isDeep: () => doc.kind === 'archive' && !!pages.archive?.deep(), folderUp: () => pages.archive.up(),
  isDoc: () => !!doc.kind, leave: () => leave(), isTab: () => tab !== 'home', goHome: () => openTab('home'), isUnsaved: () => !doc.kind && shelf.unsaved().length > 0, askUnsaved: () => leaveAll(),
}));

// ---------------- 문서 보기 ----------------
const viewer = new PageViewer($('viewer'), $('pages'), { onPageChange: (i) => { $('m-now').textContent = i + 1; evictSoon(); } });
// 세로로 들면 쪽을 화면 폭에 꽉 채우고, 가로로 들면 읽기 좋게 왼쪽과 오른쪽에 5%씩 비운다. 이보다 작게는 줄지 않는다
viewer.pad = () => sidePad(viewer.scrollEl); viewer.steady = () => least(viewer);
viewer.animate = !matchMedia('(prefers-reduced-motion: reduce)').matches;
let evictTimer = 0;
/** 멀리 지나온 쪽의 그림을 비운다. 사진이 많은 쪽은 하나에 20MB까지 쓴다 */
function evictSoon() { clearTimeout(evictTimer); evictTimer = setTimeout(() => evict(viewer, keepAround(false)), 400); }

// 여는 일은 차례로 한다. 여러 파일을 한꺼번에 고르면 하나씩 건너온다
let line = Promise.resolve();
const inLine = (fn) => { const now = line.then(fn); line = now.catch((e) => { console.error('열기', e); busy(false); }); return now; };
const openDoc = (o) => inLine(() => openNow(o)), openMedia = (list, at = 0, from = null) => inLine(() => mediaNow(list, at, from));
/** 문서·압축 파일·엑셀을 연다 → 열었나. from: 압축 파일 안에서 열었으면 그 압축 파일(닫으면 그리로 돌아간다). fresh: 새로 만든 문서, dirty: 도구가 만들어 아직 저장하지 않은 것 */
async function openNow({ name, bytes, uri = '', over = '', from = null, fresh = false, dirty = false, copy = null }) {
  name = withExt(name, bytes);
  const ext = name.split('.').pop().toLowerCase(), kind = isArchive(name) ? 'archive' : isSheet(name) ? 'sheet' : isSlides(name) ? 'slides' : isMedia(name) ? 'media' : isText(name) ? 'text' : { pdf: 'pdf', docx: 'word', hwp: 'hwp', hwpx: 'hwp', odt: 'hwp' }[ext];
  if (kind === 'media') return mediaNow([{ name, size: bytes.length, read: () => bytes }], 0, from);
  const sizeMB = mb(bytes.length), device = native.device();
  const t0 = performance.now(), base = { kind: ext.toUpperCase(), sizeMB };
  const what = { name, uri, size: bytes.length }, prev = shelf.now; if (!(await clearWay(what, from, fresh || dirty))) { busy(false); return shelf.now !== prev; }
  // 무엇을 여는지는 위 줄에 이름으로 보이고, 도는 표시는 작게 둔다(처음 화면 위에 큰 글이 뜨지 않게)
  show(''); $('m-title-t').textContent = name;
  busy(true); await paint();
  mark({ ...base, at: Date.now(), step: '여는 중' });
  let adapter = null;
  const back = () => { mark(null); goBack(from, prev); return false; };
  try {
    if (kind === 'archive' || kind === 'sheet' || kind === 'text') {
      const m = await pageOf(kind), arc = await (kind === 'archive' ? m.openArchive : kind === 'text' ? m.openText : m.openSheet)({ bytes, name, path: null, busy, write: fresh || !!copy });
      if (!arc) return back();
      if (dirty && arc.editor) arc.editor.dirty = true; if (copy && arc.editor) slipOf(arc.editor, name).recoveryKey = copy;
      Object.assign(doc, { adapter: arc.editor || null, arc, kind, name, uri, over, overAsked: false, under: from, fresh }); if (!from) shelf.add(what); show(kind);
      if (uri) addRecent(uri, name);
      return true;
    }
    if (kind === 'pdf') adapter = copy ? await (await import('../pdf-doc.js')).PdfAdapter.restore(bytes, name) : await openPdf(bytes, name);
    else if (kind === 'word') adapter = await (await import('../word/word-doc.js')).WordAdapter.open(bytes, name);
    else if (kind === 'slides') { adapter = await (await import('../slides/slides-doc.js')).SlidesAdapter.open(bytes.slice(), name); await fonts(adapter); await adapter.loadFonts(); }
    else if (kind === 'hwp') adapter = await openHwp(bytes, name);
    else throw new Error('지원하지 않는 형식입니다.');
    if (!adapter) return back(); // 암호 넣기를 그만둠
    const openMs = performance.now() - t0;
    if (dirty) adapter.dirty = true; if (copy) slipOf(adapter, name).recoveryKey = copy;
    Object.assign(doc, { adapter, arc: null, kind, name, uri, over, overAsked: false, under: from, fresh }); if (!from) shelf.add(what);
    showDoc(); const page = fresh || from ? 0 : readAt(uri || over, adapter.pageCount()); if (page) viewer.goTo(page, false); // 읽던 쪽부터
    await paint(); await paint();
    addTrial({ ...base, pages: adapter.pageCount(), openMs, firstMs: performance.now() - t0, engineMB: kind === 'hwp' ? await engineMB() : null, freeMB: native.device().freeMB, wasMB: device.freeMB });
    mark({ ...base, pages: adapter.pageCount(), at: Date.now(), step: '보는 중' });
    if (uri) addRecent(uri, name);
    return true;
  } catch (e) {
    console.error(e); try { adapter?.dispose?.(); } catch { /* 이미 풀림 */ }
    addTrial({ ...base, failed: errText(e) });
    back(); busy(false); await ask('열기 실패', `${name}\n${errText(e)}`, [['확인', true, true]]); return false;
  } finally { busy(false); }
}
/** 압축 파일과 엑셀을 보여 주는 곳. PC 화면의 것을 그대로 쓴다 */
const pages = {};
async function pageOf(kind) {
  const m = kind === 'archive' ? await import('../archive/view.js') : kind === 'text' ? await import('../text/view.js') : await import('../sheet/view.js');
  pages[kind] ||= kind === 'archive' ? m.setupArchivePage({ box: $('archive-page'), openBytes: (bytes, name) => openDoc({ name, bytes, from: { ...doc, slot: shelf.now } }), openMedia: (list, at) => openMedia(list, at, { ...doc, slot: shelf.now }), openPack: () => runTool('pack'), notify: toast, status: toast, busy })
    : kind === 'text' ? m.setupTextPage({ box: $('text-page'), notify: toast, openUrl: (url) => window.duruLink?.(url), onEdit: () => title(), onFind: () => sync() })
    : m.setupSheetPage({ box: $('sheet-page'), findButton: true, notify: toast, status: () => {}, busy, openUrl: (url) => window.duruLink?.(url), onEdit: () => title() });
  if (kind !== 'archive') { const t = $(`${kind}-page`).querySelector('.osh-tools, .otx-tools'); if (t && !t.classList.contains('m-edge')) edgeHint(t); }
  return m;
}
/** 사진·영상·소리를 연다. list: 함께 넘겨 볼 것 [{ name, size, media? 앱이 준 표 | read?() }] */
let mediaHost = null, mediaWide = false;
async function mediaNow(list, at = 0, from = null) {
  const what = { name: list[at].name, uri: list.length === 1 && list[at].keep ? list[at].path : '', size: 0 }, prev = shelf.now;
  if (!(await clearWay(what, from, list.length > 1))) { mediaHost?.closed(list); busy(false); return shelf.now !== prev; }
  try {
    mediaHost ||= androidHost({ notify: toast, runTool, onWide: (on) => { mediaWide = on; sync(); }, changed: (m) => { if (doc.arc === m) { doc.name = m.name; title(); } } });
    pages.media ||= (await import('../media/view.js')).setupMediaPage({ box: $('media-page'), host: mediaHost });
    const arc = pages.media.open(list, at), item = list[at];
    Object.assign(doc, { adapter: null, arc, kind: 'media', name: item.name, uri: item.keep ? item.path : '', over: '', overAsked: false, under: from, fresh: false }); if (!from) shelf.add(what); show('media');
    for (const x of list) if (x.keep) addRecent(x.path, x.name);
    return true;
  } catch (e) { console.error(e); goBack(from, prev); toast(errText(e)); return false; } finally { busy(false); }
}
/** 문서만 본다: 위아래 막대를 숨기고, 시계와 아래 막대 뒤까지 문서가 지나간다 */
function wideView(on) { if (document.body.classList.contains('m-wide') === on) return; document.body.classList.toggle('m-wide', on); window.DuruAndroid?.behind?.(on); }
/** 화면을 바꾼다. what: 'home' | doc.kind | ''(여는 중: 비워 둔다) */
function show(what) {
  const page = PAGED.includes(what);
  $('m-home').hidden = what !== 'home'; $('pages').hidden = !page; $('m-top').hidden = what === 'home' && !shelf.list.length; $('m-hello').hidden = what === 'home' && !!shelf.list.length; $('viewer').hidden = ['archive', 'sheet', 'text', 'media'].includes(what);
  $('archive-page').hidden = what !== 'archive'; $('sheet-page').hidden = what !== 'sheet'; $('text-page').hidden = what !== 'text'; $('media-page').hidden = what !== 'media'; if (what !== 'media') pages.media?.leave();
  $('m-bottom').hidden = !page; $('m-nav').hidden = $('m-open').hidden = what !== 'home'; $('m-back').hidden = !showBack(what, { android: isAndroid(), under: doc.under }); $('m-logo').hidden = $('m-more').hidden = what === '';
  wideView(false); document.body.classList.toggle('m-none', !PAGED.includes(doc.kind));
  if (what === 'home') title(); else if (doc.arc && !page && what) { title(); pages[what]?.show(doc.arc); }
  sync();
}
async function openPdf(bytes, name) {
  const { PdfAdapter } = await import('../pdf-doc.js');
  for (let pw; ;) try { return await PdfAdapter.open(bytes, name, pw); } catch (e) {
    if (!e?.needPassword) throw e;
    bytes = e.retryBytes; pw = await askPassword(name, e.wrongPassword); if (pw == null) return null;
  }
}
let engine = null;
const engineMB = async () => (engine?.memory ? mb(engine.memory.buffer.byteLength) : null);
/** 이 기기에는 한컴·윈도우 글꼴이 없으므로 폭을 맞춘 대체 글꼴을 먼저 불러온 뒤 쪽을 나눈다 */
async function fonts(a) {
  const { loadSubstitutes } = await import('../font-subst.js');
  if ((await loadSubstitutes(a.missingFonts())).length) a.refreshAfterFonts();
  try { a.measureFonts(); } catch (e) { console.warn('글꼴 폭', e); }
}
async function openHwp(bytes, name) {
  const { initHwp, HwpAdapter } = await import('../hwp-doc.js');
  engine = await initHwp();
  HwpAdapter.onRedraw = (a) => { if (a === doc.adapter) viewer.invalidate(); };
  let a = null;
  for (let pw = null, wrong = false; !a;) try { a = await HwpAdapter.open(bytes, name, pw, openSteps()); } catch (e) {
    if (e.cancelled) return null;
    if (!e.needPassword) throw e;
    pw = await askPassword(name, wrong); wrong = true; if (pw == null) return null;
  }
  const [{ hwpFlags }, { readLock }] = await Promise.all([import('../convert/hwp-flags.js'), import('../write-lock.js')]);
  a.readOnlyReason = hwpFlags(bytes)?.distributed ? '배포용 문서는 고칠 수 없습니다.' : await readLock(bytes) ? '쓰기 암호가 걸린 문서는 볼 수만 있습니다.' : null;
  return a;
}
async function askPassword(name, wrong) {
  busy(false);
  const pw = await askText('암호가 걸린 문서', `${name}${wrong ? '\n암호가 맞지 않습니다.' : ''}`, { type: 'password', ok: '열기' });
  if (pw != null) { busy(true); await paint(); }
  return pw;
}

function showDoc() {
  const a = doc.adapter;
  show(doc.kind); title();
  $('m-edit').hidden = doc.kind !== 'hwp'; $('m-all').textContent = `/ ${a.pageCount()}쪽`;
  viewer.columns = 1; viewer.fit = 'width'; viewer.open(a); viewer.setZoom('fit');
}

// ---------------- 복구 사본 ----------------
const slips = new WeakMap(); // 문서 → recovery.js가 때와 이름을 적어 두는 쪽지
const slipOf = (a, name) => { let s = slips.get(a); if (!s) slips.set(a, s = { adapter: a, path: null }); s.name = name; return s; };
/** 고친 문서의 사본을 때맞춰 남긴다. 암호가 걸린 문서는 만들지 않는다 */
function keepCopy({ adapter: a, name, kind }) {
  if (!a?.dirty) return; const s = slipOf(a, name); s.noRecovery = a.password != null || !!a.locked || !!a.readOnlyReason;
  scheduleRecovery(s, () => copyOf(kind, a), { onFail: () => toast('복구용 자동 저장 실패') });
}
/** 저장했거나 버렸다 */
function dropCopy(a) { const s = a && slips.get(a); if (!s) return; stopRecovery(s); if (s.recoveryKey) dropRecovery(null, s.name, copyKey(s)); slips.delete(a); }
/** 앱이 뒤로 갔다. 안드로이드와 iOS는 뒤에 있는 앱을 말없이 끈다 */
function keepNow() { for (const a of [doc.adapter, ...shelf.list.map((e) => e.put?.adapter)]) if (a) recoverNow(slips.get(a)); }
async function restoreLeft(left) {
  for (const r of left) {
    const rec = await findRecovery(null, null, r.key); if (!rec) continue;
    if (await openDoc({ name: r.name, bytes: rec.bytes, fresh: true, dirty: true, copy: r.key }) && doc.adapter) { const s = slipOf(doc.adapter, doc.name); s.recoveryKept = true; keepCopy(doc); recoverNow(s); }
  }
  showLeft();
}
const dropLeft = async (left) => { for (const r of left) await dropRecovery(null, null, r.key); showLeft(); };
/** 미룬 사본을 처음 화면에서 되살리거나 지운다 */
async function showLeft() {
  const left = await listRecovery(), box = $('m-left'); box.hidden = !left.length; if (!left.length) return;
  const row = (text, onclick) => el('button', { type: 'button', className: 'm-line', textContent: text, onclick });
  box.querySelector('.m-card').replaceChildren(...left.map((r) => el('p', { className: 'm-note', textContent: `${r.name} (${whenOf(r)})` })), row('되살리기', () => restoreLeft(left)),
    row('모두 지우기', async () => { if (await ask('모두 지우기', '지우면 되살릴 수 없습니다. 모두 지우시겠습니까?', [['취소', false], ['모두 지우기', true, true]])) dropLeft(left); }));
}
const whenOf = (r) => new Date(r.at).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
/** 앱을 켤 때 한 번 묻는다 */
async function offerLeft() {
  const left = await listRecovery(); if (!left.length) return;
  const a = await ask('저장하지 못한 문서', `지난번에 저장하지 못한 문서가 ${left.length}개 있습니다.\n\n${left.slice(0, 8).map((r) => `· ${r.name} (${whenOf(r)})`).join('\n')}${left.length > 8 ? `\n· 그 밖에 ${left.length - 8}개` : ''}`, [['나중에', 'later'], ['모두 버리기', 'drop', 'danger'], ['되살리기', 'restore', true]]);
  if (a === 'restore') await restoreLeft(left); else if (a === 'drop') await dropLeft(left); else showLeft();
}

// ---------------- 여러 파일 ----------------
/** 새로 열 자리를 만든다: 보던 것을 넣어 두고, 너무 많으면 고치지 않은 것부터 닫는다. 이미 연 파일이면 그것을 보인다 → 이어서 열까 */
async function clearWay(what, from, made) {
  if (from) { if (from.slot !== shelf.now) await turnTo(from.slot); return true; }
  const had = !made && shelf.same(what, doc); if (had) { await turnTo(had.id); return false; }
  const { drop, full } = shelf.room(what.size);
  if (full) { busy(false); toast('열린 파일이 너무 많습니다. 하나를 닫은 뒤 여십시오.'); return false; }
  if (doc.kind && !(await park())) return false;
  for (const e of drop) shut(e);
  if (drop.length) toast(`메모리가 모자라지 않게 닫은 파일: ${drop.map((e) => e.name).join(', ')}`);
  return true;
}
/** 열지 못했을 때 보던 것으로 돌아간다 */
function goBack(from, prev) { if (from) { Object.assign(doc, from); show(doc.kind); } else if (shelf.get(prev)?.put) take(prev); else goHome(); }
const settle = async () => { if (doc.kind === 'sheet' && doc.adapter && !(await pages.sheet.settle())) return false; if (doc.kind === 'text') pages.text.settle(); return true; };
/** 보던 것을 넣어 둔다. 보던 자리와 되돌리기 기록은 남는다 → 넣었나(치던 칸을 넣지 못하면 false) */
async function park() {
  if (!(await settle())) return false; if (mediaWide) doc.arc.full(false);
  keepPlace(); stopEdit(); closeFind(); thumbs?.disconnect();
  const el = $('viewer'), view = PAGED.includes(doc.kind) ? { top: el.scrollTop, left: el.scrollLeft, fit: viewer.fit, zoom: viewer.zoom } : null, a = doc.adapter;
  editor?.attach(null); viewer.close(); if (!view) pages[doc.kind]?.leave?.();
  if (view) for (const m of [a.svgCache, a.viewCache, a.plainCache, a.printCache]) m?.clear?.(); // 다시 볼 때 그린다
  shelf.park({ adapter: a, arc: doc.arc, kind: doc.kind, name: doc.name, uri: doc.uri, over: doc.over, overAsked: doc.overAsked, under: doc.under, fresh: doc.fresh, view }); Object.assign(doc, EMPTY); mark(null); return true;
}
function take(id) {
  const { view, ...put } = shelf.take(id); Object.assign(doc, put);
  if (!view) { show(doc.kind); return; }
  showDoc(); if (view.fit !== 'width') viewer.setZoom(view.zoom); $('viewer').scrollTop = view.top; $('viewer').scrollLeft = view.left;
}
/** 열어 둔 다른 파일로 간다 */
async function turnTo(id) { if (id === shelf.now) return true; if (doc.kind && !(await park())) return false; take(id); return true; }
/** 넣어 둔 것을 닫는다 */
function shut(e) { const { adapter, arc, under } = e.put; dropCopy(adapter); shelf.drop(e.id); free(adapter, arc, under); }
function free(adapter, arc, under = null) { try { adapter?.dispose?.(); arc?.close?.(); } catch { /* 이미 풀림 */ } for (let u = under; u; u = u.under) try { u.arc?.close?.(); } catch { /* 이미 풀림 */ } }
/** 닫기 전에: 고친 것이 있으면 묻는다 → 닫았으면 true */
async function leaveDoc(keep = false) {
  if (!(await settle())) return false;
  if (doc.adapter?.dirty) {
    busy(false);
    const a = await ask('저장', `${doc.name}\n저장하지 않은 내용이 있습니다. 저장하시겠습니까?`, [['취소', 'stay'], ['저장 안 함', 'drop', 'danger'], [canOver() ? '저장' : '새 파일로 저장', 'save', true]]);
    if (a === 'save') { if (!(await save())) return false; } else if (a !== 'drop') return false;
  }
  dropDoc(keep); return true;
}
/** 닫고, 압축 파일에서 연 것이면 그 압축 파일로, 아니면 앞에 보던 파일로 간다 */
async function closeDoc() {
  const under = doc.under; if (!(await leaveDoc(!!under))) return;
  if (under) { Object.assign(doc, under); show(doc.kind); } else if (shelf.recent()) take(shelf.recent().id); else goHome();
}
/** keep: 이 문서를 품은 압축 파일은 닫지 않는다(그리로 돌아간다) */
function dropDoc(keep = false) {
  keepPlace(); stopEdit(); closeFind(); editor?.attach(null); viewer.close(); if (!PAGED.includes(doc.kind)) pages[doc.kind]?.leave?.();
  const { adapter, arc, under } = doc; dropCopy(adapter);
  Object.assign(doc, EMPTY); if (!keep) shelf.drop(shelf.now);
  free(adapter, arc, keep ? null : under);
  thumbs?.disconnect(); mark(null);
}
/** 읽던 쪽을 기억한다. 최근 문서에서 다시 열면 그 쪽으로 간다 */
function keepPlace() { if (PAGED.includes(doc.kind) && !doc.under) keepRead(doc.uri || doc.over, viewer.current); }
/** 처음 화면에서 앱을 나가기 전에: 저장하지 않은 파일을 하나씩 묻는다 */
async function leaveAll() { for (let e; (e = shelf.unsaved()[0]);) { take(e.id); while (doc.kind) { const under = doc.under; if (!(await leaveDoc(!!under))) return false; if (under) Object.assign(doc, under); } } goHome(); return true; }
/** 열린 파일의 줄. go: 고른 뒤에 부른다, again: 하나를 닫은 뒤에 부른다 */
function openRows(go, again) {
  return shelf.list.map((e) => {
    const d = e.id === shelf.now ? doc : e.put, b = el('button', { type: 'button', className: 'm-doc', onclick: () => { go(); setTimeout(() => turnTo(e.id), 60); } });
    b.innerHTML = kindIcon(kindOf(d.name)); b.append(el('span', { textContent: `${d.adapter?.dirty ? '* ' : ''}${d.name}` })); if (d === doc) b.setAttribute('aria-current', 'true');
    const x = el('button', { type: 'button', className: 'm-ic', textContent: '×', onclick: async () => {
      if (d === doc || d.adapter?.dirty) { go(); setTimeout(async () => { if (await turnTo(e.id)) await closeDoc(); }, 60); } else { shut(e); again(); title(); }
    } }); x.setAttribute('aria-label', `${d.name} 닫기`);
    return el('div', { className: 'm-open-row' }, b, x);
  });
}
$('m-docs').onclick = () => { if (shelf.list.length) sheet((d, close) => {
  const list = el('div', { className: 'm-card' }), draw = () => list.replaceChildren(...openRows(close, draw)), row = (art, t, f) => { const b = el('button', { type: 'button', className: 'm-row', onclick: () => { close(); setTimeout(f, 60); } }, el('b', { textContent: t })); b.insertAdjacentHTML('afterbegin', icon(art, 24)); return b; };
  draw(); d.append(el('h2', { textContent: '열린 파일' }), list, el('div', { className: 'm-card' }, row('open', '파일 열기', () => native.pick()), row('remove', '모두 닫기', closeAll)));
}); };
/** 앱 그림: 묻지 않고 홈으로. 파일은 열린 채로 남는다 */
$('m-logo').onclick = async () => { if (!doc.kind) { openTab('home'); return; } if (await park()) { openTab('home'); goHome(); } };
/** 문서에서 뒤로 가기: 닫을지, 열린 채로 둘지 묻는다. 어느 쪽이든 홈으로 간다. 압축 파일 안에서 연 것은 그 목록으로 돌아간다 */
async function leave() {
  let way = backWay(localStorage.getItem(BACK), !!doc.under); if (way === 'up') { await closeDoc(); return; }
  if (way === 'ask') {
    const no = el('input', { type: 'checkbox' });
    way = await sheet((d, close) => d.append(el('h2', { textContent: '파일을 닫으시겠습니까?' }), el('p', { textContent: doc.name }), el('label', { className: 'm-check' }, no, '다음부터 묻지 않기'), acts(['탭에 남기기', () => close('keep')], ['닫기', () => close('close'), true])));
    if (!way) return; if (no.checked) { localStorage.setItem(BACK, way); menu(); }
  }
  if (way === 'keep' ? await park() : await leaveDoc()) { openTab('home'); goHome(); }
}
/** 모두 닫기. 저장하지 않은 것은 하나씩 묻고, 그만두면 거기서 멈춘다 */
async function closeAll() { if (doc.kind && !(await park())) return; if (!(await leaveAll())) return; for (const e of [...shelf.list]) shut(e); goHome(); }
function goHome() { show('home'); $('viewer').scrollTop = 0; showRecent(); showOpened(); }
function showOpened() { const box = $('m-opened'); box.hidden = !shelf.list.length; box.querySelector('.m-card').replaceChildren(...openRows(() => {}, () => (shelf.list.length ? showOpened() : goHome()))); }
$('m-back').onclick = () => leave();

// 두 번 두드리면 크게 ↔ 폭 맞춤. 더 작게는 두 손가락으로(zoom.js)
const atFit = () => viewer.fit === 'width';
function zoomTo(z, at = null) {
  const b = $('viewer').getBoundingClientRect(), spot = at || { x: (b.left + b.right) / 2, y: (b.top + b.bottom) / 2 };
  if (!z || nearFit(viewer, z)) viewer.setZoom('fit', spot); else viewer.setZoom(Math.max(least(viewer), z), spot);
}
$('m-page').onclick = () => sheet((d, close) => {
  const n = doc.adapter.pageCount(), t = el('h2', { textContent: `${viewer.current + 1}쪽` }), r = el('input', { type: 'range', min: 1, max: n, value: viewer.current + 1 });
  r.setAttribute('aria-label', '쪽 번호'); r.oninput = () => { t.textContent = `${r.value}쪽`; };
  d.append(t, r, acts(['취소', () => close()], ['이 쪽으로', () => { const p = Number(r.value) - 1; close(); viewer.goTo(p, false); }, true]));
});

// ---------------- 쪽 목록, 목차 ----------------
let thumbs = null;
function thumbGrid(root, pick) {
  const a = doc.adapter, box = el('div', { className: 'm-thumbs' });
  thumbs?.disconnect();
  thumbs = new IntersectionObserver((list) => { for (const e of list) if (e.isIntersecting) { thumbs.unobserve(e.target); drawThumb(a, e.target); } }, { root, rootMargin: '200px 0px' });
  for (let i = 0; i < a.pageCount(); i++) {
    const { width, height } = a.pageSize(i), pic = el('span', { className: 'm-pic' }); pic.style.aspectRatio = `${width} / ${height}`;
    const b = el('button', { type: 'button', className: 'm-thumb', onclick: () => pick(i) }, pic, String(i + 1));
    b.dataset.page = i; b.setAttribute('aria-label', `${i + 1}쪽`); if (i === viewer.current) b.setAttribute('aria-current', 'true');
    box.append(b); thumbs.observe(b);
  }
  return box;
}
async function drawThumb(a, b) {
  const i = Number(b.dataset.page), pic = b.querySelector('.m-pic');
  try {
    if (doc.adapter !== a) return;
    if (doc.kind !== 'hwp') { const c = document.createElement('canvas'); await a.renderThumb(i, c, 200); pic.append(c); return; }
    await a.ready?.(i);
    const url = URL.createObjectURL(new Blob([await a.thumbSvg(i)], { type: 'image/svg+xml' })), img = new Image(); img.alt = '';
    img.onload = img.onerror = () => URL.revokeObjectURL(url);
    img.src = url; pic.append(img); evictSoon();
  } catch (e) { console.warn('쪽 그림', i, e); }
}
/** 쪽 그림과 목차를 한 창에서 오간다 */
$('m-list').onclick = () => sheet((d, close) => {
  const a = doc.adapter, tabs = el('div', { className: 'm-seg', role: 'tablist' }), body = el('div'), pages = thumbGrid(d, (i) => { close(); viewer.goTo(i, false); });
  let toc = null;
  const turn = async (n) => {
    [...tabs.children].forEach((b, i) => b.setAttribute('aria-selected', String(i === n)));
    if (n) { toc ||= await tocList(a, close); if (tabs.children[1].getAttribute('aria-selected') !== 'true') return; }
    body.replaceChildren(n ? toc : pages);
  };
  for (const [n, t] of ['쪽', '목차'].entries()) { const b = el('button', { type: 'button', textContent: t, onclick: () => turn(n) }); b.setAttribute('role', 'tab'); tabs.append(b); }
  d.append(tabs, body); turn(0);
  setTimeout(() => d.querySelector('[aria-current]')?.scrollIntoView({ block: 'center' }), 0);
});
async function tocList(a, close) {
  busy(true, '목차 찾는 중'); await paint();
  let items = []; try { items = (await a.outline()).filter((x) => x.page >= 0); } catch (e) { console.warn(e); } finally { busy(false); }
  if (!items.length) return el('p', { className: 'm-note', textContent: '목차 없음' });
  const box = el('div', { className: 'm-toc' });
  for (const it of items) {
      const b = el('button', { type: 'button', onclick: () => { close(); if (it.rect) viewer.goToRect(it.page, it.rect, false); else viewer.goTo(it.page, false); } }, el('span', { textContent: it.number ? `${it.number} ${it.title}` : it.title }), el('span', { textContent: it.page + 1, className: 'num' }));
      b.style.paddingLeft = `${8 + (it.level - 1) * 14}px`; box.append(b);
  }
  return box;
}

// ---------------- 찾기 ----------------
const finder = { q: '', hits: [], at: -1, turn: 0 };
function closeFind() {
  if ($('m-findbar').hidden) return;
  $('m-findbar').hidden = true; $('m-top').hidden = false; $('m-hits').textContent = '';
  Object.assign(finder, { q: '', hits: [], at: -1 }); finder.turn++;
  const a = doc.adapter; if (!a) return;
  if (doc.kind !== 'hwp') { a.hits = []; repaintPdf(); } else { a.find('', false); viewer.invalidate(); }
}
const repaintPdf = () => { for (const p of viewer.pageEls) if (p.__pdf === doc.adapter) doc.adapter.paint(Number(p.dataset.index), p); };
$('m-find').onclick = () => { if (editor?.enabled) stopEdit(); $('m-top').hidden = true; $('m-findbar').hidden = false; $('m-q').value = ''; $('m-q').focus(); };
$('m-findx').onclick = closeFind;
async function find(step) {
  const q = $('m-q').value, a = doc.adapter; if (!q || !a) return;
  if (q !== finder.q) {
    const my = ++finder.turn; $('m-hits').textContent = '찾는 중'; await paint();
    const hits = doc.kind !== 'hwp' ? await a.findText({ q }) : a.find(q, false);
    if (my !== finder.turn || a !== doc.adapter) return;
    if (doc.kind !== 'hwp') { a.hits = hits; a.currentHit = -1; repaintPdf(); } else viewer.invalidate();
    const near = hits.findIndex((h) => h.page >= viewer.current);
    Object.assign(finder, { q, hits, at: near < 0 ? 0 : near });
  } else finder.at += step;
  const n = finder.hits.length;
  if (!n) { $('m-hits').textContent = '없음'; return; }
  finder.at = ((finder.at % n) + n) % n; a.currentHit = finder.at; $('m-hits').textContent = `${finder.at + 1}/${n}`;
  for (const m of document.querySelectorAll('#pages mark.hit')) m.classList.toggle('current', Number(m.dataset.hit) === finder.at);
  const h = finder.hits[finder.at]; viewer.goToRect(h.page, h.rect, false);
}
$('m-findbar').onsubmit = (e) => { e.preventDefault(); $('m-q').blur(); find(1); };
$('m-prev').onclick = () => find(-1);

// ---------------- 고치기(시험) ----------------
let editor = null, fillPad = () => {}, recorder = null;
async function startEdit() {
  if (doc.kind !== 'hwp' || editor?.enabled) return;
  if (!editor) {
    const { HwpEditor } = await import('../edit/editor.js');
    editor = new HwpEditor({
      viewer, notify: toast,
      onChange: ({ pagesChanged }) => { if (pagesChanged) $('m-all').textContent = `/ ${doc.adapter.pageCount()}쪽`; title(); },
      onState: (s) => { for (const [k, on] of Object.entries({ bold: s.char?.bold, italic: s.char?.italic, underline: s.char?.underline })) document.querySelector(`[data-do="${k}"]`).setAttribute('aria-pressed', String(!!on)); $('m-editbar').querySelector('[data-do="undo"]').disabled = !s.canUndo; $('m-editbar').querySelector('[data-do="redo"]').disabled = !s.canRedo; },
    });
    fillPad = setupSoftInput(editor.ta, () => editor.enabled);
    fingerOn(editor);
    doc.editor = editor; setupPick(editor, viewer);
  }
  closeFind(); editor.attach(doc.adapter); caretInView();
  if (!editor.enable(true)) return;
  wideView(false); $('m-bottom').hidden = true; $('m-editbar').hidden = false; fillPad(); keys(true);
}
/** 보던 자리에서 고치기를 시작한다. 커서가 화면 밖(처음에는 문서 맨 앞)에 있으면 화면 가운데쯤의 글로 옮긴다 */
function caretInView() {
  const box = viewer.scrollEl.getBoundingClientRect(), r = editor.caret && editor.ops.rect(editor.caret);
  const spot = (el, i) => { const b = el.getBoundingClientRect(); return { b, k: b.width / doc.adapter.pageSize(i).width }; };
  if (r && viewer.pageEls[r.pageIndex]) { const { b, k } = spot(viewer.pageEls[r.pageIndex], r.pageIndex), x = b.left + r.x * k, y = b.top + r.y * k; if (x >= box.left && x <= box.right && y >= box.top && y + r.height * k <= box.bottom) return; }
  for (const part of [0.35, 0.5, 0.2, 0.7]) {
    const x = (box.left + box.right) / 2, y = box.top + box.height * part, i = viewer.pageEls.findIndex((el) => { const b = el.getBoundingClientRect(); return y >= b.top && y < b.bottom; });
    if (i < 0) continue;
    const { b, k } = spot(viewer.pageEls[i], i), p = editor.ops.hit(i, (x - b.left) / k, (y - b.top) / k);
    if (p) { editor.caret = p; editor.anchor = null; return; }
  }
}
function stopEdit() {
  if (!editor?.enabled) return;
  editor.enable(false); native.keyboard(false);
  $('m-editbar').hidden = true; $('m-bottom').hidden = !doc.adapter;
}
/** 위 줄. 처음 화면에서는 최근에 본 파일의 이름을 보인다 */
const title = () => { const name = doc.name || shelf.recent()?.name || APP_NAME; $('m-title-t').textContent = name; $('m-save').hidden = !doc.adapter?.dirty; keepCopy(doc); const n = shelf.list.length, c = $('m-count'); c.textContent = n; c.hidden = !n; $('m-docs').setAttribute('aria-label', `${name}, 열린 파일 ${n}개`); };
$('m-edit').onclick = startEdit;
$('m-done').onclick = stopEdit; edgeHint($('m-editbar').querySelector('.m-tools'));
let keysUp = true;
const keys = (up) => { keysUp = up; native.keyboard(up); };
const DO = {
  undo: () => editor.undo(), redo: () => editor.redo(), bold: () => editor.toggle('bold'), italic: () => editor.toggle('italic'), underline: () => editor.toggle('underline'),
  smaller: () => editor.growFont(-1), bigger: () => editor.growFont(1),
  left: () => editor.setPara({ alignment: 'left' }), center: () => editor.setPara({ alignment: 'center' }), right: () => editor.setPara({ alignment: 'right' }), justify: () => editor.setPara({ alignment: 'justify' }),
  paste: () => editor.clipboard('paste'), keys: () => keys(!keysUp),
};
$('m-editbar').addEventListener('pointerdown', (e) => { if (e.target.closest('[data-do]')) e.preventDefault(); }); // 단추를 눌러도 글 치던 자리를 잃지 않게
$('m-editbar').addEventListener('mousedown', (e) => { if (e.target.closest('[data-do]')) e.preventDefault(); });
$('m-editbar').addEventListener('click', (e) => { const b = e.target.closest('[data-do]'); if (b && editor?.enabled) { DO[b.dataset.do](); if (b.dataset.do !== 'keys') editor.focus(); } });
// 자판이 올라와 화면이 줄면 커서가 보이게
window.addEventListener('resize', () => { if (editor?.enabled) requestAnimationFrame(() => editor.paint(true)); });

const stem = () => doc.name.replace(/\.[^.]+$/, '');
/** 텍스트를 저장할 형식 */
const askTextExt = () => ask('저장 형식', doc.name, [['취소', null], ...(isMd(doc.name) ? [['텍스트 (TXT)', 'txt'], ['마크다운 (MD)', 'md', true]] : [['마크다운 (MD)', 'md'], ['텍스트 (TXT)', 'txt', true]])]);
/** 연 파일의 자리에 저장한다. 그럴 수 없는 파일(다른 앱이 읽기만 허락한 것, 새 문서)은 새 파일로 → 저장했나 */
async function save() {
  if (!(await settle())) return false;
  const a = doc.adapter, ext = a.defaultExt(); if (!canOver()) return saveCopy();
  const now = await lookAt(doc.over); if (now === 'gone') { doc.over = ''; return saveCopy(); }
  if (now === 'changed' || !doc.overAsked) {
    const pick = await ask(now === 'changed' ? '다른 앱에서 바뀐 파일' : '원래 파일에 저장', now === 'changed' ? `${doc.name}을(를) 연 뒤에 다른 앱에서 파일이 바뀌었습니다. 덮어쓰면 그 내용은 사라집니다.` : `${doc.name}에 고친 내용을 덮어씁니다. 고치기 전 내용은 남지 않습니다.`, [['취소', ''], ['덮어쓰기', 'over', 'danger'], ['새 파일로 저장', 'as', true]]);
    if (pick === 'as') return saveCopy(); if (pick !== 'over') return false;
  }
  return write(ext, async (bytes) => { await saveOver(bytes, doc.over); doc.overAsked = true; return { uri: doc.over, name: doc.name }; });
}
const canOver = () => !!doc.over && !!doc.adapter && doc.name.toLowerCase().endsWith(`.${doc.adapter.defaultExt()}`);
async function saveCopy() {
  if (!(await settle())) return false;
  const text = doc.kind === 'text', ext = text ? await askTextExt() : doc.adapter.defaultExt(); if (!ext) return false;
  return write(ext, (bytes) => native.saveAs(bytes, `${stem()}${doc.fresh || / \(고침\)$/.test(stem()) ? '' : ' (고침)'}.${ext}`));
}
/** HWP나 ODT를 새 HWPX 파일로 저장한다. 뒤이은 저장도 그 파일에 한다 */
async function saveHwpx() {
  if (!(await settle())) return;
  const a = doc.adapter; if (await write('hwpx', (bytes) => native.saveAs(bytes, `${stem()}.hwpx`))) { a.format = 'hwpx'; a.odt = null; title(); }
}
/** 문서를 만들어 다시 열어 보고 put으로 쓴다. put → 저장한 자리 { uri, name, kept } | true(자리를 모름) | false(그만둠) */
async function write(ext, put) {
  const a = doc.adapter, text = doc.kind === 'text';
  busy(true, '저장 중'); await paint();
  try {
    const edits = a.edits, bytes = await a.export(ext), v = a.verifyExport ? await a.verifyExport(bytes, ext) : { ok: true };
    busy(false);
    if (!v.ok && !(await ask('저장 결과 확인', `저장할 파일을 다시 열어 확인한 결과가 원본과 다릅니다. (${v.reason}) 저장하시겠습니까?`, [['취소', false], ['저장', true, true]]))) return false;
    busy(true, '저장 중'); const r = await put(bytes); busy(false); if (!r) return false;
    if (a.edits === edits) { a.dirty = false; dropCopy(a); }
    const at = r.uri && r.name?.toLowerCase().endsWith(`.${ext}`) ? r : null; // 새로 저장한 자리가 이 문서의 자리가 된다
    if (at && at.uri !== doc.over) { Object.assign(doc, { over: at.uri, overAsked: true, fresh: false, name: at.name, uri: at.kept ? at.uri : '' }); if (!doc.under) Object.assign(shelf.get(shelf.now), { name: doc.name, uri: doc.uri }); if (at.kept) addRecent(at.uri, at.name); }
    if (text) { if (!at) doc.name = `${stem()}.${ext}`; a.name = doc.name; } else if (at && a.name != null) a.name = doc.name;
    const note = text ? a.saved() : ''; if (text) pages.text.sync();
    title(); toast(note || '저장했습니다.'); return true;
  } catch (e) { console.error(e); toast(`저장하지 못했습니다.\n${errText(e)}`); return false; } finally { busy(false); }
}
async function shareDoc() {
  if (!(await settle())) return;
  const a = doc.adapter; busy(true, '보낼 파일 만드는 중'); await paint();
  try {
    const same = !a.dirty && a.bytes, ext = doc.kind === 'pdf' ? 'pdf' : same ? doc.name.split('.').pop() : a.defaultExt();
    await native.share(same || await a.export(ext), same ? doc.name : `${stem()}.${ext}`);
  } catch (e) { console.error(e); toast(`보내지 못했습니다.\n${errText(e)}`); } finally { busy(false); }
}

// ---------------- 도구 (PC와 같은 창) ----------------
const current = () => {
  const a = doc.adapter; if (!a || !PAGED.includes(doc.kind)) return null;
  const kind = doc.kind !== 'hwp' ? 'pdf' : /\.(hwpx|odt)$/i.test(doc.name) ? 'hwpx' : 'hwp';
  return { kind, ext: kind, name: doc.name.replace(/\.(docx|pptx|pptm|ppsx|ppsm|potx)$/i, '.pdf').replace(/\.odt$/i, '.hwpx'), path: null, current: true, dirty: !!a.dirty, activate: () => {},
    getBytes: async () => (doc.kind === 'word' || doc.kind === 'slides' ? a.build() : doc.kind === 'pdf' ? (a.locked ? a.sources[0].bytes : a.build()) : a.openPassword != null || a.odt ? a.doc.exportHwpx() : a.dirty ? a.export(a.defaultExt()) : a.bytes) };
};
const openForTool = async (bytes, name) => { const { initHwp, HwpAdapter } = await import('../hwp-doc.js'); await initHwp(); return HwpAdapter.open(bytes, name, null, { prepare: fonts }); };
const ctx = {
  current, openDocs: () => [current()].filter(Boolean), openHwp: openForTool, toPdf: (adapter, title) => pdfOf(adapter, title),
  openResult: (bytes, name) => openDoc({ name, bytes, dirty: true }), selectedPages: () => [], pageCount: () => doc.adapter?.pageCount() || 0,
  pageEdit: () => editPages(), notify: toast, status: () => {},
};
async function pdfOf(adapter, title, onPage) {
  const io = (await import('../convert/platform-io.js')).createIo({ openHwp: openForTool });
  try { return await io.adapterPdf(adapter, { dpi: 200, title, onPage }); } finally { await io.dispose(); }
}
async function runTool(id, files = null) {
  busy(true); try { await (await import('../tools/tools-panel.js')).openTool(id, files ? { ...ctx, files } : ctx); if (!files && !doc.adapter) pickNow(); } catch (e) { console.error(e); toast(`도구를 열지 못했습니다.\n${errText(e)}`); } finally { busy(false); }
}
/** 처음 화면에서 연 도구는 쓸 파일부터 고르게 한다. 파일 고르기를 그만두면 도구 창이 남는다 */
const pickNow = () => { const b = document.querySelector('.odc-backdrop [data-act="pick"], .odc-backdrop [data-act="add"], .odc-backdrop [data-act="files"]'); if (b && !b.closest('[hidden]')) b.click(); };
async function convertMany() {
  busy(true); try { (await import('../convert/convert-panel.js')).openConvertPanel({ openHwp: openForTool, openDocs: () => (doc.kind === 'hwp' ? [{ name: doc.name, path: null, bytes: doc.adapter.bytes, current: true, dirty: !!doc.adapter.dirty }] : []) }); if (!doc.adapter) pickNow(); } catch (e) { console.error(e); toast(errText(e)); } finally { busy(false); }
}
/** 지금 보는 한글 문서(고친 내용까지)를 PDF로 저장한다 */
async function saveAsPdf() {
  const a = doc.adapter; busy(true, 'PDF로 변환 중'); await paint();
  try {
    const bytes = await pdfOf(a, stem(), (i, n) => busy(true, n ? `PDF로 변환 중 ${i}/${n}쪽` : 'PDF로 변환 중'));
    busy(false); if (await native.saveAs(bytes, `${stem()}.pdf`)) toast('저장했습니다.');
  } catch (e) { console.error(e); toast(`PDF로 변환하지 못했습니다.\n${errText(e)}`); } finally { busy(false); }
}

/** 기기의 인쇄 창으로 보낸다. 쪽과 용지는 그 창에서 고른다 */
async function printDoc() {
  if (!(await settle())) return;
  const { kind, arc } = doc, a = doc.adapter; if (kind === 'text') { pages.text.print(arc); return; }
  busy(true, '인쇄 준비 중'); await paint();
  const tell = (i, n) => busy(true, n ? `인쇄 준비 중 ${i}/${n}쪽` : '인쇄 준비 중');
  try {
    let bytes, size;
    if (kind === 'hwp') { bytes = await pdfOf(a, stem(), tell); size = a.pageSize(0); }
    else {
      const from = kind === 'sheet' ? await pages.sheet.pages(arc, tell) : a, src = await (await import('../pdf/print.js')).printSource(from), { sheetsPdf } = await import('../print/sheets-pdf.js'); size = src.pageSize(0);
      try {
        const MM = 25.4 / 96, sheets = Array.from({ length: src.pageCount() }, (_, i) => { const s = src.pageSize(i); return { w: s.width * MM, h: s.height * MM, cells: [{ page: i }] }; });
        bytes = await sheetsPdf(sheets, async (i, e) => { const c = el('div', { className: 'pr-cell' }); c.style.cssText = `left:0mm;top:0mm;width:${sheets[i].w}mm;height:${sheets[i].h}mm`; e.append(c); await src.renderPage(i, c); }, { title: stem(), onPage: tell });
      } finally { src.dispose?.(); }
    }
    await printPdf(bytes, stem(), size.width * 25.4 / 96, size.height * 25.4 / 96);
  } catch (e) { console.error(e); toast(`인쇄하지 못했습니다.\n${errText(e)}`); } finally { busy(false); }
}

// ---------------- 더 보기 ----------------
/** 아래에서 올라오는 할 일 목록. groups: [[그림, 이름, 할 일] …] 묶음들 */
async function chooser(groups) {
  const run = await sheet((d, close) => {
    for (const g of groups.map((x) => x.filter(Boolean)).filter((x) => x.length)) d.append(el('div', { className: 'm-card' }, ...g.map(([art, t, f]) => { const b = el('button', { type: 'button', className: 'm-row', onclick: () => close(f) }, el('b', { textContent: t })); b.insertAdjacentHTML('afterbegin', icon(art, 24)); return b; })));
  });
  if (run) setTimeout(run, 60); // 창이 닫힌 뒤에
}
/** 문서로 할 일: 바꾸기, 쪽 다루기 */
$('m-do').onclick = () => {
  const kind = doc.kind, hwp = kind === 'hwp', pdf = kind === 'pdf';
  chooser([[
    hwp && !doc.adapter.readOnlyReason && ['topdf', 'PDF로 저장', saveAsPdf],
    pdf && ['pages', '페이지 편집', editPages],
    !hwp && ['pdf2img', pdf ? 'PDF → 이미지' : '이미지로 변환', () => runTool('pdf2img')],
    !hwp && ['pdf2hwp', pdf ? 'PDF → 한글·워드 (실험)' : '한글·워드로 변환 (실험)', () => runTool('pdf2hwp')],
    kind !== 'slides' && ['shrink', '용량 줄이기', () => runTool('shrink')],
    pdf && ['lock', 'PDF 암호 설정', () => runTool('encrypt')],
    pdf && ['merge', 'PDF 합치기', () => runTool('merge')],
  ]]);
};
$('m-more').onclick = () => {
  if (!doc.kind) { chooser([[['open', '파일 열기', () => native.pick()], ['remove', '모두 닫기', closeAll]]]); return; }
  const kind = doc.kind, hwp = kind === 'hwp', paged = PAGED.includes(kind), media = kind === 'media', item = doc.arc?.item, tool = media && mediaTool(item);
  chooser([[
    (hwp || pdfEdited() || (['sheet', 'text'].includes(kind) && doc.adapter)) && ['save', '다른 이름으로 저장', saveCopy],
    hwp && !doc.adapter.readOnlyReason && doc.adapter.defaultExt() !== 'hwpx' && ['save', 'HWPX로 저장', saveHwpx],
    (paged || doc.adapter) && window.duruPrint && ['print', '인쇄', printDoc],
    (paged || doc.adapter) && ['export', '보내기', shareDoc],
    media && ['export', '보내기', () => shareMedia(item, native).catch((e) => toast(errText(e)))],
    tool && [tool.icon || 'shelf', tool.label, () => mediaHost.tool(tool.id, [item])],
  ], [
    paged && [atFit() ? 'zoomin' : 'fitwidth', atFit() ? '크게 보기' : '폭 맞춤', () => zoomTo(atFit() ? viewer.widthScale * 1.6 : 0)],
    hwp && ['keys', recorder ? '자판 입력 로그 끝내기' : '자판 입력 로그 남기기', toggleRecord],
    ['stats', '오류 로그', showLog],
  ]]);
};
$('m-save').onclick = () => save();

// ---------------- PDF 페이지 편집 ----------------
const pdfEdited = () => doc.kind === 'pdf' && !!doc.adapter?.dirty;
/** 쪽을 펼쳐 놓고 고른 쪽을 돌리고, 옮기고, 지우고, 따로 저장한다. 하는 일은 PC와 같은 쪽 목록(src/page-list.js)이 맡는다 */
async function editPages() {
  const a = doc.adapter; if (a.locked) { toast(a.locked); return; }
  const { pagePick } = await import('../ui/page-pick.js'), picked = new Set();
  const src = () => ({ count: a.pageCount(), size: (i) => a.pageSize(i), draw: (i, c, w) => a.renderThumb(i, c, w) });
  const pick = pagePick({ src: src(), picked }); let win = null, touched = false;
  /** 고친 뒤: 고른 쪽은 keep으로 다시 잡는다 */
  const after = (keep) => { touched = true; picked.clear(); for (const i of keep) picked.add(i); win.again(src()); title(); };
  const move = (list, by) => { // 고른 쪽들을 한 칸씩 앞이나 뒤로
    const set = new Set(list), order = [...a.entries.keys()], at = (k) => set.has(order[k]);
    if (by < 0) { for (let k = 1; k < order.length; k++) if (at(k) && !at(k - 1)) [order[k - 1], order[k]] = [order[k], order[k - 1]]; } else for (let k = order.length - 2; k >= 0; k--) if (at(k) && !at(k + 1)) [order[k + 1], order[k]] = [order[k], order[k + 1]];
    const was = a.entries; a.change(() => { a.entries = order.map((i) => was[i]); }); after(order.flatMap((i, k) => (set.has(i) ? [k] : [])));
  };
  win = pick.full({ title: '페이지 편집', acts: [
    { label: '되돌리기', icon: 'undo', off: () => !a.canUndo, run: () => { a.undo(); after([]); } },
    { label: '돌리기', icon: 'rotr', run: (l) => { a.rotate(l, 90); after(l); } },
    { label: '앞으로', icon: 'prev', run: (l) => move(l, -1) },
    { label: '뒤로', icon: 'next', run: (l) => move(l, 1) },
    { label: '따로 저장', icon: 'extract', run: async (l) => { busy(true, '새 PDF 만드는 중'); await paint(); try { if (await native.saveAs(await a.build(l), `${stem()}_${l.length}페이지.pdf`)) toast('저장했습니다.'); } catch (e) { console.error(e); toast(errText(e)); } finally { busy(false); } } },
    { label: '지우기', icon: 'del', danger: true, off: (p) => !p.size || p.size >= a.pageCount(), run: (l) => { a.remove(l); after([]); } },
  ] });
  win.onclose(() => { pick.dispose(); if (!touched || doc.adapter !== a) return; viewer.rebuild(); viewer.setZoom('fit'); viewer.goTo(Math.min(viewer.current, a.pageCount() - 1), false); $('m-all').textContent = `/ ${a.pageCount()}쪽`; title(); });
}
const about = async () => { if (await ask(`${APP_NAME}${native.device().app ? ` ${native.device().app}` : ''}`, `오픈소스 파일 오프너\n\n만든 사람: gomgom\n문의: help@openduru.com\n라이선스: MIT\n\n${CREDITS()}\n\n${LEGAL()}`, [['오픈소스 고지', 'more'], ['닫기', true, true]]) === 'more') showNotices(); };
async function showNotices() {
  const text = await fetch('licenses.txt').then((r) => r.text(), () => '고지 파일을 읽지 못했습니다.');
  return sheet((d, close) => d.append(el('h2', { textContent: '오픈소스 고지' }), el('pre', { className: 'can-pick', textContent: text.replace(/^\uFEFF/, '') }), acts(['닫기', () => close(), true])));
}
function showLog() {
  const text = report(native.device(), `${innerWidth}×${innerHeight} (${devicePixelRatio}배)`);
  return sheet((d, close) => d.append(el('h2', { textContent: '오류 로그' }), el('p', { textContent: '파일 이름과 내용은 들어 있지 않습니다.' }), el('pre', { className: 'can-pick', textContent: text }), acts(['비우기', () => { clearTrials(); close(); }, 'danger'], ['닫기', () => close()], ['보내기', () => { native.shareText(text); }, true])));
}
function toggleRecord() {
  if (!recorder) { if (!editor?.enabled) startEdit().then(() => { recorder = recordInput(editor.ta); }); else recorder = recordInput(editor.ta); toast('자판 입력 로그를 남깁니다.'); return; }
  const text = recorder.stop(); recorder = null;
  sheet((d, close) => d.append(el('h2', { textContent: '자판 입력 로그' }), el('p', { textContent: '입력한 글자가 들어 있습니다. 보내기 전에 확인하십시오.' }), el('pre', { textContent: text || '기록 없음' }), acts(['닫기', () => close()], ['보내기', () => native.shareText(text), true])));
}

// ---------------- 처음 화면 ----------------
const RECENT = 'openduru.mobile.recent';
const recent = () => { try { return JSON.parse(localStorage.getItem(RECENT)) || []; } catch { return []; } };
const saveRecent = (l) => { try { localStorage.setItem(RECENT, JSON.stringify(l)); } catch { /* 저장 못 함 */ } };
function addRecent(uri, name) { const l = [{ uri, name }, ...recent().filter((r) => r.uri !== uri)]; for (const r of l.splice(20)) native.forget(r.uri); saveRecent(l); }
function dropRecent(uri) { saveRecent(recent().filter((r) => r.uri !== uri)); native.forget(uri); forgetRead(uri); showRecent(); }
let allRecent = false;
const kindOf = (name) => (isArchive(name) ? formatOf(name) : isSheet(name) || isSlides(name) || isMedia(name) ? name.split('.').pop() : /\.(hwpx|odt|pdf|docx|txt|md|markdown)$/i.exec(name)?.[1] || 'hwp').toUpperCase();
function showRecent() {
  const l = recent(), some = allRecent ? l : l.slice(0, 5); $('m-recent-no').hidden = !!l.length; $('m-recent-clear').hidden = !l.length; $('m-recent-all').hidden = l.length <= some.length;
  $('m-recent').replaceChildren(...some.map((r) => {
    const open = el('button', { type: 'button', className: 'm-doc', onclick: () => native.openAgain(r.uri) });
    open.innerHTML = kindIcon(kindOf(r.name)); open.append(el('span', { textContent: r.name }));
    const x = el('button', { type: 'button', className: 'm-ic', textContent: '×', onclick: () => dropRecent(r.uri) }); x.setAttribute('aria-label', `${r.name} 목록에서 빼기`);
    return el('li', {}, open, x);
  }));
}
$('m-recent-clear').onclick = async () => {
  if (!(await ask('목록 지우기', '최근 문서 목록을 모두 지우시겠습니까? 파일은 지워지지 않습니다.', [['취소', false], ['목록 지우기', true, true]]))) return;
  for (const r of recent()) native.forget(r.uri); forgetRead(); saveRecent([]); allRecent = false; showRecent();
};
$('m-recent-all').onclick = () => { allRecent = true; showRecent(); };
/** 새로 만들어 연다. make() → { name, bytes }. edit: 바로 글을 칠 수 있게 */
async function openNew(make, edit) {
  busy(true); await paint();
  try { if (await openDoc({ ...(await make()), fresh: true }) && edit) await startEdit(); } catch (e) { console.error(e); toast(errText(e)); } finally { busy(false); }
}
$('m-open').onclick = () => { native.pick(); if (!isAndroid()) import('../hwp-doc.js').then((m) => m.initHwp()).catch(() => {}); }; // 웹: 파일을 고르는 동안 한글 엔진을 받아 둔다
const newText = (ext) => openNew(async () => ({ name: `새 문서.${ext}`, bytes: new Uint8Array(0) }));
$('m-new').onclick = () => chooser([[['newdoc', '한글 문서', newDoc], ['table', '엑셀', () => openNew(async () => ({ name: '새 문서.xlsx', bytes: await (await import('../blank-office.js')).blankSheet() }))], ['textedit', '텍스트', () => newText('txt')], ['heads', '마크다운', () => newText('md')]]]);
const newDoc = () => openNew(async () => ({ name: '새 문서.hwpx', bytes: await (await import('../sample.js')).makeBlank('hwpx') }), true);
$('m-topdf').onclick = convertMany; $('m-media').onclick = () => native.pickMedia();
$('m-madang').onclick = async () => {
  const { READY: TEMPLATES, buildTemplate } = await import('../edit/madang.js');
  const t = await sheet((d, close) => {
    d.append(el('h2', { textContent: '문서마당' })); if (!TEMPLATES.length) d.append(el('p', { textContent: '서식은 준비 중입니다.' }));
    for (const g of new Set(TEMPLATES.map((x) => x.group))) d.append(el('h3', { textContent: g }), ...TEMPLATES.filter((x) => x.group === g).map((x) => el('button', { type: 'button', className: 'm-row', onclick: () => close(x) }, el('b', { textContent: x.name }), el('small', { textContent: x.desc }))));
  });
  if (t) openNew(async () => {
    const [{ HwpDocument }, { initHwp }, { makeBlank }] = await Promise.all([import('@rhwp/core'), import('../hwp-doc.js'), import('../sample.js')]);
    await initHwp(); return { name: `${t.name.replace(/[\\/:*?"<>|]/g, ' ')}.hwpx`, bytes: buildTemplate(HwpDocument, t, await makeBlank('hwpx')) };
  });
};
const pickOne = (name, all, now) => sheet((d, close) => d.append(el('h2', { textContent: name }), ...Object.entries(all).map(([k, t]) => { const b = el('button', { type: 'button', className: 'm-row', onclick: () => close(k) }, el('b', { textContent: t })); b.setAttribute('aria-pressed', String(k === now)); return b; })));
const LOOKS = { system: '기기 설정대로', light: '밝게', dark: '어둡게' };
const LANGS = { auto: '기기 설정대로', ko: '한국어', en: 'English' };
const menu = () => { const run = (id) => (id.startsWith('tool:') ? runTool(id.slice(5)) : GO[id]()); drawMenu($('m-menu'), run); drawMenu($('m-app'), run, { look: LOOKS[look()], lang: LANGS[pickedLang()], back: BACKS[backNow()] }, APP); };
/** 처음 화면의 아래 단추: 홈, 도구, 설정 */
let tab = 'home';
function openTab(id) {
  tab = id; for (const t of ['home', 'tools', 'app']) $(`m-tab-${t}`).hidden = t !== id;
  for (const b of $('m-nav').children) if (b.dataset.tab === id) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  $('viewer').scrollTop = 0; sync();
}
$('m-nav').onclick = (e) => { const b = e.target.closest('[data-tab]'); if (b) openTab(b.dataset.tab); };
const GO = {
  convert: convertMany, open: () => native.pick(), media: () => native.pickMedia(), log: showLog, about,
  sample: () => openNew(async () => ({ name: `${APP_NAME} 예제.hwp`, bytes: await (await import('../sample.js')).makeSampleHwp() })),
  back: async () => { const v = await pickOne('뒤로 가기로 문서 닫기', BACKS, backNow()); if (v) { localStorage.setItem(BACK, v); menu(); } },
  look: async () => { const v = await pickOne('화면 테마', LOOKS, look()); if (v) { localStorage.setItem(LOOK, v); theme(); menu(); } },
  lang: async () => { const v = await pickOne('언어 (Language)', LANGS, pickedLang()); if (!v || v === pickedLang()) return; setLang(v); if (doc.adapter) { menu(); toast('앱을 다시 켜면 바뀝니다.'); } else location.reload(); },
};
menu();

const native = setupNative({
  say: (t) => toast(t),
  stop: $('m-busy-stop'), opening: () => busy(true), stopped: () => busy(false),
  open: openDoc,
  media: async (files, missed) => { busy(false); if (files.length) await openMedia(files.map(mediaItem)); if (missed) toast(`${missed}개를 읽지 못했습니다.`); },
  failed: ({ name, uri, why }) => { console.warn('열기', why); busy(false); if (uri && recent().some((r) => r.uri === uri)) { dropRecent(uri); toast(`${name ? `${name} ` : ''}파일을 열지 못했습니다. 옮겼거나 지웠을 수 있습니다.`); } else toast('파일을 열지 못했습니다. 기기에 저장한 뒤 다시 여십시오.'); },
});
setupHost({ say: toast });
hear.make = () => $('m-new').click(); // 앱 그림을 길게 눌러 '새 문서'
setupTouch({
  viewer, editing: () => !!editor?.enabled, floor: () => least(viewer), onZoom: zoomTo, onPress: () => keys(true),
  how: (e) => editHow(editor, e, viewer.pagesEl),
  onTap: (kind, x, y) => {
    if (!doc.adapter) return;
    if (kind === 'double') { zoomTo(atFit() ? Math.min(5, viewer.widthScale * 2) : 0, { x, y }); return; }
    if ($('m-findbar').hidden) { wideView(!document.body.classList.contains('m-wide')); }
  },
});
$('viewer').addEventListener('scroll', evictSoon, { passive: true });
setupSlider(viewer); setupNumberBoxes();
document.addEventListener('visibilitychange', () => { away(document.hidden); if (document.hidden) { keepNow(); keepPlace(); } });

const was = ended(native.lastGone(), takeLive(), native.lastExit()); if (was) { addTrial(was.trial); if (was.tell) toast(was.tell, 6000); }
show('home'); showRecent();
document.body.dataset.ready = isAndroid() ? 'app' : 'web'; document.documentElement.classList.add('on'); requestAnimationFrame(() => requestAnimationFrame(theme)); // 시작 화면을 걷는다(mobile.html)
await offerLeft().catch((e) => console.error('복구 사본', e)); // 다른 앱이 건넨 파일은 답을 들은 뒤에 연다
native.ready();
