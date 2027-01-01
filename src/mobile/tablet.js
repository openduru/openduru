// 태블릿 화면: PC 화면(index.html, src/main.js)을 그대로 쓰고, 손가락·화면 자판·안드로이드 파일 창에 맞춘 것만 얹는다.
// 윈도우 앱과 웹에서는 불러오지 않는다.
import './touch.css';
import './zoom.css';
import './pick.css';
import { hear, setupNative, isAndroid } from './native.js';
import { sidePad, least, nearFit } from './zoom.js';
import { setupPick } from './pick.js';
import { edgeHint } from './edge.js';
import { setupHost } from './host.js';
import { setupTouch, editHow, fingerOn } from './touch.js';
import { setupSoftInput } from './soft-input.js';
import { setupBack, tabletSteps } from './back.js';
import { evict, keepAround } from './evict.js';
import { setupSlider } from './slider.js';
import { withExt } from './name.js';
import { androidHost, mediaItem } from './media.js';
import { addTrial, report, mark, takeLive, ended, away, mb } from './trial.js';
import { applyIcons, icon } from '../ui/icons.js';

const $ = (id) => document.getElementById(id);

export function setupTablet({ viewer, state, editing, openBytes, openMediaTab, closeTab, notify, busy, addRecent, removeRecent, isDirty, tabs, active, activate, archive = () => null, text = () => null }) {
  document.body.classList.add('touch', 'tablet');
  const { editor, word } = editing;
  for (const el of document.querySelectorAll('.rb-panel, .rb-tabs, #fmt-bar')) edgeHint(el);

  // ---------------- 열기, 저장, 최근 문서 ----------------
  const native = setupNative({
    stop: $('busy-stop'), opening: () => busy(true), stopped: () => busy(false),
    async open({ name, bytes, uri, over }) {
      // 알림이나 파일 앱에서 다시 열면 같은 파일도 주소가 다르다. 쓸 자리가 같거나 이름과 내용이 같으면 보던 탭으로 간다
      const same = (b) => b?.length === bytes.length && b.every((v, i) => v === bytes[i]), was = tabs().find((t) => (uri && t.uri === uri) || (over && t.over === over) || (t.name === name && !isDirty(t) && same(t.bytes)));
      if (was) { busy(false); activate(was); return; }
      name = withExt(name, bytes);
      const t0 = performance.now(), base = { kind: name.split('.').pop().toUpperCase(), sizeMB: mb(bytes.length) };
      mark({ ...base, at: Date.now(), step: '여는 중' });
      const before = active(); await openBytes(bytes, name, null, { uri });
      const now = active(), pages = now?.adapter?.pageCount();
      if (now === before || !now || now.kind === 'home') { mark(null); addTrial({ ...base, failed: '열지 않음' }); return; }
      if (over) now.over = over; // 그 자리에 저장할 수 있다
      if (uri) { now.uri = uri; addRecent(uri, now.name); }
      addTrial({ ...base, pages, openMs: performance.now() - t0, firstMs: performance.now() - t0, freeMB: native.device().freeMB });
      mark({ ...base, pages, at: Date.now(), step: '보는 중' });
    },
    async media(files, missed) { if (files.length) await openMediaTab(files.map(mediaItem)); busy(false); if (missed) notify(`${missed}개를 읽지 못했습니다.`); },
    say: notify,
    failed: ({ name, uri, why }) => {
      console.warn('열기', why); busy(false);
      if (uri?.startsWith('content:') || (uri && window.DuruApple)) removeRecent(uri);
      notify(uri ? `${name ? `${name} ` : ''}파일을 열지 못했습니다. 옮겼거나 지웠을 수 있습니다.` : '파일을 열지 못했습니다. 기기에 저장한 뒤 다시 여십시오.');
    },
  });
  setupHost({ say: notify, openInput: () => native.pick() });
  if (!window.duruPrint) $('btn-print').hidden = true; // iOS와 웹의 태블릿 화면
  hear.make = () => $('btn-new').click(); // 앱 그림을 길게 눌러 '새 문서'
  let wide = false; // 영상과 사진을 화면 가득 보는 중
  window.duruMedia = (o) => androidHost({ ...o, onWide: (on) => { wide = on; sync(); } });
  window.duruOpen = (uri) => { busy(true); native.openAgain(uri); };

  // 다른 앱으로 보내기는 저장 단추 옆에
  const send = document.createElement('button');
  send.id = 'btn-send'; send.className = 'rb-big'; send.dataset.icon = 'export'; send.innerHTML = '<span>보내기</span>'; send.title = '다른 앱으로 보내기';
  $('btn-export').after(send); applyIcons(send.parentElement);
  send.onclick = async () => {
    const t = active(), a = t?.adapter; if (!a) { notify('열린 문서가 없습니다.'); return; }
    busy(true, '보낼 파일 만드는 중');
    try {
      const same = !isDirty(t) && t.bytes, ext = t.kind === 'pdf' ? 'pdf' : a.defaultExt();
      await native.share(same || await a.export(ext), same ? t.name : `${t.name.replace(/\.[^.]+$/, '')}.${ext}`);
    } catch (e) { console.error(e); notify(`보내지 못했습니다.\n${e.message || e}`); } finally { busy(false); }
  };
  const part = document.createElement('section'), grid = document.createElement('div'); part.innerHTML = '<h2>파일과 로그</h2>'; grid.className = 'home-tool-grid'; part.append(grid); $('home-tools').append(part);
  const card = (id, art, name, run) => { const b = document.createElement('button'); b.id = id; b.className = 'home-tool'; b.innerHTML = `<span class="chip">${icon(art, 20)}</span><span class="nm">${name}</span>`; b.onclick = run; grid.append(b); };
  if (isAndroid()) card('btn-media', 'picture', '사진·영상·소리 열기', () => native.pickMedia());
  card('btn-log', 'stats', '오류 로그', async () => {
    const text = report(native.device(), `${innerWidth}×${innerHeight} (${devicePixelRatio}배)`), { askChoice } = await import('../convert/convert-panel.js');
    const a = await askChoice({ title: '오류 로그', text, buttons: [{ a: 'cancel', label: '닫기' }, { a: 'send', label: '보내기', primary: true }] });
    if (a === 'send') native.shareText(text);
  });
  $('btn-trouble').onclick = () => $('btn-log').click(); // 도움말 탭의 단추도 같은 창을 연다

  // ---------------- 손가락, 화면 자판 ----------------
  // 문서를 열면 편집기가 글 칠 칸을 잡는다. 그때마다 자판이 올라오지 않게, 문서를 두드린 때만 자판을 부른다
  const boxes = [editor.ta, word.ta], quiet = (on) => { for (const t of boxes) if (on) t.inputMode = 'none'; else t.inputMode = 'text'; };
  const typing = () => (editor.enabled ? editor.ta : word.enabled ? word.ta : null);
  const keys = () => { const t = typing(); if (!t) return; quiet(false); t.focus({ preventScroll: true }); native.keyboard(true); };
  quiet(true);
  setupSoftInput(editor.ta, () => editor.enabled); setupSoftInput(word.ta, () => word.enabled);
  fingerOn(editor); setupPick(editor, viewer);
  // 가로로 들면 여러 쪽을 나란히 볼 수 있게 더 줄일 수 있고, 세로로 들면 휴대폰과 같다(zoom.js)
  viewer.pad = () => sidePad(viewer.scrollEl); viewer.steady = () => (innerWidth > innerHeight ? Math.min(viewer.smallest, least(viewer)) : least(viewer));
  viewer.fit = 'width'; $('sel-zoom').value = 'fit';
  const zoomed = () => { const s = $('sel-zoom'), v = viewer.fit === 'width' ? 'fit' : viewer.fit === 'page' ? 'page' : String(viewer.zoom); if ([...s.options].some((o) => o.value === v)) s.value = v; };
  setupTouch({
    viewer, editing: () => editor.enabled,
    floor: () => (innerWidth > innerHeight ? Math.min(0.25, least(viewer)) : least(viewer)),
    onZoom: (z, at) => { viewer.setZoom(innerHeight >= innerWidth && nearFit(viewer, z) ? 'fit' : z, at); zoomed(); },
    onPress: keys,
    how: (e) => {
      if (state.kind === 'pdf') return document.body.dataset.pdfTool || e.target.closest('.pdf-sel') ? 'raw' : document.body.classList.contains('pdf-picking') ? 'pass' : 'look';
      // 슬라이드: 톡 누르면 고르고(src/slides/edit-ui.js), 고른 도형의 손잡이는 끈다
      if (state.kind === 'slides') return e.target.dataset?.h ? 'raw' : 'look';
      return state.kind === 'word' ? 'pass' : editHow(editor, e, viewer.pagesEl);
    },
    onTap: (kind, x, y) => { if (kind === 'double' && state.kind !== 'slides') { viewer.setZoom(viewer.fit ? viewer.scale * 1.8 : 'fit', { x, y }); zoomed(); } },
  });
  viewer.scrollEl.addEventListener('click', (e) => {
    if (!e.target.closest('.page')) return;
    if (state.kind === 'word') keys();
    // 슬라이드는 글을 눌렀을 때만 글 칠 칸을 잡는다. 엔진이 답한 뒤라 조금 기다려 본다
    if (state.kind === 'slides') setTimeout(() => { if (document.activeElement.matches?.('textarea')) native.keyboard(true); }, 150);
  });
  window.addEventListener('resize', () => { const t = typing(); if (t && document.activeElement === t && t.inputMode !== 'none') requestAnimationFrame(() => (editor.enabled ? editor : word).paint(true)); }); // 자판이 올라와 화면이 줄면 커서가 보이게
  // 창을 열 때 첫 칸이 저절로 잡혀 자판이 창을 가리지 않게 한다. 칸을 누르면 자판이 올라온다
  new MutationObserver((list) => {
    for (const m of list) for (const n of m.addedNodes) if (n.classList?.contains('odc-backdrop')) setTimeout(() => { const f = document.activeElement; if (n.contains(f) && f.matches('input, textarea')) (n.querySelector('.odc-dialog') || n).focus({ preventScroll: true }); });
  }).observe(document.body, { childList: true });

  // ---------------- 메모리: 멀리 지나온 쪽을 비운다 ----------------
  let late = 0; setupSlider(viewer, { top: false }); // 맨 위로 단추는 PC 화면에 있다
  viewer.scrollEl.addEventListener('scroll', () => { clearTimeout(late); late = setTimeout(() => evict(viewer, keepAround(true)), 500); }, { passive: true });
  document.addEventListener('visibilitychange', () => away(document.hidden));

  // ---------------- 뒤로 가기: 창 → 찾기 → 탭 ----------------
  const page = () => { const t = active(); return !!t && t.kind !== 'home'; };
  const pdfTool = () => document.body.dataset.pdfTool || document.body.classList.contains('pdf-picking');
  const sync = setupBack(tabletSteps({
    isBusy: () => !$('busy').hidden, stopBusy: () => { if (!$('busy-stop').hidden) $('busy-stop').click(); },
    isWide: () => wide, unwide: () => active().arc.full(false),
    isFind: () => !$('findpanel').hidden || !!text()?.finding(), closeFind: () => { if ($('findpanel').hidden) text().closeFind(); else $('findpanel').hidden = true; },
    isPdfTool: () => state.kind === 'pdf' && !!pdfTool(), dropPdfTool: () => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); },
    isDeep: () => !!archive()?.deep(), folderUp: () => archive().up(),
    isDoc: page, closeDoc: () => closeTab(active()),
  }));
  window.addEventListener('duru-find', () => sync());
  for (const id of ['settings-page', 'findpanel']) new MutationObserver(() => sync()).observe($(id), { attributes: true, attributeFilter: ['hidden'] });
  let seen = null; // 이름 앞에 *가 붙을 때도 탭을 다시 그리므로, 탭이 정말 바뀐 때만 자판을 내린다
  new MutationObserver(() => { const t = active(); if (t !== seen) { seen = t; quiet(true); if (!page()) mark(null); } sync(); }).observe($('tablist'), { childList: true });

  // ---------------- 시작 ----------------
  const was = ended(native.lastGone(), takeLive(), native.lastExit()); if (was) { addTrial(was.trial); if (was.tell) notify(was.tell); }
  const note = document.querySelector('#welcome .home-note'); if (note) note.hidden = true;
  document.body.dataset.ready = isAndroid() ? 'app' : 'web';
  sync(); window.dispatchEvent(new Event('resize')); // 키운 단추에 맞춰 도구 모음을 다시 접는다
  native.ready();
}
