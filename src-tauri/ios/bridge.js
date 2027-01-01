// iOS 다리(DuruBridge.swift)를 화면에 window.DuruApple로 내준다. 함수 이름은 안드로이드(DuruAndroid)와 같고 답은 Promise로 온다(#372)
(() => {
  // 스위프트가 받을 곳을 붙이기 전에 부르면 붙을 때까지 기다린다(10초까지. 스위프트를 잇지 않은 빌드면 그만둔다)
  const post = (m, tries = 200) => (window.webkit?.messageHandlers?.duru ? window.webkit.messageHandlers.duru.postMessage(m)
    : tries ? new Promise((r) => setTimeout(() => r(post(m, tries - 1)), 50)) : Promise.reject(new Error('iOS 다리가 없습니다(tools/ios/prepare.mjs)')));
  // 켤 때 바로 쓰는 값(src/mobile/native.js). 아직 iOS에서 재지 않는다
  const now = { device: () => '{}', lastGone: () => '', lastExit: () => '{}' };
  // 화면은 soundLoad가 있으면 기기의 소리 풀개(src/mobile/sound.js)를 쓴다. iOS는 웹뷰가 재생하므로 sound…는 없다고 답한다.
  // print…와 0.7.0의 새 다리(useLang, saveBeside, shelfOver)도 스위프트에 없어서 없다고 답한다. 있다고 하면 화면이 없는 길을 탄다
  // (인쇄 단추가 아무 일을 하지 않고, 돌린 사진을 원본에 쓰려다 실패한다. docs/APPLE.md 3절)
  const NOT_YET = new Set(['useLang', 'saveBeside', 'shelfOver']);
  const no = (fn) => typeof fn !== 'string' || fn === 'then' || fn.startsWith('sound') || fn.startsWith('print') || NOT_YET.has(fn);
  // 앱이 쉬면 스위프트가 duruVisible(false)를 부른다. 화면 코드는 안드로이드처럼 document.hidden과 visibilitychange로 안다(복구 사본, 영상 멈춤)
  let hidden = false;
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
  window.duruVisible = (shown) => { if (hidden === !shown) return; hidden = !shown; document.dispatchEvent(new Event('visibilitychange')); };
  window.DuruApple = new Proxy(now, { get: (o, fn) => o[fn] || (no(fn) ? undefined : (...args) => post({ fn, args })) });
})();
