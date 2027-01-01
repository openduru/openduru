// 단축키: 한글(한컴오피스)에서 손에 익은 글쇠를 먼저, MS 오피스·브라우저에서 흔한 글쇠도 함께 받는다.
// 글쇠 목록은 한글 도움말에 나온 기능 이름을 보고 오픈두루가 하는 일(보기·찾기·저장·인쇄)에 맞는 것만 골랐다.
// 이음오피스(Apache-2.0)의 한컴 단축키 표(hancom-keys)를 참고했지만 코드는 새로 썼다.
//
// 이어 누르는 글쇠(Ctrl+Q 다음 F 처럼)는 Ctrl을 누른 채 첫 글자, 이어서 둘째 글자(Ctrl 없어도 됨)를 누른다.

import { APP_NAME } from '../app-name.js';
export const SHORTCUTS = [
  { group: '파일', items: [
    ['Alt+N', '새 문서', 'newDoc'],
    ['Ctrl+Alt+N', '문서마당(서식으로 새 문서)', 'madang'],
    ['Ctrl+T · Ctrl+Alt+T', '새 탭', 'newTab'],
    ['Ctrl+Shift+T', '닫은 탭 다시 열기 (글을 고치는 중에는 배분 정렬)', 'reopen'],
    ['Ctrl+O · Alt+O', '파일 열기', 'open'],
    ['Ctrl+S · Alt+S', '저장하기', 'save'],
    ['Alt+V · F12', '다른 이름으로 저장하기', 'saveAs'],
    ['Ctrl+P · Alt+P', '인쇄', 'print'],
    ['Ctrl+W · Ctrl+F4', '문서 닫기', 'close'],
    ['Alt+X · Alt+F4', `${APP_NAME} 끝내기`, 'quit'],
    ['Ctrl+Q Q', '명령 찾기', 'commands'],
    ['Ctrl+Tab · Ctrl+Shift+Tab', '다음·이전 문서 (끝에서는 처음으로)', null],
    ['Ctrl+Q I · Ctrl+Q D', '문서 정보', 'docInfo'],
  ] },
  { group: '찾기', items: [
    ['Ctrl+F · Ctrl+Q F', '찾기', 'find'],
    ['Ctrl+H · Ctrl+F2 · Ctrl+Q A', '찾아 바꾸기', 'replace'],
    ['Ctrl+L', '다시 찾기(다음)', 'findNext'],
    ['Ctrl+K 다음 숫자 · Ctrl+Q 다음 숫자', '편집 중 커서 자리 기억하기 · 그 자리로 가기(저장한 문서는 다음에 열어도)', null],
    ['Ctrl+Q L', '거꾸로 찾기(이전)', 'findPrev'],
    ['Alt+G', '찾아가기(쪽·구역·줄·조판 부호·스타일·책갈피)', 'goto'],
  ] },
  { group: '보기', items: [
    ['PageDown · PageUp', '다음·이전 쪽 (편집 중에는 한 화면씩, Alt와 함께면 한 쪽씩)', null],
    ['Ctrl+Home · Ctrl+End', '첫 쪽·끝 쪽', null],
    ['Ctrl++ · Ctrl+- · Ctrl+휠', '확대·축소', null],
    ['Ctrl+0 · Ctrl+G Q', '100%로', 'zoom100'],
    ['Ctrl+G W', '폭 맞춤', 'zoomWidth'],
    ['Ctrl+G P', '쪽 맞춤', 'zoomPage'],
    ['Ctrl+G T · Ctrl+G C · Ctrl+G L', '문단 부호 · 조판 부호 · 쪽 윤곽 보이기·숨기기', null],
    ['F11 · Ctrl+G Z', '전체 화면·돌아오기', 'fullScreen'],
    ['Ctrl+G R', '지금 쪽부터 발표 화면 (→ 다음, ← 앞, P 펜, L 빛, B 검게, 숫자+Enter 그 쪽으로, Esc 끝)', 'presentHere'],
    ['F5 · Shift+F5', '파워포인트 문서에서: 처음부터 · 지금 슬라이드부터 발표', null],
    ['Ctrl+L · E · R · J', '파워포인트 문서를 고칠 때: 왼쪽 · 가운데 · 오른쪽 · 양쪽 맞춤', null],
    ['Ctrl+F1', '도구 모음 접기·펴기', 'ribbon'],
    ['F1', '단축키 목록', 'help'],
    ['Ctrl+,', '설정', 'settings'],
  ] },
  { group: '한글 문서 편집', items: [
    ['Ctrl+Z · Ctrl+Shift+Z', '되돌리기 · 다시 실행(워드·엑셀·파워포인트·텍스트는 Ctrl+Y도)', null],
    ['Ctrl+X · Ctrl+C · Ctrl+V', '오려 두기 · 복사하기 · 붙이기 (Shift+Delete · Ctrl+Insert · Shift+Insert도)', null],
    ['F3 (두 번, 세 번, 네 번)', '블록 잡기 (낱말 · 문단 · 문서 전체)', null],
    ['F4 · Alt+끌기', '칸 단위 블록(여러 줄에서 같은 자리만 고르기)', null],
    ['Ctrl+Alt+V', '골라 붙이기', null],
    ['F8', '맞춤법 검사 (워드 문서도). 창에서 F8을 누르면 지나가기', null],
    ['Ctrl+Y · Alt+Y · Ctrl+Delete · Ctrl+E', '줄 지우기 · 줄 끝까지 · 낱말 지우기 · 고른 글 지우기', null],
    ['Ctrl+↑↓ · Alt+Home·End · Ctrl+PageUp·PageDown', '문단 위·아래 · 문단 처음·끝 · 문서 처음·끝', null],
    ['Ctrl+B·I·U · Alt+Shift+B·I·U', '굵게 · 기울임 · 밑줄', null],
    ['Alt+Shift+P · S · C · Ctrl+Alt+A', '위 첨자 · 아래 첨자 · 보통 · 차례로 바꾸기', null],
    ['Ctrl+M 다음 K·R·B·D·G·Y·C·W', '글자색 검정·빨강·파랑·보라·초록·노랑·청록·흰색', null],
    ['Alt+Shift+E·R · Ctrl+] · Ctrl+[', '글자 크게 · 작게', null],
    ['Alt+L · Alt+T · F6 · Ctrl+1~0', '글자 모양 · 문단 모양 · 스타일 · 스타일 바로 쓰기', null],
    ['Alt+C', '모양 복사: 고른 것이 없으면 담기, 글이나 셀을 고르면 입히기', null],
    ['Alt+Shift+W·N · Alt+Shift+K·J', '자간 넓게·좁게 · 장평 넓게·좁게(1%씩)', null],
    ['Ctrl+Shift+L·C·R·M·T·N', '왼쪽·가운데·오른쪽·양쪽·배분·나눔 정렬', null],
    ['Ctrl+Shift+Insert · Ctrl+Shift+Delete', '문단 번호 · 글머리표 넣기·빼기', null],
    ['Ctrl+숫자판 - · + · Ctrl+K N', '번호를 한 수준 아래로 · 위로 · 모양 고르기', null],
    ['Ctrl+K O', '개요 번호 모양', null],
    ['Alt+Shift+Insert', '문단 번호를 새 번호로 시작', null],
    ['Alt+Shift+H · X · L', '매크로 기록 · 중지 · 실행', null],
    ['Alt+Shift+1~0', '담아 둔 매크로를 차례로 실행', null],
    ['Alt+Shift+↑↓', '문단을 위·아래로 옮기기', null],
    ['Alt+Shift+F·G', '다음 글꼴 · 이전 글꼴', null],
    ['Shift+Tab', '커서 자리에 맞춰 내어쓰기(표 밖에서)', null],
    ['Ctrl+Shift+W·Q · Alt+Shift+Z·A', '줄 간격 넓게 · 좁게', null],
    ['Ctrl+Shift+E·G · Ctrl+Shift+D·F', '왼쪽 여백 줄이기·늘리기 · 오른쪽 여백 늘리기·줄이기', null],
    ['Ctrl+F5 · Ctrl+F6 · Ctrl+F7 · Ctrl+F8', '내어쓰기 · 들여쓰기 · 양쪽 여백 줄이기 · 늘리기', null],
    ['Insert', '삽입 · 수정(커서 뒤 글자를 덮어쓰기) 바꾸기', null],
    ['Alt+Shift+F9', '간체·번체 바꾸기', null],
    ['개체를 고른 뒤 Alt+Shift+C · Alt+Shift+V', '개체 모양 복사 · 붙이기', null],
    ['Shift+Enter', '강제 줄 나누기(문단은 그대로 두고 줄만 바꾸기)', null],
    ['Ctrl+Enter · Ctrl+J', '쪽 나누기', null],
    ['Ctrl+Shift+Enter', '단 나누기', null],
    ['F7', '편집 용지(용지·방향·여백)', 'pageSetup'],
    ['Alt+Shift+Enter', '구역 나누기', null],
    ['Ctrl+N T · Ctrl+N I · Ctrl+N B', '표 만들기 · 그림 넣기 · 글상자', null],
    ['Ctrl+N H · P · S', '머리말/꼬리말 · 쪽 번호 매기기 · 현재 쪽만 감추기', null],
    ['Ctrl+N N · Ctrl+N E · Shift+Esc', '각주 · 미주 · 본문으로 돌아오기', null],
    ['Ctrl+F10', '문자표', null],
    ['F9 · Alt+F9 · Ctrl+Shift+F9', '한자로(한자 앞에서는 한글로) · 고른 글을 한글로 · 한자 찾아 넣기', null],
    ['Ctrl+N M · 수식 두 번 누르기', '수식 넣기 · 고치기', null],
    ['Alt+I · Ctrl+F3', '상용구: 준말 뒤에서 넣기, 글을 골라 등록 · 상용구 목록', null],
    ['Alt+M', '메일 머지 만들기', null],
    ['Alt+Space · Ctrl+Alt+Space', '고정폭 빈칸 · 묶음 빈칸(그 자리에서 줄이 나뉘지 않음)', null],
    ['Ctrl+K H · B · E · R', '하이퍼링크 · 책갈피 · 누름틀 · 상호 참조', null],
    ['Ctrl+K F · D', '날짜/시간 고르기 · 바로 넣기', null],
    ['Ctrl+누르기', '문서 안의 링크 열기, 차례와 상호 참조가 가리키는 곳으로 가기', null],
    ['그림·도형을 고른 뒤 끌기 · 화살표', '옮기기 (끌 때 Shift는 가로·세로로만, Esc는 취소)', null],
    ['F11 · 개체를 고른 뒤 Tab · Shift+Tab', '개체 고르기 · 다음 · 이전 개체', null],
    ['개체를 고른 뒤 Enter', '글상자나 표 안으로 들어가기', null],
    ['개체를 고른 뒤 Shift+PageUp·PageDown · Shift+Home·End', '맨 앞 · 맨 뒤로 · 글 앞 · 글 뒤로', null],
    ['개체를 고른 뒤 P · L · C · G · U', '개체 속성 · 선 · 채우기 · 묶기 · 풀기', null],
    ['그림·도형을 고른 뒤 Shift+누르기', '여러 개 함께 고르기(오른쪽 단추: 맞춤·묶기)', null],
  ] },
  { group: '표 안에서', items: [
    ['Tab · Shift+Tab', '다음 칸 · 이전 칸 (마지막 칸에서 Tab은 행 넣기)', null],
    ['Alt+화살표', '칸 옮기기', null],
    ['Ctrl+Enter · Ctrl+BackSpace', '아래에 줄 추가 · 줄 지우기', null],
    ['Alt+Insert · Alt+Delete', '줄·칸 추가하기 · 지우기(고르는 창)', null],
    ['F5 · F5 F5 · F5 F5 F5', '셀 고르기 · 화살표로 늘리기 · 표 전체 (Shift+F5는 바로 늘리기)', null],
    ['Shift+Esc', '표에서 빠져나가기', null],
    ['셀 고른 뒤 F7 · F8', '칸 전체 · 줄 전체 고르기', null],
    ['셀 고른 뒤 M · S', '셀 합치기 · 나누기', null],
    ['셀 고른 뒤 P', '표/셀 속성', null],
    ['Alt+누르기 · F11 · 표 바깥 선 누르기', '표를 통째로 고르기(그 뒤 P 개체 속성, Delete 지우기)', null],
    ['셀 고른 뒤 L·B · C·F', '셀 테두리 · 셀 배경', null],
    ['표를 고른 뒤 T', '줄/칸 뒤바꾸기', null],
    ['Ctrl+누르기', '셀 띄엄띄엄 고르기', null],
    ['셀 고른 뒤 A', '자동 채우기', null],
    ['Ctrl+Shift+H·V · J·B · K·N', '가로·세로 합계 · 평균 · 곱', null],
    ['셀 고른 뒤 Ctrl+Shift+S·A·P', '블록 합계 · 평균 · 곱', null],
    ['Ctrl+N 다음 F · A · Z · C', '계산식 · 표 나누기 · 표 붙이기 · 캡션', null],
    ['셀 고른 뒤 H · W', '셀 높이 · 너비를 같게', null],
    ['셀 고른 뒤 Ctrl · Alt · Shift+화살표', '크기 바꾸기: 표도 함께 · 옆 칸과 주고받기 · 그 셀만', null],
    ['Shift+F10 · 오른쪽 단추', '빠른 메뉴', null],
    ['오른쪽 단추 메뉴', '칸 안에 탭 넣기 · 커서 자리에 맞춰 내어쓰기 ', null],
  ] },
  { group: 'PDF 페이지 편집', items: [
    ['Ctrl+A', '모든 페이지 고르기·풀기', null],
    ['Delete', '지울 페이지 고르기 · 고른 페이지 지우기', null],
    ['누르기 · Shift+누르기 · Space', '고르는 중: 페이지 고르기 · 사이를 모두 고르기 · 글쇠로 고르기', null],
    ['Esc', '고르기 그만두기', null],
    ['Ctrl+Z · Ctrl+Shift+Z', '되돌리기 · 다시 실행', null],
  ] },
];

