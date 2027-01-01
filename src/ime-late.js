// 앱이 조합을 먼저 끝낸 뒤에 입력기가 같은 글자를 한 번 더 보내는 것을 걸러 낸다.
// 예: '한ㅇ'에서 Ctrl+A → 앱이 'ㅇ'을 확정하고 모두 고름 → 입력기가 뒤늦게 'ㅇ'을 보냄 → 고른 글이 모두 'ㅇ'으로 바뀜.
// 새로 치는 글자는 반드시 글자 글쇠를 누른 뒤에 오므로, 그 글쇠를 보면 거르기를 그만둔다.
const WAIT = 1500;

export class LateIme {
  constructor(now = () => Date.now()) { this.now = now; this.text = ''; this.until = 0; }
  /** 앱이 조합을 끝냈다. text: 문서에 이미 들어간 조합 글자 */
  finished(text) { this.text = text || ''; this.until = this.now() + WAIT; }
  clear() { this.text = ''; }
  get waiting() { if (this.text && this.now() > this.until) this.text = ''; return !!this.text; }
  /** 진짜 글쇠를 누를 때마다 부른다. 새 글자를 칠 수 있는 글쇠면 거르기를 끝낸다 */
  key(e) {
    if (!this.waiting) return;
    const command = e.ctrlKey || e.metaKey || e.altKey || /^(Control|Shift|Alt|Meta|Delete|Backspace|Enter|NumpadEnter|Escape|Tab|Arrow|Home|End|Page|F\d|CapsLock|Insert|ContextMenu|Lang)/.test(e.code || '');
    if (command) this.until = this.now() + WAIT; else this.clear();
  }
  /** 늦게 온 같은 글자인가. 맞으면 한 번만 버린다(done이 false면 조합이 아직 끝나지 않아 계속 거른다) */
  take(text, done = true) {
    if (!this.waiting || text !== this.text) return false;
    if (done) this.clear();
    return true;
  }
}
/** 한글 편집기와 워드 편집기가 함께 쓴다. 탭을 바꾼 뒤에 늦게 와도 걸러진다 */
export const lateIme = new LateIme();

/** iOS 화면 자판은 조합 이벤트 없이 입력칸에 남은 앞 글자를 보고 바꿔 가며 한글을 조합한다. 칸의 글을 조합 글자(마지막 한글까지)와 그 뒤로 나눈다. 뒤가 비었으면 아직 조합 중이다 */
export const touchHangul = (text) => { const m = /^([\s\S]*[\u3131-\u318E\uAC00-\uD7A3])?([\s\S]*)$/.exec(text); return { comp: m[1] || '', rest: m[2] }; };
