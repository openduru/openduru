import './polyfills.js';
import { holdCtrlWheel } from './ui/wheel.js';
import { either, pickedLang, setLang } from './i18n/index.js';
import { findAll, replaceHits, hasCond, toRegex } from './edit/find-ops.js';
import { formatFields, toChange } from './edit/find-format.js';
import { PageViewer } from './viewer.js';
import { setupMyTools, cleanTools } from './ui/my-tools.js';
import { cannotOpen, dropPlan, outing } from './drop.js';
import { isArchive, formatOf } from './archive/names.js';
import { archiveOptions } from './archive/options.js';
import { isSheet } from './sheet/names.js';
import { isMd, isText } from './text/names.js';
import { extOf, groupOf, formatOn, setFormat, cleanFormats, onlyFilters, openFilters, openExts, linkedExts, hideOff } from './formats.js';
import { isSlides } from './slides/names.js';
import { isMedia, neighbours } from './media/formats.js';
import { isSub } from './media/subs.js';
import * as webFiles from './web/files.js';
import { openLink } from './web/link.js';
import { readPath, sizeText, saveBytes, isApp, deskApp, isTouch, pickOpenPaths, pickSavePath, writeToPath, writeNew, writeOver, downloadBytes, keepBeside, samePath, fingerprint, changedOutside, readBlob, diskWhy } from './platform.js';
import { openConvertPanel, askDistributed, askChoice } from './convert/convert-panel.js';
import { hwpFlags } from './convert/hwp-flags.js';
import { copyOf, recoverNow, recoveryBoxed, scheduleRecovery, stopRecovery, findRecovery, dropRecovery, writeRecovery, newKey, copyKey, listRecovery, recoveryIdle } from './recovery.js';
import { registerFontFiles, loadLocalFonts, loadDirFonts, dirLoadedNames, substitutedNames } from './fonts.js';
import { applyIcons, icon, kindIcon } from './ui/icons.js';
import { markSvg } from './ui/brand-mark.js';
import { drawKind, kindOf } from './ui/ribbon-kinds.js';
import { setupToolKeys } from './ui/tool-keys.js';
import { movedTo, onBar, recentOrder, setupTabDrag, takeBlank } from './ui/tab-order.js';
import { setupRibbonFold } from './ui/ribbon-fold.js';
import { setupPdfMarks } from './pdf/marks-ui.js';
import { setupPdfPages } from './pdf-pages.js';
import { createKeyHandler, isBrowserKey } from './ui/keys.js';
import { toolGroups } from './tools/tool-list.js';
import { PageViewer as SplitViewer } from './viewer.js';
import { setupEditing } from './edit/edit-ui.js';
import { forgetPlaces } from './edit/place-store.js';
import { keepRead, readAt } from './ui/read-place.js';
import { marks } from './ui/marks.js';
import { setupRuler } from './ui/ruler.js';
import { setupToTop } from './ui/to-top.js';
import { setupViewTools } from './ui/view-tools.js';
import { CREDITS, LEGAL } from './ui/credits.js';
import { fontNote, HAMCHOROM_URL } from './ui/font-note.js';
import { setupTaskPane } from './ui/task-pane.js';
import { moveSection } from './edit/outline-ops.js';
import { setupNumberBoxes } from './ui/number-box.js';
import { setupTips } from './ui/tip.js';
import { setupLinePicks } from './ui/line-pick.js';
import { keyText, setupKeyText } from './ui/key-text.js';
import { troubleText, watchTrouble } from './ui/trouble.js';
import './ui/number-box.css';
import './ui/line-pick.css';
import { APP_NAME, TAGLINE, applyAppName } from './app-name.js';
import { closeWindow, homeHere, onMine, routeBytes, routePaths, sendRules, startWindow, takeBytes, tellTabs, winKind } from './ui/windows.js';

const $ = (id) => document.getElementById(id);
setupNumberBoxes();
setupTips();
setupLinePicks();
setupKeyText();
const state = { adapter: null, kind: null, name: '', path: null, bytes: null };
// 개발자 도구에서 살펴보기용 (예: __openduru.adapter.pageCount())
window.__openduru = state;
watchTrouble(() => state.kind || activeTab?.kind);
// 화면 곳곳에서 쓰는 상태(함수보다 먼저 만들어 둔다)
const split = { tab: null, viewer: null, syncing: false }; // 나란히 보기
let tocToken = 0; // 목차 탐색
let tocItems = [];
let ribbonNow = 'home'; // 도구 모음에서 보이는 탭

const viewer = new PageViewer($('viewer'), $('pages'), {
  onPageChange: (i) => {
    $('page-input').value = i + 1;
    document.querySelectorAll('.thumb.current').forEach((t) => t.classList.remove('current'));
    const t = document.querySelector(`.thumb[data-index="${i}"]`);
    if (t) { t.classList.add('current'); t.scrollIntoView({ block: 'nearest' }); }
    markTocForPage(i);
    if (split.tab && $('split-sync').checked && !split.syncing) { split.syncing = true; split.viewer.goTo(i, false); setTimeout(() => { split.syncing = false; }, 80); }
  },
});
const toTop = setupToTop({ scroll: $('viewer'), box: $('docs'), open: () => !!state.adapter, still: () => viewer.animate === false });

