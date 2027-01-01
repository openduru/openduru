// 맥 앱의 메뉴 막대(src-tauri/src/mac_menu.rs)를 누르면, 같은 글쇠를 눌러 늘 쓰던 단축키 처리가 하게 한다.
// 아무도 받지 않은 되돌리기·모두 고르기는 입력칸의 기본 동작으로 한다
import { onMine } from './ui/windows.js';

const KEYS = { settings: [',', 'Comma'], undo: ['z', 'KeyZ'], redo: ['z', 'KeyZ', true], selectAll: ['a', 'KeyA'] };

export function menuKey(id, at = document.activeElement || document.body) {
  const k = KEYS[id];
  if (!k) return false;
  const [key, code, shiftKey = false] = k;
  const free = at.dispatchEvent(new KeyboardEvent('keydown', { key, code, metaKey: true, shiftKey, bubbles: true, cancelable: true, composed: true }));
  if (free && id !== 'settings') document.execCommand(id);
  return true;
}

export function setupMacMenu() {
  onMine('menu', (id) => menuKey(id));
}
