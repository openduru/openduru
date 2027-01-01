// 맥에서는 단축키를 맥의 기호로 보인다(Ctrl+Shift+Z → ⇧⌘Z). 다른 기기에서는 아무것도 하지 않는다.
export const isMac = /Mac/.test(globalThis.navigator?.platform || '');
const KEYS = /(?:(?:Ctrl|Alt|Shift)\+)+/gi;
/** 글 속의 글쇠 이름을 맥의 기호와 차례(⌥⇧⌘)로 */
export const macKeys = (s) => s.replace(KEYS, (m) => `${/alt/i.test(m) ? '⌥' : ''}${/shift/i.test(m) ? '⇧' : ''}${/ctrl/i.test(m) ? '⌘' : ''}`);
// 웹: 브라우저가 먼저 가져가서 우리에게 오지 않는 글쇠(새 창, 새 탭, 탭 닫기, 탭 옮기기)
const WEB = typeof __WEB__ !== 'undefined' && __WEB__, TAKEN = /^(?:Ctrl\+(?:Shift\+)?(?:N|T|W|Tab)|(?:Ctrl|Alt)\+F4)$/;
/** 오지 않는 글쇠를 뺀다: 목록 한 줄('Ctrl+T · Ctrl+Alt+T'), 단추 도움말('표 만들기 (Ctrl+N 다음 T)'). 남는 것이 없으면 '' */
export function webKeys(s) {
  const t = s.replace(/Ctrl\+W(?= ·|\)|$)/, 'Alt+W').replace(/\s*\(Ctrl\+N[^)]*\)/g, ''); if (/^Ctrl\+N\b/.test(t)) return '';
  return t.split(' · ').filter((k) => !TAKEN.test(k.trim())).join(' · ');
}
export const keyText = (s) => { if (!s) return s; const t = WEB ? webKeys(String(s)) : s; return isMac ? macKeys(String(t)) : t; };

/** 맥과 웹: 단추의 풍선 도움말(title)에 적힌 글쇠를 바꾼다. 뒤에 생기는 단추도 */
export function setupKeyText() {
  if (!isMac && !WEB) return;
  const fix = (e) => { const t = e.getAttribute('title'); if (t && t.includes('+')) { const n = keyText(t); if (n !== t) e.setAttribute('title', n); } };
  const all = (root) => { if (root.nodeType !== 1 || root.closest('.page')) return; if (root.title) fix(root); for (const e of root.querySelectorAll('[title*="+"]')) fix(e); };
  all(document.body); new MutationObserver((list) => { for (const m of list) if (m.type === 'attributes') fix(m.target); else m.addedNodes.forEach(all); }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['title'] });
}