// ---------------- 설정 (테마, 쪽 이동 애니메이션) ----------------
const SETTINGS_KEY = 'openduru.settings';
// 글자 픽셀 맞춤(snapMode): auto = 쪽 배율 100% 이하에서만 맞춤(125% 모니터에서 쪽 100%는 켠 쪽, 125%는 끈 쪽이 낫다는 비교 결과)
const settings = { theme: 'system', animate: true, snapMode: 'auto', hwpxOffer: true, fontDirOn: false, fontDir: '', ribbonCollapsed: false, thumbs: true, substFonts: true };
try { Object.assign(settings, JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')); } catch { /* 처음 */ }
const darkQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
function applySettings() {
  const dark = settings.theme === 'dark' || (settings.theme === 'system' && !!darkQuery?.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'; if (document.documentElement.classList.contains('on')) window.DuruAndroid?.useDark?.(dark);
  // 창 제목 표시줄도 같이(시스템을 고르면 운영체제를 따른다)
  try { window.__TAURI__?.window?.getCurrentWindow?.().setTheme?.(settings.theme === 'system' ? null : settings.theme)?.catch?.(() => {}); } catch { /* 웹 */ }
  viewer.animate = settings.animate !== false;
  import('./hwp-doc.js').then(({ HwpAdapter }) => {
    const want = ['auto', 'on', 'off'].includes(settings.snapMode) ? settings.snapMode : 'auto';
    if (HwpAdapter.snapMode !== want) { HwpAdapter.snapMode = want; if (state.kind === 'hwp') viewer.invalidate(); }
  });
}
function saveSettings() { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch { /* 저장 못 함 */ } }
// 창이 여럿이면 다른 창에서 바꾼 설정을 따라간다. 따라가지 않으면 이 창이 저장할 때 그 설정을 되돌린다
window.addEventListener('storage', (e) => {
  if (e.key === RECENT_KEY && activeTab?.kind === 'home') renderRecent();
  if (e.key !== SETTINGS_KEY || !e.newValue) return;
  let now; try { now = JSON.parse(e.newValue); } catch { return; }
  const formats = JSON.stringify(settings.formats);
  for (const k of Object.keys(settings)) if (!(k in now)) delete settings[k];
  Object.assign(settings, now); applySettings(); settingsPage?.refresh();
  if (JSON.stringify(settings.formats) !== formats) applyFormats();
});
darkQuery?.addEventListener?.('change', () => { if (settings.theme === 'system') applySettings(); });
applySettings();
// 내 글꼴 폴더: 기본 꺼짐. 켤 때 폴더를 고르고 사용권 안내를 보여 준다.
delete settings.hancomFonts;
async function pickFontDir() {
  const d = window.__TAURI__?.dialog;
  if (!d?.open) { notify('내 글꼴 폴더는 설치한 앱에서만 쓸 수 있습니다.'); return null; }
  const dir = await d.open({ directory: true, multiple: false, title: '글꼴 폴더 고르기' });
  return typeof dir === 'string' ? dir : null;
}
async function enableFontDir(dir) {
  const a = await askChoice({
    title: '내 글꼴 폴더 쓰기',
    text: '고른 폴더의 글꼴을 화면 표시에만 씁니다. 글꼴 사용권을 지킬 책임은 사용자에게 있습니다.',
    buttons: [{ a: 'cancel', label: '취소' }, { a: 'ok', label: '확인하고 켜기', primary: true }],
  });
  if (a !== 'ok') return false;
  settings.fontDir = dir; settings.fontDirOn = true; saveSettings();
  dirTry = null; checkFonts();
  return true;
}
/** 새 문서의 편집 용지를 정한다. 처음 값과 같으면 지운다 */
async function pickNewPage() {
  const [{ blankPage }, { pageDialog, paperOf }, m] = await Promise.all([import('./sample.js'), import('./edit/page-dialogs.js'), import('./edit/hwp-dialog.js')]);
  const base = await blankPage(), r = await pageDialog((t, body, o) => m.openDialog({ focus: () => settingsPage?.focus() }, t, body, { ...o, side: `<button type="button" data-first>처음 값으로</button>`, onOpen: (form) => { o.onOpen(form); form.querySelector('[data-first]').onclick = () => { delete settings.newPage; delete settings.newPageNote; saveSettings(); form.querySelector('[data-a=cancel]').click(); settingsPage?.refresh?.(); }; } }), { ...base, ...settings.newPage }, false, false, { title: '새 문서의 편집 용지', scope: false });
  if (!r) return;
  const v = { ...settings.newPage, ...r.props }, name = paperOf({ ...base, ...v });
  settings.newPage = v; settings.newPageNote = `${name === 'custom' ? '사용자 정의 용지' : name} ${({ ...base, ...v }).landscape ? either('가로', 'Landscape') : either('세로', 'Portrait')}`;
  saveSettings(); settingsPage?.refresh?.();
}
/** 설정값: 'show.ruler'처럼 점으로 이은 이름은 묶음 안의 값 */
function getSetting(key) {
  if (key.startsWith('show.')) return shows(key.slice(5));
  if (key === 'columns') return viewer.columns;
  if (key === 'lang') return pickedLang();
  if (key === 'fontDirOn') return settings.fontDirOn === true && !!settings.fontDir;
  const v = key.split('.').reduce((o, k) => o?.[k], settings);
  return v ?? settingBase(key);
}
// 값을 바꾼 뒤 화면에 바로 할 일. 없으면 저장만 한다
const effects = {
  theme: () => applySettings(), animate: () => applySettings(), snapMode: () => applySettings(),
  ribbonCollapsed: (v) => setRibbonCollapsed(v), thumbs: (v) => setThumbs(v),
  columns: (v) => { viewer.setColumns(v); settings.columns = viewer.columns; delete settings.spread; $('sel-columns').value = String(viewer.columns); },
  ctrlTab: () => applyMarks(), insertOnly: () => applyMarks(),
  ...Object.fromEntries(['mode', 'live', 'quick', 'words', 'space', 'spell', 'word', 'punct', 'loan', 'repeat', 'refine', 'official'].map((k) => [`spell.${k}`, () => editing.spell.settings(`spell.${k}`)])),
  formats: () => applyFormats(),
  'win.many': () => sendWinRules(), 'win.kinds': () => sendWinRules(),
  ...Object.fromEntries(['menu', 'group', 'unpack', 'items'].map((k) => [`archive.${k}`, () => applyShell()])),
  substFonts: (v) => status(v ? '새로 여는 문서부터 무료 대체 글꼴을 씁니다' : '새로 여는 문서부터 무료 대체 글꼴을 쓰지 않습니다'),
};
const winRules = () => [settings.win?.many !== false, settings.win?.kinds !== false], sendWinRules = () => sendRules(...winRules());
async function setSetting(key, v) {
  if (key === 'fontDirOn' && v) { const dir = settings.fontDir || await pickFontDir(); if (dir) await enableFontDir(dir); return; }
  if (key === 'spell.mode' && v === 'big' && !(await (await import('./spell/model.js')).offerModel({ askChoice, notify }))) return;
  if (key.startsWith('show.')) { setMark(key.slice(5), v); return; }
  if (key === 'lang') { setLang(v); status('앱을 다시 켜면 언어가 바뀝니다'); return; }
  const path = key.split('.'), last = path.pop();
  let o = settings; for (const k of path) o = o[k] = { ...o[k] };
  o[last] = key.startsWith('imageExport.') ? Number(v) : v;
  effects[key]?.(v);
  saveSettings();
}
/** 꺼 둔 기능의 도구를 감추고, 열기 창에 보이는 확장자를 맞춘다 */
function applyFormats() {
  hideOff(document, settings.formats);
  $('file-input').accept = openExts(settings.formats).map((e) => `.${e}`).join(',');
  applyShell();
}
/** 탐색기의 연결 프로그램과 오른쪽 단추 메뉴를 설정에 맞춘다(윈도우 앱). 잇달아 바꾸면 한 번만 한다 */
let shellTimer = 0, shellSaid = null;
function applyShell() {
  if (!isApp() || !/Windows/.test(navigator.userAgent)) return;
  const o = archiveOptions(settings.archive), config = { exts: linkedExts(settings.formats), archive: formatOn('archive', settings.formats), menu: o.menu, group: o.group, items: o.items, unpack: o.unpack }, text = JSON.stringify(config);
  clearTimeout(shellTimer);
  // 켤 때는 지난번과 같으면 하지 않는다(설치 프로그램이 이미 등록했다)
  shellTimer = setTimeout(() => { if (text === (shellSaid ??= localStorage.getItem('openduru.shell') || '')) return; window.__TAURI__.core.invoke('shell_apply', { config }).then(() => { shellSaid = text; localStorage.setItem('openduru.shell', text); }).catch((e) => notify(`탐색기 메뉴를 바꾸지 못했습니다.\n${fmtErr(e)}`)); }, 600);
}
let settingsPage = null, settingBase = () => undefined;
/** 설정은 문서처럼 탭으로 연다 */
let settingsAt = null;
function openSettings(section = null) {
  settingsAt = typeof section === 'string' ? section : null;
  const had = tabs.find((t) => t.kind === 'settings');
  if (had) { if (activeTab === had) { if (!isTouch()) settingsPage?.focus(); if (settingsAt) settingsPage?.go(settingsAt); } else activateTab(had); return; }
  saveTabView();
  const tab = { id: ++tabSeq, adapter: null, kind: 'settings', name: '설정', path: null, bytes: null, view: null };
  tabs.push(tab);
  activateTab(tab);
}
async function showSettings(tab) {
  showWelcome();
  $('welcome').hidden = true; $('settings-page').hidden = false;
  setWindowTitle(`설정 - ${APP_NAME}`);
  if (!settingsPage) {
    const m = await import('./ui/settings-page.js');
    settingBase = m.baseOf;
    settingsPage ||= m.setupSettingsPage({
      box: $('settings-page'), get: (k) => (k === 'fontDir' ? settings.fontDir : getSetting(k)), set: setSetting,
      notes: { myTools: () => { const t = cleanTools(settings.myTools), n = Object.keys(t.keys).length; return t.bar.length || n ? `내 도구 ${t.bar.length}개, 내 글쇠 ${n}개` : ''; }, newPage: () => settings.newPageNote || 'A4 세로, 처음 여백', alsoDir: () => (settings.save?.alsoDir ? `고른 폴더: ${settings.save.alsoDir}` : '문서와 같은 폴더'), fontDir: () => (settings.fontDir ? `고른 폴더: ${settings.fontDir}` : ''), display: () => { const dpr = window.devicePixelRatio || 1; return `지금 ${Math.round(dpr * 100)}% (devicePixelRatio ${Math.round(dpr * 1000) / 1000})`; } },
      acts: { getApp: () => openUrl('https://openduru.com/#download'), newPage: pickNewPage, alsoDir: pickAlsoDir, spellModel: removeSpellModel, fontDir: async () => { const dir = await pickFontDir(); if (dir) await enableFontDir(dir); }, fontFiles: () => $('font-input').click(), about: () => showAbout(), notices: () => showNotices(), keyList: () => showShortcuts(), myTools: () => myTools.choose(), saveSet: saveSettingsFile, loadSet: loadSettingsFile, resetSet: resetSettings },
    });
  }
  settingsPage.refresh();
  if (activeTab === tab && !isTouch()) settingsPage.focus(); // 태블릿에서는 찾기 칸을 잡으면 자판이 올라온다
  if (settingsAt) settingsPage.go(settingsAt);
  settingsAt = null;
}
async function saveSettingsFile() {
  const { settingsToFile } = await import('./ui/settings-file.js');
  if (await saveBytes(settingsToFile(settings), `${APP_NAME} 설정.json`)) notify('설정을 파일로 저장했습니다.');
}
async function loadSettingsFile() {
  const [{ settingsFromFile, fits }, { SETTINGS }, { pickFiles }] = await Promise.all([import('./ui/settings-file.js'), import('./ui/settings-page.js'), import('./tools/tools-panel.js')]);
  const [f] = await pickFiles({ exts: ['json'], multiple: false, title: '설정 파일 고르기', label: `${APP_NAME} 설정` });
  if (!f) return;
  let got; try { got = settingsFromFile(f.bytes); } catch (e) { notify(e.message); return; }
  if ((await askChoice({ title: '설정 파일 불러오기', text: '지금 설정과 내가 만든 목록이 파일의 것으로 바뀝니다. 계속하시겠습니까?', buttons: [{ a: 'no', label: '취소' }, { a: 'ok', label: '불러오기', danger: true }] })) !== 'ok') return;
  for (const i of SETTINGS.flatMap((g) => g.items)) {
    if (!i.key || i.key === 'fontDirOn' || (i.key === 'spell.mode' && !isApp())) continue;
    const v = i.key === 'columns' ? got.settings.columns ?? (got.settings.spread ? 2 : 'auto') : i.key.split('.').reduce((o, k) => o?.[k], got.settings);
    const next = v !== undefined && fits(i, v) ? v : i.base;
    if (String(next) !== String(getSetting(i.key))) await setSetting(i.key, ['check', 'words', 'lines'].includes(i.kind) ? next : String(next));
  }
  const p = got.settings.newPage, ok = p && typeof p === 'object' && Object.values(p).every((v) => typeof v === 'number' || typeof v === 'boolean');
  if (ok) { settings.newPage = p; settings.newPageNote = '파일에서 가져온 용지입니다.'; }
  settings.myTools = cleanTools(got.settings.myTools); saveSettings();
  await setSetting('formats', cleanFormats(got.settings.formats)); await setSetting('archive.items', archiveOptions(got.settings.archive).items);
  for (const [k, v] of Object.entries(got.more)) try { localStorage.setItem(k, v); } catch { /* 저장 못 함 */ }
  myTools.draw(); settingsPage?.refresh(); notify('설정을 불러왔습니다.');
}
async function resetSettings() {
  if ((await askChoice({ title: '모든 설정을 처음으로', text: '내 낱말과 내가 만든 목록을 뺀 설정을 처음 값으로 돌리시겠습니까?', buttons: [{ a: 'no', label: '취소' }, { a: 'ok', label: '처음으로', danger: true }] })) !== 'ok') return;
  const { SETTINGS } = await import('./ui/settings-page.js');
  for (const i of SETTINGS.flatMap((g) => g.items)) if (i.key && !['words', 'lines'].includes(i.kind) && String(getSetting(i.key)) !== String(i.base)) await setSetting(i.key, i.base);
  delete settings.newPage; delete settings.newPageNote; saveSettings(); await setSetting('formats', cleanFormats()); await setSetting('archive.items', null); settingsPage?.refresh(); notify('설정을 처음 값으로 돌렸습니다.');
}
async function pickAlsoDir() {
  if (!isApp()) { notify('저장할 폴더는 설치한 앱에서만 고를 수 있습니다.'); return; }
  const dir = await window.__TAURI__.dialog.open({ directory: true, multiple: false, title: '동시 저장할 폴더 고르기' });
  if (typeof dir === 'string') await setSetting('save.alsoDir', dir);
  else if (settings.save?.alsoDir && (await askChoice({ title: '동시 저장할 폴더', text: '문서와 같은 폴더에 저장하도록 되돌리시겠습니까?', buttons: [{ a: 'no', label: '그대로 두기' }, { a: 'ok', label: '되돌리기', primary: true }] })) === 'ok') await setSetting('save.alsoDir', null);
}
async function removeSpellModel() {
  const { haveModel, removeModel } = await import('./spell/model.js');
  if (!(await haveModel())) { notify('받아 둔 모델이 없습니다.'); return; }
  await setSetting('spell.mode', 'light');
  try { await removeModel(); notify('큰 모드 모델을 지웠습니다.'); } catch (e) { notify(String(e)); }
}
$('btn-settings').onclick = () => openSettings();

function status(msg) { $('status').textContent = keyText(msg); }
/** 고친 뒤에도 '변경 내용 없음'이 남지 않게 */
const staleStatus = (a) => { if (a?.dirty && $('status').textContent === '변경 내용 없음') status(''); };
/** 상황 선의 오른쪽: 커서가 있는 구역·문단·줄·칸과 삽입/수정 */
function showWhere() {
  const e = editing.editor, c = state.kind === 'hwp' && e.enabled && e.caret, box = $('where');
  box.hidden = !c; if (!c) return;
  const i = c.box ? null : e.ops.lineInfo(c), sec = e.ops.doc.getSectionCount() > 1 ? `${c.sec + 1}구역 · ` : '';
  const ko = `${sec}${c.cell ? '표 안 ' : c.box ? '' : `${c.para + 1}째 문단 · `}${i && i.lineIndex != null ? `${i.lineIndex + 1}줄 ` : ''}${c.off - (i?.charStart || 0) + 1}칸`;
  box.firstElementChild.textContent = either(ko, `${sec}${c.cell ? 'In table · ' : c.box ? '' : `Para ${c.para + 1} · `}${i && i.lineIndex != null ? `Line ${i.lineIndex + 1}, ` : ''}Col ${c.off - (i?.charStart || 0) + 1}`);
  const b = box.querySelector('button'); b.textContent = e.overwrite ? '수정' : '삽입'; b.setAttribute('aria-pressed', String(!!e.overwrite));
}
$('where').querySelector('button').onclick = () => { const e = editing.editor; if (e.insertOnly) { notify('설정에서 삽입 잠금이 켜져 있습니다.'); return; } e.setOverwrite(!e.overwrite); e.focus(); };
function busy(on, text = '여는 중') { $('busy').hidden = !on; $('busy-text').textContent = text; if (!on) $('busy-page').hidden = true; }
/** 큰 한글 문서를 여는 동안: 첫 쪽을 먼저 보이고 몇 쪽까지 나누었는지 알린다 */
const openSteps = (name) => ({
  prepare: applySubstitutes,
  onProgress: (n) => { if (!$('busy').hidden && n > 20) $('busy-text').textContent = `${name} 여는 중 · ${n}쪽`; },
  onFirst: async (a) => { if ($('busy').hidden) return; const { peek } = await import('./ui/peek.js'); if (!$('busy').hidden) peek($('busy-page'), $('docs'), a); },
});
const STOP_AFTER = 8000;
/** 문서를 여는 일을 기다린다. 오래 걸리면 '취소'를 보이고, 스스로 끊지는 않는다. 취소하면 signal로 엔진을 끝내고, 그 뒤에 열린 것은 치운다 */
async function stoppable(open, after = STOP_AFTER) {
  const stop = new AbortController(), b = $('busy-stop'), show = setTimeout(() => { b.hidden = false; b.onclick = () => stop.abort(); }, after);
  const gone = new Promise((_, no) => { stop.signal.addEventListener('abort', () => no(giveUp())); });
  const job = Promise.resolve(open(stop.signal)); job.then((a) => { if (stop.signal.aborted) (a?.dispose || a?.close)?.call(a); }, () => {});
  try { return await Promise.race([job, gone]); } finally { clearTimeout(show); b.hidden = true; b.onclick = null; }
}
// alert 대신 화면 안 알림 (웹 데모가 들어가는 틀은 alert를 막는다)
function notify(msg) {
  status(msg.replace(/\n/g, ' '));
  let box = document.getElementById('toast');
  if (!box) { box = document.createElement('div'); box.id = 'toast'; box.setAttribute('role', 'alert'); document.body.appendChild(box); }
  box.textContent = keyText(msg);
  box.hidden = false;
  clearTimeout(notify.t);
  notify.t = setTimeout(() => { box.hidden = true; }, 6000);
}
function fmtErr(e) {
  const t = (e && (e.message || e.toString())) || '알 수 없는 문제';
  return diskWhy(t) || t;
}

// ---------------- 편집 (한글 문서 고치기: src/edit/) ----------------
let thumbTimer = 0;
let ruler = null;
let taskPane = null, tocLate = 0;
const editing = setupEditing({
  viewer, notify, status,
  spelling: { get: (k) => getSetting(k), set: (k, v) => setSetting(k, v), getModel: async () => (await import('./spell/model.js')).readModel() },
  useSubst: () => settings.substFonts !== false,
  openFind: (replace) => openFindPanel(replace),
  onTable: (on) => showTableTab(on),
  onCaret: () => { ruler?.update(); showWhere(); taskPane?.update(); },
  saveImage: (o) => saveObjectImage(o),
  docInfo: (tab) => showDocInfo(tab),
  docFile: () => fileOf(state.name, state.path),
  openLinked: isApp() ? (path) => openPath(path).catch((e) => { console.warn('링크', e); notify(`문서를 찾지 못했습니다.\n${path}`); }) : null,
  pickFile: isApp() ? async () => { const p = await window.__TAURI__.dialog.open({ filters: [{ name: '문서', extensions: ['hwp', 'hwpx', 'odt', 'docx', 'pdf'] }] }); return typeof p === 'string' ? p : null; } : null,
  busy,
  tabs: () => tabs.filter((t) => t.kind === 'hwp' && t.adapter).map((t) => ({ name: t.name, doc: t.adapter.doc, current: t === activeTab, source: t.bytes, dirty: !!t.adapter.edits, password: t.adapter.openPassword })),
  password: {
    get: () => state.adapter?.password ?? null,
    set: (pw) => {
      const a = state.adapter, tab = activeTab;
      a.password = pw; a.dirty = true; tab.noRecovery = pw != null || !!hwpFlags(tab.bytes)?.distributed;
      if (pw != null) { stopRecovery(tab); dropRecovery(tab.path, tab.name, copyKey(tab)); }
      updateTitle();
      notify(pw == null ? '저장하면 암호 없는 파일이 됩니다.' : `저장하면 파일에 암호가 걸립니다.${tab.path && a.openPassword == null ? ' 덮어쓰기 전 원본은 암호 없이 백업 폴더에 남습니다.' : ''}`);
    },
  },
  writePassword: {
    state: () => { const a = state.adapter; return state.kind === 'hwp' && a ? { name: state.name, lock: a.writeLock || null, pw: a.writePw ?? null, closed: !!a.writeClosed } : null; },
    set: (lock, pw) => {
      const a = state.adapter, opened = a.writeClosed;
      Object.assign(a, { writeLock: lock, writePw: pw, writeClosed: false });
      if (opened) { editing.attach(a, hwpFlags(activeTab.bytes)); updateTitle(); notify('고칠 수 있습니다.'); return; }
      a.dirty = true; updateTitle();
      notify(lock ? '저장하면 파일에 쓰기 암호가 걸립니다.' : '저장하면 쓰기 암호가 없는 파일이 됩니다.');
    },
  },
  openDoc: (bytes, name) => openBytes(bytes, name, null, { fresh: true, dirty: true }),
  openUrl,
  onDocChanged: ({ pagesChanged, away }) => {
    if (away) { const tab = tabs.find((t) => t.adapter === away); if (tab) keepCopy(tab); renderTabs(); return; } // 다른 탭으로 옮긴 뒤에 들어간 마지막 글자
    updateTitle();
    if (pagesChanged) updatePageTotal();
    if (!$('tocpanel').hidden && tocItems[0]?.para != null) { clearTimeout(tocLate); tocLate = setTimeout(() => { if (!$('tocpanel').hidden && tocDrag < 0) loadToc(); }, 700); }
    if (split.tab?.adapter === state.adapter) { clearTimeout(split.late); split.late = setTimeout(() => { if (split.tab?.adapter !== state.adapter) return; if (split.viewer.pageEls.length !== state.adapter.pageCount()) split.viewer.rebuild(); else split.viewer.invalidate(); }, 250); }
    // 쪽 목록 그림은 손을 멈춘 뒤 한 번에 다시 그린다
    clearTimeout(thumbTimer);
    thumbTimer = setTimeout(() => { if (state.adapter && (state.kind === 'hwp' || state.kind === 'word')) refreshThumbs(); }, 1200);
  },
});
state.editing = editing; // 살펴보기용
state.setSetting = setSetting;

// ---------------- 열기 ----------------
// 홈 화면에서 문서를 열 때는 홈을 가리고 빈 화면에 도는 표시만 둔다(홈 위에 돌면 어수선함)
function loadingOverHome(on) {
  const home = !activeTab || activeTab.kind === 'home'; // 텍스트·압축·사진 탭에는 adapter가 없으므로 탭으로 가린다
  $('busy').classList.toggle('plain', on && home);
  if (home) $('welcome').hidden = on;
}
/** 지난번에 저장하지 못한 고친 내용이 있으면 되살릴지 묻는다 → 되살릴 문서. 없거나 버리면 null. 그만두면 던진다(사본은 남는다).
 * 버리기로 해도 원본을 다 연 뒤에 지운다(opts.dropped). broken: 원본을 읽지 못했다 */
const askedOnce = new Set(); // 이번에 이미 물은 파일. 앱을 켤 때 한꺼번에 묻는 창에서 또 묻지 않는다
const giveUp = () => Object.assign(new Error('cancelled'), { cancelled: true });
async function askRecovery(path, name, ext, opts = {}, broken = false) {
  const rec = await findRecovery(path, name);
  if (rec?.meta.ext !== ext) return null;
  askedOnce.add(path.toLowerCase()); busy(false);
  const when = new Date(rec.meta.at).toLocaleString('ko-KR');
  const a = await askChoice({
    title: '저장하지 않은 내용',
    text: broken ? `${name} 파일을 읽지 못했습니다. 저장하지 않은 내용(${when})을 새 문서로 여시겠습니까?` : `${name}에 저장하지 않은 내용이 있습니다(${when}). 되살리시겠습니까?`,
    buttons: [{ a: 'cancel', label: '취소' }, ...(broken ? [] : [{ a: 'drop', label: '버리고 원본 열기', danger: true }]), { a: 'restore', label: broken ? '새 문서로 열기' : '되살리기', primary: true }],
    focus: 'restore',
  });
  if (a !== 'restore' && a !== 'drop') throw giveUp();
  busy(true, `${name} 여는 중`);
  if (a === 'restore') return rec.bytes;
  opts.dropped = true;
  return null;
}
/** 원본을 읽지 못하면 암호나 고치기 제한이 있었는지 알 수 없다. 원본을 덮어쓰지 않게 복구 사본을 자리 없는 새 문서로 열고, 연 뒤에 사본을 그 문서의 것으로 옮긴다 */
async function openApart(rec, name, path, key = null, told = false) {
  const to = name.replace(/(\.[^.]*)$/, ' (복구)$1');
  if (/\.hwpx?$/i.test(name)) await (await import('./engine-guard.js')).ready(); // 원본을 읽다 엔진이 멈췄을 수 있다
  const mine = newKey(); if (!(await openBytes(rec, to, null, { fresh: true, dirty: true, recoveryKey: mine }))) return false;
  await writeRecovery(rec, { path: null, name: to, ext: name.split('.').pop().toLowerCase() }, undefined, mine).then(() => dropRecovery(path, name, key)).catch((e) => console.warn('복구 사본', e));
  if (!told) notify(`${name} 파일을 읽지 못해 저장하지 않은 내용을 새 문서로 열었습니다.`);
  return true;
}
/** DOCX·XLSX·PPTX의 겉(ZIP)이 멀쩡한가 */
async function soundZip(bytes) { try { return (await (await import('./tools/zip.js')).readZip(bytes, '[Content_Types].xml')).length > 0; } catch { return false; } }
/** 앱을 켤 때: 지난번에 갑자기 꺼져 저장하지 못한 문서(한 번도 저장하지 않은 새 문서도)를 되살릴지 묻는다 */
async function offerRecovery() {
  const left = (await listRecovery()).filter((r) => !r.path || !(askedOnce.has(r.path.toLowerCase()) || tabs.some((t) => t.path?.toLowerCase() === r.path.toLowerCase())));
  if (!left.length) return;
  const when = (r) => new Date(r.at).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const a = await askChoice({
    title: '저장하지 못한 문서',
    text: `지난번에 저장하지 못한 문서가 ${left.length}개 있습니다.\n\n${left.slice(0, 8).map((r) => `· ${r.name} (${when(r)})`).join('\n')}${left.length > 8 ? `\n· 그 밖에 ${left.length - 8}개` : ''}`,
    buttons: [{ a: 'drop', label: '모두 버리기', danger: true }, { a: 'cancel', label: '나중에' }, { a: 'restore', label: '되살리기', primary: true }],
    focus: 'restore',
  });
  if (a === 'drop') { for (const r of left) await dropRecovery(null, null, r.key); return; }
  if (a !== 'restore') { showLeft(); return; }
  await restoreLeft(left);
}
/** 안드로이드·웹: '나중에'로 미룬 사본을 홈에서 되살리거나 지운다 */
async function showLeft() {
  const row = $('home-left'), left = recoveryBoxed() ? await listRecovery() : [];
  row.hidden = !left.length; if (!left.length) return;
  row.querySelector('span').textContent = `저장하지 못한 문서 ${left.length}개`;
  $('left-restore').onclick = async () => { row.hidden = true; await restoreLeft(left); showLeft(); };
  $('left-drop').onclick = async () => {
    const a = await askChoice({ title: '저장하지 못한 문서', text: `${left.slice(0, 8).map((r) => `· ${r.name}`).join('\n')}\n\n모두 지우시겠습니까? 지우면 되살릴 수 없습니다.`, buttons: [{ a: 'cancel', label: '취소', primary: true }, { a: 'drop', label: '모두 지우기', danger: true }] });
    if (a === 'drop') { for (const r of left) await dropRecovery(null, null, r.key); showLeft(); }
  };
}
async function restoreLeft(left) {
  for (const r of left) {
    const rec = await findRecovery(null, null, r.key);
    if (!rec) continue;
    let original = null;
    if (r.path) try { original = await readPath(r.path); } catch { /* 원본을 옮겼거나 지웠으면 저장하지 않은 문서로 연다 */ }
    newDocSeq = Math.max(newDocSeq, Number(/^새 문서 (\d+)\./.exec(r.name)?.[1] || 0));
    const moved = !!r.path && !original, key = moved ? newKey() : r.key;
    if (!(await openBytes(original || rec.bytes, r.name, original ? r.path : null, { recovered: rec.bytes, recoveryKey: key, fresh: !original }))) continue;
    if (activeTab) { activeTab.recoveryKept = true; if (recoveryBoxed()) recoverNow(activeTab); } // 이 창의 것으로 적어, 다른 창이 또 되살리지 않게
    if (!moved) continue; // 그 사본을 이어 쓴다
    await writeRecovery(rec.bytes, { path: null, name: r.name, ext: r.ext }, undefined, key);
    await dropRecovery(null, null, r.key);
  }
}
/** 텍스트·CSV·DBF: 읽는 방식을 고르고 새 한글 문서로 연다. 원본 파일은 그대로다 */
async function openDataFile(bytes, name) {
  busy(false);
  try {
    const { openData } = await import('./convert/data/open-data.js');
    const r = await openData(bytes, name, { editor: editing.editor, busy });
    if (r) return await openBytes(r.bytes, r.name, null, { fresh: true, dirty: true });
  } catch (e) { console.error(e); notify(`${name} 파일을 읽지 못했습니다.\n${fmtErr(e)}`); } finally { busy(false); loadingOverHome(false); }
  return false;
}
/** 한글의 XML 문서(HML): HWPX로 바꿔 새 문서로 연다. 원본 파일은 그대로다 */
async function openHml(bytes, name) {
  busy(true, `${name} 여는 중`);
  try {
    const { initHwp, readHml } = await import('./hwp-doc.js'); await initHwp();
    const r = readHml(bytes); busy(false);
    if (!(await openBytes(r.bytes, name.replace(/\.hml$/i, '.hwpx'), null, { fresh: true, dirty: true }))) return false;
    if (r.lost.length) notify(`XML 문서를 HWPX로 바꿔 열었습니다. 옮기지 못한 내용:\n\n${r.lost.map((x) => `· ${x}`).join('\n')}`);
    else status('XML 문서를 HWPX로 바꿔 열었습니다');
    return true;
  } catch (e) { console.error(e); notify(`${name} 파일을 열지 못했습니다.\n${fmtErr(e)}`); } finally { busy(false); loadingOverHome(false); }
  return false;
}
/** 문서 속 주소를 기본 브라우저로 연다 */
function openUrl(url) { const no = () => notify('이 주소는 열 수 없습니다.'); if (isApp()) window.__TAURI__.core.invoke('open_doc_link', { url }).then((ok) => { if (!ok) no(); }).catch(() => {}); else Promise.resolve((window.duruLink || openLink)(url)).then((ok) => { if (!ok) no(); }).catch(no); }
/** 압축 파일: 풀지 않고 안을 보여 주는 탭 */
let archivePage = null;
async function openArchiveTab(bytes, name, path) {
  const already = path && tabs.find((t) => t.path && t.path.toLowerCase() === path.toLowerCase());
  if (already) { activateTab(already); return true; }
  loadingOverHome(true); busy(true, `${name} 여는 중`);
  try {
    const m = await import('./archive/view.js');
    archivePage ||= m.setupArchivePage({ box: $('archive-page'), openBytes, openMedia: openMediaTab, notify, status, busy, menu: editing.menu, options: () => archiveOptions(settings.archive), setOption: (k, v) => setSetting(`archive.${k}`, v), openPack: () => runTool('pack'), openHash: (paths) => import('./archive/hash-ui.js').then((h) => h.openHash(paths, { notify })), changed: drawArchiveRibbon });
    const arc = await m.openArchive({ bytes, name, path, busy });
    if (!arc) { status('열기를 취소했습니다'); return false; }
    const tab = { id: ++tabSeq, adapter: null, kind: 'archive', name: arc.name, path: arc.path, bytes: null, view: null, arc };
    saveTabView();
    tabs.push(tab);
    activateTab(tab);
    if (arc.path) addRecent(arc.path, arc.name);
    return true;
  } catch (e) { console.error(e); notify(`${name} 파일을 열지 못했습니다.\n${fmtErr(e)}`); } finally { busy(false); loadingOverHome(false); }
  return false;
}
function showArchive(tab) {
  showWelcome();
  $('welcome').hidden = true; $('archive-page').hidden = false;
  setWindowTitle(`${tab.name} - ${APP_NAME}`);
  showFileTab('archive');
  archivePage.show(tab.arc);
}
/** 압축 파일이나 사진을 볼 때만 그 도구 모음을 보인다 */
function showFileTab(what) {
  // 보기 창에서 영상과 소리를 볼 때는 쓸 것이 없는 도구 모음을 치우고 화면을 넓게 쓴다
  document.documentElement.classList.toggle('win-bare', winKind === 'media' && activeTab?.kind === 'media' && activeTab.arc.kind !== 'picture');
  for (const k of ['archive', 'photo']) {
    const on = k === what; if ($(`rbt-${k}`).hidden === !on) continue;
    $(`rbt-${k}`).hidden = !on;
    if (on) { applyIcons($(`rb-${k}`)); selectRibbon(k); } else if (ribbonNow === k) selectRibbon('home');
  }
}
/** 지금 사진에서 할 수 있는 것만 켠다. 고치기는 '사진 가리기·꾸미기' 창을 그 도구가 골라진 채로 연다 */
function drawPhotoRibbon() {
  const arc = activeTab?.kind === 'media' && activeTab.arc.kind === 'picture' ? activeTab.arc : null;
  showFileTab(arc ? 'photo' : null); showKind();
  if (arc) for (const b of document.querySelectorAll('#toolbar [data-pic]')) b.disabled = !arc.can(b.dataset.pic.split(':')[0]);
}
$('toolbar').addEventListener('click', (e) => { const [cmd, more] = (e.target.closest('[data-pic]')?.dataset.pic || '').split(':'); if (cmd) activeTab?.arc?.run?.(cmd, more); });
/** 고른 것과 형식에 따라 쓸 수 있는 단추만 켠다. 못 쓰는 까닭은 풍선 도움말에 적는다 */
function drawArchiveRibbon() {
  for (const b of document.querySelectorAll('#toolbar [data-arc]')) {
    const cmd = b.dataset.arc; if (cmd === 'settings') continue;
    const ok = archivePage?.can(cmd) ?? true, on = archivePage?.pressed(cmd);
    b.dataset.about ||= b.title; b.disabled = ok !== true; b.title = ok === true ? b.dataset.about : `${b.dataset.about}\n${ok}`;
    if (on != null) b.setAttribute('aria-pressed', String(on));
  }
  $('arc-charset').value = archivePage?.charsetNow || '';
}
$('toolbar').addEventListener('click', (e) => { const cmd = e.target.closest('[data-arc]')?.dataset.arc; if (cmd === 'settings') openSettings('archive'); else if (cmd) archivePage?.run(cmd); });
$('arc-charset').addEventListener('change', (e) => archivePage?.charset(e.target.value));
if (!isApp() || /Android|iPhone|iPad/i.test(navigator.userAgent)) for (const el of $('rb-archive').querySelectorAll('[data-app]')) el.hidden = true;
/** 엑셀 파일 탭. XLSX·XLSM은 고칠 수 있고(tab.adapter가 고치기를 맡는다), 다른 형식은 보기만 한다 */
let sheetPage = null;
async function openSheetTab(bytes, name, path, opts = {}) {
  const already = path && tabs.find((t) => t.path && t.path.toLowerCase() === path.toLowerCase());
  if (already) { activateTab(already); return true; }
  loadingOverHome(true); busy(true, `${name} 여는 중`);
  try {
    const m = await import('./sheet/view.js');
    sheetPage ||= m.setupSheetPage({ box: $('sheet-page'), notify, status, busy, openUrl, onZoom: flatZoomed, onEdit: (arc) => { const tab = tabs.find((t) => t.arc === arc); if (tab) sheetEdited(tab); } });
    const ext = /\.(xlsx|xlsm)$/i.exec(name)?.[1].toLowerCase(), rec = opts.recovered || (path && ext && isApp() ? await askRecovery(path, name, ext, opts) : null);
    if (rec && path && !(await soundZip(bytes))) return await openApart(rec, name, path, opts.recoveryKey);
    const arc = await stoppable((signal) => m.openSheet({ bytes: rec || bytes, name, path, busy, signal }));
    if (!arc) { status('열기를 취소했습니다'); return false; }
    const tab = { id: ++tabSeq, adapter: arc.editor || null, kind: 'sheet', name, path, bytes: arc.editor ? bytes : null, disk: arc.editor && path && isApp() ? fingerprint(bytes) : null, view: null, arc, recoveryKey: path ? null : opts.recoveryKey };
    if ((rec || opts.dirty) && arc.editor) arc.editor.dirty = true;
    if (opts.dropped) dropRecovery(path, name);
    saveTabView();
    tabs.push(tab);
    activateTab(tab);
    if (path) addRecent(path, name);
    return true;
  } catch (e) { if (e.cancelled) { status('열기를 취소했습니다'); return false; } console.error(e); notify(`${name} 파일을 열지 못했습니다.\n${fmtErr(e)}`); } finally { busy(false); loadingOverHome(false); }
  return false;
}
function showSheet(tab) {
  showWelcome();
  $('welcome').hidden = true; $('sheet-page').hidden = false;
  setWindowTitle(windowTitleFor(tab.name, tab.path, isDirty(tab)));
  $('btn-save').disabled = !tab.adapter; $('btn-export').disabled = $('btn-saveas').disabled = $('btn-print').disabled = $('btn-find').disabled = false; flatReady();
  sheetPage.show(tab.arc);
}
function sheetEdited(tab) {
  if (tab === activeTab) staleStatus(tab.adapter);
  if (tab === activeTab) setWindowTitle(windowTitleFor(tab.name, tab.path, isDirty(tab)));
  renderTabs(); if (isDirty(tab)) keepCopy(tab);
}
/** 텍스트와 마크다운 탭. bytes가 없으면 빈 새 문서 */
let textPage = null;
async function openTextTab(bytes, name, path, opts = {}) {
  const already = path && tabs.find((t) => t.path && t.path.toLowerCase() === path.toLowerCase());
  if (already) { activateTab(already); return true; }
  loadingOverHome(true); busy(true, `${name} 여는 중`);
  try {
    const m = await import('./text/view.js');
    textPage ||= m.setupTextPage({ box: $('text-page'), notify, openUrl, ribbon: true, onLook: drawTextRibbon, onZoom: flatZoomed, onEdit: (arc) => { const tab = tabs.find((t) => t.arc === arc); if (tab) sheetEdited(tab); }, onFind: () => window.dispatchEvent(new Event('duru-find')), toDoc: (arc) => openDataFile(arc.editor.export(), arc.name.replace(/\.[^.]+$/, '.txt')) });
    const rec = opts.recovered || (path && isApp() ? await askRecovery(path, name, extOf(name), opts) : null);
    const arc = m.openText({ bytes: rec || bytes || new Uint8Array(0), name, ...(opts.fresh || rec ? { write: true } : {}) });
    const tab = { id: ++tabSeq, adapter: arc.editor, kind: 'text', name, path, bytes: bytes?.length ? bytes : null, disk: path && bytes && isApp() ? fingerprint(bytes) : null, view: null, arc, recoveryKey: path ? null : opts.recoveryKey };
    if (rec || opts.dirty) arc.editor.dirty = true;
    if (opts.dropped) dropRecovery(path, name);
    saveTabView();
    tabs.push(tab);
    activateTab(tab);
    if (path) addRecent(path, name);
    return true;
  } catch (e) { console.error(e); notify(`${name} 파일을 열지 못했습니다.\n${fmtErr(e)}`); } finally { busy(false); loadingOverHome(false); }
  return false;
}
function showText(tab) {
  showWelcome();
  $('welcome').hidden = true; $('text-page').hidden = false;
  setWindowTitle(windowTitleFor(tab.name, tab.path, isDirty(tab)));
  $('btn-save').disabled = $('btn-export').disabled = $('btn-saveas').disabled = $('btn-find').disabled = false; $('btn-print').disabled = isTouch() && !window.duruPrint; flatReady();
  textPage.show(tab.arc);
}
/** 쪽이 없는 화면(엑셀, 텍스트). 배율과 찾기를 그 화면이 맡는다 */
const flatPage = () => (activeTab?.kind === 'sheet' ? sheetPage : activeTab?.kind === 'text' ? textPage : null);
function flatReady() {
  for (const id of ['btn-zoom-out', 'btn-zoom-in', 'sel-zoom']) $(id).disabled = false;
  for (const b of $('rb-view').querySelectorAll('[data-view]')) b.disabled = false;
}
const flatZoomed = (z) => { if (flatPage()) syncZoomSelect(z); };
/** 텍스트에서 지금 할 수 있는 것 */
function drawTextRibbon(now) {
  for (const b of $('rb-textedit').querySelectorAll('[data-tx]')) b.disabled = !now.can(b.dataset.tx);
  for (const k of ['read', 'write', 'wrap']) { const b = document.querySelector(`[data-view="${k}"]`); b.disabled = !now.can(k); b.setAttribute('aria-pressed', String(now[k])); }
}
$('rb-textedit').addEventListener('mousedown', (e) => { if (e.target.closest('[data-tx]')) e.preventDefault(); }); // 고른 자리를 잃지 않게
$('rb-textedit').addEventListener('click', (e) => { const cmd = e.target.closest('[data-tx]')?.dataset.tx; if (cmd) textPage?.run(cmd); });
/** 텍스트를 저장할 자리와 형식(TXT·MD)을 고른다 → { ext, path } 또는 null */
async function pickText(tab) {
  const exts = isMd(tab.name) ? ['md', 'txt'] : ['txt', 'md'];
  if (isApp()) {
    const path = await pickSavePath(tab.path || tab.name, exts); if (!path) return null;
    if (isText(path)) return { path, ext: extOf(path) }; notify('텍스트는 TXT·MD로만 저장할 수 있습니다.'); return null;
  }
  const ext = await askChoice({ title: '저장 형식', buttons: [...exts.map((x) => ({ a: x, label: x === 'md' ? '마크다운 (MD)' : '텍스트 (TXT)', icon: kindIcon(x.toUpperCase()) })), { a: 'cancel', label: '취소' }], focus: exts[0] });
  return exts.includes(ext) ? { ext, path: null } : null;
}
async function saveText(tab, ext, path, as) {
  const a = tab.adapter, was = a.name; if (tab === activeTab) textPage.settle();
  if (!ext && !(tab.path && isApp()) && !tab.handle) { const to = await pickText(tab); if (!to) return; ({ ext, path } = to); }
  if (ext) a.name = `${tab.name.replace(/\.[^.]+$/, '')}.${ext}`; // 고른 형식이 이 문서의 형식이 된다
  const ok = await saveTab(tab, ext, path, as); if (!ok) { a.name = was; return; }
  if (!tab.path) tab.name = a.name; // 저장한 자리를 모르는 곳(웹, 안드로이드)
  const note = a.saved(); if (tab === activeTab) { textPage.sync(); updateTitle(); if (tab.arc?.write && !isTouch()) tab.arc.ta.focus({ preventScroll: true }); } else renderTabs(); if (note) notify(note);
}
/** 사진·영상·소리: 보기 탭. list는 함께 넘겨 볼 것이고 [{ name, path? | file? | read?() }] 꼴이다 */
let mediaPage = null;
async function openMediaTab(list, at = 0) {
  const it = list[at], already = it.path && tabs.find((t) => t.path && t.path.toLowerCase() === it.path.toLowerCase());
  if (already) { activateTab(already); return true; }
  try {
    const [m, h] = await Promise.all([import('./media/view.js'), import('./media/host.js')]);
    if (it.path && isApp()) it.size = await h.allow(it.path).catch(() => { throw new Error('파일이 없습니다.'); });
    mediaPage ||= m.setupMediaPage({ box: $('media-page'), host: (window.duruMedia || h.pcHost)({ runTool, notify, changed: mediaChanged, openDialog: () => openDialog() }) }); // duruMedia: 안드로이드 태블릿(src/mobile/tablet.js)
    const arc = mediaPage.open(list, at), tab = { id: ++tabSeq, adapter: null, kind: 'media', name: it.name, path: it.path || null, bytes: null, view: null, arc };
    saveTabView();
    tabs.push(tab);
    activateTab(tab);
    if (winKind === 'media') for (const t of tabs.filter((x) => x !== tab && x.kind === 'media')) closeTab(t); // 보기 창은 하나를 계속 쓴다
    if (it.path && it.keep !== false) addRecent(it.path, it.name);
    return true;
  } catch (e) { console.error(e); notify(`${it.name} 파일을 열지 못했습니다.\n${fmtErr(e)}`); } finally { busy(false); loadingOverHome(false); }
  return false;
}
/** 보기에서 다음 것으로 넘겼거나 재생을 켜고 껐다 */
function mediaChanged(arc) {
  const tab = tabs.find((t) => t.arc === arc); if (!tab) return;
  Object.assign(tab, { name: arc.name, path: arc.path });
  if (tab === activeTab) { setWindowTitle(windowTitleFor(tab.name, tab.path)); drawPhotoRibbon(); }
  renderTabs();
}
function showMedia(tab) {
  showWelcome();
  $('welcome').hidden = true; $('media-page').hidden = false;
  setWindowTitle(windowTitleFor(tab.name, tab.path));
  mediaPage.show(tab.arc); drawPhotoRibbon();
}
/** 설정에서 꺼 둔 형식이면 켤지 묻는다. 열어도 되면 true */
async function formatReady(name) {
  const g = groupOf(name);
  if (!g || formatOn(g.id, settings.formats)) return true;
  busy(false); loadingOverHome(false);
  if ((await askChoice({ title: '꺼 둔 형식', text: `설정에서 '${g.title}'을(를) 꺼 두었습니다. 켜고 ${name}을(를) 여시겠습니까?`, buttons: [{ a: 'no', label: '취소' }, { a: 'ok', label: '켜고 열기', primary: true }] })) !== 'ok') return false;
  await setSetting('formats', setFormat(settings.formats, g.id, true)); settingsPage?.refresh();
  return true;
}
/** 문서를 새 탭으로 연다. 열었으면 true */
let openings = 0; // 여는 중인 문서의 수. 그동안 글쇠를 막는다
async function openBytes(...o) { openings++; try { return await openBytesNow(...o); } finally { openings--; } }
async function openBytesNow(bytes, name, path = null, opts = {}) {
  // 다른 창에서 볼 것이면 그 창으로 보낸다. 되살린 문서와 이름을 바꿔 저장한 문서는 보던 창에 남는다
  if (!opts.here && !opts.recovered && !opts.recoveryKey && !(await (path ? routePaths([path]) : routeBytes(bytes, name, opts)))) return true;
  if (!(await formatReady(name))) return false;
  if (isMedia(name)) return openMediaTab([path && isApp() ? { name, path } : { name, bytes, read: () => bytes }]);
  if (isText(name)) return openTextTab(bytes, name, path, opts);
  if (/\.(csv|tsv|dbf)$/i.test(name)) return openDataFile(bytes, name);
  if (/\.hml$/i.test(name)) return openHml(bytes, name);
  if (isArchive(name)) return openArchiveTab(bytes, name, path);
  if (isSheet(name)) return openSheetTab(bytes, name, path, opts);
  const ext = name.split('.').pop().toLowerCase();
  loadingOverHome(true);
  busy(true, `${name} 여는 중`);
  const disk = path && isApp() ? fingerprint(bytes) : null;
  let opened = false, adapter = null, placed = false;
  try {
    // 종류는 탭을 만든 뒤에야 state에 넣는다. 먼저 바꾸면 앞에 보던 문서를 다른 종류로 알고 다룬다
    let kind;
    const already = path && tabs.find((t) => t.path && t.path.toLowerCase() === path.toLowerCase());
    if (already) { activateTab(already); status(`${name}은(는) 이미 열려 있습니다`); return; }
    if (ext === 'docx') {
      const { WordAdapter } = await import('./word/word-doc.js');
      const rec = opts.recovered || (path && isApp() ? await askRecovery(path, name, ext, opts) : null);
      if (rec && path && !(await soundZip(bytes))) return await openApart(rec, name, path, opts.recoveryKey);
      adapter = await stoppable((signal) => WordAdapter.open(opts.blank ? null : rec || bytes, name, undefined, signal));
      if (rec) adapter.dirty = true;
      kind = 'word';
    } else if (isSlides(name)) {
      const { SlidesAdapter } = await import('./slides/slides-doc.js');
      const rec = opts.recovered || (path && isApp() ? await askRecovery(path, name, ext, opts) : null);
      if (rec && path && !(await soundZip(bytes))) return await openApart(rec, name, path, opts.recoveryKey);
      adapter = await stoppable((signal) => SlidesAdapter.open((rec || bytes).slice(), name, undefined, signal));
      if (rec) adapter.dirty = true;
      await applySubstitutes(adapter);
      kind = 'slides';
    } else if (ext === 'pdf') {
      const { PdfAdapter } = await import('./pdf-doc.js');
      const rec = opts.recovered || (path && isApp() ? await askRecovery(path, name, ext, opts) : null);
      if (rec) adapter = await stoppable((signal) => PdfAdapter.restore(rec, name, signal));
      let pw;
      while (!adapter) {
        try { adapter = await stoppable((signal) => PdfAdapter.open(bytes, name, pw, signal)); break; } catch (e) {
          if (!e || !e.needPassword) throw e;
          bytes = e.retryBytes;
          busy(false);
          const { askPassword } = await import('./tools/tools-panel.js');
          pw = await askPassword(name, e.wrongPassword);
          if (pw == null) { status('열기를 취소했습니다'); return; }
          busy(true, `${name} 여는 중`);
        }
      }
      kind = 'pdf';
    } else if (ext === 'hwp' || ext === 'hwpx' || ext === 'odt') {
      const { initHwp, HwpAdapter } = await import('./hwp-doc.js');
      await initHwp();
      for (let pw = opts.password ?? null, wrong = false; ;) {
        try { adapter = await stoppable((signal) => HwpAdapter.open(bytes, name, pw, { ...openSteps(name), signal }), 1500); break; } catch (e) {
          if (e.cancelled) throw e;
          if (!e.needPassword) {
            const rec = path && isApp() ? opts.recovered || await askRecovery(path, name, ext, opts, true) : null;
            if (!rec) throw e;
            return await openApart(rec, name, path, opts.recoveryKey, !opts.recovered);
          }
          busy(false);
          const { askPassword } = await import('./tools/tools-panel.js');
          pw = await askPassword(name, wrong); wrong = true;
          if (pw == null) { status('열기를 취소했습니다'); return; }
          busy(true, `${name} 여는 중`);
        }
      }
      kind = 'hwp';
      // 쓰기 암호: 맞게 넣으면 고칠 수 있고, 창을 닫으면 보기만 한다
      const { readLock, opens } = await import('./write-lock.js'), lock = await readLock(bytes), known = opts.writePw ?? null;
      let writePw = lock && known != null && (await opens(lock, known)) ? known : null;
      if (lock && writePw == null) {
        const { askPassword } = await import('./tools/tools-panel.js');
        busy(false);
        for (let wrong = false; ; wrong = true) { const pw = await askPassword(name, wrong, true); if (pw == null) break; if (await opens(lock, pw)) { writePw = pw; break; } }
        busy(true, `${name} 여는 중`);
      }
      const keepLock = () => Object.assign(adapter, { writeLock: lock, writePw, writeClosed: !!lock && writePw == null });
      keepLock();
      // 지난번에 저장하지 못한 고친 내용(복구 사본)이 있으면 되살릴지 묻는다
      const rec = opts.recovered || (path && isApp() ? await askRecovery(path, name, ext, opts) : null);
      if (rec) {
        try { adapter.dispose(); } catch { /* 무시 */ }
        adapter = await HwpAdapter.open(rec, name, null, openSteps(name));
        keepLock();
        adapter.dirty = true;
      }
    } else {
      throw new Error(cannotOpen(name));
    }
    // 문서 정보·날짜·파일 이름처럼 자동으로 바뀌는 글은 열 때 지금 값으로 보인다(고친 것으로 치지 않는다)
    if (kind === 'hwp' && !adapter.dirty && !hwpFlags(bytes)?.distributed) try {
      const [{ refreshAuto }, { DocOps }] = await Promise.all([import('./edit/auto-text.js'), import('./edit/doc-ops.js')]);
      refreshAuto(new DocOps(adapter.doc), fileOf(path ? name : '', path));
    } catch (e) { console.warn('자동으로 바뀌는 글', e); }
    // 새 탭으로 연다(이미 연 파일이면 그 탭으로)
    if (opts.dirty) adapter.dirty = true;
    const tab = { id: ++tabSeq, adapter, kind, name, path, bytes: kind === 'pdf' ? null : bytes?.slice() || null, disk, view: null, hwpSaveAsked: !!opts.fresh, hwpxDismissed: !!opts.fresh, recoveryKey: path ? null : opts.recoveryKey };
    const fl = kind === 'hwp' ? hwpFlags(bytes) : null;
    tab.noRecovery = !!(kind === 'pdf' && adapter.locked) || adapter.password != null || !!fl?.distributed; // 암호 문서의 복구 사본은 암호 없이 남으므로 만들지 않는다
    saveTabView();
    tabs.push(tab);
    placed = true;
    activateTab(tab, true);
    const page = readAt(path || opts.uri, adapter.pageCount()); if (page) viewer.goTo(page, false); // 읽던 쪽부터
    if (path) addRecent(path, name);
    if (opts.dropped) dropRecovery(path, name);
    opened = true;
    status(`${name} · ${kind === 'slides' ? `${adapter.pageCount()}장` : `${adapter.pageCount()}쪽`}${kind === 'word' ? ` · ${adapter.readOnlyReason || '워드 문서 고치기는 실험 기능입니다'}` : ''}`);
  } catch (e) {
    if (e.cancelled) { status('열기를 취소했습니다'); return false; }
    console.error(e);
    status(`열지 못했습니다: ${fmtErr(e)}`);
    notify(`${name} 파일을 열지 못했습니다.\n${fmtErr(e)}`);
  } finally {
    if (!placed) try { adapter?.dispose?.(); } catch { /* 이미 해제 */ } // 여는 중에 멈췄으면 엔진에 남은 문서를 치운다
    busy(false);
    loadingOverHome(false);
  }
  return opened;
}

/** 글에 넣을 파일 이름과 폴더 */
const DOC_END = /\.(hwpx?|odt|pdf|docx|pp[st][xm]?|potx|xls[xm]|txt|md|markdown)$/i;
const fileOf = (name, path) => ({ name, folder: path ? path.slice(0, path.length - path.split(/[\\/]/).pop().length) : '' });
/** 탭·최근 문서에 붙이는 형식 표시 */
const kindLabel = (name) => (isMedia(name) ? name.split('.').pop() : isArchive(name) ? formatOf(name) : isSheet(name) || isSlides(name) ? name.split('.').pop().toUpperCase() : /\.(hwpx|odt|pdf|docx|txt|md|markdown)$/i.exec(name)?.[1] || 'hwp').toUpperCase();
/** DOCX·PPTX 탭은 도구에 PDF로 만들어 넘기므로, PDF로 다루는 자리(도구·저장)에서는 이름 끝을 .pdf로 본다 */
const pdfNameOf = (name) => name.replace(/\.(docx|pp[st][xm]?|potx)$/i, '.pdf');

/** 웹에서 고른 파일에 바로 저장할 수 있는가(크롬·엣지). 앱과 태블릿 화면은 제 길로 저장한다 */
const WEB = typeof __WEB__ !== 'undefined' && __WEB__;
const webSaves = () => !isApp() && !isTouch() && webFiles.canSaveInPlace();
async function openFile(file, handle = null) {
  if (handle) for (const t of tabs) if (t.handle && await t.handle.isSameEntry(handle)) { activateTab(t); return; }
  if (isMedia(file.name)) { await openMediaTab([{ name: file.name, file }]); return; }
  loadingOverHome(true); busy(true, `${file.name} 여는 중`);
  let bytes; try { bytes = await readBlob(file); } catch (e) { notify(`${file.name} 파일을 열지 못했습니다.\n${fmtErr(e)}`); return; } finally { busy(false); loadingOverHome(false); }
  const mark = handle ? fingerprint(bytes) : null; await mark; // 여는 동안 바이트가 바뀔 수 있어 먼저 잰다
  if ((await openBytes(bytes, file.name)) && handle && activeTab?.name === file.name && activeTab.adapter) Object.assign(activeTab, { handle, disk: mark });
}

/** 한글 엔진이 멈춰 문서를 되살린 뒤(engine-guard.js). 보고 있는 화면을 새로 그리고 무엇이 빠졌는지 알린다 */
async function afterRevive(adapter, { lost }) {
  const { LOST_ONE, LOST_MORE } = await import('./engine-guard.js');
  try {
    adapter.revived(lost);
    if (adapter === state.adapter) { if (adapter.dirty) editing.editor.revived(); else viewer.resync(); updateTitle(); }
    if (adapter === split.tab?.adapter) split.viewer.resync();
  } catch (e) { console.error('되살린 뒤', e); }
  notify(lost ? LOST_MORE : LOST_ONE);
}

// ---------------- 탭 (여러 문서) ----------------
const tabs = [];
let tabSeq = 0;
let taking = 0; // 다른 창이나 탐색기에서 온 것을 여는 중
let activeTab = null;
let closing = false; // 앱을 끄느라 탭을 모두 닫는 중
function saveTabView() {
  if (!activeTab?.adapter) return;
  activeTab.view = { scrollTop: $('viewer').scrollTop, scrollLeft: $('viewer').scrollLeft, zoom: viewer.zoom, fit: viewer.fit, findOpen: !$('findpanel').hidden };
  if (hasPages(activeTab)) keepRead(activeTab.path || activeTab.uri, viewer.current);
}
function activateTab(tab, fresh = false) {
  if (activeTab && activeTab !== tab) { if (activeTab.kind === 'archive') archivePage.leave(); if (activeTab.kind === 'sheet') sheetPage.leave(); if (activeTab.kind === 'text') textPage.leave(); if (activeTab.kind === 'media') mediaPage.leave(); saveTabView(); pdfPages.leave(); pdfMarks.leave(); }
  tabs.splice(0, tabs.length, ...takeBlank(tabs, activeTab, tab)); tab.seen = true;
  activeTab = tab;
  if (tab.kind === 'home') { showWelcome(); return; }
  if (tab.kind === 'settings') { showSettings(tab); return; }
  if (tab.kind === 'archive') { showArchive(tab); return; }
  if (tab.kind === 'sheet') { showSheet(tab); return; }
  if (tab.kind === 'text') { showText(tab); return; }
  if (tab.kind === 'media') { showMedia(tab); return; }
  Object.assign(state, { adapter: tab.adapter, kind: tab.kind, name: tab.name, path: tab.path, bytes: tab.bytes });
  finder.q = null; finder.hits = [];
  if (state.kind === 'hwp') state.adapter.find('', false); // 다른 탭의 찾기 강조 지우기
  showDocument();
  const v = tab.view;
  if (v && !fresh) {
    const fit = v.fit === 'page' ? 'page' : v.fit ? 'fit' : null;
    viewer.setZoom(fit || v.zoom);
    $('sel-zoom').value = fit || ([...$('sel-zoom').options].some((o) => Number(o.value) === v.zoom) ? String(v.zoom) : $('sel-zoom').value);
    $('viewer').scrollTop = v.scrollTop; $('viewer').scrollLeft = v.scrollLeft;
  } else if (state.kind === 'slides') { zoomBefore ??= viewer.fit === 'page' ? 'page' : viewer.fit ? 'fit' : String(viewer.zoom); setZoomFrom('page'); } // 슬라이드는 처음 열 때 한 장이 창에 다 들어오게
  else if (zoomBefore) { setZoomFrom(zoomBefore); zoomBefore = null; }
  renderTabs();
}
let zoomBefore = null; // 슬라이드에 맞추기 전에 보던 배율. 다음에 다른 문서를 열 때 되돌린다
/** 새 탭(Ctrl+T): 홈과 같은 내용을 탭으로 연다. 여기서 연 파일은 이 자리에 들어간다. 비어 있는 새 탭이 있으면 그리로 간다 */
function openBlank() {
  let tab = tabs.find((t) => t.blank);
  if (!tab) tabs.push(tab = { id: ++tabSeq, adapter: null, kind: 'home', blank: true, name: '새 탭', path: null, bytes: null, view: null });
  if (activeTab !== tab) activateTab(tab);
}
/** 홈(앱 표지): 탭 목록의 맨 앞에 하나만 둔다. 탭으로 그리지 않고 왼쪽 위 앱 표지가 그 자리를 맡는다 */
function openHome() {
  let home = tabs.find((t) => t.kind === 'home' && !t.blank);
  if (!home) tabs.unshift(home = { id: ++tabSeq, adapter: null, kind: 'home', name: '홈', path: null, bytes: null, view: null });
  if (activeTab !== home) activateTab(home); else renderTabs();
}
const PAGELESS = ['sheet', 'text'];
/** 쪽으로 나뉜 문서인지(나란히 보기·도구에 쓸 수 있는 탭). 엑셀 시트와 텍스트는 쪽이 없다 */
const hasPages = (tab) => !!tab.adapter && !PAGELESS.includes(tab.kind);
const isDirty = (tab) => !!(tab.adapter?.dirty || tab.adapter?.busy); // busy: 엑셀과 파워포인트의 고치기가 아직 들어가는 중
/** 저장하지 않은 탭이면 한글처럼 묻는다: 저장 · 저장 안 함 · 취소. 닫아도 되면 true */
async function readyToClose(tab) {
  if (tab.kind === 'sheet' && tab === activeTab) await sheetPage.settle(); // 치던 칸이 있으면 먼저 넣는다
  if (tab.kind === 'text' && tab === activeTab) textPage.settle();
  await tab.adapter?.idle?.(); await tab.arc?.settle?.(); // 돌린 사진을 다 쓸 때까지 기다린다
  if (!isDirty(tab)) return true;
  if (tab.asking) return false;
  tab.asking = true;
  try {
    if (activeTab !== tab) activateTab(tab); // 무엇을 묻는지 보이게
    const a = await askChoice({
      title: '문서 닫기',
      text: `${tab.name}을(를) 저장하시겠습니까?`,
      buttons: [{ a: 'save', label: '저장', key: 'Y', primary: true }, { a: 'drop', label: '저장 안 함', key: 'N', danger: true }, { a: 'cancel', label: '취소', key: 'C' }],
      focus: 'save',
    });
    if (a === 'drop') return true;
    if (a !== 'save') return false;
    await save();
    return !tabs.includes(tab) || !isDirty(tab); // 저장을 그만뒀으면 닫지 않는다
  } finally { tab.asking = false; }
}
/** 닫은 탭(저장한 자리가 있는 파일만). 마지막에 닫은 것부터 다시 연다 */
const closed = [];
async function reopenTab() {
  const last = closed.pop(); if (!last) { status('다시 열 탭이 없습니다'); return; }
  try { await openPath(last.path); } catch (e) { notify(`${last.path}\n열지 못했습니다. ${fmtErr(e)}`); return; }
  const t = tabs.find((x) => samePath(x.path, last.path)); if (t) { tabs.splice(0, tabs.length, ...movedTo(tabs, t, last.at)); renderTabs(); }
}
async function closeOthers(tab) { for (const t of [...tabs]) if (t !== tab && onBar(t) && !(await closeTab(t))) return; if (tabs.includes(tab) && activeTab !== tab) activateTab(tab); }
function tabMenu(tab, x, y) {
  editing.menu([[() => closeTab(tab), '닫기(C)', 'Ctrl+W'], [() => closeOthers(tab), '다른 탭 모두 닫기(O)', '', '', tabs.filter(onBar).length < 2], null, [reopenTab, '닫은 탭 다시 열기(T)', 'Ctrl+Shift+T', '', !closed.length]], x, y);
}
async function closeTab(tab) {
  if (!(await readyToClose(tab))) { editing.editor.focus(); return false; }
  const i = tabs.indexOf(tab);
  if (i < 0) return tab.savedAs ? closeTab(tab.savedAs) : true; // HWPX로 저장하면서 새 탭으로 바뀌었으면 그 탭을 닫는다
  tabs.splice(i, 1);
  if (tab.path) { closed.push({ path: tab.path, at: i }); closed.splice(0, closed.length - 20); }
  stopRecovery(tab);
  if (split.tab === tab) closeSplit();
  if (isDirty(tab) || tab.recoveryKept) dropRecovery(tab.path, tab.name, copyKey(tab)); // 고친 것을 버리고 닫음(되돌려서 고친 것이 없어진 때도)
  const wasActive = activeTab === tab;
  if (wasActive) { saveTabView(); pdfPages.leave(); activeTab = null; }
  const next = wasActive && tabs[Math.min(i, tabs.length - 1)];
  if (next) activateTab(next); else if (wasActive && !closing) emptied(); else renderTabs();
  try { tab.adapter?.dispose(); } catch { /* 이미 해제 */ }
  tab.arc?.close();
  return true;
}
/** 마지막 탭을 닫았다: 문서 창은 홈으로, 압축 창과 보기 창은 닫는다 */
function emptied() { if (deskApp() && winKind !== 'doc') { renderTabs(); closeWindow(); } else openHome(); }
function showWelcome() {
  Object.assign(state, { adapter: null, kind: null, name: '', path: null, bytes: null });
  viewer.close();
  $('settings-page').hidden = $('archive-page').hidden = $('sheet-page').hidden = $('text-page').hidden = $('media-page').hidden = true; $('welcome').hidden = false; $('pages').hidden = true; $('sidebar').hidden = true;
  showPageTab(false); showSlideTab(false); showFileTab(null); closeToc(); closeSplit();
  attachSlides(null); document.body.classList.remove('pdf-doc', 'word-doc', 'slides-doc'); toTop.look();
  showEditTabs(false);
  editing.attachWord(null); editing.attach(null);
  $('findpanel').hidden = true; $('hwpx-bar').hidden = true; $('doc-name').textContent = '';
  for (const id of ['btn-save', 'btn-saveas', 'btn-export', 'btn-print', 'btn-prev', 'btn-next', 'page-input', 'btn-zoom-out', 'btn-zoom-in', 'sel-zoom', 'btn-find', 'btn-docinfo', 'btn-browser']) $(id).disabled = true;
  document.querySelectorAll('[data-view]:not([data-view="thumbs"])').forEach((b) => { b.disabled = true; });
  ruler?.update(); showWhere(); taskPane?.update();
  $('page-total').textContent = '/ 0';
  showKind();
  setWindowTitle(APP_NAME);
  renderRecent();
  renderTabs();
  status('');
}
function renderTabs() {
  const list = $('tablist');
  list.innerHTML = '';
  const shown = tabs.filter(onBar), first = shown.includes(activeTab) ? activeTab : shown[0];
  $('tabbar').classList.toggle('solo', winKind !== 'doc' && shown.length === 1); // 사진·영상·압축 창은 파일이 하나면 탭 대신 이름만 길게
  for (const t of shown) {
    const el = document.createElement('div');
    el.className = `tab${t === activeTab ? ' active' : ''}`;
    el.setAttribute('role', 'tab');
    el.setAttribute('aria-selected', String(t === activeTab));
    el.tabIndex = t === first ? 0 : -1;
    el.title = t.path || t.name;
    const art = t.kind === 'settings' ? icon('settings', 18) : t.blank ? icon('newtab', 18) : kindIcon(kindLabel(t.name), true);
    el.innerHTML = `${art}<span class="tab-name"></span><button class="tab-x" title="닫기 (Ctrl+W)" aria-label="닫기">×</button>`;
    el.querySelector('.tab-name').textContent = (isDirty(t) ? '* ' : t.kind === 'media' && t.arc.playing ? '♪ ' : '') + t.name;
    el.addEventListener('click', (e) => { if (e.target.closest('.tab-x')) closeTab(t); else if (t !== activeTab) activateTab(t); });
    el.addEventListener('auxclick', (e) => { if (e.button === 1) { e.preventDefault(); closeTab(t); } });
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); tabMenu(t, e.clientX, e.clientY); });
    el.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        const k = (tabs.indexOf(t) + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
        activateTab(tabs[k]); (list.querySelector('.tab.active') || $('brand')).focus();
      }
    });
    list.appendChild(el);
  }
  list.querySelector('.tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  updateSplitButton(); drawBrand(); if (!taking) tellTabs(tabs);
}
/** 앱 표지이자 홈 단추. 보이는 모양은 늘 같고, 홈에 있는지는 읽어 주는 프로그램에만 알린다 */
function drawBrand() { if (!activeTab || !onBar(activeTab)) $('brand').setAttribute('aria-current', 'page'); else $('brand').removeAttribute('aria-current'); }
$('brand').querySelector('.brand-mark').innerHTML = markSvg('#fff', '#FFD08A');
$('brand').onclick = async () => { if (await homeHere()) openHome(); };
$('tab-new').onclick = () => openDialog();
setupTabDrag($('tablist'), (from, to) => { const shown = tabs.filter(onBar); if (from !== to) tabs.splice(0, tabs.length, ...tabs.filter((t) => !onBar(t)), ...movedTo(shown, shown[from], to)); renderTabs(); });
// 탭이 넘치면 마우스 휠로 가로로 넘긴다(세로 스크롤 없음)
$('tablist').addEventListener('wheel', (e) => {
  if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { $('tablist').scrollLeft += e.deltaY; e.preventDefault(); }
}, { passive: false });