const CHORDS = {
  q: { q: 'commands', f: 'find', a: 'replace', l: 'findPrev', i: 'docInfo', d: 'docInfo' },
  g: { q: 'zoom100', w: 'zoomWidth', p: 'zoomPage', t: 'marks', c: 'ctrls', l: 'outline', z: 'fullScreen', r: 'presentHere' },
  k: {},
};
// 한글에 있지만 오픈두루에 아직 없는 기능의 글쇠(누르면 '다음 버전' 알림). 편집 중 글쇠는 편집기가 따로 받는다.
const NEXT_KEYS = {
  'Alt+F3': '최근 문서(Alt+F3)',
  'Shift+F10': '빠른 메뉴(Shift+F10)',
  'Alt+F1': '자판 보기(Alt+F1)', 'Alt+F2': '자판 바꾸기(Alt+F2)', 'Shift+F8': '빠른 교정 내용(Shift+F8)', 'Shift+F6': '한컴 사전(Shift+F6)',
  'Alt+b': '키 매크로(Alt+B)',
};

/**
 * act: { 이름: () => void } — 없는 이름은 건너뛴다. isTyping(): 입력칸에 쓰는 중인지. isEditing(): 문서를 고치는 중인지(Ctrl+K는 편집기가 받는다).
 * onChord(text|null): 이어 누를 글쇠를 기다리는 동안 안내.
 * 처리했으면 true를 돌려준다(그때는 기본 동작을 막는다).
 */
