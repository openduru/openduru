// 화면 자판으로 글 치기. 편집기(src/edit/editor.js)는 글쇠를 누르는 자판에 맞춰 입력칸을 늘 비워 둔다.
// 안드로이드 자판은 지우기를 글쇠가 아니라 '커서 앞 한 글자를 지워라'로 보내서, 칸이 비어 있으면 아무 일도 일어나지 않는다.
// 그래서 칸에 빈칸 하나를 두고, 자판이 칸을 어떻게 바꿨는지 보고 편집기의 말(지우기·글 넣기)로 옮긴다.
export const PAD = ' ';

/** 자판이 바꾼 칸의 글 → { back: 지울 글자 수, text: 넣을 글 } */
export function readSoft(value) {
  if (value.startsWith(PAD)) return { back: 0, text: value.slice(PAD.length) };
  // 빈칸이 사라졌다: 지우기, 또는 '빈칸 두 번 = 마침표'처럼 앞 글자를 바꾼 것
  return { back: 1, text: value };
}

/** ta: 편집기의 입력칸. active(): 지금 화면 자판을 돕는가. 돌려준 함수를 부르면 칸을 다시 채운다 */
export function setupSoftInput(ta, active = () => true) {
  const fill = () => { if (!active() || ta.value === PAD) return; ta.value = PAD; ta.setSelectionRange(1, 1); };
  // 편집기가 받기 전에(문서에서 먼저 잡는다) 빈칸을 걷어 낸다
  document.addEventListener('input', (e) => {
    if (e.target !== ta || e.isComposing || !active()) return;
    const { back, text } = readSoft(ta.value);
    if (back) ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', code: 'Backspace', bubbles: true, cancelable: true }));
    ta.value = text;
  }, true);
  // 편집기가 칸을 비운 뒤에(나중에 붙인 것이 나중에 불린다) 다시 채운다
  for (const type of ['input', 'compositionend']) ta.addEventListener(type, (e) => { if (type === 'compositionend' || !e.isComposing) fill(); });
  ta.addEventListener('focus', fill);
  return fill;
}