function showDocument() {
  const a = state.adapter;
  $('welcome').hidden = true; $('settings-page').hidden = $('archive-page').hidden = $('sheet-page').hidden = $('text-page').hidden = $('media-page').hidden = true;
  $('pages').hidden = false;
  $('sidebar').hidden = settings.thumbs === false;
  showPageTab(state.kind === 'pdf'); showSlideTab(state.kind === 'slides'); showFileTab(null);
  showEditTabs(state.kind === 'hwp' || state.kind === 'word');
  if (state.kind !== 'word') editing.attachWord(null);
  editing.attach(state.kind === 'hwp' ? a : null, state.kind === 'hwp' ? hwpFlags(state.bytes) : null);
  if (state.kind === 'word') editing.attachWord(a);
  attachSlides(state.kind === 'slides' ? a : null).catch((e) => console.error('슬라이드 고치기', e));
  $('findpanel').hidden = true;
  $('btn-find').disabled = false; document.body.classList.toggle('pdf-doc', state.kind === 'pdf'); document.body.classList.toggle('word-doc', state.kind === 'word'); document.body.classList.toggle('slides-doc', state.kind === 'slides');
  if (state.kind === 'pdf') { a.onLayer = (i) => { if (state.adapter === a) pdfMarks.onLayer(i); }; a.onEdit = () => pdfTouched([]); a.onWarn = (m) => notify(m); }
  for (const id of ['btn-save', 'btn-saveas', 'btn-export', 'btn-print', 'btn-prev', 'btn-next', 'page-input', 'btn-zoom-out', 'btn-zoom-in', 'sel-zoom', 'btn-docinfo', 'btn-browser']) $(id).disabled = false;
  $('btn-browser').disabled = state.kind === 'slides'; // 슬라이드를 웹 문서로 바꾸는 길은 없다
  document.querySelectorAll('[data-view]:not([data-view="split-menu"])').forEach((b) => { b.disabled = false; });
  document.querySelectorAll('#rb-marks button').forEach((b) => { b.disabled = state.kind !== 'hwp'; });
  updateSplitButton(); showKind();
  updateTitle();
  viewer.open(a);
  ruler?.update(); showWhere();
  buildThumbs();
  updatePageTotal();
  checkFonts();
  checkHwpxOffer();
  if (!$('tocpanel').hidden) loadToc();
}

// 한글처럼 "파일명 [폴더 경로] - 오픈두루"
function windowTitleFor(name, path, dirty) {
  const dir = path ? path.replace(/[\\/][^\\/]*$/, '') : '';
  const sep = path && path.includes('\\') ? '\\' : '/';
  return `${dirty ? '* ' : ''}${name}${dir ? ` [${dir}${sep}]` : ''} - ${APP_NAME}`;
}
function setWindowTitle(t) {
  document.title = t;
  try { window.__TAURI__?.window?.getCurrentWindow?.().setTitle?.(t)?.catch?.(() => {}); } catch { /* 웹 */ }
}

function updateTitle() {
  staleStatus(activeTab?.adapter);
  if (PAGELESS.includes(activeTab?.kind)) { sheetEdited(activeTab); return; }
  const a = state.adapter;
  $('doc-name').textContent = (a && a.dirty ? '* ' : '') + state.name;
  setWindowTitle(windowTitleFor(state.name, state.path, a && a.dirty));
  if (activeTab) { activeTab.name = state.name; renderTabs(); }
  if (activeTab && a && a.dirty) keepCopy(activeTab);
}
/** 저장하지 않은 내용의 복구 사본을 때맞춰 남긴다 */
function keepCopy(tab) {
  scheduleRecovery(tab, (t) => copyOf(t.kind, t.adapter), { idle: Number(settings.save?.idle ?? 30), every: settings.save?.every ?? 'auto', onFail: () => status('복구용 자동 저장 실패') });
}
function updatePageTotal() { $('page-total').textContent = `/ ${state.adapter.pageCount()}`; $('page-input').max = state.adapter.pageCount(); }

// ---------------- 쪽 목록(왼쪽) ----------------
let thumbObserver = null;
function buildThumbs() {
  $('sidebar').innerHTML = '';
  refreshThumbs();
}
/** 쪽 목록을 지금 문서에 맞춘다. 있는 그림은 새 그림을 다 읽은 뒤에 바꾸므로 하얘지지 않는다 */
function refreshThumbs() {
  const side = $('sidebar'), a = state.adapter;
  if (thumbObserver) thumbObserver.disconnect();
  thumbObserver = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { if (state.kind === 'pdf') drawThumb(e.target); else drawThumbLater(e.target); thumbObserver.unobserve(e.target); }
  }, { root: side, rootMargin: '300px 0px' });
  const old = [...side.children];
  for (const el of old.splice(a.pageCount())) el.remove();
  old.forEach((el, i) => { const t = el.firstElementChild, { width, height } = a.pageSize(i); t.style.height = `${Math.round((120 * height) / width)}px`; thumbObserver.observe(t); });
  for (let i = old.length; i < a.pageCount(); i++) {
    const wrap = document.createElement('div');
    wrap.className = 'thumb-wrap';
    const t = document.createElement('div');
    t.className = 'thumb' + (a.selected && a.selected.has(i) ? ' selected' : '');
    t.dataset.index = i;
    const { width, height } = a.pageSize(i);
    t.style.height = `${Math.round((120 * height) / width)}px`;
    t.innerHTML = `<span class="tn">${i + 1}</span>`;
    t.addEventListener('click', (ev) => onThumbClick(ev, i));
    if (state.kind === 'pdf' || state.kind === 'slides') makeDraggable(t, i);
    if (state.kind === 'slides') t.addEventListener('contextmenu', (ev) => { if (!slideEdit?.on) return; ev.preventDefault(); slideEdit.thumbMenu(i, ev.clientX, ev.clientY); });
    wrap.appendChild(t);
    side.appendChild(wrap);
    thumbObserver.observe(t);
  }
  pdfPages.paint();
}