const WEB = typeof __WEB__ !== 'undefined' && __WEB__;
const MAC = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform || '');
/** 맥: ⌘Q(끝내기)와 ⌘H·⌥⌘H(가리기)는 맥의 뜻대로 메뉴가 받는다. 화면은 손대지 않는다 */
export const macMenuKey = (e) => MAC && e.metaKey && !e.ctrlKey && /^Key[QH]$/.test(e.code || '');

export function createKeyHandler({ act, isTyping = () => false, isEditing = () => false, onChord = () => {} }) {
  let chord = null;
  let chordTimer = 0;
  const run = (name) => { if (act[name]) { act[name](); return true; } return false; };
  // (이어 누르기는 첫 글쇠에서 이미 기본 동작을 막았으므로 돌려준 값과 관계없이 처리한 것으로 본다)
  const endChord = () => { chord = null; clearTimeout(chordTimer); onChord(null); };
  const onKey = (e) => {
    if (e.isComposing || (e.key === 'Process' && !chord) || macMenuKey(e)) return false;
    const ctrl = e.ctrlKey || e.metaKey;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    // 한글 자판 상태에서도 글쇠 자리로 알아본다(ㅂ→Q 등)
    const code = /^Key([A-Z])$/.exec(e.code || '')?.[1]?.toLowerCase();
    const letter = code || (/^[a-z]$/.test(key) ? key : null);
    if (chord) {
      if (['Control', 'Meta', 'Shift', 'Alt'].includes(e.key)) return false;
      const name = letter && CHORDS[chord][letter];
      const first = chord;
      endChord();
      e.preventDefault();
      const digit = first === 'q' && /^(?:Digit|Numpad)(\d)$/.exec(e.code || '')?.[1];
      if (digit) act.goPlace?.(digit);
      else if (name?.startsWith('next:')) act.next?.(name.slice(5));
      else if (name) run(name);
      else if (first === 'k' && letter) act.next?.(`Ctrl+K ${letter.toUpperCase()} (책갈피·하이퍼링크·날짜·차례 등)`);
      return true;
    }
    if (ctrl && !e.altKey && !e.shiftKey && letter && CHORDS[letter] && (!isTyping() || (isEditing() && letter !== 'k'))) {
      chord = letter;
      onChord(`Ctrl+${letter.toUpperCase()} 다음 글쇠`);
      chordTimer = setTimeout(endChord, 2500);
      e.preventDefault();
      return true;
    }
    // 아직 없는 기능
    const combo = `${ctrl ? 'Ctrl+' : ''}${e.altKey ? 'Alt+' : ''}${e.shiftKey ? 'Shift+' : ''}${letter || e.key}`;
    if (NEXT_KEYS[combo] && !isTyping()) { e.preventDefault(); act.next?.(NEXT_KEYS[combo]); return true; }
    let name = null;
    if (ctrl && !e.altKey && !isTyping() && (letter === 'z' || (letter === 'a' && !e.shiftKey))) name = letter === 'a' ? 'selectAll' : e.shiftKey ? 'redoPages' : 'undoPages';
    else if (e.altKey && !ctrl && !e.shiftKey && letter) name = { n: 'newDoc', o: 'open', s: 'save', v: 'saveAs', p: 'print', g: 'goto', x: 'quit', ...(WEB && { w: 'close', x: null }) }[letter] || null; // 웹: Ctrl+W는 브라우저가 가져간다
    else if (ctrl && !e.shiftKey && letter === 't') name = 'newTab';
    else if (ctrl && !e.altKey && e.shiftKey && letter === 't' && !isEditing()) name = 'reopen';
    else if (ctrl && e.altKey && !e.shiftKey && letter === 'n') name = 'madang';
    else if (ctrl && !e.altKey && !e.shiftKey && letter) name = { o: 'open', s: 'save', p: 'print', w: 'close', f: 'find', h: 'replace', l: 'findNext' }[letter] || null;
    else if (ctrl && !e.altKey && e.key === 'F4') name = 'close';
    else if (ctrl && !e.altKey && e.key === 'F2') name = 'replace';
    else if (ctrl && !e.altKey && e.key === 'F1') name = 'ribbon';
    else if (!ctrl && !e.altKey && !e.shiftKey && e.key === 'F11' && !isEditing()) name = 'fullScreen'; // 고치는 중의 F11은 개체 고르기
    else if (!ctrl && !e.altKey && e.key === 'F12') name = 'saveAs';
    else if (!ctrl && !e.altKey && !e.shiftKey && e.key === 'F1') name = 'help';
    else if (!ctrl && !e.altKey && !e.shiftKey && e.key === 'F7') name = 'pageSetup';
    else if (ctrl && !e.altKey && !e.shiftKey && e.key === ',') name = 'settings';
    else if (ctrl && !e.altKey && e.key === '0') name = 'zoom100';
    else if (ctrl && !e.altKey && (e.key === '=' || e.key === '+')) name = 'zoomIn';
    else if (ctrl && !e.altKey && e.key === '-') name = 'zoomOut';
    else if (e.shiftKey && !ctrl && e.code === 'NumpadAdd') name = 'zoomIn'; // 한글: Shift+(숫자판)+
    else if (e.shiftKey && !ctrl && e.code === 'NumpadSubtract') name = 'zoomOut';
    else if (!ctrl && !e.altKey && !e.shiftKey && e.key === 'F2') name = 'find'; // 한글: F2 찾기
    else if (!isTyping()) {
      if (ctrl && e.key === 'Home') name = 'firstPage';
      else if (ctrl && e.key === 'End') name = 'lastPage';
      else if (!ctrl && !e.altKey && e.key === 'PageDown') name = 'nextPage';
      else if (!ctrl && !e.altKey && e.key === 'PageUp') name = 'prevPage';
      else if (!ctrl && e.key === 'Delete') name = 'deletePages';
    }
    if (name && act[name]) {
      // 동작이 false를 돌려주면(지금은 해당 없음) 브라우저 기본 동작(글 고르기 등)을 그대로 둔다
      if (act[name](e) === false) return false;
      e.preventDefault();
      return true;
    }
    return false;
  };
  onKey.waiting = () => !!chord; // 이어 누를 글쇠를 기다리는 중
  return onKey;
}

