// 안드로이드의 뒤로 가기(단추·쓸어넘기기). 한 번에 맨 위의 것 하나만 닫는다.
// 앱에서는 코틀린(MainActivity)이 직접 받아 알린다. 화면의 기록(history)에 기대면, 사용자가 누르지 않은 때에 쌓은 기록을
// 웹뷰가 건너뛰어 앱이 통째로 뒤로 나간다. 브라우저에서 시험할 때만 기록을 하나 쌓아 두는 방식으로 흉내 낸다.
import { hear } from './native.js';
import { backPeek } from './back-peek.js';

/**
 * layers: 위에 있는 것부터 [{ name, open() 지금 열려 있나, close() 하나 닫기(기다릴 수 있다), key?() 같은 층에 여럿이 겹칠 때 맨 위의 것 }]
 * 닫을 것이 없으면 안드로이드가 앱을 뒤로 보낸다. → sync(): 무엇을 열거나 닫은 뒤에 부른다
 */
export function setupBack(layers, bridge = window.DuruAndroid) {
  const top = () => layers.find((l) => l.open()), any = () => !!top(), going = new Set(); // going: 닫는 중인 것(저장할지 묻는 동안 등)
  let sync;
  const press = async () => {
    const l = top(), key = l && (l.key?.() ?? l);
    if (!l || going.has(key)) return; // 빨리 두 번 누른 것. 그 사이 묻는 창이 떴으면 맨 위가 그 창이라 여기 걸리지 않는다
    going.add(key);
    try { const wait = l.close(); sync(); await wait; } catch (e) { console.error('뒤로 가기', l.name, e); } finally { going.delete(key); sync(); }
  };
  if (bridge?.holdBack) {
    let held = null;
    sync = () => { const on = any(); if (on !== held) { held = on; bridge.holdBack(on); } };
    const peek = typeof document === 'undefined' ? null : backPeek(top);
    hear.back = () => { peek?.(-1); return press(); }; hear.backing = ({ p, left }) => peek?.(p, left);
  } else {
    let held = false, quiet = false, timer = 0;
    const done = () => { clearTimeout(timer); if (!quiet) return; quiet = false; sync(); };
    sync = () => {
      if (quiet) return;
      const want = any();
      if (want && !held) { held = true; history.pushState({ duru: 1 }, ''); } else if (!want && held) {
        held = false; quiet = true; // 단추로 닫았다: 쌓아 둔 기록을 걷는다. 그때 오는 popstate는 사용자가 누른 것이 아니다
        timer = setTimeout(done, 600); history.back();
      }
    };
    window.addEventListener('popstate', () => { if (quiet) { done(); return; } held = false; press(); sync(); });
  }
  // 창과 메뉴는 화면 바로 밑에 붙었다 떨어진다
  if (typeof MutationObserver !== 'undefined') new MutationObserver(() => sync()).observe(document.body, { childList: true });
  return sync;
}

const last = (q) => [...document.querySelectorAll(q)].at(-1) || null;
const POPS = '.od-menu, .color-pop, .nb-list, .ope-pop:not([hidden]), #fb-font-pop:not([hidden])';
const press = (el, key) => el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
function closeDialog(d) {
  const b = [...d.querySelectorAll('[data-act="close"], .odc-x, [data-a="cancel"], [data-act="cancel"]')].find((x) => !x.disabled);
  if (b) b.click(); else press(d, 'Escape');
}
/** 휴대폰과 태블릿에 함께 있는 것: 메뉴와 옵션 → 창(묻는 창, 쪽 펼치기, 도구 …) → 발표 화면. 나중에 뜬 창이 먼저 닫힌다 */
export const SHARED = [
  { name: '메뉴', open: () => !!last(POPS), close: () => { document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); } }, // 바깥을 누른 것과 같다
  { name: '창', open: () => !!last('.odc-backdrop'), key: () => last('.odc-backdrop'), close: () => closeDialog(last('.odc-backdrop')) },
  { name: '인쇄', open: () => !!last('body > .pr'), close: () => last('body > .pr').querySelector('[data-a=close]').click() },
  { name: '발표', open: () => !!last('body > .ps'), close: () => { press(last('body > .ps'), 'Escape'); } },
];

/**
 * 문서에서 뒤로 갔을 때 할 일. mode: 설정한 것('ask' | 'close' | 'keep'), inside: 압축 파일 안에서 연 것
 * → 'up' 압축 목록으로 | 'ask' | 'close' | 'keep'
 */
export const backWay = (mode, inside) => (inside ? 'up' : ['close', 'keep'].includes(mode) ? mode : 'ask');

/** 휴대폰. s의 is…는 지금 그런가, 나머지는 닫는 일이다 */
export const phoneSteps = (s, shared = SHARED) => [
  ...shared,
  { name: '아래 창', open: s.isSheet, key: s.sheetKey, close: s.closeSheet },
  { name: '여는 중', open: s.isBusy, close: s.stopBusy || (() => {}) }, // 다 될 때까지는 아무것도 닫지 않는다. '취소'가 보이면 그것을 누른 것과 같다
  { name: '화면 가득', open: s.isWide, close: s.unwide },
  { name: '찾기', open: s.isFind, close: s.closeFind },
  { name: '고치기', open: s.isEdit, close: s.stopEdit },
  { name: '압축 안의 폴더', open: s.isDeep, close: s.folderUp },
  { name: '문서', open: s.isDoc, close: s.leave || s.closeDoc }, // 닫을지 탭에 남길지 묻는다
  { name: '도구와 설정 화면', open: s.isTab, close: s.goHome },
  { name: '저장하지 않은 파일', open: s.isUnsaved, close: s.askUnsaved },
];
/** 태블릿 */
export const tabletSteps = (s, shared = SHARED) => [
  ...shared,
  { name: '여는 중', open: s.isBusy, close: s.stopBusy },
  { name: '화면 가득', open: s.isWide, close: s.unwide },
  { name: '찾기', open: s.isFind, close: s.closeFind },
  { name: 'PDF 도구', open: s.isPdfTool, close: s.dropPdfTool },
  { name: '압축 안의 폴더', open: s.isDeep, close: s.folderUp },
  { name: '탭', open: s.isDoc, close: s.closeDoc }, // 설정도 탭이다
];

/** 위 줄의 뒤로 단추를 보일까. 안드로이드는 기기에 뒤로 가기가 있으므로 압축 파일 안에서 연 문서에서만 보인다 */
export const showBack = (what, { android, under }) => !['', 'home'].includes(what) && (!android || !!under);