// 보이는 목록이 여럿이면 사이사이 화면에 틈을 주며 차례로 그린다
let thumbTurn = Promise.resolve();
function drawThumbLater(t) { thumbTurn = thumbTurn.then(() => (t.isConnected ? drawThumb(t) : null)).then(() => new Promise((r) => setTimeout(r, 0))); }
async function drawThumb(t) {
  const i = Number(t.dataset.index);
  const a = state.adapter, turn = t.odTurn = (t.odTurn || 0) + 1, fresh = () => state.adapter === a && t.isConnected && t.odTurn === turn;
  const put = (el) => { const old = t.querySelector('img, canvas'); if (old) old.replaceWith(el); else t.prepend(el); };
  try {
    if (state.kind === 'hwp') {
      const svg = await a.thumbSvg(i);
      if (!fresh() || t.odSvg === svg) return; // 그림이 그대로인 쪽은 다시 읽지 않는다
      const img = new Image(), url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
      img.alt = `${i + 1}쪽`;
      try { await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error('쪽 그림을 읽지 못했습니다')); img.src = url; }); await img.decode?.().catch(() => {}); } finally { URL.revokeObjectURL(url); }
      if (!fresh()) return;
      put(img); t.odSvg = svg;
    } else {
      const c = document.createElement('canvas');
      await a.renderThumb(i, c);
      if (fresh()) put(c);
    }
  } catch (e) { console.warn('thumb', i, e); }
}

let lastClicked = null;
function onThumbClick(ev, i) {
  if (pdfPages.click(ev)) { viewer.goTo(i); return; } // 지울·저장할 페이지를 고르는 중
  const a = state.adapter;
  if (state.kind === 'pdf' && (ev.ctrlKey || ev.metaKey || ev.shiftKey)) {
    if (ev.shiftKey && lastClicked != null) {
      const [s, e] = [Math.min(lastClicked, i), Math.max(lastClicked, i)];
      for (let k = s; k <= e; k++) a.selected.add(k);
    } else if (a.selected.has(i)) a.selected.delete(i);
    else a.selected.add(i);
  } else if (state.kind === 'pdf') {
    a.selected.clear();
    a.selected.add(i);
  }
  lastClicked = i;
  pdfPages.paint();
  viewer.goTo(i);
}

// 쪽 그림을 끌어 순서 바꾸기. HTML 끌어 놓기(draggable)는 앱이 파일 끌어 놓기를 받는 동안(윈도우) 동작하지 않아
// 포인터 이벤트로 직접 만든다. 6px 넘게 움직여야 끌기로 보고, 그렇지 않으면 그냥 클릭(쪽 고르기)이다.
let thumbDrag = null;
function makeDraggable(t, i) {
  t.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    thumbDrag = { from: i, x: e.clientX, y: e.clientY, active: false, over: null, el: t };
  });
}
window.addEventListener('pointermove', (e) => {
  const d = thumbDrag;
  if (!d) return;
  if (!d.active) {
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return;
    d.active = true;
    d.el.classList.add('dragging-src');
    document.body.classList.add('thumb-dragging');
  }
  const over = document.elementFromPoint(e.clientX, e.clientY)?.closest('.thumb');
  if (d.over && d.over !== over) d.over.classList.remove('drag-over');
  if (over && over !== d.el) over.classList.add('drag-over');
  d.over = over && over !== d.el ? over : null;
  const side = $('sidebar').getBoundingClientRect();
  if (e.clientY < side.top + 30) $('sidebar').scrollTop -= 12;
  else if (e.clientY > side.bottom - 30) $('sidebar').scrollTop += 12;
});
window.addEventListener('pointerup', () => {
  const d = thumbDrag;
  thumbDrag = null;
  if (!d || !d.active) return;
  d.el.classList.remove('dragging-src');
  document.body.classList.remove('thumb-dragging');
  // 끌기 뒤에 따라오는 클릭은 쪽 고르기로 치지 않는다
  const eat = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
  window.addEventListener('click', eat, { capture: true, once: true });
  setTimeout(() => window.removeEventListener('click', eat, { capture: true }), 50);
  if (!d.over) return;
  d.over.classList.remove('drag-over');
  const to = Number(d.over.dataset.index);
  if (state.kind === 'slides') { slideEdit?.move(d.from, to); return; }
  state.adapter.move(d.from, to);
  afterPdfEdit(`${d.from + 1}쪽을 ${to + 1}번째로 옮겼습니다`, to);
});


// ---------------- PDF 페이지 편집 ----------------
function afterPdfEdit(msg, goto = viewer.current) {
  viewer.rebuild();
  buildThumbs();
  updatePageTotal();
  updateTitle();
  viewer.goTo(Math.min(goto, state.adapter.pageCount() - 1), false);
  if (split.tab && split.tab.adapter === state.adapter) split.viewer.rebuild();
  if (!$('tocpanel').hidden) loadToc();
  status(msg);
}
const pdfPages = setupPdfPages({ $, viewer, busy, notify, status, afterEdit: afterPdfEdit, saveBytes, fileStem: () => fileStem(), fmtErr, repaint: (l) => pdfRedraw(l), afterMark: (all) => { pdfMarks.forget(); if (all) pdfTouched(null); }, current: () => (state.kind === 'pdf' ? state.adapter : null) });

/** 주석이나 내용을 고친 뒤: 바뀐 쪽만 다시 그린다. pages가 null이면 모든 쪽, resized면 쪽 크기나 글이 바뀌었다 */
let thumbLater = 0; const thumbWait = new Set();
function pdfTouched(pages, resized = false) {
  const a = state.adapter;
  if (resized) { afterPdfEdit(''); return; }
  for (const el of document.querySelectorAll('#pages .page, #pages2 .page')) if (el.__pdf === a && (!pages || pages.includes(Number(el.dataset.index)))) a.paint(Number(el.dataset.index), el);
  updateTitle(); pdfPages.paint(); pdfMarks.drawSel();
  for (const i of pages || a.entries.keys()) thumbWait.add(i);
  clearTimeout(thumbLater);
  thumbLater = setTimeout(() => { for (const i of thumbWait) { const t = $('sidebar').querySelector(`.thumb[data-index="${i}"]`), old = t?.querySelector('canvas'); if (old && state.adapter === a) drawThumb(t).then(() => old.remove()); } thumbWait.clear(); }, 500);
}
/** 글을 고친 쪽을 처음부터 다시 그린다 */
function pdfRedraw(pages) {
  const a = state.adapter; a.hits = []; finder.q = null; // 찾아 둔 자리는 달라졌을 수 있다
  viewer.invalidate(pages); if (split.tab?.adapter === a) split.viewer.invalidate(pages);
  pdfTouched(pages);
}
const pdfMarks = setupPdfMarks({ $, viewer, busy, notify, status, afterMark: pdfTouched, repaint: pdfRedraw, saveBytes, fileStem: () => fileStem(), current: () => (state.kind === 'pdf' ? state.adapter : null) });
$('mk-undo').onclick = () => pdfPages.undo(); $('mk-redo').onclick = () => pdfPages.undo(true);

// ---------------- 저장·인쇄 ----------------
// 저장은 한 번에 하나씩 한다. 저장하는 동안 다시 누르면 끝난 뒤 그때의 내용으로 한 번 더 저장한다
// (겹쳐 돌면 앞의 저장이 나중에 끝나 옛 내용을 덮어쓸 수 있다).
let saving = Promise.resolve(), waiting = null;
function save(ext, { path = null, as = false } = {}) {
  const tab = activeTab;
  if (!tab?.adapter) return Promise.resolve();
  if (waiting && waiting.tab === tab && waiting.ext === ext && waiting.path === path && waiting.as === as) return waiting.done;
  const job = { tab, ext, path, as };
  waiting = job;
  job.done = saving.then(() => { if (waiting === job) waiting = null; return tabs.includes(tab) ? (tab.kind === 'text' ? saveText : saveTab)(tab, ext, path, as) : undefined; });
  saving = job.done.catch(() => {});
  return job.done;
}
/** 웹: 저장할 자리를 정한다 → 손잡이 | null(그만둠). 원본을 남겨 둘 곳이 없어, 처음 덮어쓰기 전에 한 번 묻는다 */
async function webPlace(tab, name, as) {
  if (tab.handle && !as) {
    const now = tab.disk ? await webFiles.readNow(tab.handle) : null, changed = now && (await fingerprint(now)) !== (await tab.disk);
    if (changed || !tab.overAsked) {
      const pick = await askChoice({
        title: changed ? '다른 프로그램에서 바뀐 파일' : '원래 파일에 저장',
        text: changed ? `${tab.name}을(를) 연 뒤에 다른 프로그램에서 파일이 바뀌었습니다. 덮어쓰면 그 내용은 사라집니다.` : `${tab.name}에 고친 내용을 덮어씁니다. 고치기 전 내용은 남지 않습니다.`,
        buttons: [{ a: 'cancel', label: '취소' }, { a: 'over', label: '덮어쓰기', danger: true }, { a: 'as', label: '새 파일로 저장', primary: true }],
      });
      if (pick !== 'over' && pick !== 'as') return null;
      if (pick === 'as') return webPlace(tab, name, true);
    }
    if (await webFiles.mayWrite(tab.handle)) { tab.overAsked = true; return tab.handle; }
    notify('브라우저에서 이 파일에 저장하는 것을 허용하지 않았습니다. 새 파일로 저장하십시오.'); return null;
  }
  const to = await webFiles.pickSave(name); if (!to) return null;
  for (const t of tabs) if (t !== tab && t.handle && await t.handle.isSameEntry(to)) { notify('같은 이름의 파일이 열려 있습니다. 다른 이름을 지정하십시오.'); return null; }
  return to;
}
async function saveTab(tab, ext, path, as = false) {
  // 저장하는 동안 다른 탭으로 옮겨도 이 문서의 이름과 자리에 저장한다
  const a = tab.adapter;
  if (tab.kind === 'sheet' && tab === activeTab && !(await sheetPage.settle())) return; // 치던 칸을 넣지 못했으면 그대로 둔다
  if (tab.kind === 'word' && tab === activeTab) await editing.word.settle();
  await a.idle?.();
  const src = { kind: tab.kind, name: tab.name, path: tab.path, bytes: tab === activeTab && hasPages(tab) ? state.bytes : tab.bytes };
  ext = ext || a.defaultExt();
  // 고친 것이 없으면 쓰지 않는다. 그사이 다른 프로그램이 고친 파일을 옛 내용으로 덮지 않게
  const own = ext === a.defaultExt() && src.name.toLowerCase().endsWith(`.${ext}`) && !!src.path && isApp() && (!path || samePath(path, src.path));
  if (own && !a.dirty && (await window.__TAURI__.fs.exists(src.path).catch(() => false))) { status('변경 내용 없음'); return; }
  if (path && tabs.some((x) => x !== tab && samePath(x.path, path))) { notify('같은 이름의 파일이 열려 있습니다. 다른 이름을 지정하십시오.'); return; }
  // 안전한 저장(이음오피스 결정 0061을 참고): 암호·배포용 문서는 저장하지 않고, 쓰기 전에 결과를 다시 열어 보고,
  // 연 파일 자리에 처음 덮어쓸 때는 원본을 남긴다.
  const flags = src.kind === 'hwp' ? hwpFlags(src.bytes) : null;
  if (flags?.distributed) { notify('배포용 문서는 저장할 수 없습니다.'); return; }
  if ((a.password != null || a.writeLock) && (ext === 'hwp' || ext === 'odt')) {
    if (path) { notify('암호는 HWPX로 저장할 때만 걸 수 있습니다.'); return; }
    const pick = await askChoice({
      title: '암호가 걸린 문서',
      text: `암호는 HWPX로 저장할 때만 걸 수 있습니다. ${src.name.replace(/\.(hwp|odt)$/i, '.hwpx')}로 저장하시겠습니까?`,
      buttons: [{ a: 'cancel', label: '취소' }, { a: 'hwpx', label: 'HWPX로 저장', primary: true }],
    });
    if (pick === 'hwpx') await saveEditedAsHwpx(tab);
    return;
  }
  const newer = own && tab.disk ? await changedOutside(src.path, tab.disk, src.bytes) : null;
  if (newer) {
    const pick = await askChoice({
      title: '다른 프로그램에서 바뀐 파일',
      text: `${src.name}을(를) 연 뒤에 다른 프로그램에서 파일이 바뀌었습니다. 덮어쓰면 그 내용은 백업 폴더에만 남습니다.`,
      buttons: [{ a: 'cancel', label: '취소' }, { a: 'over', label: '덮어쓰기', danger: true }, { a: 'as', label: '다른 이름으로 저장', primary: true }],
    });
    if (pick === 'as') { const to = await pickSavePath(src.name, [ext]); if (to) return saveTab(tab, ext, to); }
    if (pick !== 'over') return;
  }
  // 워드·엑셀·파워포인트·ODT 문서는 원본을 처음 덮어쓰기 전에, 고치기 전 파일을 옆에 남길지 묻는다(탭마다 한 번)
  let asked = false;
  if (own && (['word', 'sheet', 'slides'].includes(src.kind) || ext === 'odt') && src.bytes && !tab.wordSaveAsked) {
    const what = { word: '워드', sheet: '엑셀', slides: '파워포인트', hwp: 'ODT' }[src.kind];
    const pick = await askChoice({
      title: `${what} 문서 저장`,
      text: `${src.name}에 고친 내용을 덮어씁니다. 고치기 전 파일을 같은 폴더에 남기시겠습니까?`,
      buttons: [{ a: 'cancel', label: '취소' }, { a: 'over', label: '그냥 덮어쓰기', danger: true }, { a: 'keep', label: '원본 남기고 저장', primary: true }],
    });
    if (pick !== 'keep' && pick !== 'over') return;
    if (pick === 'keep') {
      try { await keepBeside(src.path, newer || src.bytes); } catch (e) { notify(`원본을 남기지 못해 저장하지 않았습니다.\n${fmtErr(e)}`); return; }
    }
    asked = true;
  }
  // 안드로이드 태블릿: 연 자리에 쓸 수 있으면 그 자리에 저장한다. 아니면 새 파일로
  const over = !path && window.duruOver;
  let here = !!over && !as && !!tab.over && ext === a.defaultExt() && src.name.toLowerCase().endsWith(`.${ext}`);
  if (here && !a.dirty) { status('변경 내용 없음'); return; }
  // 고친 HWP를 처음 저장할 때 한 번 HWPX로 저장할지 묻는다(탭마다 한 번). HWP로 저장하는 것도 그대로 된다.
  if (!path && !as && ext === 'hwp' && a.dirty && !tab.hwpSaveAsked && /\.hwp$/i.test(src.name)) {
    tab.hwpSaveAsked = true;
    const pick = await askChoice({
      title: '저장 형식',
      text: `고친 내용을 ${src.name.replace(/\.hwp$/i, '.hwpx')}(HWPX)로 저장하시겠습니까? HWP로 저장하면 ${over && !here ? '새 파일을 만듭니다' : '지금 파일에 덮어씁니다'}.`,
      buttons: [{ a: 'cancel', label: '취소' }, { a: 'hwp', label: 'HWP로 저장' }, { a: 'hwpx', label: 'HWPX로 저장', primary: true }],
    });
    if (pick === 'cancel' || pick == null) { tab.hwpSaveAsked = false; return; }
    if (pick === 'hwpx') { await saveEditedAsHwpx(tab); return; }
    tab.overAsked = true; // 덮어쓴다고 이미 알렸다
  }
  if (here) {
    const now = await over.look(tab.over); if (now === 'gone') here = false;
    if (here && (now === 'changed' || !tab.overAsked)) {
      const pick = await askChoice({
        title: now === 'changed' ? '다른 앱에서 바뀐 파일' : '원래 파일에 저장',
        text: now === 'changed' ? `${src.name}을(를) 연 뒤에 다른 앱에서 파일이 바뀌었습니다. 덮어쓰면 그 내용은 사라집니다.` : `${src.name}에 고친 내용을 덮어씁니다. 고치기 전 내용은 남지 않습니다.`,
        buttons: [{ a: 'cancel', label: '취소' }, { a: 'over', label: '덮어쓰기', danger: true }, { a: 'as', label: '새 파일로 저장', primary: true }],
      });
      if (pick !== 'over' && pick !== 'as') return;
      if (pick === 'as') here = false; else tab.overAsked = true;
    }
  }
  const base = src.name.replace(DOC_END, ''), web = !path && webSaves() ? await webPlace(tab, `${base}.${ext}`, as || ext !== a.defaultExt()) : null;
  if (!path && !web && webSaves()) return;
  busy(true, '저장하는 중');
  try {
    const edited = a.dirty;
    if (edited && a.refreshPreview) await a.refreshPreview();
    const edits = a.edits;
    const bytes = await a.export(ext);
    if (a.verifyExport) {
      const v = await a.verifyExport(bytes, ext);
      if (!v.ok) {
        busy(false);
        const go = await askChoice({
          title: '저장 결과 확인',
          text: `저장할 파일을 다시 열어 보니 ${v.reason}. 그대로 저장하면 한글에서 다르게 보이거나 열리지 않을 수 있습니다.`,
          buttons: [{ a: 'cancel', label: '저장 안 함', primary: true }, { a: 'save', label: '그래도 저장' }],
        });
        if (go !== 'save') return;
        busy(true, '저장하는 중');
      }
    }
    const sameKind = src.name.toLowerCase().endsWith(`.${ext}`);
    // 이미 디스크에 있는 같은 형식의 파일이면 묻지 않고 그 자리에 저장한다(Ctrl+S, 한글과 같음).
    // 다른 이름·형식은 '다른 이름으로 저장'(변환)에서 고른다. 처음 덮어쓸 때 원본은 백업 폴더에 남긴다.
    if (!path && sameKind && src.path && isApp()) path = src.path;
    if (web) await webFiles.writeTo(web, bytes);
    const r = web ? { web } : here ? await over.save(bytes, tab.over) : path
      ? await writeToPath(path, bytes, { originalPath: src.path, originalBytes: src.bytes, newer, bak: settings.save?.bak })
      : await saveBytes(bytes, `${base}.${ext}`, {
        defaultPath: sameKind && src.path ? src.path : null,
        originalPath: src.path, originalBytes: src.bytes, bak: settings.save?.bak,
      });
    if (r) {
      if ((r.path || web) && ext === a.defaultExt()) tab.disk = fingerprint(bytes);
      if (web && web !== tab.handle && web.name.toLowerCase().endsWith(`.${a.defaultExt()}`)) { // 새 자리가 지금 문서의 자리가 된다
        Object.assign(tab, { handle: web, name: web.name, overAsked: true, hwpSaveAsked: true }); if (a.name != null) a.name = web.name;
        if (tab === activeTab) state.name = web.name;
      }
      if (r.uri && !here && ext === a.defaultExt()) tookPlace(tab, r);
      if (asked) tab.wordSaveAsked = true; // 저장에 실패하면 다음에 다시 묻는다
      // 저장하는 동안 더 고쳤으면(되돌리기 포함) 아직 저장하지 않은 문서로 남긴다. 다른 형식으로 내보낸 것은 이 문서를 저장한 것이 아니다
      if (ext === a.defaultExt() && tab.bytes) { // 문서 비교나 붙이기 같은 도구가 저장한 내용을 쓰게
        tab.bytes = bytes.slice(); if (tab === activeTab) state.bytes = tab.bytes;
        if ('openPassword' in a) a.openPassword = a.password;
      }
      if (a.edits === edits && ext === a.defaultExt()) {
        stopRecovery(tab);
        dropRecovery(src.path, src.name, src.path ? null : copyKey(tab));
        a.dirty = false;
      }
      // 다른 이름으로 저장하면 엑셀·한글처럼 그 사본이 지금 문서가 된다(이어서 저장해도 원본은 그대로). 아직 파일이 없던 문서도 같다
      if (r.path && !samePath(r.path, tab.path)) {
        const name = r.path.split(/[\\/]/).pop();
        if (name.toLowerCase().endsWith(`.${a.defaultExt()}`)) {
          Object.assign(tab, { path: r.path, name, wordSaveAsked: true, hwpSaveAsked: true });
          if (a.name != null) a.name = name;
          if (tab === activeTab) Object.assign(state, { path: r.path, name });
          addRecent(r.path, name);
        }
      }
      updateTitle();
      const also = r.path ? await saveAlso(tab, ext, r.path) : '';
      status(`${web?.name || `${base}.${ext}`} (${Math.round(bytes.length / 1024)}KB)로 저장했습니다${r.backup ? '. 덮어쓰기 전 원본은 백업 폴더에 남겼습니다' : ''}${r.bak === false ? '. 백업 파일은 만들지 못했습니다' : ''}${also}`);
      const old = tab === activeTab ? editing.staleToc() : '';
      if (old) notify(`${old}.`);
      return true;
    }
  } catch (e) {
    console.error(e);
    notify(`저장하지 못했습니다.\n${fmtErr(e)}`);
  } finally { busy(false); }
}
/** 안드로이드: 새로 저장한 파일이 지금 문서의 자리가 된다. 이어서 저장하면 묻지 않고 거기에 쓴다 */
function tookPlace(tab, { uri, name, kept }) {
  Object.assign(tab, { over: uri, uri: kept ? uri : '', name, overAsked: true, hwpSaveAsked: true });
  if (tab.adapter.name != null) tab.adapter.name = name;
  if (tab === activeTab) state.name = name;
  if (kept) addRecent(uri, name);
}
/** 동시 저장: 저장할 때마다 설정에서 고른 형식으로 한 벌 더 저장한다. 상태 줄에 이어 붙일 글을 돌려준다 */
const madeAlso = new Map(); // 문서 → 이번 실행에서 그 문서로 만든 파일. 같은 문서를 다시 저장할 때만 묻지 않고 바꾼다
async function saveAlso(tab, ext, path) {
  const want = settings.save?.also || 'none', a = tab.adapter;
  if (want === 'none' || (tab.kind !== 'hwp' && tab.kind !== 'word') || !isApp()) return '';
  if (a.password != null || a.openPassword != null || a.info?.locked) return '. 암호나 제한이 있는 문서는 동시 저장하지 않습니다';
  const sep = path.includes('\\') ? '\\' : '/', at = path.lastIndexOf(sep), title = path.slice(at + 1).replace(/\.[^.]+$/, '');
  const dir = (settings.save.alsoDir || path.slice(0, at)).replace(/[\\/]$/, ''), id = `${path}|${dir}|${want}`.toLowerCase(), { fs } = window.__TAURI__;
  let target = madeAlso.get(id) || `${dir}${sep}${title}.${want}`;
  const taken = (p) => samePath(p, path) || tabs.some((t) => samePath(t.path, p));
  if (taken(target)) return '';
  if (!madeAlso.has(id) && await fs.exists(target).catch(() => false)) {
    busy(false);
    const go = await askChoice({ title: '동시 저장', text: `${target} 파일이 이미 있습니다. 이 문서를 저장할 때마다 덮어쓰시겠습니까?`, buttons: [{ a: 'no', label: '이번에는 안 함' }, { a: 'ok', label: '덮어쓰기', danger: true }, { a: 'number', label: '번호 붙이기', primary: true }] });
    if (go !== 'ok' && go !== 'number') return '';
    if (go === 'number') for (let n = 2; taken(target) || await fs.exists(target); n++) target = `${dir}${sep}${title} (${n}).${want}`;
    for (const [k, v] of madeAlso) if (samePath(v, target)) madeAlso.delete(k); // 이제 다른 문서의 것이다
    busy(true, '저장하는 중');
  }
  const made = target.slice(target.lastIndexOf(sep) + 1);
  try {
    const bytes = want === 'pdf' ? await exportPdfBytes(null, { kind: tab.kind, adapter: a, title })
      : a.saveFormats().some((f) => f.ext === want) ? await a.export(want)
        : (await (await import('./convert/doc/app.js')).convertOpen(a, tab.kind, want, title)).bytes;
    await writeToPath(target, bytes);
    madeAlso.set(id, target);
    return `. ${made}도 함께 저장했습니다`;
  } catch (e) { console.error(e); notify(`문서는 저장했지만 ${made}는 함께 저장하지 못했습니다.\n${fmtErr(e)}`); return ''; }
}
$('btn-save').onclick = () => save();
$('btn-export').onclick = () => exportAs();
$('btn-saveas').onclick = () => exportAs(true);