/**
 * 브라우저(웹뷰)가 스스로 하는 글쇠를 앱에서 막는다: 새로 고침(F5·Ctrl+R), 찾기 막대(F3·Ctrl+G), 캐럿 탐색(F7),
 * 전체 화면(F11), 개발자 도구, 뒤로·앞으로(Alt+←→), 내려받기·방문 기록·새 창, 브라우저 확대 등.
 * 막아도 오픈두루의 단축키(한글 글쇠)는 그대로 동작한다. 입력칸에서 쓰는 Ctrl+A·C·V·X·Z·Y는 막지 않는다.
 */
export function isBrowserKey(e) {
  if (macMenuKey(e)) return false;
  const ctrl = e.ctrlKey || e.metaKey;
  const k = e.key;
  if (/^Browser|^(LaunchApplication|LaunchMail|MediaPlay)/.test(k)) return true;
  if (['F1', 'F3', 'F5', 'F6', 'F7', 'F10', 'F11', 'F12', 'Help'].includes(k)) return true;
  if (e.altKey && !ctrl && ['ArrowLeft', 'ArrowRight', 'Home'].includes(k)) return true;
  if (ctrl) {
    const letter = /^Key([A-Z])$/.exec(e.code || '')?.[1]?.toLowerCase() || (k.length === 1 ? k.toLowerCase() : '');
    if (['=', '+', '-', '0', 'F4', 'F5', 'PageUp', 'PageDown'].includes(k)) return true;
    if (e.shiftKey && 'ijcnrbotwqdelpg'.includes(letter) && letter) return true;
    if (!e.shiftKey && letter && 'rjdntgukheoplsfwmq'.includes(letter)) return true;
  }
  return false;
}
