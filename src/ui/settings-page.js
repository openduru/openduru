// 설정 화면: 문서처럼 탭으로 연다. 위에 찾기 칸, 왼쪽에 묶음, 오른쪽에 항목. 바꾸면 바로 적용되고 저장된다.
// 항목은 아래 목록이 전부다. 새 설정은 여기에 한 줄 더하고 main.js의 effects에 바꿨을 때 할 일을 적는다.
import { either } from '../i18n/index.js';
import { APP_NAME } from '../app-name.js';
import './settings-page.css';
import { LEGAL } from './credits.js';

const WEB = typeof __WEB__ !== 'undefined' && __WEB__;
import { formatsPart } from './formats-part.js';
import { menuPart, onWindowsApp } from './menu-part.js';
import { ARCHIVE_BASE } from '../archive/options.js';
import { deskApp, isApp } from '../platform.js';

// desc는 비워 둔다. 모르면 자료를 잃거나 내려받기·사용권 문제가 생기는 항목에만 한 문장을 적는다(docs/BRAND.md 3-2).
// 찾기에 걸릴 말은 words에, 여러 줄 칸의 적는 꼴은 ex(칸 안의 보기)에 적는다.
const on = (key, title, words = '', base = true, desc = '') => ({ key, title, desc, base, words, kind: 'check' });
const pick = (key, title, words, base, options, desc = '') => ({ key, title, desc, base, options, words, kind: 'select' });
const lines = (key, title, words, ex, kind = 'lines') => ({ key, title, desc: '', base: [], options: [], words, ex, kind });

const arcOn = (k, title, words, desc) => on(`archive.${k}`, title, `압축 ${words}`, ARCHIVE_BASE[k], desc);
const arcPick = (k, title, words, options, desc) => pick(`archive.${k}`, title, `압축 ${words}`, ARCHIVE_BASE[k], options, desc);