// ---------------- 변환 = 다른 형식으로 저장 (HWP·HWPX·DOCX·PDF·HTML·TXT·PNG·JPG) ----------------
// 앱: 저장 대화상자 아래 "파일 형식"에서 고른다. 웹: 형식을 먼저 묻고 내려받는다.
const fileStem = () => state.name.replace(DOC_END, '');
/** own: 다른 이름으로 저장. 지금 형식과 이름을 먼저 보인다 */
async function exportAs(own = false) {
  if (activeTab?.kind === 'sheet') { // 엑셀은 같은 형식의 다른 이름이나 PDF로
    const tab = activeTab, ext = tab.adapter?.defaultExt(), exts = ext ? [ext, 'pdf'] : ['pdf'], stem = tab.name.replace(/\.[^.]+$/, ''); let path = null, to = exts[0];
    if (isApp()) { path = await pickSavePath(ext ? tab.name : `${stem}.pdf`, exts); if (!path) return; to = path.split('.').pop().toLowerCase(); if (!exts.includes(to)) { notify(`이 문서는 ${exts.map((x) => x.toUpperCase()).join('·')}로만 저장할 수 있습니다.`); return; } } else if (ext && !own) {
      to = await askChoice({ title: '변환', text: '바꿀 형식을 고르십시오.', buttons: [{ a: 'cancel', label: '취소' }, ...exts.map((x) => ({ a: x, label: x.toUpperCase() }))] }); if (!to || to === 'cancel') return;
    }
    if (to === ext) await save(ext, { path, as: true }); else await sheetPdf(tab, path || `${stem}.pdf`, !!path); return;
  }
  if (activeTab?.kind === 'text') { const to = await pickText(activeTab); if (to) await save(to.ext, { path: to.path, as: true }); return; }
  const a = state.adapter;
  if (!a) return;
  const exts = state.kind === 'hwp' ? ['pdf', 'hwp', 'hwpx', 'odt', 'docx', 'html', 'epub', 'txt', 'png', 'jpg'] : state.kind === 'word' ? ['pdf', 'docx', 'hwpx', 'hwp', 'odt', 'html', 'epub', 'txt', 'png', 'jpg'] : state.kind === 'slides' ? ['pdf', state.adapter.defaultExt(), 'png', 'jpg'] : ['pdf', 'docx', 'hwpx', 'odt', 'html', 'epub', 'txt', 'png', 'jpg'];
  let ext, path = null; const now = a.defaultExt();
  if (own && exts.includes(now)) exts.unshift(...exts.splice(exts.indexOf(now), 1));
  if (own && !isApp()) ext = now;
  else if (isApp()) {
    path = await pickSavePath(own ? (state.path || `${fileStem()}.${now}`) : `${fileStem()}.pdf`, exts);
    if (!path) return;
    ext = (path.split('.').pop() || '').toLowerCase();
    if (ext === 'jpeg') ext = 'jpg';
    if (ext === 'htm') ext = 'html';
    if (!exts.includes(ext)) { notify(`이 문서는 ${exts.map((x) => x.toUpperCase()).join('·')}로만 바꿀 수 있습니다.`); return; }
  } else {
    ext = await askChoice({ title: '변환', text: '바꿀 형식을 고르십시오.', buttons: [{ a: 'cancel', label: '취소' }, ...exts.map((x) => ({ a: x, label: x.toUpperCase() }))] });
    if (!ext || ext === 'cancel') return;
  }
  if (ext === 'png' || ext === 'jpg') return exportImages(ext, path);
  if (ext === 'pdf' && state.kind !== 'pdf') return exportPdf(path);
  if (path && ext === 'hwpx' && state.kind === 'hwp' && a.defaultExt() !== 'hwpx') return saveEditedAsHwpx(activeTab, path); // 한글처럼 저장한 HWPX가 지금 문서가 된다
  if (!a.saveFormats().some((f) => f.ext === ext)) return exportOther(ext, path);
  return save(ext, { path, as: true });
}
async function sheetPdf(tab, path, app) {
  busy(true, 'PDF로 바꾸는 중');
  try {
    const made = await sheetPage.pages(tab.arc, (i, n) => busy(true, `시트 읽는 중 (${i}/${n})`)), count = made.pageCount(), bytes = await made.build({ onPage: (i, n) => busy(true, `PDF로 바꾸는 중 (${i}/${n}쪽)`) });
    const r = app ? await writeToPath(path, bytes) : await downloadBytes(bytes, path);
    if (r !== false) status(`${path.split(/[\\/]/).pop()} (${count}쪽, ${Math.round(bytes.length / 1024).toLocaleString('ko-KR')}KB)로 바꿔 저장했습니다`);
  } catch (e) { console.error(e); notify(`PDF로 바꾸지 못했습니다.\n${fmtErr(e)}`); } finally { busy(false); }
}
async function exportPdfBytes(onPage, { kind, adapter, title } = { kind: state.kind, adapter: state.adapter, title: fileStem() }) {
  if (kind === 'word' && adapter === state.adapter) await editing.word.settle();
  if (kind !== 'hwp') return adapter.export('pdf');
  const { createIo } = await import('./convert/platform-io.js');
  const io = createIo({ openHwp: openHwpForConvert, onLog: (m) => console.info(m) });
  try { return await io.adapterPdf(adapter, { quality: 'vector', dpi: 200, title, onPage }); } finally { await io.dispose(); }
}
async function exportPdf(path) {
  if (state.kind === 'hwp' && hwpFlags(state.bytes)?.distributed && (await askDistributed([state.name], { action: 'PDF로 만들기' })) !== 'continue') return;
  busy(true, 'PDF로 바꾸는 중');
  try {
    const bytes = await exportPdfBytes();
    const r = path ? await writeToPath(path, bytes, { originalPath: state.path, originalBytes: state.bytes }) : await downloadBytes(bytes, `${fileStem()}.pdf`);
    if (r) status(`${(path || `${fileStem()}.pdf`).split(/[\\/]/).pop()} (${Math.round(bytes.length / 1024)}KB)로 바꿔 저장했습니다`);
  } catch (e) { notify(`PDF로 바꾸지 못했습니다.\n${fmtErr(e)}`); } finally { busy(false); }
}
/** 지금 문서를 웹 문서로 바꿔 기본 브라우저에서 본다. 파일은 임시 폴더에 두고, 다음에 볼 때와 앱을 켤 때 지운다 */
async function viewInBrowser() {
  const a = state.adapter;
  if (!a) return;
  if (state.kind === 'hwp' && hwpFlags(state.bytes)?.distributed) { notify('배포용 문서는 웹 문서로 바꿀 수 없습니다.'); return; }
  if (state.kind === 'word' && a.info?.locked) { notify('편집이 제한된 워드 문서는 웹 문서로 바꿀 수 없습니다.'); return; }
  const page = isApp() ? null : window.open('', '_blank');
  busy(true, '웹 문서로 바꾸는 중');
  try {
    if (state.kind === 'word') await editing.word.settle();
    await new Promise((r) => setTimeout(r, 30));
    const conv = await import('./convert/doc/app.js'), title = fileStem();
    const r = state.kind === 'pdf' ? await conv.convertPdfTo(await a.export('pdf'), 'html', { title }) : await conv.convertOpen(a, state.kind, 'html', title);
    if (isApp()) { if (!(await window.__TAURI__.core.invoke('view_html', r.bytes))) throw new Error('브라우저를 열지 못했습니다.'); }
    else if (page) page.location = URL.createObjectURL(new Blob([r.bytes], { type: 'text/html;charset=utf-8' }));
    status('웹 브라우저에서 열었습니다');
  } catch (e) { page?.close(); console.error(e); notify(`웹 브라우저로 보지 못했습니다.\n${fmtErr(e)}`); } finally { busy(false); }
}
/** 한글·워드·PDF를 서로 바꾸거나 웹 문서·텍스트로. 원본은 그대로 두고 새 파일로만 저장한다 */
const KIND_NAMES = { docx: '워드 문서', hwp: '한글 문서', hwpx: '한글 문서', odt: 'ODT 문서', html: '웹 문서', epub: '전자책', txt: '텍스트' };
async function exportOther(ext, path) {
  const a = state.adapter, name = KIND_NAMES[ext], src = { path: state.path, bytes: state.bytes, kind: state.kind };
  if (src.kind === 'hwp' && hwpFlags(src.bytes)?.distributed) { notify(`배포용 문서는 ${name}로 바꿀 수 없습니다.`); return; }
  if (src.kind === 'word' && a.info?.locked) { notify(`편집이 제한된 워드 문서는 ${name}로 바꿀 수 없습니다.`); return; }
  busy(true, `${name}로 바꾸는 중`);
  try {
    if (src.kind === 'word') await editing.word.settle();
    await new Promise((r) => setTimeout(r, 30)); // 안내 글이 먼저 보이게
    const conv = await import('./convert/doc/app.js'), title = fileStem();
    let r;
    if (src.kind !== 'pdf') r = await conv.convertOpen(a, src.kind, ext, title);
    else if (ext === 'hwp' || ext === 'hwpx') { const { convertPdf } = await import('./convert/pdf-to-hwp/app.js'); r = await convertPdf(await a.export('pdf'), { format: ext, progress: (f) => busy(true, `${name}로 바꾸는 중 ${Math.round(f * 100)}%`) }); }
    else r = await conv.convertPdfTo(await a.export('pdf'), ext, { title, progress: (f) => busy(true, `${name}로 바꾸는 중 ${Math.round(f * 100)}%`) });
    const saved = path ? await writeToPath(path, r.bytes, { originalPath: src.path, originalBytes: src.bytes }) : await downloadBytes(r.bytes, `${title}.${ext}`);
    if (!saved) return;
    busy(false);
    status(`${(path || `${title}.${ext}`).split(/[\\/]/).pop()} (${Math.round(r.bytes.length / 1024)}KB)로 바꿔 저장했습니다`);
    const list = r.warnings || r.lost.map((x) => `${x}`);
    if (list.length) notify(`${name}로 바꿔 저장했습니다. 빠졌거나 원본과 다른 내용:\n\n${list.map((w) => `· ${w}`).join('\n')}`);
  } catch (e) { console.error(e); notify(`${name}로 바꾸지 못했습니다.\n${fmtErr(e)}`); } finally { busy(false); }
}
/** 그림으로 바꿀 때 고르는 것: 해상도와 JPG 화질 두 가지만 */
async function askImageOptions(ext) {
  const { dialog } = await import('./tools/tools-panel.js');
  const prev = settings.imageExport || {};
  return new Promise((resolve) => {
    const d = dialog(`${ext.toUpperCase()} 그림으로 바꾸기`, `
      <div class="odc-opts odt-imgopts">
        <label>해상도 <select class="odt-dpi">
          <option value="96">96 dpi (화면용)</option>
          <option value="150">150 dpi (보통)</option>
          <option value="300">300 dpi (인쇄용)</option></select></label>
        ${ext === 'jpg' ? `<label>화질 <select class="odt-q">
          <option value="0.92">높음</option><option value="0.82">보통</option><option value="0.65">낮음</option></select></label>` : ''}
      </div>
      <footer><button data-act="close">취소</button><button class="primary" data-act="go">바꾸기</button></footer>`);
    d.$('.odt-dpi').value = String(prev.dpi || 150);
    if (d.$('.odt-q')) d.$('.odt-q').value = String(prev.quality || 0.82);
    let done = false;
    d.onclose = () => { if (!done) { done = true; resolve(null); } };
    d.$('[data-act="go"]').onclick = () => {
      const o = { dpi: Number(d.$('.odt-dpi').value), quality: d.$('.odt-q') ? Number(d.$('.odt-q').value) : 0.92 };
      settings.imageExport = o; saveSettings();
      done = true; d.close(); resolve(o);
    };
  });
}
async function exportImages(ext, path) {
  if (state.kind === 'hwp' && hwpFlags(state.bytes)?.distributed && (await askDistributed([state.name], { action: '그림으로 만들기' })) !== 'continue') return;
  const o = await askImageOptions(ext);
  if (!o) return;
  busy(true, '그림으로 바꾸는 중');
  try {
    const pdf = await exportPdfBytes();
    const stem = path ? path.split(/[\\/]/).pop().replace(/\.[^.]+$/, '') : fileStem();
    const { pdfToImages } = await import('./tools/pdf-tools.js');
    const imgs = await pdfToImages(pdf, { format: ext === 'jpg' ? 'jpeg' : 'png', dpi: o.dpi, quality: o.quality, baseName: stem, onProgress: (f) => busy(true, `그림으로 바꾸는 중 ${Math.round(f * 100)}%`) });
    if (imgs.length === 1) imgs[0].name = `${stem}.${ext}`;
    if (path) {
      const t = window.__TAURI__;
      const dir = path.replace(/[\\/][^\\/]*$/, '');
      const sep = path.includes('\\') ? '\\' : '/';
      const targets = imgs.map((f) => `${dir}${sep}${f.name}`);
      let same = 0;
      for (const p of targets) if (await t.fs.exists(p).catch(() => false)) same++;
      if (same > (imgs.length === 1 ? 1 : 0)) {
        busy(false);
        const go = await askChoice({ title: '같은 이름의 그림', text: `같은 폴더에 같은 이름의 그림이 ${same}개 있습니다. 덮어쓰시겠습니까?`, buttons: [{ a: 'cancel', label: '취소', primary: true }, { a: 'ok', label: '덮어쓰기', danger: true }] });
        if (go !== 'ok') return;
        busy(true, '저장하는 중');
      }
      for (let i = 0; i < imgs.length; i++) await writeOver(targets[i], imgs[i].bytes);
      status(imgs.length === 1 ? `${imgs[0].name}로 저장했습니다` : `${imgs.length}쪽을 ${ext.toUpperCase()} 그림 ${imgs.length}장으로 저장했습니다 (${imgs[0].name} …)`);
    } else if (imgs.length === 1) {
      await downloadBytes(imgs[0].bytes, imgs[0].name);
    } else {
      const { writeZip } = await import('./tools/zip.js');
      await downloadBytes(await writeZip(imgs.map((f) => ({ name: f.name, data: f.bytes, method: 0 }))), `${stem}_${ext}.zip`);
    }
  } catch (e) { notify(`그림으로 바꾸지 못했습니다.\n${fmtErr(e)}`); } finally { busy(false); }
}
/** 고른 개체(표·그림·도형)를 보이는 그대로 PNG로. 자리는 쪽 안 문서 px */
async function saveObjectImage({ page, x, y, w, h, name }) {
  const a = state.adapter, dpi = 300, k = dpi / 96;
  try {
    const { svgToCanvas } = await import('./convert/raster-pdf.js');
    await a.ready?.(page);
    const size = a.pageSize(page), full = await svgToCanvas(a.screenSvg(page), size.width, size.height, dpi);
    const c = document.createElement('canvas');
    c.width = Math.ceil(w * k); c.height = Math.ceil(h * k);
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(full, -x * k, -y * k);
    const bytes = new Uint8Array(await (await new Promise((r) => { c.toBlob(r, 'image/png'); })).arrayBuffer());
    const file = `${fileStem()}_${name}.png`;
    if (isApp()) {
      const path = await pickSavePath(file, ['png']);
      if (!path) return;
      await writeToPath(path, bytes);
      status(`${path.split(/[\\/]/).pop()}로 저장했습니다`);
    } else await downloadBytes(bytes, file);
  } catch (e) { console.error(e); notify(`그림으로 저장하지 못했습니다.\n${fmtErr(e)}`); }
}
$('btn-print').onclick = async () => {
  // 종이에 놓을 모양을 고르고 미리 본 뒤 찍는다. 인쇄 대화상자에서 "PDF로 저장"을 고르면 PDF가 된다.
  if (document.querySelector('.pr')) return;
  if (activeTab?.kind === 'text') { textPage.print(activeTab.arc); return; }
  if (activeTab?.kind === 'sheet') {
    const tab = activeTab; busy(true, '인쇄 준비 중');
    try {
      const made = await sheetPage.pages(tab.arc, (i, n) => busy(true, `시트 읽는 중 (${i}/${n})`)), [{ openPrint }, { printSource }] = await Promise.all([import('./print/print-ui.js'), import('./pdf/print.js')]), [first, last] = made.now || [0, made.pageCount() - 1];
      busy(false); await openPrint(await printSource(made), { at: { page: first, ...(made.now && last - first + 1 < made.pageCount() ? { section: [first, last], sectionName: '현재 시트' } : {}) }, info: { name: tab.name, path: tab.path || '' }, busy, notify });
    } catch (e) { console.error(e); notify(`인쇄 창을 열지 못했습니다.\n${fmtErr(e)}`); } finally { busy(false); }
    return;
  }
  const a = state.adapter, kind = state.kind;
  if (kind === 'hwp' && hwpFlags(state.bytes)?.distributed && (await askDistributed([state.name], { action: '인쇄' })) !== 'continue') return;
  busy(true, '인쇄 준비 중');
  try {
    if (kind === 'word') await editing.word.settle();
    const { openPrint } = await import('./print/print-ui.js'), at = { page: viewer.current };
    let source = a;
    if (kind === 'hwp') {
      const secs = Array.from({ length: a.pageCount() }, (_, i) => { try { return JSON.parse(a.doc.getPageInfo(i)).sectionIndex; } catch { return 0; } }), now = secs[at.page];
      if (new Set(secs).size > 1) at.section = [secs.indexOf(now), secs.lastIndexOf(now)];
      const s = editing.editor.enabled && editing.editor.selection(), p = s ? s.map((x) => editing.editor.ops.rect(x)?.pageIndex) : [];
      if (p.length === 2 && p.every((x) => x >= 0)) at.picked = [Math.min(...p), Math.max(...p)];
      source = { pageCount: () => a.pageCount(), pageSize: (i) => a.pageSize(i), renderPage: (i, el) => a.renderPage(i, el), printed: async (i, bare) => { await a.ready(i); return bare ? a.svg(i).replace(/<image\b[^>]*?(\/>|>[\s\S]*?<\/image>)/g, '') : a.svg(i); }, drops: (el) => { for (const p of el.querySelectorAll('svg image')) p.remove(); } };
    } else source = await (await import('./pdf/print.js')).printSource(a);
    busy(false);
    await openPrint(source, { at, info: { name: state.name, path: state.path || '' }, busy, notify, note: fontNoteFor(a.missingFonts?.() || []) });
  } catch (e) { console.error(e); notify(`인쇄 창을 열지 못했습니다.\n${fmtErr(e)}`); } finally { busy(false); }
};

// ---------------- 이동·확대 ----------------
// Ctrl(⌘)+마우스 휠로 확대·축소 (다른 문서 프로그램처럼). 창 전체 배율은 바꾸지 않는다.
for (const p of document.querySelectorAll('.rb-panel')) p.addEventListener('wheel', (e) => { if (!e.ctrlKey && p.scrollWidth > p.clientWidth) { p.scrollLeft += e.deltaY || e.deltaX; e.preventDefault(); } }, { passive: false });
let wheelAcc = 0, wheelStep = 0, wheelAt = null;
holdCtrlWheel([[$('viewer'), (e) => {
  if (!state.adapter) return;
  e.preventDefault();
  wheelAcc += e.deltaY;
  if (Math.abs(wheelAcc) < 40) return; // 터치패드의 잔 움직임은 모아서 한 칸
  // 빨리 굴리면 화면 한 번 그릴 동안의 칸을 모아 한꺼번에 바꾼다
  if (!wheelStep) requestAnimationFrame(() => { const n = wheelStep; wheelStep = 0; if (n) zoomStep(n, wheelAt); });
  wheelStep += wheelAcc < 0 ? 1 : -1;
  wheelAt = { x: e.clientX, y: e.clientY };
  wheelAcc = 0;
}], [window, (e) => e.preventDefault()]]);
$('btn-prev').onclick = () => viewer.goTo(viewer.current - 1);
$('btn-next').onclick = () => viewer.goTo(viewer.current + 1);
$('page-input').onchange = (e) => viewer.goTo(Number(e.target.value) - 1);
/** 휠·단추·글쇠로 한 칸(5%)씩. 어중간한 배율에서는 다음 5% 눈금으로 */
function zoomStep(n, at = null) {
  if (flatPage()) { flatPage().stepZoom(n); return; }
  const cur = viewer.scale * 20, from = n > 0 ? Math.floor(cur + 0.02) : Math.ceil(cur - 0.02);
  const next = Math.max(5, Math.min(500, (from + n) * 5)) / 100;
  if (Math.abs(next - viewer.scale) > 0.001) { viewer.setZoom(next, at); syncZoomSelect(next); }
}
function syncZoomSelect(z) {
  const sel = $('sel-zoom');
  const v = String(z);
  sel.querySelector('[data-now]')?.remove(); // 목록에 없는 배율은 지금 것 하나만 보인다
  if (![...sel.options].some((o) => o.value === v)) {
    const o = new Option(`${Math.round(z * 100)}%`, v);
    o.dataset.now = '';
    sel.add(o, [...sel.options].find((x) => Number(x.value) > z) || null);
  }
  sel.value = v;
}
$('btn-zoom-in').onclick = () => zoomStep(1);
$('btn-zoom-out').onclick = () => zoomStep(-1);
$('sel-zoom').onchange = (e) => (flatPage() ? flatPage().zoom(Number(e.target.value)) : viewer.setZoom(['fit', 'page'].includes(e.target.value) ? e.target.value : Number(e.target.value)));

// ---------------- 찾기·바꾸기 (한글 문서) ----------------
$('btn-find').onclick = () => { if (flatPage()) { flatPage().find(); return; } $('findpanel').hidden = !$('findpanel').hidden; if (!$('findpanel').hidden) $('find-q').focus(); };
$('find-close').onclick = () => { $('findpanel').hidden = true; if (state.kind !== 'hwp' && state.adapter) { state.adapter.hits = []; pdfRepaint(); finder.q = null; } };
// 찾은 곳 목록. Enter를 누를 때마다 다음 곳으로, Shift+Enter는 이전 곳으로 간다.
const finder = { q: null, cs: false, hits: [], idx: -1 };
const FIND_OPTS = { caseSensitive: 'find-case', word: 'find-word', many: 'find-many', spaces: 'find-spaces', wild: 'find-wild', jamos: 'find-jamos', regex: 'find-regex' };
const findWhat = () => ({ q: $('find-q').value, cond: findCond.read(), ...Object.fromEntries(Object.entries(FIND_OPTS).map(([k, id]) => [k, $(id).checked])) });
/** '한글로 한자 찾기'를 켰으면 한자를 읽는 함수를 붙인다. 글자 수가 달라지면 원래 글을 쓴다 */
async function withHanja(what) {
  if (!$('find-hanja').checked || state.kind !== 'hwp') return what;
  const d = await (await import('./edit/word-ui.js')).hanja();
  return { ...what, read: (t) => { if (!/[\u3400-\u9fff\uf900-\ufaff]/.test(t)) return t; const r = d.toHangul(t); return r.length === t.length ? r : t; } };
}
const findDir = () => document.querySelector('[name=find-dir]:checked').value;
/** 조건식이 틀렸으면 알리고 false */
function goodFind(what) { try { if (what.q) toRegex(what); return true; } catch { finder.q = null; finder.hits = []; $('find-result').innerHTML = '<p>조건식이 올바르지 않습니다.</p>'; return false; } }
/** 커서(고른 글이 있으면 그 앞)에서 가장 가까운 찾은 곳. 없으면 -1 */
function nearHit(hits, dir) {
  const { editor } = editing, c = editor.enabled && (editor.selection()?.[0] || editor.caret);
  if (!c || !hits[0]?.at) return 0;
  const key = (p) => [p.sec, p.cell?.ppi ?? p.para], [cs, cp] = key(c), same = (p) => JSON.stringify(p.cell || null) === JSON.stringify(c.cell || null);
  const after = (p) => { const [s, k] = key(p); return s !== cs ? s > cs : k !== cp ? k > cp : same(p) ? (p.para - c.para || p.off - c.off) >= 0 : !!p.cell; };
  const i = hits.findIndex((h) => after(h.at));
  return dir === 'up' ? (i < 0 ? hits.length : i) - 1 : i < 0 && dir === 'all' ? 0 : i;
}
async function runFind() {
  const { editor } = editing, what = findWhat(), { q, cond } = what, special = what.word || hasCond(cond);
  if (!goodFind(what)) return;
  // 고칠 수 있는 문서는 자리까지 찾아 두어야 바꾸기와 커서 옮기기를 할 수 있다
  const hits = state.kind === 'hwp' && editor.ops && (q || special) ? state.adapter.mark(editor.ops, findAll(editor.ops, await withHanja(what))) : state.kind !== 'hwp' ? await findPdf(what) : state.adapter.find(q, $('find-case').checked);
  if (!hits) return;
  Object.assign(finder, { q, cs: $('find-case').checked, hits, idx: -1 });
  if (state.kind === 'hwp') viewer.invalidate();
  const box = $('find-result');
  box.innerHTML = q || special ? `<p id="find-count">${hits.length}곳을 찾았습니다.</p>` : '';
  hits.slice(0, 200).forEach((h, k) => {
    const b = document.createElement('button');
    b.textContent = `${h.page + 1}쪽 · ${h.context}`;
    b.dataset.hit = k;
    b.onclick = () => showHit(k);
    box.appendChild(b);
  });
  if (!hits.length) return;
  const k = nearHit(hits, findDir());
  if (k >= 0) showHit(k); else endOfFind();
}
let findTurn = 0;
/** PDF에서 찾기. 찾는 동안 다른 것을 찾으면 null */
async function findPdf(what) {
  const a = state.adapter, my = ++findTurn;
  if (what.q) $('find-result').innerHTML = '<p>찾는 중</p>';
  const hits = what.q ? await a.findText(what) : [];
  if (my !== findTurn || state.adapter !== a) return null;
  a.hits = hits; a.currentHit = -1; pdfRepaint();
  if (state.kind === 'pdf' && !hits.length && what.q && !(await a.text(viewer.current)).length) notify('스캔한 쪽에는 글이 없습니다. 편집 탭의 \'스캔 글자 읽기\'를 먼저 하십시오.');
  return hits;
}
function pdfRepaint() { for (const el of document.querySelectorAll('#pages .page')) if (el.__pdf === state.adapter) state.adapter.paint(Number(el.dataset.index), el); }
const endOfFind = () => notify(findDir() === 'up' ? '문서의 처음까지 찾았습니다.' : '문서의 끝까지 찾았습니다.');
function showHit(k) {
  const n = finder.hits.length;
  if (!n) return;
  finder.idx = ((k % n) + n) % n;
  const h = finder.hits[finder.idx];
  state.adapter.currentHit = finder.idx;
  document.querySelectorAll('#pages mark.hit').forEach((m) => m.classList.toggle('current', Number(m.dataset.hit) === finder.idx));
  document.querySelectorAll('#find-result button').forEach((b) => b.classList.toggle('current', Number(b.dataset.hit) === finder.idx));
  document.querySelector('#find-result button.current')?.scrollIntoView({ block: 'nearest' });
  const c = $('find-count');
  if (c) c.textContent = `${n}곳 중 ${finder.idx + 1}번째`;
  viewer.goToRect(h.page, h.rect);
  if (h.at && state.kind === 'word') editing.word.select(h.at, h.to, { focus: false });
  else if (h.at && editing.editor.enabled) editing.editor.select(h.at, { ...h.at, off: h.at.off + h.len }, { focus: false, scroll: false }); // 창을 닫으면 찾은 글이 골라져 있다
}
async function findStep(dir) {
  const same = finder.q === $('find-q').value && finder.cs === $('find-case').checked && finder.hits.length;
  if (!same) { await runFind(); if (dir < 0 && finder.hits.length && finder.idx >= 0) showHit(finder.idx - 1); return; }
  const way = findDir(), k = finder.idx + (way === 'up' ? -dir : dir);
  if (way !== 'all' && (k < 0 || k >= finder.hits.length)) { endOfFind(); return; }
  showHit(k);
}
$('find-go').onclick = () => findStep(1);
$('find-prev').onclick = () => findStep(-1);
$('find-next').onclick = () => findStep(1);
$('find-q').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); findStep(e.shiftKey ? -1 : 1); }
});
for (const id of ['find-opts', 'find-dir', 'find-fmt']) $(id).addEventListener('input', () => { finder.q = null; });
const findCond = formatFields($('find-cond'), '상관없음'), repCond = formatFields($('rep-cond'), '그대로');
$('find-pick').onclick = () => { const s = editing.editor.enabled && editing.editor.state(); if (!s?.char) { notify('한글 문서에서 쓸 수 있습니다.'); return; } findCond.fill(s.char, s.para); finder.q = null; };
$('find-clear').onclick = () => { findCond.clear(); finder.q = null; };
$('rep-clear').onclick = () => repCond.clear();
for (const id of ['find-fmt', 'rep-fmt']) $(id).addEventListener('toggle', () => {
  if (!$(id).open || !editing.editor.ops) return;
  const styles = editing.editor.ops.styles().filter((s) => s.type === 0 || s.type == null);
  findCond.lists(styles); repCond.lists(styles);
  $('ff-fonts').innerHTML = editing.fontNames().map((n) => `<option value="${n.replace(/[&"<]/g, '')}">`).join('');
});
/** 바꿀 내용과 서식. 서식만 정했으면 글은 그대로 둔다 */
function replaceWith() {
  const to = { ...toChange(repCond.read()), josa: $('find-josa').checked }, only = to.char || to.para || to.style != null;
  return { text: only && !$('find-r').value ? null : $('find-r').value, to };
}
$('replace-one').onclick = async () => {
  const { editor } = editing, word = state.kind === 'word' && editing.word;
  if (!(word || editor).enabled) { notify(word?.adapter?.readOnlyReason || '고칠 수 있는 한글·워드 문서에서 쓸 수 있습니다.'); return; }
  if (finder.q == null || !finder.hits.length || finder.idx < 0) { findStep(1); return; } // 먼저 찾아서 보여 준다
  const k = finder.idx, h = finder.hits[k], { text, to } = replaceWith();
  if (word) {
    if (h.locked) { notify('자동으로 채워지는 글은 바꿀 수 없습니다.'); showHit(k + 1); return; }
    if (!(await word.replace([h], $('find-r').value))) return;
    await runFind();
    if (finder.hits.length) showHit(Math.min(k, finder.hits.length - 1));
    return;
  }
  await editing.prepareFont(to.char?.fontName);
  if (!h.at || !editor.edit(() => { replaceHits(editor.ops, [{ p: h.at, len: h.len }], text, to); return { ...h.at, off: h.at.off + (text ?? '').length }; })) return;
  runFind();
  if (finder.hits.length) showHit(Math.min(text == null && finder.hits.some((x) => samePlace(x.at, h.at)) ? k + 1 : k, finder.hits.length - 1));
};
const samePlace = (a, b) => JSON.stringify(a) === JSON.stringify(b);
$('replace-all').onclick = async () => {
  const q = $('find-q').value, { editor } = editing;
  if (state.kind === 'hwp' && editor.enabled) { // 되돌리기 한 번으로 돌아오게 편집기로 바꾼다
    const what = findWhat();
    if ((!q && !hasCond(what.cond)) || !goodFind(what)) return;
    const { text, to } = replaceWith();
    await editing.prepareFont(to.char?.fontName);
    const read = await withHanja(what); let n = 0;
    editor.edit((c) => { n = replaceHits(editor.ops, findAll(editor.ops, read, Infinity), text, to); return n ? { ...c, off: 0 } : false; }, { table: true, batch: true });
    finder.q = null; finder.hits = []; state.adapter.mark(editor.ops, []); viewer.invalidate();
    $('find-result').innerHTML = `<p>${n}곳을 바꿨습니다.</p>`;
    status(`${n}곳을 바꿨습니다`);
    return;
  }
  if (!q) return;
  if (state.kind === 'word') {
    if (!editing.word.enabled) { notify(state.adapter.readOnlyReason || '지금은 고칠 수 없습니다.'); return; }
    const what = findWhat();
    await editing.word.settle();
    const hits = await state.adapter.findText(what), n = await editing.word.replace(hits, $('find-r').value), left = hits.length - n;
    finder.q = null; finder.hits = [];
    $('find-result').innerHTML = `<p>${n}곳을 바꿨습니다.${left ? `  자동으로 채워지는 글  ${left}곳은 그대로 두었습니다.` : ''}</p>`;
    status(`${n}곳을 바꿨습니다`);
    return;
  }
  const n = state.adapter.replaceAll(q, $('find-r').value, $('find-case').checked);
  finder.q = null; finder.hits = [];
  viewer.rebuild();
  buildThumbs();
  updatePageTotal();
  updateTitle();
  $('find-result').innerHTML = `<p>${n}곳을 바꿨습니다. 저장해야 파일에 남습니다.</p>`;
  if (editing.editor.enabled) editing.editor.paint(false);
  status(`${n}곳을 바꿨습니다`);
};

