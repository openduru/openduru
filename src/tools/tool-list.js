// 도구 목록(홈 화면, 도구 모음, 휴대폰의 '도구'가 함께 쓴다). 무거운 도구 코드는 눌렀을 때 불러온다.
// say: 화살표가 든 이름을 화면 읽기 프로그램이 읽을 말.
// group: 아래 GROUPS의 묶음. pc: false면 PC 홈에, phone: false면 휴대폰에 내지 않는다.
export const TOOLS = [
  { id: 'merge', group: 'doc', title: 'PDF 합치기', icon: 'merge' },
  { id: 'pages', group: 'doc', title: 'PDF 페이지 편집', icon: 'pages', phone: false },
  { id: 'pdf2img', group: 'doc', title: 'PDF → 이미지', say: 'PDF를 이미지로', icon: 'pdf2img' },
  { id: 'img2pdf', group: 'doc', title: '이미지 → PDF', say: '이미지를 PDF로', icon: 'img2pdf' },
  { id: 'pdf2hwp', group: 'doc', title: 'PDF → 한글·워드', say: 'PDF를 한글·워드로', icon: 'pdf2hwp', experimental: true },
  { id: 'convert', group: 'doc', title: '한글·워드 → PDF', say: '한글·워드를 PDF로', icon: 'topdf' },
  { id: 'encrypt', group: 'doc', title: 'PDF 암호 설정', icon: 'lock' },
  { id: 'shrink', group: 'doc', title: '용량 줄이기', icon: 'shrink' },
  { id: 'unpack', group: 'archive', format: 'archive', title: '압축 풀기', icon: 'unpack' },
  { id: 'pack', group: 'archive', format: 'archive', title: '새로 압축', icon: 'archive' },
  { id: 'photos', group: 'photo', format: 'photo', title: '사진 줄이기·바꾸기', icon: 'photos' },
  { id: 'photo-hide', group: 'photo', format: 'photo', title: '사진 가리기·꾸미기', icon: 'facehide' },
  { id: 'album', group: 'photo', format: 'photo', title: '활동 사진첩', icon: 'album' },
  { id: 'sound', group: 'media', format: 'sound', title: '소리 자르기·잇기', icon: 'sound' },
];
export const GROUPS = [['doc', '문서·PDF 도구'], ['archive', '압축 도구'], ['photo', '사진 도구'], ['media', '영상·소리 도구']];
/** [묶음 이름, 도구들] */
export const toolGroups = (keep = (t) => t.pc !== false) => GROUPS.map(([id, name]) => [name, TOOLS.filter((t) => t.group === id && keep(t))]);