export const SETTINGS = [
  { id: 'general', title: '일반', items: [
    { ...pick('theme', '화면 테마', '다크 모드 색 윈도우', 'system', [['system', '기기 설정대로'], ['light', '밝게'], ['dark', '어둡게']]), kind: 'radio' },
    { ...pick('lang', '언어 (Language)', 'English 영어 한국어 번역', 'auto', [['auto', '기기 설정대로'], ['ko', '한국어'], ['en', 'English']], '다음에 켤 때부터 적용'), kind: 'radio' },
    on('ribbonCollapsed', '도구 모음 접기 (Ctrl+F1)', '리본 메뉴 탭', false),
    { ...on('win.many', '여러 창 사용', '새 창 한 창 탭'), when: deskApp },
    { ...on('win.kinds', '종류별로 창 나누기', '문서 압축 사진 영상 여러 창 작업 표시줄'), when: deskApp },
    { ...on('news', '새 버전 알림', '업데이트 최신 확인', true, '하루에 한 번 openduru.com에서 최신 버전 번호만 확인합니다.'), when: onWindowsApp },
  ] },
  { id: 'formats', title: '형식과 연결', items: [], part: formatsPart },
  { id: 'view', title: '보기', items: [
    pick('columns', '쪽 배열', '여러 쪽 나란히', 'auto', [['auto', '창 폭에 맞춰'], ['1', '한 쪽씩'], ['2', '두 쪽씩']]),
    on('thumbs', '쪽 그림 목록', '썸네일 미리 보기 왼쪽'),
    on('show.ruler', '눈금자'),
    on('show.outline', '쪽 윤곽 (Ctrl+G L)', '여백 접기'),
    on('show.marks', '문단 부호 (Ctrl+G T)', '빈칸 문단 끝 표시', false),
    on('show.ctrls', '조판 부호 (Ctrl+G C)', '표 그림 구역 표시', false),
    on('show.lines', '투명 선', '표 선 없음', false),
    on('show.grid', '격자 (5mm)', '맞추기 점', false),
    on('animate', '쪽 이동 애니메이션', '부드럽게'),
    pick('snapMode', '글자를 화면 픽셀에 맞추기', '선명 흐림', 'auto', [['auto', '자동 (쪽 배율 100% 이하에서만)'], ['on', '항상'], ['off', '끄기']]),
  ] },
  { id: 'edit', title: '편집', items: [
    pick('ctrlTab', '표 안에서 Ctrl+Tab', '탭 이동 글쇠 내어쓰기', 'docs', [['docs', '다음 문서로 가기'], ['cell', '칸 안에 탭 넣기 (한글 방식)']]),
    on('insertOnly', '삽입 잠금', '덮어쓰기 겹쳐쓰기 수정 Insert', false),
  ] },
  { id: 'newdoc', title: '새 문서', items: [
    { title: '새 한글 문서의 편집 용지', desc: '', kind: 'button', act: ['newPage', '정하기'], note: 'newPage', words: '용지 종류 크기 방향 여백 A4 기본값' },
  ] },
  { id: 'save', title: '저장', items: [
    { when: isApp, ...on('save.bak', '저장할 때 백업 파일(.bak) 남기기', 'BAK 원본', false) },
    pick('save.idle', '쉴 때 복구용 자동 저장', '복구 임시 파일 백업', '30', [['10', '10초 뒤'], ['30', '30초 뒤'], ['60', '1분 뒤'], ['300', '5분 뒤'], ['0', '하지 않음']]),
    pick('save.every', '일정 간격 복구용 자동 저장', '무조건 자동 저장 복구 임시 파일 백업', 'auto', [['auto', '문서에 맞춰'], ['1', '1분마다'], ['5', '5분마다'], ['10', '10분마다'], ['30', '30분마다'], ['0', '하지 않음']]),
    { when: isApp, ...pick('save.also', '동시 저장', '함께 저장 형식', 'none', [['none', '하지 않음'], ['hwp', '한글 문서 (HWP)'], ['hwpx', '한글 표준 문서 (HWPX)'], ['odt', '오픈도큐먼트 문서 (ODT)'], ['docx', '워드 문서 (DOCX)'], ['pdf', 'PDF'], ['html', '웹 문서 (HTML)'], ['txt', '텍스트 (TXT)']], '암호가 걸린 문서는 동시 저장하지 않습니다.') },
    { when: isApp, title: '동시 저장할 폴더', desc: '', kind: 'button', act: ['alsoDir', '폴더 고르기'], note: 'alsoDir', words: '저장 경로' },
  ] },
  { id: 'spell', title: '맞춤법', items: [
    { when: isApp, ...pick('spell.mode', '검사 방식', '교정 Kiwi 키위 띄어쓰기', 'light', [['light', '가벼운 모드'], ['big', '큰 모드']], '큰 모드는 처음 켤 때 모델 98MB를 내려받고 메모리를 약 800MB 더 씁니다.'), kind: 'radio' },
    on('spell.live', '입력 중 빨간 줄 표시', '물결 밑줄 쓰는 동안'),
    on('spell.quick', '빠른 교정', '자동 고침', false),
    lines('spell.pairs', '내 빠른 교정', '자동 고침 줄임말 바꾸기', 'ㄱㅅ = 감사합니다'),
    on('type.auto', '자동 서식', '글머리표 번호 화살표 목록', false),
    on('spell.space', '띄어쓰기 찾기'), on('spell.spell', '틀린 표기 찾기', '맞춤법 몇일 며칠'), on('spell.word', '헷갈리는 말 찾기', '낳았다 나았다'),
    on('spell.punct', '문장 부호 찾기'), on('spell.loan', '외래어 표기 찾기', '컨텐츠 콘텐츠'), on('spell.repeat', '겹친 낱말 찾기'),
    on('spell.refine', '다듬은 말 권하기', '순화어 쉬운 말', false),
    on('spell.official', '공문서 표기 검사', '기안문 가정통신문 계획서 날짜 시각 금액 붙임 끝 행정업무 규정', false),
    lines('spell.words', '내 낱말', '사용자 사전 이름 전문어', '자람초등학교', 'words'),
    lines('spell.roman', '내 로마자·외래어 표기', '영문 이름 등록', '자람초등학교 = Jaram Elementary School'),
    { when: isApp, title: '받아 둔 큰 모드 모델 (98MB)', desc: '', kind: 'button', act: ['spellModel', '모델 지우기'], words: 'Kiwi 키위' },
  ] },
  { id: 'fonts', title: '글꼴', items: [
    on('substFonts', '없는 한컴 글꼴을 무료 대체 글꼴로 표시', '한컴바탕 HY헤드라인M 폭 줄 쪽'),
    { when: isApp, ...on('fontDirOn', '내 글꼴 폴더 쓰기', '경로', false, '각 글꼴의 사용권을 따르십시오.'), note: 'fontDir', act: ['fontDir', '폴더 바꾸기'] },
    lines('font.sets', '내 대표 글꼴', '글꼴 묶음 등록 한글 영문 한자 일어 외국어 기호 사용자', '가정통신문 = 한글 글꼴, 영문 글꼴, 한자 글꼴, 일어 글꼴, 외국어 글꼴, 기호 글꼴, 사용자 글꼴'),
    lines('font.hide', '글꼴 목록에서 뺄 글꼴', '글꼴 목록 정리 숨기기', '글꼴 이름'),
    { title: '이번에만 쓸 글꼴 파일 (TTF·OTF)', desc: '', kind: 'button', act: ['fontFiles', '파일 고르기'], words: '글꼴 파일 불러오기' },
  ] },
  { id: 'archive', title: '압축', items: [
    { when: isApp, ...arcPick('where', '‘모두 풀기’로 풀 자리', '풀기 경로 폴더', [['smart', '필요할 때만 새 폴더'], ['folder', '압축 파일 이름의 폴더'], ['here', '압축 파일이 있는 폴더'], ['ask', '물어보기']]) },
    { when: isApp, ...arcOn('oneFolder', '폴더가 하나뿐이면 새 폴더 만들지 않기', '풀기 겹친 폴더') },
    { when: isApp, ...arcPick('same', '같은 이름의 파일이 있을 때', '풀기 덮어쓰기', [['ask', '물어보기'], ['number', '번호를 붙여 둘 다 두기'], ['over', '덮어쓰기'], ['skip', '건너뛰기']], '덮어쓴 파일은 되돌릴 수 없습니다.') },
    { when: isApp, ...arcOn('openAfter', '끝나면 폴더 열기', '풀기 탐색기') },
    { when: isApp, ...arcOn('zone', '푼 파일에 인터넷 다운로드 표시 남기기', '보안 풀기 Zone.Identifier') },
    arcOn('programs', '프로그램 파일(exe, bat, lnk 등)도 풀기', '보안 풀기 실행 파일'),
    arcPick('kind', '새로 압축할 때 형식', '압축하기', [['zip', 'ZIP'], ['7z', '7Z'], ['tgz', 'TGZ'], ['tar', 'TAR']]),
    arcPick('level', '압축 정도', '압축하기 속도 크기', [['store', '압축 안 함'], ['fast', '빠르게'], ['normal', '보통'], ['best', '가장 작게']]),
    arcOn('skipJunk', '시스템 파일(Thumbs.db, .DS_Store 등) 빼고 압축하기', '제외 desktop.ini'),
    { ...arcPick('skip', '압축할 때 뺄 이름', '제외 필터 폴더', []), ex: '*.tmp', kind: 'lines' },
    arcOn('test', '새로 압축한 뒤 검사하기', '깨진 곳'),
  ] },
  { id: 'menu', title: '탐색기 메뉴', when: onWindowsApp, items: [
    arcOn('menu', '탐색기 오른쪽 단추 메뉴에 보이기', '윈도우 컨텍스트 메뉴 우클릭 추가 옵션 표시'),
    arcOn('group', '메뉴를 하나로 묶기', '계단식 메뉴'),
    arcOn('unpack', '압축 파일을 두 번 누르면 바로 풀기', '더블클릭'),
  ], part: menuPart },
  { id: 'keys', title: '단축키', items: [
    { title: '단축키 목록', desc: '', kind: 'button', act: ['keyList', '단축키 보기'], words: '글쇠 키보드 Ctrl Alt' },
    { title: '내 도구와 글쇠', desc: '', kind: 'button', act: ['myTools', '단축키 바꾸기'], note: 'myTools', words: '단추 도구 모음 바꾸기 즐겨찾기 홈 탭' },
  ] },
  { id: 'convert', title: '변환', items: [
    on('hwpxOffer', 'HWP를 열 때 HWPX 변환 권하기', '안내 실험'),
    pick('imageExport.dpi', '이미지로 바꿀 때 해상도', '그림 PNG JPG', '150', [['96', '96 dpi (화면)'], ['150', '150 dpi'], ['200', '200 dpi'], ['300', '300 dpi (인쇄)']]),
    pick('imageExport.quality', 'JPG 화질', '그림 이미지', '0.82', [['0.92', '높음'], ['0.82', '보통'], ['0.65', '낮음']]),
  ] },
  { id: 'move', title: '설정 옮기기', items: [
    { title: '설정 저장', desc: '최근 문서, 서명, 폴더 자리, 상용구, 내 스타일은 저장되지 않습니다.', kind: 'button', act: ['saveSet', '파일로 저장'], words: '내보내기 백업 파일 용지 표 모양 내 도구' },
    { title: '설정 불러오기', desc: '지금 설정이 파일의 설정으로 바뀝니다.', kind: 'button', act: ['loadSet', '파일 고르기'], words: '가져오기 복원 파일' },
    { title: '모든 설정을 처음으로', desc: '', kind: 'button', act: ['resetSet', '처음으로'], words: '초기화' },
  ] },
  { id: 'about', title: either('정보', 'About'), items: [
    { when: () => WEB, title: '웹에 없는 기능', desc: '설치한 앱에서만: 한글로 변환, 탐색기 메뉴, 최근 문서, 되살리기, 동시 저장, 맞춤법 큰 모드', kind: 'button', act: ['getApp', '앱 내려받기'] },
    { title: APP_NAME, desc: LEGAL(), kind: 'button', act: ['about', '버전과 만든 사람'] },
    { title: '쓰는 오픈소스', desc: '', kind: 'button', act: ['notices', '오픈소스 고지'], words: '라이선스 글꼴 rhwp MIT Apache' },
    { title: '화면 배율', desc: '', kind: 'info', note: 'display' },
  ] },
];

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const plain = (s) => s.toLowerCase().replace(/\s+/g, '');
const idOf = (key) => `set-${key.replace(/\W/g, '-')}`;