// ---------------- 글꼴 ----------------
let dirTry = null;
/** 문서를 연 뒤: 내 글꼴 폴더에서 없는 글꼴을 찾는다. 안내는 인쇄와 PDF 변환 창에서만 한다 */
function checkFonts() {
  if (state.kind !== 'hwp') return;
  const adapter = state.adapter;
  const missing = adapter.missingFonts();
  // 내 글꼴 폴더(사용자가 켜고 고른 경우만): 그 폴더의 글꼴을 이 PC 안에서 불러와 다시 그린다(한 문서에 한 번)
  if (missing.length && isApp() && settings.fontDirOn === true && settings.fontDir && dirTry !== adapter) {
    dirTry = adapter;
    loadDirFonts(settings.fontDir, missing).then((loaded) => {
      if (!loaded.length || state.adapter !== adapter) return;
      adapter.refreshAfterFonts();
      viewer.rebuild();
      buildThumbs();
      checkFonts();
      status(`내 글꼴 폴더에서 글꼴 ${loaded.length}개를 불러와 썼습니다`);
    });
  }
}
/** 인쇄·PDF 변환 창에 붙일 안내 */
const fontNoteFor = (names) => fontNote(names, () => showMissingFonts(names, names.filter((n) => substitutedNames.has(n)), dirLoadedNames()));
async function showMissingFonts(missing, subst, fromDir) {
  const { infoDialog } = await import('./tools/tools-panel.js');
  const { substituted } = await import('./font-subst.js');
  const { fontLabel } = await import('./ui/font-label.js');
  const rows = missing.map((n) => `<tr><td>${fontLabel(n, { subs: substituted, missing }, { focusable: true })}</td><td>${substituted.has(n) ? `무료 대체 글꼴 <b>${escapeHtml(substituted.get(n))}</b>` : '윈도우의 비슷한 글꼴'}</td></tr>`).join('');
  infoDialog(`이 ${isTouch() ? '기기' : 'PC'}에 없는 글꼴`, `<table class="odt-fonts"><thead><tr><th>문서의 글꼴</th><th>대신 그린 글꼴</th></tr></thead><tbody>${rows}</tbody></table>
    ${fromDir.length ? `<p>내 글꼴 폴더에서 찾은 글꼴: ${fromDir.length}개</p>` : ''}${missing.some((n) => /^(함초롬|HCR )/i.test(n)) ? `<p><a class="link" href="${HAMCHOROM_URL}" target="_blank" rel="noopener">함초롬 글꼴 받기</a></p>` : ''}`);
}
// ---------------- HWP → HWPX 변환 (실험 기능) ----------------
// HWP를 열면 위쪽 띠로 묻는다. 원본은 그대로 두고 같은 폴더에 같은 이름.hwpx를 만든 뒤 새 탭으로 연다.
function checkHwpxOffer() {
  const bar = $('hwpx-bar');
  const tab = activeTab;
  const isHwp = tab && tab.kind === 'hwp' && /\.hwp$/i.test(tab.name) && tab.bytes;
  if (!isHwp || settings.hwpxOffer === false || tab.hwpxDismissed || hwpFlags(tab.bytes)?.distributed) { bar.hidden = true; return; }
  bar.hidden = false;
  bar.innerHTML = '<span>이 문서를 HWPX로 변환해 저장하시겠습니까? <span class="exp">실험</span></span>';
  const go = document.createElement('button');
  go.className = 'primary';
  go.textContent = '변환해 저장';
  go.onclick = () => saveEditedAsHwpx(tab);
  const close = document.createElement('button');
  close.textContent = '닫기';
  close.onclick = () => { tab.hwpxDismissed = true; checkHwpxOffer(); };
  bar.append(go, close);
}

// 고친 HWP를 묻지 않고 같은 폴더의 같은 이름.hwpx로 저장하고(이름이 겹치면 번호를 붙인다), 그 파일을 새 탭으로 연 뒤 HWP 탭은 닫는다(원본 HWP는 그대로).
// to: 저장 대화상자에서 고른 자리(덮어쓸지는 대화상자가 이미 물었다)
async function saveEditedAsHwpx(tab, to = null) {
  const a = tab.adapter;
  const outName = to ? to.split(/[\\/]/).pop() : tab.name.replace(/\.(hwp|odt)$/i, '.hwpx');
  const t = window.__TAURI__;
  if (hwpFlags(tab === activeTab ? state.bytes : tab.bytes)?.distributed) { notify('배포용 문서는 저장할 수 없습니다.'); return; }
  let outPath = to || (tab.path ? tab.path.replace(/\.(hwp|odt)$/i, '.hwpx') : null);
  if (to && tabs.some((x) => x.path && x.path.toLowerCase() === to.toLowerCase())) {
    notify(`${outName}이(가) 열려 있는 탭을 닫고 다시 하십시오.`);
    return;
  }
  const web = !outPath && webSaves() ? await webFiles.pickSave(outName) : null;
  if (!outPath && !web && webSaves()) { tab.hwpSaveAsked = false; return; }
  busy(true, 'HWPX로 저장하는 중');
  let bytes, edits, made = null;
  try {
    if (a.refreshPreview) await a.refreshPreview();
    edits = a.edits;
    bytes = await a.export('hwpx');
    if (a.verifyExport) {
      const v = await a.verifyExport(bytes, 'hwpx');
      if (!v.ok) {
        busy(false);
        const go = await askChoice({
          title: '저장 결과 확인',
          text: `저장할 HWPX를 다시 열어 보니 ${v.reason}. 그대로 저장하면 한글에서 다르게 보일 수 있습니다.`,
          buttons: [{ a: 'cancel', label: '저장 안 함', primary: true }, { a: 'save', label: '그래도 저장' }],
        });
        if (go !== 'save') { tab.hwpSaveAsked = false; return; }
        busy(true, 'HWPX로 저장하는 중');
      }
    }
    if (to && t?.fs?.writeFile) await writeToPath(to, bytes, { originalPath: to, bak: settings.save?.bak }); // 있던 HWPX는 백업 폴더에 남는다
    else if (outPath && t?.fs?.writeFile) {
      const at = await writeNew(outPath, bytes).catch((e) => { console.warn('원래 폴더에 저장', e); return null; }); // 쓸 수 없는 폴더면 자리를 고르게 한다
      if (at) outPath = at; else if (!(made = await saveBytes(bytes, outName))) { busy(false); tab.hwpSaveAsked = false; return; } else outPath = made.path || null;
    } else if (!web && window.duruBeside) {
      if (!(made = await window.duruBeside(bytes, outName, tab.uri || tab.over || ''))) { busy(false); tab.hwpSaveAsked = false; return; }
    } else if (web) await webFiles.writeTo(web, bytes);
    else if (!(made = await saveBytes(bytes, outName))) { busy(false); tab.hwpSaveAsked = false; return; }
  } catch (e) {
    busy(false);
    console.error(e);
    notify(`HWPX로 저장하지 못했습니다. HWP로는 저장할 수 있습니다.\n${fmtErr(e)}`);
    tab.hwpSaveAsked = false;
    return;
  }
  busy(false);
  if (a.edits !== edits) { notify(`${outName}(으)로 저장하는 동안 고친 내용은 저장되지 않았습니다. 다시 저장하십시오.`); tab.hwpSaveAsked = false; return; }
  stopRecovery(tab);
  dropRecovery(tab.path, tab.name, copyKey(tab));
  a.dirty = false;
  const also = outPath ? await saveAlso(tab, 'hwpx', outPath) : '';
  busy(false);
  tab.hwpxDismissed = true;
  const disk = web ? await fingerprint(bytes) : null;
  const newName = web?.name || made?.name || (outPath ? outPath.split(/[\\/]/).pop() : outName);
  await openBytes(bytes, newName, outPath, { here: true, password: a.password, writePw: a.writePw });
  if (web && activeTab !== tab && activeTab?.adapter) Object.assign(activeTab, { handle: web, disk: Promise.resolve(disk), overAsked: true });
  if (tabs.includes(tab) && tabs.some((x) => x !== tab && x.name === newName)) { tab.savedAs = activeTab; closeTab(tab); }
  if (made?.uri && activeTab !== tab && activeTab?.adapter) tookPlace(activeTab, made);
  status(`${newName}(으)로 ${made?.where ? `${made.where} 폴더에 ` : ''}저장했습니다${also}`);
}

function escapeHtml(s) { return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
$('font-input').onchange = async (e) => {
  const files = [...e.target.files];
  e.target.value = '';
  if (!files.length) return;
  try {
    const names = await registerFontFiles(files);
    status(`글꼴을 불러왔습니다: ${names.join(', ')}`);
    if (state.kind === 'hwp') {
      state.adapter.refreshAfterFonts();
      viewer.rebuild();
      buildThumbs();
      checkFonts();
    }
  } catch (err) { notify(`글꼴을 불러오지 못했습니다.\n${fmtErr(err)}`); }
};

// ---------------- 파일 열기 입력 ----------------
/** only: 이 묶음의 형식만 고르게 한다 */
async function openDialog(only) {
  if (WEB && typeof only !== 'string') import('./hwp-doc.js').then((m) => m.initHwp()).catch(() => {}); // 파일을 고르는 동안 한글 엔진을 받아 둔다
  if (isApp()) {
    try {
      const paths = await pickOpenPaths(typeof only === 'string' ? onlyFilters(only) : openFilters(settings.formats));
      if (paths) { for (const p of paths) await openPath(p).catch((e) => notify(`${p}\n열지 못했습니다. ${fmtErr(e)}`)); return; }
    } catch (e) { console.warn('open dialog', e); }
  }
  if (webSaves() && typeof only !== 'string') {
    try { const got = await webFiles.pickFiles(); if (got) { for (const g of got) await openFile(g.file, g.handle); return; } } catch (e) { console.warn('파일 고르기', e); }
  }
  $('file-input').click();
}
$('btn-open').onclick = () => openDialog();
$('btn-open-big').onclick = () => openDialog();
$('btn-unpack').onclick = () => openDialog('archive');

// ---------------- 새 문서 ----------------
let newDocSeq = 0;
async function newDocument() {
  const ext = await askChoice({
    title: '새 문서',
    buttons: [
      { a: 'hwpx', label: '한글 (HWPX)', icon: kindIcon('HWPX') },
      { a: 'docx', label: '워드 (DOCX)', icon: kindIcon('DOCX') },
      { a: 'xlsx', label: '엑셀 (XLSX)', icon: kindIcon('XLSX') },
      { a: 'pptx', label: '파워포인트 (PPTX)', icon: kindIcon('PPTX') },
      { a: 'txt', label: '텍스트 (TXT)', icon: kindIcon('TXT') },
      { a: 'md', label: '마크다운 (MD)', icon: kindIcon('MD') },
      { a: 'cancel', label: '취소' },
    ],
    focus: 'hwpx',
  });
  if (!['hwpx', 'docx', 'xlsx', 'pptx', 'txt', 'md'].includes(ext)) return;
  try {
    if (isText(`.${ext}`)) { await openBytes(null, `새 문서 ${++newDocSeq}.${ext}`, null, { fresh: true }); return; }
    if (ext === 'docx') { await openBytes(null, `새 문서 ${++newDocSeq}.docx`, null, { fresh: true, blank: true }); return; }
    if (ext === 'xlsx' || ext === 'pptx') { const m = await import('./blank-office.js'); await openBytes(await (ext === 'xlsx' ? m.blankSheet() : m.blankSlides()), `새 문서 ${++newDocSeq}.${ext}`, null, { fresh: true }); return; }
    const { makeBlank } = await import('./sample.js');
    await openBytes(await makeBlank(ext, settings.newPage), `새 문서 ${++newDocSeq}.${ext}`, null, { fresh: true });
  } catch (e) { notify(`새 문서를 만들지 못했습니다.\n${fmtErr(e)}`); }
}
$('btn-new').onclick = newDocument;
$('btn-new-big').onclick = newDocument;
$('btn-madang-big').onclick = () => editing.run('madang');

// ---------------- PDF로 변환 (한글로 / 오픈두루가 직접, 여러 파일 합치기) ----------------
async function openHwpForConvert(bytes, name) {
  const { initHwp, HwpAdapter } = await import('./hwp-doc.js');
  await initHwp();
  return HwpAdapter.open(bytes, name, null, { prepare: applySubstitutes });
}

async function applySubstitutes(adapter) {
  const got = await loadFonts(adapter);
  try { adapter.measureFonts?.(); } catch (e) { console.warn('글꼴 폭', e); }
  return got;
}
// 없는 한컴 글꼴은 무료 대체 글꼴(폭을 정품 배치에 맞춘 글꼴)로. 내 글꼴 폴더를 켰으면 그 폴더 글꼴을 먼저 쓴다.
async function loadFonts(adapter) {
  try {
    // 다른 이름으로 비슷한 글꼴이 잡히더라도(굵은 글꼴의 보통 굵기 등) 문서에 적힌 그 글꼴이 깔려 있으면 그것을 쓴다.
    if ((await loadLocalFonts(adapter.fontsNotByName())).length) adapter.refreshAfterFonts();
    let missing = adapter.missingFonts();
    if (!missing.length) return [];
    if (isApp() && settings.fontDirOn === true && settings.fontDir) {
      dirTry = adapter;
      const fromDir = await loadDirFonts(settings.fontDir, missing);
      if (fromDir.length) { adapter.refreshAfterFonts(); missing = adapter.missingFonts(); }
    }
    if (settings.substFonts === false || !missing.length) return [];
    const { loadSubstitutes } = await import('./font-subst.js');
    const got = await loadSubstitutes(missing);
    if (got.length) adapter.refreshAfterFonts();
    return got;
  } catch (e) { console.warn('대체 글꼴', e); return []; }
}
let convertPanel = null;
const CONVERT = '.odc-backdrop:not(.od-dlg-back, .odc-ask, .odt)'; // 다른 창도 같은 바탕을 쓴다
function showConvertPanel(initial) {
  if (document.querySelector(CONVERT) && convertPanel) {
    const paths = initial.filter((x) => typeof x === 'string');
    if (paths.length) convertPanel.addPaths(paths);
    return convertPanel;
  }
  convertPanel = openConvertPanel({
    openHwp: openHwpForConvert, initialFiles: initial, fontNote: fontNoteFor,
    // "열린 파일에서 고르기": 열어 둔 한글 문서 탭(저장된 파일 기준)
    openDocs: () => tabs.filter((t) => t.kind === 'hwp' && (t.path || t.bytes)).map((t) => ({ name: t.name, path: t.adapter?.openPassword != null ? null : t.path || null, bytes: docBytes(t), current: t === activeTab, dirty: !!t.adapter?.dirty, missing: t.adapter?.missingFonts?.() || [] })),
  });
  return convertPanel;
}
$('btn-to-pdf').onclick = () => showConvertPanel([]);

// 앱: 파일 탐색기에서 끌어 놓으면 Tauri가 경로를 준다(폴더 포함, 원래 위치를 알 수 있음)
async function openPath(path, { here = false } = {}) {
  if (path.startsWith('content:') || globalThis.DuruApple) { window.duruOpen(path); return; } // 안드로이드(content:)와 iOS(북마크): 앱이 읽어서 다시 건네준다(src/mobile/tablet.js)
  const name = path.split(/[\\/]/).pop(), open = tabs.find((t) => samePath(t.path, path));
  if (open) { activateTab(open); status(`${name}은(는) 이미 열려 있습니다`); return; } // 디스크에서 다시 읽지 않는다
  if (!here && deskApp()) {
    if (!(await window.__TAURI__.fs.exists(path).catch(() => true))) throw new Error('파일이 없습니다.');
    if (!(await routePaths([path]))) return;
  }
  if (!(await formatReady(name))) return;
  // 사진·영상과 압축 파일은 통째로 읽지 않는다
  if (isMedia(name)) { if (!(await openMediaTab([{ name, path }]))) removeRecent(path); return; }
  if (isArchive(name) && isApp()) { await openArchiveTab(null, name, path); return; }
  openings++; busy(true, `${name} 여는 중`); // 네트워크 폴더나 클라우드의 파일은 읽는 데도 오래 걸린다
  try { await openBytes(await stoppable(() => readPath(path)), name, path, { here: true }); } catch (e) { if (!e.cancelled) throw e; } finally { openings--; busy(false); }
}
/** 탐색기나 다른 창에서 이 창으로 온 것. 사진·영상·소리는 한 번에 온 것을 함께 넘겨 본다 */
async function takeItems(items) {
  const act = items[0]?.opts?.act, paths = items.filter((i) => i.path).map((i) => i.path); // 탐색기 메뉴의 '재생 목록에 추가'와 'PDF로 변환'
  if (act === 'pdf') { showConvertPanel(paths); return; }
  if (act === 'add' && activeTab?.kind === 'media' && activeTab.arc.enqueue(items.map(({ name, path }) => ({ name, path })))) return;
  taking++;
  const media = items.filter((i) => i.path && isMedia(i.name));
  try {
    for (const i of items) {
      try {
        if (media.length > 1 && media.includes(i)) { if (i === media[0] && await formatReady(i.name)) await openMediaTab(media.map(({ name, path }) => ({ name, path }))); } else if (i.path) await openPath(i.path, { here: true });
        else await openBytes(i.id == null ? null : await takeBytes(i.id), i.name, null, { ...i.opts, here: true });
      } catch (e) { notify(`${i.path || i.name}\n열지 못했습니다: ${fmtErr(e)}`); }
    }
  } finally { taking--; if (!taking) tellTabs(tabs, true); }
}
/** 끌어다 놓은 것을 연다·넣는다. files: [{ name, dir, open(), read(most) }], x·y는 놓은 자리 */
async function takeDrop(files, x, y, convert) {
  if (activeTab?.kind === 'archive' && (await archivePage.drop(files))) return;
  const sub = activeTab?.kind === 'media' && files.find((f) => isSub(f.name)); // 보고 있는 영상에 자막을 놓았다
  if (sub && activeTab.arc.subtitle({ name: sub.name, read: sub.path ? (await import('./media/host.js')).subBytes(sub.path) : async () => new Uint8Array(await sub.file.arrayBuffer()) })) return;
  if (activeTab?.kind === 'media' && activeTab.arc.queue(files.filter((f) => !f.dir).map((f) => ({ name: f.name, ...(f.path ? { path: f.path } : { file: f.file }) })), x, y)) return;
  const kind = !activeTab || activeTab.kind === 'home' ? 'home' : state.kind, plan = dropPlan(files, kind);
  if (plan.act === 'convert') { convert(); return; }
  if (plan.say) notify(plan.say);
  for (const f of plan.open) await f.open().catch((e) => notify(`열지 못했습니다.\n${fmtErr(e)}`));
  // 사진·영상은 한 탭에 모아 넘겨 보고, 소리는 따로 한 탭에. 먼저 놓은 갈래가 앞에 보인다
  const media = plan.media.map((f) => ({ name: f.name, ...(f.path ? { path: f.path } : { file: f.file }) })), first = media.length ? neighbours(media, media[0].name) : [];
  for (const list of [media.filter((x) => !first.includes(x)), first]) if (list.length && !(list[0].path && !(await routePaths(list.map((m) => m.path))))) await openMediaTab(neighbours(list, list[0].name));
  if (plan.insert.length) await editing.dropFiles(plan.insert, x, y);
}
// 끄는 동안 커서가 따라 움직여 들어갈 자리를 보인다. files는 끌기를 시작할 때만 온다
let dragPuts = false, dragAt = null;
function dragOver(files, x, y) {
  document.body.classList.add('dragging');
  const kind = !activeTab || activeTab.kind === 'home' ? 'home' : state.kind;
  if (files) dragPuts = !document.querySelector('.odc-backdrop, .odt') && dropPlan(files, kind).act === 'insert';
  if (!dragPuts) return;
  if (!dragAt) requestAnimationFrame(() => { const p = dragAt; dragAt = null; if (p && document.body.classList.contains('dragging')) editing.dragTo(p.x, p.y); });
  dragAt = { x, y };
}
function dragDone(dropped) { document.body.classList.remove('dragging'); dragAt = null; if (dragPuts) editing.dragEnd(dropped); dragPuts = false; }
if (isApp() && window.__TAURI__.webview?.getCurrentWebview) {
  window.__TAURI__.webview.getCurrentWebview().onDragDropEvent((ev) => {
    const p = ev.payload; if (outing.on) return;
    const at = p.position || { x: -1, y: -1 }, k = window.devicePixelRatio || 1;
    if (p.type === 'enter' || p.type === 'over') { dragOver(p.type === 'enter' ? p.paths?.map((x) => ({ name: x })) || [] : null, at.x / k, at.y / k); return; }
    dragDone(p.type === 'drop');
    if (p.type !== 'drop' || !p.paths || !p.paths.length) return;
    const paths = p.paths;
    // 도구 창(용량 줄이기 등)이 받으면 그 창으로, 변환 창이 열려 있으면 그 목록에 넣는다
    const tool = document.querySelector('.odt')?.odtApi;
    if (tool) { if (tool.dropPaths) tool.dropPaths(paths); else if (tool.dropPath) tool.dropPath(paths[0]); return; }
    if (document.querySelector(CONVERT)) { showConvertPanel(paths); return; }
    if (document.querySelector('.odc-backdrop')) return; // 다른 창이 떠 있으면 닫아야 문서를 바꿀 수 있다
    (async () => {
      const files = await Promise.all(paths.map(async (path) => ({ name: path.split(/[\\/]/).pop(), path, dir: !!(await window.__TAURI__.fs.stat(path).catch(() => null))?.isDirectory, open: () => openPath(path), read: (most) => readPath(path, most) })));
      await takeDrop(files, at.x / k, at.y / k, () => showConvertPanel(paths));
    })().catch((e) => notify(`하지 못했습니다.\n${fmtErr(e)}`));
  }).catch((e) => console.warn('drag-drop', e));
}
$('file-input').onchange = async (e) => { const files = [...e.target.files]; e.target.value = ''; for (const f of files) await openFile(f); };

let dragDepth = 0;
window.addEventListener('dragenter', (e) => { if ([...e.dataTransfer.types].includes('Files')) { dragDepth++; if (dragDepth === 1) dragOver(null, e.clientX, e.clientY); } });
window.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) dragDone(false); });
window.addEventListener('dragover', (e) => { if (![...e.dataTransfer.types].includes('Files')) return; e.preventDefault(); if (!isApp()) dragOver([...e.dataTransfer.items].map((i) => ({ name: i.type.replace(/^(image|video|audio)\/.*/, '$1') === 'image' ? '.png' : /^(video|audio)/.test(i.type) ? '.mp4' : '' })), e.clientX, e.clientY); });
window.addEventListener('drop', (e) => {
  dragDepth = 0;
  dragDone(true);
  const list = [...(e.dataTransfer.files || [])];
  if (!list.length) return;
  e.preventDefault();
  if (document.querySelector('.odc-backdrop')) return; // PDF로 변환 창은 제가 받고, 다른 창은 닫아야 한다
  const handles = webSaves() ? webFiles.dropHandles(e.dataTransfer.items) : Promise.resolve([]);
  const files = list.map((f) => ({ name: f.name, file: f, dir: false, open: async () => openFile(f, (await handles).find((h) => h?.name === f.name) || null), read: (most) => readBlob(f, most) }));
  takeDrop(files, e.clientX, e.clientY).catch((err) => notify(`하지 못했습니다.\n${fmtErr(err)}`));
});

// ---------------- 단축키 (한글에서 손에 익은 글쇠 + MS 오피스·브라우저 글쇠) ----------------
const hasDoc = () => !!state.adapter;
const openFindPanel = (replace = false) => {
  if (state.kind !== 'hwp' && !(state.kind === 'word' && editing.word.enabled)) replace = false; // PDF에서는 찾기만
  $('findpanel').hidden = false;
  (replace ? $('find-r') : $('find-q')).focus();
};
// 숫자 칸(줄 간격·글자 크기·쪽 번호·대화상자)은 누르면 값 전체를 고른다. 바로 새 값을 칠 수 있다(0.3.3 의견)
let numPress = null;
const isNum = (el) => el instanceof HTMLInputElement && el.type === 'number' && !el.disabled;
document.addEventListener('pointerdown', (e) => { numPress = isNum(e.target) && e.target !== document.activeElement ? { el: e.target, x: e.clientX } : null; }, true);
document.addEventListener('click', (e) => { if (numPress && e.target === numPress.el && Math.abs(e.clientX - numPress.x) < 4) e.target.select(); numPress = null; }, true);
document.addEventListener('focusin', (e) => { if (isNum(e.target) && !numPress) e.target.select(); });
const keyHandler = createKeyHandler({
  isTyping: () => ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName),
  isEditing: () => [editing.editor.ta, editing.word.ta].includes(document.activeElement),
  onChord: (t) => { if (t) status(t); else if ($('status').textContent.includes('다음 글쇠')) status(''); },
  act: {
    newDoc: () => newDocument(),
    madang: () => editing.run('madang'),
    newTab: () => { homeHere().then((here) => { if (here) openBlank(); }); },
    reopen: () => reopenTab(),
    open: () => openDialog(),
    save: () => { if (activeTab?.adapter) save(); },
    saveAs: () => { if (activeTab?.adapter || activeTab?.kind === 'sheet') exportAs(true); },
    print: () => { if (hasDoc() || PAGELESS.includes(activeTab?.kind)) $('btn-print').click(); },
    close: () => { if (activeTab && onBar(activeTab)) closeTab(activeTab); },
    find: () => { if (activeTab?.kind === 'archive') archivePage.find(); else if (flatPage()) flatPage().find(); else if (hasDoc()) openFindPanel(false); },
    replace: () => { if (activeTab?.kind === 'text') textPage.run('swap'); else if (hasDoc()) openFindPanel(true); },
    findNext: () => { if (hasDoc()) { if ($('find-q').value) findStep(1); else openFindPanel(false); } },
    findPrev: () => { if (hasDoc()) { if ($('find-q').value) findStep(-1); else openFindPanel(false); } },
    goto: () => { if (state.kind === 'hwp' && editing.editor.enabled) { editing.run('goto'); return; } if (hasDoc()) { selectRibbon('home'); $('page-input').focus(); $('page-input').select(); } },
    docInfo: () => { if (hasDoc()) showDocInfo(); },
    goPlace: (n) => { if (state.kind === 'hwp' && editing.editor.enabled) editing.editor.goPlace(n); else notify('기억해 둔 자리는 편집할 때만 찾아갈 수 있습니다.'); },
    zoom100: () => { if (hasDoc() || flatPage()) setZoomFrom('1'); },
    zoomWidth: () => { if (hasDoc()) setZoomFrom('fit'); },
    zoomPage: () => { if (hasDoc()) setZoomFrom('page'); },
    marks: () => toggleMark('marks'),
    ctrls: () => toggleMark('ctrls'),
    outline: () => toggleMark('outline'),
    pageSetup: () => { if (state.kind === 'hwp') editing.run('pagesetup'); else notify('편집 용지는 한글 문서에서 고칠 수 있습니다.'); },
    zoomIn: () => { if (hasDoc() || flatPage()) zoomStep(1); },
    zoomOut: () => { if (hasDoc() || flatPage()) zoomStep(-1); },
    commands: () => findCommand(),
    quit: () => (isApp() ? window.__TAURI__.window.getCurrentWindow().close() : false),
    ribbon: () => setRibbonCollapsed(!document.body.classList.contains('rb-collapsed')),
    help: () => showShortcuts(),
    settings: () => openSettings(),
    firstPage: () => (hasDoc() ? viewer.goTo(0) : false),
    lastPage: () => (hasDoc() ? viewer.goTo(state.adapter.pageCount() - 1) : false),
    nextPage: () => (hasDoc() ? viewer.goTo(viewer.current + 1) : false),
    prevPage: () => (hasDoc() ? viewer.goTo(viewer.current - 1) : false),
    selectAll: () => (state.kind === 'pdf' ? pdfPages.all() : false),
    deletePages: () => (state.kind === 'pdf' ? pdfPages.del() : false),
    undoPages: () => (state.kind === 'slides' ? slideEdit?.undo() : pdfPages.undo()),
    redoPages: () => (state.kind === 'slides' ? slideEdit?.redo() : pdfPages.undo(true)),
    toc: () => { if (hasDoc()) toggleToc(); },
    fullScreen: () => toggleFull(),
    present: () => startPresent(true),
    presentHere: () => startPresent(),
    next: (name) => notify(`${name}은(는) 아직 지원하지 않습니다.`),
  },
});
// 브라우저 기본 글쇠(F5 새로 고침 등)는 어느 창에서든 먼저 막는다(앱 단축키는 그다음에 그대로 받는다)
window.addEventListener('keydown', (e) => { if (isBrowserKey(e)) e.preventDefault(); }, true);
// 문서를 여는 동안에는 글쇠로도 다른 일을 하지 않는다. 묻는 창과 '취소' 단추는 그대로 받는다
window.addEventListener('keydown', (e) => { if (openings && !$('busy').hidden && !$('busy').contains(e.target) && !document.querySelector('.odc-backdrop, dialog[open]')) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
// 맥 앱의 메뉴 막대(src-tauri/src/mac_menu.rs)
if (isApp() && /Mac/.test(navigator.platform)) import('./mac-menu.js').then((m) => m.setupMacMenu());
// 이어 누르는 둘째 글쇠는 편집기(글자·셀 명령)보다 먼저 받는다
window.addEventListener('keydown', (e) => {
  if (!keyHandler.waiting() || !keyHandler(e)) return;
  e.stopPropagation();
  if (e.key === 'Process' && document.activeElement === editing.editor.ta) editing.editor.cancelIme();
}, true);
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && document.body.classList.contains('rb-peek')) { document.body.classList.remove('rb-peek'); return; }
  // 변환 창·도구 창이 열려 있으면 그 창이 키를 받는다
  if (document.querySelector('.odc-backdrop, .pr')) return;
  if (e.ctrlKey && e.key === 'Tab' && tabs.length > 1) {
    e.preventDefault();
    const k = (tabs.indexOf(activeTab) + (e.shiftKey ? -1 : 1) + tabs.length) % tabs.length;
    activateTab(tabs[k]); return;
  }
  if (e.key === 'F5' && state.kind === 'slides' && !e.ctrlKey && !e.altKey && !e.metaKey) { e.preventDefault(); if (!e.repeat) startPresent(!e.shiftKey); return; } // 파워포인트처럼: F5 처음부터, Shift+F5 지금 슬라이드부터
  keyHandler(e);
});

// ---------------- 도구 모음(탭) ----------------
const RIBBON = { home: 'rb-home', edit: 'rb-edit', textedit: 'rb-textedit', view: 'rb-view', insert: 'rb-insert', format: 'rb-format', pagetab: 'rb-pagetab', security: 'rb-security', review: 'rb-review', tools: 'rb-tools', archive: 'rb-archive', photo: 'rb-photo', table: 'rb-table', files: 'rb-files', help: 'rb-help', page: 'pdf-tools', mark: 'rb-mark', pdfedit: 'rb-pdfedit', slide: 'rb-slide' };
/** 고칠 수 있는 문서를 열었을 때만 보이는 탭. 보안·검토는 아직 한글 문서에서만 된다 */
const EDIT_TABS = ['edit', 'insert', 'format', 'pagetab', 'tools'], HWP_TABS = ['security', 'review'];
function showEditTabs(on) {
  for (const k of EDIT_TABS) $(`rbt-${k}`).hidden = !on;
  for (const k of HWP_TABS) $(`rbt-${k}`).hidden = !on || state.kind !== 'hwp';
  $('rbt-tools').textContent = state.kind === 'word' ? '워드 도구' : '한글 도구';
  if ($(`rbt-${ribbonNow}`).hidden) selectRibbon('home');
}
/** 보고 있는 것의 종류에 맞는 단추만 보인다(src/ui/ribbon-kinds.js) */
function showKind() {
  drawKind($, kindOf(activeTab), document.body.classList.contains('tablet'));
  if ($(`rbt-${ribbonNow}`).hidden) selectRibbon('home');
  refold();
}
function selectRibbon(name, { peek = false } = {}) {
  if (!['mark', 'pdfedit'].includes(name) || name !== ribbonNow) pdfMarks?.setTool(null);
  if (!RIBBON[name] || $(`rbt-${name}`).hidden) name = 'home';
  ribbonNow = name;
  if (name === 'mark' || name === 'pdfedit') { $(RIBBON[name]).prepend($('mk-back')); if (name === 'mark') $('rb-mark').append($('mk-look')); else $('rb-pdfedit').lastElementChild.before($('mk-look')); } // 두 탭이 함께 쓰는 묶음
  if (name === 'slide') setTimeout(() => slideEdit?.tools());
  for (const [k, id] of Object.entries(RIBBON)) {
    $(id).hidden = k !== name;
    const t = $(`rbt-${k}`);
    t.setAttribute('aria-selected', String(k === name));
    t.tabIndex = k === name ? 0 : -1;
  }
  editing.setActive([...EDIT_TABS, ...HWP_TABS, 'table'].includes(name)); // 편집은 늘 켜져 있다. 편집 탭은 고칠 때 쓰는 도구 모음
  if (peek && document.body.classList.contains('rb-collapsed')) {
    document.documentElement.style.setProperty('--rb-top', `${Math.round(document.querySelector('.rb-top').getBoundingClientRect().bottom)}px`);
    document.body.classList.add('rb-peek');
  }
}
function setRibbonCollapsed(on) {
  document.body.classList.toggle('rb-collapsed', on);
  document.body.classList.remove('rb-peek');
  $('rb-collapse').setAttribute('aria-expanded', String(!on));
  $('rb-collapse').title = on ? '도구 모음 펴기 (Ctrl+F1)' : '도구 모음 접기 (Ctrl+F1)';
  $('rb-collapse').setAttribute('aria-label', on ? '도구 모음 펴기' : '도구 모음 접기');
  settings.ribbonCollapsed = on; saveSettings();
  if (viewer.fit) viewer.setZoom(viewer.fit === 'page' ? 'page' : 'fit');
}
/** 커서가 표 안에 있을 때만 '표' 탭을 보인다 */
function showTableTab(on) {
  if ($('rbt-table').hidden === !on) return;
  $('rbt-table').hidden = !on;
  if (!on && ribbonNow === 'table') selectRibbon(state.kind === 'hwp' || state.kind === 'word' ? 'edit' : 'home');
}
function showPageTab(on) {
  const t = $('rbt-page');
  const was = !t.hidden;
  t.hidden = $('rbt-mark').hidden = $('rbt-pdfedit').hidden = !on;
  if (on && !was) selectRibbon('page'); // PDF를 열면 '쪽' 탭을 바로 보여 준다
  else if (!on && ['page', 'mark', 'pdfedit'].includes(ribbonNow)) selectRibbon('home');
}
/** 파워포인트 문서를 열면 '슬라이드' 탭을 보이고 고치기를 붙인다 */
let slideEdit = null;
function showSlideTab(on) {
  const t = $('rbt-slide'), was = !t.hidden; t.hidden = !on;
  if (on && !was) selectRibbon('slide'); else if (!on && ribbonNow === 'slide') selectRibbon('home');
}
async function attachSlides(a) {
  if (!a) { slideEdit?.attach(null); return; }
  if (!slideEdit) { const { setupSlideEdit } = await import('./slides/edit-ui.js'); slideEdit ||= setupSlideEdit({ viewer, scroll: $('viewer'), pages: $('pages'), panel: $('rb-slide'), applyIcons, notify, status, onChange: slidesTouched }); }
  if (state.adapter === a) slideEdit.attach(a);
}
/** 슬라이드를 고친 뒤: 바뀐 슬라이드만 다시 그린다. order: 차례나 수가 바뀌었다 */
let slideThumbs = 0; const slideWait = new Set();
function slidesTouched(a, { slides, order }) {
  if (state.adapter !== a) return;
  const at = [viewer, ...(split.tab?.adapter === a ? [split.viewer] : [])];
  if (order) { for (const v of at) v.resync(); refreshThumbs(); updatePageTotal(); if (!$('tocpanel').hidden) loadToc(); } else for (const v of at) v.invalidate(slides, slides);
  for (const i of slides || a.slides.keys()) slideWait.add(i);
  clearTimeout(slideThumbs); slideThumbs = setTimeout(() => { const all = [...slideWait]; slideWait.clear(); if (state.adapter === a) for (const i of all) { const t = $('sidebar').children[i]?.firstElementChild; if (t?.querySelector('canvas')) drawThumbLater(t); } }, 400);
  if (order && viewer.current >= a.pageCount()) viewer.goTo(a.pageCount() - 1, false);
  updateTitle();
}
document.querySelectorAll('.rb-tabs [role="tab"]').forEach((t) => {
  t.addEventListener('mousedown', (e) => e.preventDefault()); // 마우스로 눌러도 글쇠는 문서로 간다(고른 글·셀에 이어서 쓴다)
  t.addEventListener('click', () => {
    const peeking = document.body.classList.contains('rb-peek') && ribbonNow === t.dataset.rb;
    if (peeking) { document.body.classList.remove('rb-peek'); return; }
    selectRibbon(t.dataset.rb, { peek: true });
  });
  t.addEventListener('dblclick', () => setRibbonCollapsed(!document.body.classList.contains('rb-collapsed')));
  t.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const all = [...document.querySelectorAll('.rb-tabs [role="tab"]')].filter((x) => !x.hidden);
    const k = (all.indexOf(t) + (e.key === 'ArrowRight' ? 1 : -1) + all.length) % all.length;
    selectRibbon(all[k].dataset.rb); all[k].focus(); e.preventDefault();
  });
});
$('rb-collapse').onclick = () => setRibbonCollapsed(!document.body.classList.contains('rb-collapsed'));
document.addEventListener('pointerdown', (e) => {
  if (document.body.classList.contains('rb-peek') && !e.target.closest('.rb-panel, .rb-tabs')) document.body.classList.remove('rb-peek');
});
// 접힌 도구 모음에서 단추를 누르면 다시 접는다
document.addEventListener('click', (e) => {
  if (document.body.classList.contains('rb-peek') && e.target.closest('.rb-panel button')) setTimeout(() => document.body.classList.remove('rb-peek'), 0);
});
document.title = APP_NAME; applyAppName();
applyIcons();
const refold = setupRibbonFold(document.querySelectorAll('.rb-panel'));
setupToolKeys();
showKind();
if (settings.ribbonCollapsed) setRibbonCollapsed(true);

// ---------------- 보기 탭 ----------------
function setZoomFrom(v) {
  if (flatPage()) { if (Number(v)) flatPage().zoom(Number(v)); return; }
  viewer.setZoom(['fit', 'page'].includes(v) ? v : Number(v));
  const sel = $('sel-zoom');
  if ([...sel.options].some((o) => o.value === v)) sel.value = v;
}
function setThumbs(on) {
  settings.thumbs = on; saveSettings();
  if (state.adapter) $('sidebar').hidden = !on;
  document.querySelector('[data-view="thumbs"]').setAttribute('aria-pressed', String(on));
  if (viewer.fit) viewer.setZoom(viewer.fit === 'page' ? 'page' : 'fit');
}
document.querySelector('[data-view="thumbs"]').setAttribute('aria-pressed', String(settings.thumbs !== false));
// 전에 켜 둔 '두 쪽씩'은 그대로 따른다
viewer.setColumns(settings.columns || (settings.spread ? 2 : 'auto'));
$('sel-columns').value = String(viewer.columns);
$('sel-columns').onchange = (e) => { viewer.setColumns(e.target.value); settings.columns = viewer.columns; delete settings.spread; saveSettings(); };
// 표시: 문단 부호·조판 부호·투명 선·쪽 윤곽·눈금자·격자. 화면에만 보이고 인쇄·저장·PDF에는 나오지 않는다
const shows = (k) => (settings.show || {})[k] ?? ['outline', 'ruler'].includes(k);
const view = setupViewTools({
  saved: () => settings.view, keep: (v) => { settings.view = v; saveSettings(); }, viewers: () => [viewer, split.viewer], adapter: () => state.adapter, isHwp: () => state.kind === 'hwp',
  gridOn: () => shows('grid'), openDialog: editing.dialog, dict: async () => (await import('./edit/word-ui.js')).hanja(), fontNames: editing.fontNames, boxes: (i) => editing.editor.objects.boxes(i), notify,
  onMemo: () => { editing.editor.memoMarks.show = view.now.memo; editing.editor.paint(false); },
});
import('./hwp-doc.js').then(({ HwpAdapter }) => { HwpAdapter.onRedraw = (a) => { if (a === state.adapter) viewer.invalidate(); if (a === split.tab?.adapter) split.viewer.invalidate(); }; HwpAdapter.onPaint = (a, i, el) => { if (a === state.adapter || a === split.tab?.adapter) view.paint(i, el); }; HwpAdapter.onPrint = (a, i, el) => (a === state.adapter ? view.printSounds(a, i, el) : null); HwpAdapter.onRevive = afterRevive; HwpAdapter.onEngine = () => { for (const v of [viewer, split.viewer]) if (v?.adapter?.pictures) v.invalidate(); }; }).catch(() => {});
editing.editor.grid = view.snap; editing.editor.moving = view.moving; editing.editor.memoMarks.show = view.now.memo;
taskPane = setupTaskPane({
  box: $('taskpane'), editor: editing.editor, run: editing.run, shelf: editing.shelf, isHwp: () => state.kind === 'hwp', notify,
  saved: () => settings.taskPane, keep: (v) => { settings.taskPane = v; saveSettings(); }, onToggle: (v) => document.querySelector('[data-view="task-menu"]').setAttribute('aria-pressed', String(!!v)),
});
/** 눈금자에서 끌어 놓은 것을 문서에 */
function ruled(kind, v) {
  if (!editing.editor.enabled) { notify('지금은 고칠 수 없습니다.'); return; }
  const HU = 75, d = (n) => Math.round((n || 0) * HU);
  if (kind === 'para') editing.editor.setPara(v); else if (kind === 'tabs') editing.editor.setPara({ tabStops: v });
  else editing.changePage((p) => {
    const o = {};
    if (v.left) o.marginLeft = Math.max(0, p.marginLeft + d(v.left)); if (v.right) o.marginRight = Math.max(0, p.marginRight - d(v.right));
    // 위쪽 자는 머리말까지 더한 본문의 시작이다. 위쪽 여백부터 줄이고 모자라면 머리말 여백을 줄인다
    for (const [k, a, b, n] of [['top', 'marginTop', 'marginHeader', d(v.top)], ['bottom', 'marginBottom', 'marginFooter', -d(v.bottom)]]) if (v[k]) { const t = p[a] + n; o[a] = Math.max(0, t); if (t < 0) o[b] = Math.max(0, p[b] + t); }
    return o;
  });
}
ruler = setupRuler({
  change: ruled, say: view.tip, menu: editing.menu, dialogs: { page: () => editing.run('pagesetup'), tabs: () => editing.run('parashape', 'tab'), para: () => editing.run('parashape') },
  viewer, $,
  info: (i) => (state.kind === 'hwp' ? state.adapter?.layout(i) : null),
  spot: () => { const e = editing.editor, r = e.enabled && e.caret && e.caretRect; return r ? { page: r.pageIndex, x: r.x, para: e.caret.cell ? null : e.ops.paraProps(e.caret) } : null; },
});
function applyMarks() {
  marks.value = ['marks', 'ctrls', 'lines'].map((k, i) => (shows(k) ? 'pcl'[i] : '')).join('');
  for (const k of ['marks', 'ctrls', 'lines', 'outline', 'ruler', 'grid']) document.querySelector(`[data-view="${k}"]`).setAttribute('aria-pressed', String(shows(k)));
  editing.editor.cellTab = settings.ctrlTab === 'cell';
  editing.editor.insertOnly = !!settings.insertOnly; if (editing.editor.insertOnly && editing.editor.overwrite) editing.editor.setOverwrite(false);
  view.apply();
  ruler.show(shows('ruler'));
}
function toggleMark(k) {
  if (state.kind !== 'hwp') { notify('한글 문서에서 볼 수 있습니다.'); return; }
  setMark(k, !shows(k));
}
function setMark(k, on) {
  settings.show = { ...settings.show, [k]: on }; saveSettings();
  applyMarks();
  if (k === 'outline') viewer.setTrim(!shows(k)); else if (state.kind === 'hwp' && ['marks', 'ctrls', 'lines'].includes(k)) { viewer.invalidate(); editing.editor.paint(false); }
}
viewer.trim = !shows('outline');
applyMarks();
document.querySelectorAll('[data-view]').forEach((b) => {
  b.addEventListener('click', () => {
    const v = b.dataset.view;
    if (v === 'fit') setZoomFrom('fit');
    else if (v === '100') setZoomFrom('1');
    else if (v === 'page') setZoomFrom('page');
    else if (v === 'thumbs') setThumbs(settings.thumbs === false);
    else if (v === 'toc') toggleToc();
    else if (v === 'present') startPresent();
    else if (v === 'fullscreen') toggleFull();
    else if (v.endsWith('-menu')) { const r = b.getBoundingClientRect(); editing.menu(v === 'split-menu' ? splitMenu() : v === 'task-menu' ? taskPane.menu() : [...view.menu(v.slice(0, -5)), ...(v === 'guides-menu' ? [null, [gridSetup, '격자 설정(R)…', '', '', state.kind !== 'hwp']] : [])], r.left, r.bottom + 2); }
    else if (v === 'pics') { if (state.kind !== 'hwp') notify('한글 문서에서 쓸 수 있습니다.'); else b.setAttribute('aria-pressed', String(view.togglePics())); }
    else if (v === 'zoomin') zoomStep(1);
    else if (v === 'zoomout') zoomStep(-1);
    else if (['read', 'write', 'wrap'].includes(v)) textPage?.run(v);
    else toggleMark(v);
  });
});

/** 창을 전체 화면. 앱은 창을, 웹은 문서를 넓힌다 */
async function setFull(on) {
  if (isApp()) { await window.__TAURI__.window.getCurrentWindow().setFullscreen(on); return; }
  if (on && !document.fullscreenElement) await document.documentElement.requestFullscreen(); else if (!on && document.fullscreenElement) await document.exitFullscreen();
}
let wideOpen = false;
async function toggleFull(on = !wideOpen) {
  try { await setFull(on); } catch (e) { console.warn('전체 화면', e); notify('화면을 넓히지 못했습니다.'); return; }
  wideOpen = on; document.body.classList.toggle('wide-open', on); document.querySelector('[data-view="fullscreen"]').setAttribute('aria-pressed', String(on));
  if (on) status('전체 화면 (끝내기: F11)');
}
document.addEventListener('fullscreenchange', () => { if (!isApp() && wideOpen && !document.fullscreenElement) toggleFull(false); });
async function startPresent(fromStart = false) {
  if (!hasDoc()) return;
  const a = state.adapter, { present } = await import('./ui/present.js');
  if (state.kind === 'word') await editing.word.settle();
  const last = await present({ adapter: a, from: fromStart ? 0 : viewer.current, notify, full: (on) => (wideOpen ? Promise.resolve() : setFull(on)) });
  if (state.adapter === a && last !== viewer.current) viewer.goTo(last, false);
}
async function gridSetup() { const on = await view.gridDialog(); if (on !== null) setMark('grid', on); }