/** 찾는 말이 든 항목(묶음 이름이 맞으면 그 묶음 모두) */
export function matches(group, item, text) {
  const q = plain(text);
  return !q || plain(group.title).includes(q) || plain([item.title, item.desc, item.words || '', ...(item.options || []).map((o) => o[1])].join(' ')).includes(q);
}
const itemsOf = SETTINGS.flatMap((g) => g.items.filter((i) => i.key));
export const baseOf = (key) => itemsOf.find((i) => i.key === key)?.base;

/**
 * box: 그릴 자리. get(key)·set(key, 값): 지금 값 읽기·바꾸기(바꾸기는 기다릴 수 있고, 취소되면 값이 그대로다).
 * notes: { 이름: () => 글 }, acts: { 이름: () => void }
 */
export function setupSettingsPage({ box, get, set, notes = {}, acts = {} }) {
  const GROUPS = SETTINGS.filter((g) => !g.when || g.when()).map((g) => ({ ...g, items: g.items.filter((i) => !i.when || i.when()) }));
  const control = (i) => {
    const id = idOf(i.key || i.act?.[0] || i.note), named = i.desc || i.note ? `aria-describedby="${id}-d"` : '';
    if (i.kind === 'check') return `<label class="osp-check"><input type="checkbox" id="${id}" data-key="${i.key}" ${named} /><span>${esc(i.title)}</span></label>`;
    const head = `<h4 id="${id}-t">${esc(i.title)}</h4>`;
    if (i.kind === 'words' || i.kind === 'lines') return `${head}<textarea id="${id}" data-key="${i.key}" ${i.kind === 'lines' ? 'data-lines' : ''} rows="5" spellcheck="false" placeholder="${esc(i.ex || '')}" aria-labelledby="${id}-t" ${named}></textarea>`;
    if (i.kind === 'select') return `${head}<select id="${id}" data-key="${i.key}" aria-labelledby="${id}-t" ${named}>${i.options.map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join('')}</select>`;
    if (i.kind === 'radio') return `${head}<div class="osp-seg" role="radiogroup" aria-labelledby="${id}-t">${i.options.map(([v, t]) => `<label><input type="radio" name="${id}" value="${v}" data-key="${i.key}" /><span>${esc(t)}</span></label>`).join('')}</div>`;
    return head;
  };
  box.innerHTML = `<div class="osp">
    <header><h1>설정</h1><div class="osp-find"><input type="search" id="set-find" placeholder="설정 찾기" aria-label="설정 찾기" autocomplete="off" /><span aria-live="polite"></span></div></header>
    <nav aria-label="설정 묶음">${GROUPS.map((g) => `<button data-go="${g.id}">${esc(g.title)}</button>`).join('')}</nav>
    <div class="osp-list" tabindex="-1">${GROUPS.map((g) => `<section id="osp-${g.id}" data-g="${g.id}"><h2>${esc(g.title)}</h2>
      ${g.items.map((i, k) => { const id = idOf(i.key || i.act?.[0] || i.note); return `<div class="osp-item" data-n="${k}">${control(i)}
        ${i.desc || i.note ? `<p id="${id}-d">${esc(i.desc)}${i.note ? ` <span class="osp-note" data-note="${i.note}"></span>` : ''}</p>` : ''}
        ${i.act ? `<button class="osp-act" data-act="${i.act[0]}">${esc(i.act[1])}</button>` : ''}
        ${i.key ? `<button class="osp-reset" data-reset="${i.key}" title="처음 값으로" aria-label="${esc(i.title)}: 처음 값으로" hidden>처음 값으로</button>` : ''}</div>`; }).join('')}
      ${g.part ? `<div class="osp-html">${g.part.html()}</div>` : ''}</section>`).join('')}<p class="osp-none" hidden>찾는 설정이 없습니다.</p></div></div>`;
  const list = box.querySelector('.osp-list'), find = box.querySelector('#set-find'), said = box.querySelector('.osp-find span');
  const parts = GROUPS.filter((g) => g.part).map((g) => { const sec = box.querySelector(`#osp-${g.id}`); g.part.setup?.(sec, { get, set: change }); return [g, sec]; });

  function refresh() {
    for (const el of box.querySelectorAll('[data-key]')) {
      const v = get(el.dataset.key);
      if (el.type === 'checkbox') el.checked = !!v; else if (el.type === 'radio') el.checked = el.value === String(v); else if (el.tagName === 'TEXTAREA') el.value = (v || []).join('\n'); else el.value = String(v);
    }
    for (const b of box.querySelectorAll('[data-reset]')) {
      const same = String(get(b.dataset.reset)) === String(baseOf(b.dataset.reset));
      b.hidden = same; b.closest('.osp-item').classList.toggle('changed', !same);
    }
    for (const n of box.querySelectorAll('[data-note]')) n.textContent = notes[n.dataset.note]?.() || '';
    for (const [g, sec] of parts) g.part.refresh?.(sec, { get });
    const dir = box.querySelector('[data-act="fontDir"]'); if (dir) dir.hidden = !get('fontDir');
  }
  async function change(key, v) { try { await set(key, v); } finally { refresh(); } }
  box.addEventListener('change', (e) => { const el = e.target.closest('[data-key]'); if (el) change(el.dataset.key, el.type === 'checkbox' ? el.checked : el.dataset.lines !== undefined ? el.value.split('\n').map((x) => x.trim()).filter(Boolean) : el.tagName === 'TEXTAREA' ? [...new Set(el.value.split(/[\s,]+/).filter(Boolean))].sort() : el.value); });
  box.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.reset) { const item = b.closest('.osp-item'); await change(b.dataset.reset, baseOf(b.dataset.reset)); item.querySelector('[data-key]')?.focus(); }
    else if (b.dataset.act) { await acts[b.dataset.act]?.(); refresh(); }
    else if (b.dataset.go) { if (find.value) { find.value = ''; search(); } go(b.dataset.go); }
  });
  function go(id) { mark(id); hold = Date.now() + 400; list.scrollTop = box.querySelector(`#osp-${id}`).offsetTop - list.firstElementChild.offsetTop; }
  let hold = 0; // 묶음을 누른 직후에는 스크롤 자리로 다시 고르지 않는다(마지막 묶음은 맨 위까지 못 올라간다)
  function mark(id) { for (const b of box.querySelectorAll('[data-go]')) b.setAttribute('aria-current', String(b.dataset.go === id)); }
  function follow() {
    if (Date.now() < hold) return;
    const shown = [...list.querySelectorAll('section:not([hidden])')]; if (!shown.length) return;
    const top = list.scrollTop + list.firstElementChild.offsetTop + 40;
    mark((shown.filter((s) => s.offsetTop <= top).pop() || shown[0]).dataset.g);
  }
  list.addEventListener('scroll', follow, { passive: true });
  function search() {
    const q = find.value.trim();
    let n = 0;
    for (const g of GROUPS) {
      const sec = box.querySelector(`#osp-${g.id}`); let some = false;
      g.items.forEach((i, k) => { const ok = matches(g, i, q); sec.querySelector(`[data-n="${k}"]`).hidden = !ok; if (ok) { some = true; n++; } });
      if (g.part) { const whole = !!q && plain(g.title).includes(plain(q)), hit = g.part.search(sec, whole ? '' : q); some ||= hit > 0; if (q || !g.items.length) n += hit; }
      sec.hidden = !some;
      box.querySelector(`[data-go="${g.id}"]`).classList.toggle('dim', !some);
    }
    box.querySelector('.osp-none').hidden = n > 0;
    said.textContent = q ? `${n}개` : '';
    list.scrollTop = 0; follow();
  }
  find.addEventListener('input', search);
  refresh(); mark(GROUPS[0].id);
  return { refresh, search, focus: () => find.focus({ preventScroll: true }), go };
}