// ---------------- 목차 탐색 ----------------
function closeToc() {
  $('tocpanel').hidden = true;
  document.querySelector('[data-view="toc"]').setAttribute('aria-pressed', 'false');
}
function toggleToc(open = $('tocpanel').hidden) {
  if (!open) { closeToc(); return; }
  if (!state.adapter) return;
  $('tocpanel').hidden = false;
  document.querySelector('[data-view="toc"]').setAttribute('aria-pressed', 'true');
  loadToc();
}
$('toc-close').onclick = () => closeToc();
async function loadToc() {
  const a = state.adapter;
  if (!a || !a.outline) return;
  const token = ++tocToken;
  const list = $('toc-list'), note = $('toc-note');
  list.innerHTML = '';
  note.textContent = '제목을 찾는 중';
  let items = [];
  try {
    items = await a.outline((done, n) => { if (token === tocToken) note.textContent = `제목을 찾는 중 ${done}/${n}쪽`; });
  } catch (e) { console.warn('outline', e); }
  if (token !== tocToken || a !== state.adapter) return;
  tocItems = items.filter((x) => x.page >= 0);
  if (!tocItems.length) {
    note.textContent = state.kind === 'pdf' ? '목차가 없습니다.' : '제목이 없습니다.';
    return;
  }
  note.textContent = '';
  for (const [k, it] of tocItems.entries()) {
    const li = document.createElement('li');
    li.className = `lv${it.level}`;
    li.setAttribute('role', 'treeitem');
    li.innerHTML = `<button style="padding-left:${8 + (it.level - 1) * 14}px"><span class="t"></span><span class="p">${it.page + 1}</span></button>`;
    li.querySelector('.t').textContent = it.number ? `${it.number} ${it.title}` : it.title;
    li.querySelector('button').title = it.title;
    if (it.para != null && editing.editor.enabled) tocEdit(li, k);
    li.querySelector('button').onclick = () => { if (it.para != null && editing.editor.enabled) { editing.editor.go({ sec: it.sec, para: it.para, off: 0, cell: null }); markToc(k); return; } if (it.rect) viewer.goToRect(it.page, it.rect); else viewer.goTo(it.page); markToc(k); };
    list.appendChild(li);
  }
  markTocForPage(viewer.current);
}
/** 개요 줄을 끌어 절을 통째로 옮긴다. 오른쪽 단추: 수준 바꾸기·위아래로 옮기기 */
let tocDrag = -1;
function tocMove(from, to) {
  const e = editing.editor; let n = null;
  e.edit((c) => { n = moveSection(e.ops, tocItems, from, to); return n === null ? false : { sec: tocItems[from].sec, para: n, off: 0, cell: null }; }, { batch: true, table: true });
  if (n === null) notify('같은 구역 안에서만 옮길 수 있습니다.'); else loadToc();
}
function tocEdit(li, k) {
  const it = tocItems[k], step = (cmd) => { editing.editor.go({ sec: it.sec, para: it.para, off: 0, cell: null }); editing.run(cmd); setTimeout(loadToc, 50); };
  const prev = () => { for (let i = k - 1; i >= 0; i--) if (tocItems[i].level <= it.level) return i; return -1; };
  const after = () => { let i = k + 1; while (i < tocItems.length && tocItems[i].level > it.level) i++; if (i >= tocItems.length) return -1; i++; while (i < tocItems.length && tocItems[i].level > it.level) i++; return i; };
  li.draggable = true;
  li.addEventListener('dragstart', (e) => { tocDrag = k; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', it.title); li.classList.add('dragging'); });
  li.addEventListener('dragend', () => { tocDrag = -1; $('toc-list').querySelectorAll('li').forEach((x) => x.classList.remove('dragging', 'drop-on')); });
  li.addEventListener('dragover', (e) => { if (tocDrag < 0 || tocDrag === k) return; e.preventDefault(); e.stopPropagation(); li.classList.add('drop-on'); });
  li.addEventListener('dragleave', () => li.classList.remove('drop-on'));
  li.addEventListener('drop', (e) => { if (tocDrag < 0) return; e.preventDefault(); e.stopPropagation(); const from = tocDrag; tocDrag = -1; tocMove(from, k); });
  li.addEventListener('contextmenu', (e) => { e.preventDefault(); const p = prev(), a = after(); editing.menu([[() => step('level-up'), '한 수준 위로(U)', '', 'levelup', it.level <= 1], [() => step('level-down'), '한 수준 아래로(D)', '', 'leveldown'], null, [() => tocMove(k, p), '앞으로 옮기기(B)', '', '', p < 0], [() => tocMove(k, a), '뒤로 옮기기(F)', '', '', a < 0]], e.clientX, e.clientY); });
}
function markToc(k) {
  $('toc-list').querySelectorAll('button').forEach((b, i) => b.classList.toggle('current', i === k));
}
function markTocForPage(p) {
  if ($('tocpanel').hidden || !tocItems.length) return;
  let k = -1;
  for (let i = 0; i < tocItems.length; i++) if (tocItems[i].page <= p) k = i; else break;
  markToc(k);
  $('toc-list').querySelectorAll('button')[k]?.scrollIntoView({ block: 'nearest' });
}

// ---------------- 두 문서 나란히 보기 ----------------
function updateSplitButton() {
  const b = document.querySelector('[data-view="split-menu"]');
  b.disabled = tabs.length < 1 || !state.adapter;
  b.setAttribute('aria-pressed', String(!!split.tab));
  if (split.tab) fillSplitSelect();
}
function fillSplitSelect() {
  const sel = $('split-doc');
  sel.innerHTML = tabs.filter(hasPages).map((t) => `<option value="${t.id}">${escapeHtml(t.name)}${t === activeTab ? ' (같은 문서)' : ''}</option>`).join('');
  if (split.tab) sel.value = String(split.tab.id);
}
function showSplitTab(tab) {
  if (!split.viewer) {
    split.viewer = new SplitViewer($('viewer2'), $('pages2'), {
      onPageChange: (i) => {
        $('split-page').textContent = `${i + 1} / ${split.tab ? split.tab.adapter.pageCount() : 0}쪽`;
        if ($('split-sync').checked && !split.syncing && state.adapter) { split.syncing = true; viewer.goTo(i, false); setTimeout(() => { split.syncing = false; }, 80); }
      },
    });
  }
  split.tab = tab;
  split.viewer.animate = settings.animate !== false;
  split.viewer.open(tab.adapter);
  split.viewer.setZoom('fit');
  fillSplitSelect();
}
/** 둘째 칸을 누르면 두 칸의 자리와 보던 곳을 맞바꾼다. 눈에는 그대로이고, 편집하는 칸이 누른 곳으로 옮겨 온다 */
function takePane(e) {
  if (!split.tab || e.button !== 0 || !e.isTrusted || !e.target.closest('.page')) return;
  e.preventDefault(); e.stopPropagation();
  const main = $('viewer'), side = $('viewer2'), look = (v, el) => ({ zoom: v.zoom, fit: v.fit, scrollTop: el.scrollTop, scrollLeft: el.scrollLeft }), was = look(viewer, main), now = look(split.viewer, side), old = activeTab;
  const wear = (v, el, x) => { v.setZoom(x.fit === 'page' ? 'page' : x.fit ? 'fit' : x.zoom); el.scrollTop = x.scrollTop; el.scrollLeft = x.scrollLeft; };
  split.syncing = true; // 자리를 맞바꾸는 동안에는 함께 넘기지 않는다
  document.body.classList.toggle('split-flip');
  if (split.tab !== activeTab) { const to = split.tab; saveTabView(); activateTab(to); showSplitTab(old); }
  wear(viewer, main, now); wear(split.viewer, side, was);
  const fit = now.fit === 'page' ? 'page' : now.fit ? 'fit' : String(now.zoom), sel = $('sel-zoom');
  if ([...sel.options].some((o) => o.value === fit)) sel.value = fit;
  ruler?.update();
  setTimeout(() => { split.syncing = false; }, 80);
  const at = document.elementFromPoint(e.clientX, e.clientY), send = (T, type) => at.dispatchEvent(new T(type, { bubbles: true, cancelable: true, composed: true, clientX: e.clientX, clientY: e.clientY, button: 0, buttons: 1, detail: 1, pointerId: e.pointerId, pointerType: e.pointerType, isPrimary: true, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, view: window }));
  if (at && main.contains(at)) { send(PointerEvent, 'pointerdown'); send(MouseEvent, 'mousedown'); }
}
$('viewer2').addEventListener('pointerdown', takePane, true);
$('viewer2').addEventListener('mousedown', (e) => { if (e.target.closest('.page')) e.preventDefault(); }, true);
/** 한 문서를 나눠 보거나(same) 열어 둔 두 문서를 늘어놓는다. rows: 위아래 */
function splitMenu() {
  const same = split.tab === activeTab, rows = document.body.classList.contains('split-rows'), two = tabs.some((t) => t !== activeTab && hasPages(t)), tick = (on, t) => `${on ? '✓' : ''}${t}`;
  return [[() => closeSplit(), tick(!split.tab, '나누지 않음(N)')], [() => toggleSplit(true, activeTab, true), tick(same && rows, '가로로 나누기(H): 위아래')], [() => toggleSplit(true, activeTab, false), tick(same && !rows, '세로로 나누기(V): 좌우')], null,
    [() => toggleSplit(true, null, true), tick(split.tab && !same && rows, '두 문서를 위아래로(W)'), '', '', !two], [() => toggleSplit(true, null, false), tick(split.tab && !same && !rows, '두 문서를 좌우로(S)'), '', '', !two]];
}
function toggleSplit(open = !split.tab, tab = null, rows = false) {
  if (!open) { closeSplit(); return; }
  if (!state.adapter) return;
  document.body.classList.toggle('split-rows', rows);
  // 다른 문서가 있으면 그 문서, 하나뿐이면 같은 문서를 오른쪽에(한 문서의 앞뒤를 견주기)
  const other = tab || tabs.find((t) => t !== activeTab && hasPages(t)) || activeTab;
  $('split').hidden = false;
  document.body.classList.add('split-on');
  showSplitTab(other);
  if (viewer.fit) viewer.setZoom(viewer.fit === 'page' ? 'page' : 'fit');
  updateSplitButton();
  status(other === activeTab ? '두 칸으로 보기' : '두 문서 나란히 보기');
}
function closeSplit() {
  if (!split.tab && $('split').hidden) return;
  split.tab = null;
  split.viewer?.close();
  $('split').hidden = true;
  document.body.classList.remove('split-on', 'split-rows', 'split-flip');
  if (state.adapter && viewer.fit) viewer.setZoom(viewer.fit === 'page' ? 'page' : 'fit');
  updateSplitButton();
}
$('split-close').onclick = () => closeSplit();
$('split-doc').onchange = (e) => { const t = tabs.find((x) => String(x.id) === e.target.value); if (t) showSplitTab(t); };
$('split-sync').onchange = (e) => { if (e.target.checked && split.viewer && state.adapter) split.viewer.goTo(viewer.current, false); };

// ---------------- 도구 창 ----------------
/** 다른 도구에 넘길 문서 바이트. 암호로 연 문서는 이미 연 내용으로 준다(도구가 다시 묻지 않게) */
function docBytes(t) { return t.adapter?.openPassword != null || t.adapter?.odt ? t.adapter.doc.exportHwpx() : t.bytes; }
function docOfTab(t) {
  if (!t || !hasPages(t)) return null;
  const a = t.adapter, kind = t.kind !== 'hwp' ? 'pdf' : (/\.(hwpx|odt)$/i.test(t.name) ? 'hwpx' : 'hwp');
  return {
    kind, ext: kind, name: pdfNameOf(t.name).replace(/\.odt$/i, '.hwpx'), path: a.odt ? null : t.path && pdfNameOf(t.path), current: t === activeTab, dirty: !!a.dirty,
    activate: () => { if (t !== activeTab && tabs.includes(t)) activateTab(t); },
    // PDF는 쪽 편집한 지금 모습, 한글 문서는 저장된 원본(용량 줄이기는 원본 파일 기준)
    getBytes: async () => (t.kind === 'word' || t.kind === 'slides' ? await a.build() : t.kind === 'pdf' ? (a.locked ? a.sources[0].bytes : await a.build()) : docBytes(t)),
  };
}
function currentDoc() { return state.adapter ? docOfTab(activeTab) : null; }
const toolCtx = {
  current: currentDoc,
  openDocs: () => tabs.map(docOfTab).filter(Boolean),
  openResult: (bytes, name, path, opts) => openBytes(bytes, name, path, opts),
  openHwp: openHwpForConvert,
  toPdf: (adapter, title) => exportPdfBytes(null, { kind: 'hwp', adapter, title }),
  selectedPages: () => (state.kind === 'pdf' && state.adapter.selected ? [...state.adapter.selected].sort((x, y) => x - y) : []),
  pageCount: () => (state.adapter ? state.adapter.pageCount() : 0),
  pageEdit: () => { if (state.kind === 'pdf') selectRibbon('page'); },
  notify, status,
};
async function runTool(id, files, start) {
  if (id === 'pages') { // PDF 페이지 편집: 지금 연 PDF가 있으면 그 탭, 없으면 PDF를 골라 연다
    if (state.kind === 'pdf') { selectRibbon('page'); return; }
    // 지금 PDF가 아니면 다른 도구처럼 '열린 파일 중에서 / 불러오기' 창에서 고른다
  }
  try {
    const { openTool } = await import('./tools/tools-panel.js');
    openTool(id, files ? { ...toolCtx, files, start } : toolCtx);
  } catch (e) { notify(`도구를 열지 못했습니다.\n${fmtErr(e)}`); }
}
document.querySelectorAll('[data-tool]').forEach((b) => b.addEventListener('click', () => runTool(b.dataset.tool)));
$('btn-shrink').onclick = () => runTool('shrink');
$('btn-more-tools').onclick = () => { selectRibbon('files'); $('rbt-files').focus(); };
document.querySelectorAll('[data-cmd="to-pdf"]').forEach((b) => { b.onclick = () => $('btn-to-pdf').click(); });
document.querySelectorAll('[data-cmd="find-files"]').forEach((b) => { b.onclick = () => $('btn-find-files').click(); });
document.querySelectorAll('[data-cmd="checksum"]').forEach((b) => { b.hidden = !deskApp(); b.onclick = async () => { const p = await window.__TAURI__.dialog.open({ multiple: true }); if (p?.length) (await import('./archive/hash-ui.js')).openHash(p, { notify }); }; });
document.querySelectorAll('[data-cmd="settings"]').forEach((b) => { b.onclick = () => openSettings(); });
{
  const box = $('home-tools');
  for (const [name, rows] of toolGroups()) {
    const part = document.createElement('section'), grid = document.createElement('div');
    part.innerHTML = `<h2>${name}</h2>`; grid.className = 'home-tool-grid'; part.append(grid); box.append(part);
    for (const t of rows) {
    const b = document.createElement('button');
    b.className = 'home-tool'; if (t.format) b.dataset.format = t.format;
    b.innerHTML = `<span class="chip">${icon(t.icon, 20)}</span><span class="nm"></span>`;
    b.querySelector('.nm').textContent = t.title;
    if (t.experimental) b.querySelector('.nm').insertAdjacentHTML('beforeend', '<span class="exp-badge">실험</span>');
    if (t.say) b.setAttribute('aria-label', t.say);
    b.onclick = () => (t.id === 'convert' ? $('btn-to-pdf').click() : t.id === 'unpack' ? openDialog('archive') : runTool(t.id));
    grid.append(b);
    }
  }
  applyFormats();
}

// ---------------- 도움말 탭 ----------------
async function showShortcuts() {
  const [{ infoDialog }, { shortcutsHtml, setupShortcuts }] = await Promise.all([import('./tools/tools-panel.js'), import('./ui/shortcuts.js')]);
  const d = infoDialog('단축키', shortcutsHtml(), { wide: true });
  if (d) setupShortcuts(d.box);
}
async function showDocInfo(tab = 'general') {
  if (!state.adapter) return;
  const [m, { fontStand }] = await Promise.all([import('./doc-info.js'), import('./ui/font-label.js')]);
  const a = state.adapter, missing = a.missingFonts?.() || [], { substituted } = await import('./font-subst.js');
  const label = (n) => { const s = fontStand(n, { subs: substituted, missing }); return s ? `${n} (${s.kind === 'subst' ? '대체' : '비슷한 글꼴'})` : n; };
  await m.showDocInfo({ doc: { adapter: a, name: state.name, path: state.path, bytes: state.bytes, kind: state.kind }, editor: editing.editor, tab, notify,
    fonts: { label, names: editing.fontNames, prepare: editing.prepareFont } });
}
async function showAbout() {
  const { infoDialog } = await import('./tools/tools-panel.js');
  const ver = (typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '').replace('프리뷰', APP_NAME === 'OpenDuru' ? 'Preview' : '프리뷰');
  infoDialog(`${APP_NAME} 정보`, `<p><b>${APP_NAME}${ver ? ` ${ver}` : ''}</b> · ${TAGLINE}</p>
    <dl><dt>만든 사람</dt><dd>gomgom · <a href="https://gomgom.net" target="_blank" rel="noopener">gomgom.net</a></dd>
    <dt>소스 코드</dt><dd><a href="https://github.com/openduru/openduru" target="_blank" rel="noopener">github.com/openduru/openduru</a></dd>
    <dt>웹사이트</dt><dd><a href="https://openduru.com" target="_blank" rel="noopener">openduru.com</a></dd>
    <dt>문의</dt><dd><a href="mailto:help@openduru.com" target="_blank" rel="noopener">help@openduru.com</a></dd>
    <dt>라이선스</dt><dd>MIT</dd></dl>
    <p class="odt-hint">${CREDITS()}</p><p class="odt-hint">${LEGAL()}</p><p><button type="button" data-notices>오픈소스 고지</button></p>`);
  document.querySelector('.odt-info [data-notices]')?.addEventListener('click', (e) => { e.target.closest('.odt').querySelector('[data-act="close"]').click(); setTimeout(showNotices); });
}
/** 쓰는 오픈소스의 고지와 원문 모두(만들 때 tools/licenses.mjs가 모은다) */
async function showNotices() {
  const { infoDialog } = await import('./tools/tools-panel.js'), d = infoDialog('오픈소스 고지', '<pre class="trouble can-pick" tabindex="0"></pre>', { wide: true }); if (!d) return;
  const box = document.querySelector('.odt-info .trouble');
  try { box.textContent = (await (await fetch('licenses.txt')).text()).replace(/^\uFEFF/, ''); } catch { box.textContent = '고지 파일을 읽지 못했습니다.'; }
}
/** 오류 로그: 버전, 기기, 오류가 난 자리만 보이고 복사하게 한다. 저절로 보내지 않는다 */
$('btn-trouble').onclick = async () => {
  const { infoDialog } = await import('./tools/tools-panel.js'), panic = isApp() ? await window.__TAURI__.core.invoke('last_panic').catch(() => '') : '';
  const text = troubleText([`버전 ${typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : ''}${WEB ? ' (웹)' : ''}`, navigator.userAgent, `화면 ${innerWidth}×${innerHeight} (${devicePixelRatio}배)`, activeTab ? `연 파일 ${activeTab.kind}` : ''], panic);
  const d = infoDialog('오류 로그', '<p>파일 이름과 내용은 들어 있지 않습니다.</p><pre class="trouble can-pick" tabindex="0"></pre><p><button type="button" data-copy>복사하기</button></p>'); if (!d) return;
  const box = document.querySelector('.odt-info .trouble'); box.textContent = text;
  document.querySelector('.odt-info [data-copy]').onclick = async (e) => { try { await navigator.clipboard.writeText(text); e.target.textContent = '복사했습니다'; } catch { getSelection().selectAllChildren(box); document.execCommand('copy'); e.target.textContent = '복사했습니다'; } };
};
$('btn-keys').onclick = () => showShortcuts();
const ribbonTabs = () => Object.entries(RIBBON).map(([k, id]) => [k, $(`rbt-${k}`), $(id)]);
const myTools = setupMyTools({
  tabs: ribbonTabs, show: (k) => selectRibbon(k, { peek: true }), box: $('rb-mine'), notify,
  get: () => cleanTools(settings.myTools), set: (v) => { settings.myTools = v; saveSettings(); settingsPage?.refresh(); },
  busyWith: () => !!document.querySelector('.odc-backdrop, .pr') || keyHandler.waiting(),
  letGo: (e) => { if ((e.key === 'Process' || e.isComposing) && document.activeElement === editing.editor.ta) editing.editor.cancelIme(); },
});
setTimeout(() => myTools.draw(), 0);
const findCommand = async () => (await import('./ui/command-find.js')).openCommands({ tabs: ribbonTabs(), show: (k) => selectRibbon(k, { peek: true }) });
$('btn-commands').onclick = () => findCommand();
$('btn-find-files').onclick = async () => (await import('./search/folder-find.js')).folderFind({
  notify,
  open: async (f, q, matchCase) => {
    try { if (f.path) await openPath(f.path); else await openBytes(f.bytes.slice(), f.name); } catch (e) { notify(`열지 못했습니다.\n${fmtErr(e)}`); return; }
    if (!hasDoc() || !q) return;
    openFindPanel(false); $('find-q').value = q; $('find-case').checked = matchCase; findStep(1);
  },
});
$('btn-browser').onclick = () => viewInBrowser();
$('btn-docinfo').onclick = () => showDocInfo();
$('btn-about').onclick = () => showAbout();
// 정보 창의 바깥 링크: 앱은 기본 브라우저로(정해 둔 주소만), 메일은 메일 앱으로, 웹은 새 탭으로
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="https://"], a[href="mailto:help@openduru.com"]');
  if (!a || !isApp()) return;
  e.preventDefault();
  window.__TAURI__.core.invoke('open_link', { url: a.getAttribute('href') }).catch(() => {});
});

// 앱 창의 X: 저장하지 않은 고친 내용이 있으면 닫기 전에 묻는다(한글과 같음)
if (isApp() && window.__TAURI__.window?.getCurrentWindow) {
  const win = window.__TAURI__.window.getCurrentWindow();
  win.onCloseRequested(async (ev) => {
    if (!tabs.some(isDirty) && !(activeTab?.kind === 'sheet' && sheetPage.typing())) {
      await recoveryIdle(); for (const t of tabs) await t.arc?.settle?.();
      for (const t of tabs) try { t.adapter?.dispose(); t.arc?.close(); } catch { /* 이미 해제 */ } // 다른 창이 남으면 앱은 켜져 있으므로 엔진을 여기서 끝낸다
      return;
    }
    ev.preventDefault();
    if (closing) return;
    closing = true;
    // 한글처럼 맨 오른쪽 탭부터 차례로 닫고, 저장하지 않은 문서마다 묻는다. 취소하면 거기서 멈춘다
    while (tabs.length) if (!(await closeTab(tabs[tabs.length - 1]))) { closing = false; return; }
    await recoveryIdle();
    await win.destroy().catch(() => win.close());
  }).catch(() => {});
}
// 안드로이드·웹: 뒤로 간 앱과 창은 말없이 꺼질 수 있어 그때 바로 사본을 남긴다
const keepNow = () => { saveTabView(); if (recoveryBoxed()) for (const t of tabs) recoverNow(t); };
document.addEventListener('visibilitychange', () => { if (document.hidden) keepNow(); });
window.addEventListener('beforeunload', (e) => {
  keepNow();
  if (tabs.some(isDirty) && !isApp()) { e.preventDefault(); e.returnValue = ''; }
});

// ---------------- 홈 화면: 최근 문서 ----------------
const RECENT_KEY = 'openduru.recent';
function loadRecent() { try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]').filter((r) => r && r.path); } catch { return []; } }
function saveRecent(list) { try { localStorage.setItem(RECENT_KEY, JSON.stringify(recentOrder(list))); } catch { /* 저장 못 함 */ } }
function addRecent(path, name) {
  const all = loadRecent(), same = (r) => r.path.toLowerCase() === path.toLowerCase(), pin = all.some((r) => same(r) && r.pin), list = all.filter((r) => !same(r));
  list.unshift({ path, name, at: Date.now(), ...(pin ? { pin } : {}) });
  saveRecent(list); jumpList('recent_add', { path });
}
/** 작업 표시줄의 최근 문서(윈도우, src-tauri/src/recent.rs). 앱의 목록과 함께 더하고 지운다 */
const onWindows = deskApp() && /Windows/.test(navigator.userAgent);
function jumpList(cmd, what) { if (onWindows) window.__TAURI__.core.invoke(cmd, what).catch((e) => console.warn('최근 문서', e)); }
function removeRecent(path) { forgetPlaces(path); jumpList('recent_drop', { path }); saveRecent(loadRecent().filter((r) => r.path !== path)); renderRecent(); }
function pinRecent(path) { saveRecent(loadRecent().map(({ pin, ...r }) => ((r.path === path) !== !!pin ? { ...r, pin: true } : r))); renderRecent(); }
function whenText(t) {
  const d = new Date(t), now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' });
  return d.toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' });
}
function renderRecent() {
  const list = isApp() || isTouch() ? loadRecent() : [];
  $('recent-empty').hidden = !!list.length;
  $('recent-clear').hidden = list.every((r) => r.pin);
  const ul = $('recent-list');
  ul.innerHTML = '';
  for (const r of list) {
    const li = document.createElement('li');
    const kind = kindLabel(r.name);
    const dir = r.path.replace(/[\\/][^\\/]*$/, '');
    li.innerHTML = `<button class="recent-open" title="">${kindIcon(kind)}<span class="recent-name"></span><span class="recent-dir"></span><span class="recent-when"></span></button><button class="recent-pin" aria-pressed="${!!r.pin}" aria-label="고정" title="${r.pin ? '고정 풀기' : '고정: 목록 위에 두기'}">${icon('pin', 16)}</button><button class="recent-x" aria-label="목록에서 빼기" title="목록에서 빼기">×</button>`;
    li.querySelector('.recent-open').title = r.path;
    li.querySelector('.recent-name').textContent = r.name;
    li.querySelector('.recent-dir').textContent = dir;
    li.querySelector('.recent-when').textContent = whenText(r.at);
    li.querySelector('.recent-open').onclick = async () => {
      try { await openPath(r.path); } catch (e) {
        notify(`${r.name}을(를) 열지 못했습니다.\n${fmtErr(e)}`);
        removeRecent(r.path);
      }
    };
    li.querySelector('.recent-pin').onclick = () => pinRecent(r.path);
    li.querySelector('.recent-x').onclick = () => removeRecent(r.path);
    ul.appendChild(li);
  }
}
$('recent-clear').onclick = () => { const kept = loadRecent().filter((r) => r.pin); if (kept.length) for (const r of loadRecent()) { if (!r.pin) { forgetPlaces(r.path); jumpList('recent_drop', { path: r.path }); } } else { forgetPlaces(); jumpList('recent_drop', { path: null }); } saveRecent(kept); renderRecent(); };
$('btn-home-pdf').onclick = () => $('btn-to-pdf').click();
renderRecent();

// ---------------- 예제 문서 ----------------
$('btn-sample').onclick = async () => {
  busy(true, '예제 문서 만드는 중');
  try {
    const { makeSampleHwp } = await import('./sample.js');
    const bytes = await makeSampleHwp();
    await openBytes(bytes, `${APP_NAME}_예제.hwp`);
  } catch (e) { notify(`예제를 만들지 못했습니다.\n${fmtErr(e)}`); busy(false); }
};

// 앱으로 파일을 더블클릭해 열었을 때
// 창이 보이기 전에 홈을 가려 두어, 홈 화면이 잠깐 비치거나 그 위에서 돌지 않게 한다.
startWindow().then(async (start) => {
  const items = start?.items || [], [many, kinds] = winRules();
  if (start && (start.many !== many || start.kinds !== kinds)) sendWinRules();
  if (items.length) { loadingOverHome(true); busy(true, `${items[0].name} 여는 중`); } else if (!tabs.length) openHome();
  onMine('open-files', takeItems); onMine('go-home', openHome);
  // 창보다 큰 메뉴는 창 밖까지 펼친다. 작은 음악 창에서는 처음부터 늦지 않게 미리 만든다
  if (onWindows) Promise.all([import('./ui/menu.js'), import('./ui/menu-far.js')]).then(([m, f]) => { m.useFar(f.farMenu); if (winKind === 'media') setTimeout(f.warmMenu, 800); });
  readyToShow();
  if (items.length) {
    await takeItems(items); busy(false);
    if (!tabs.length) {
      loadingOverHome(false);
      // 압축 창과 보기 창은 열지 못한 까닭을 보인 뒤 닫는다. 암호 묻기를 그만두었으면 바로 닫는다
      if (winKind === 'doc') openHome(); else setTimeout(() => { if (!tabs.length) emptied(); }, $('toast')?.hidden === false ? 6000 : 0);
    }
  }
  if (!start || start.recover) offerRecovery();
  if (onWindows && winKind === 'doc' && settings.news !== false) setTimeout(() => import('./ui/new-version.js').then((m) => m.setupNews({ bar: $('statusbar'), mine: __APP_NUMBER__, openUrl })).catch(() => {}), 8000);
  if (onWindows && winKind === 'doc' && !items.length && !settings.linkAsked) pickLinksOnce();
});
/** 설치한 뒤 처음 켰을 때: 두루두루로 열 파일 종류를 고른다. 파일을 열러 켠 것이면 다음에 묻는다 */
async function pickLinksOnce() {
  const m = await import('./ui/link-pick.js'), got = await m.pickLinks(settings.formats);
  await setSetting('linkAsked', true); if (!got) return;
  await setSetting('formats', got); await m.offerDefaults(got);
}
/** 시작 화면을 걷는다(index.html) */
function shown() { const root = document.documentElement; root.classList.add('on'); requestAnimationFrame(() => requestAnimationFrame(() => window.DuruAndroid?.useDark?.(root.dataset.theme === 'dark'))); }
// 첫 화면을 다 그린 뒤에 창을 보인다(창은 숨긴 채 최대화로 시작). 그 전에 보이면 작은 흰 창이 잠깐 비친다.
function readyToShow() {
  if (!isTouch()) shown();
  if (!isApp()) return;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    window.__TAURI__.core.invoke('app_ready').catch(() => {});
  }));
}
// 안드로이드 태블릿: 이 화면을 그대로 쓰고, 손가락과 화면 자판에 맞춘 것만 얹는다. 윈도우 앱과 웹에서는 불러오지 않는다
if (isTouch()) {
  import('./mobile/tablet.js').then((m) => m.setupTablet({
    viewer, state, editing, openBytes, openMediaTab, closeTab, notify, busy, addRecent, removeRecent, currentDoc, setSetting, isDirty,
    tabs: () => tabs, active: () => activeTab, activate: activateTab, wide: () => wideOpen, toggleFull, archive: () => (activeTab?.kind === 'archive' ? archivePage : null), text: () => (activeTab?.kind === 'text' ? textPage : null),
  })).catch((e) => { console.error(e); notify(`화면을 준비하지 못했습니다.\n${fmtErr(e)}`); }).finally(shown);
}
