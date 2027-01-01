# 도구 그림(아이콘) 규격

이름, 색, 앱 아이콘의 기준은 [브랜드 지침](BRAND.md)에 있다. 이 문서는 도구 모음과 파일 종류 그림만 다룬다.

두루두루 화면의 도구 그림은 **`src/ui/icons/` 폴더의 SVG 파일 하나가 그림 하나**다.
지금 그림은 0.3.6에서 한 벌로 새로 그린 것이다. 같은 이름의 파일로 바꿔 끼우면 코드는 고치지 않아도 된다.

## 규격

- 크기: `viewBox="0 0 24 24"` (24×24 격자). `width`·`height`는 넣지 않거나 넣어도 무시한다(앱이 18px·24px로 그린다).
- 색: **진한 선 + 포인트 색**. 아래 네 가지만 쓰고 다른 색을 박아 넣지 않는다. 밝은·어두운 화면과 꺼진 단추의 색은 앱이 정한다(`src/style.css`의 `--ic-*`).
  - 선(그림의 뼈대): `currentColor`
  - 포인트(그 기능의 핵심이 되는 한 곳): `var(--ic-point,#1f7a5c)`
  - 옅은 채움(면이 필요할 때 한 곳): `var(--ic-tint,#dceee4)`
  - 지우기 표시: `var(--ic-danger,#dc2626)` — 지우거나 없애는 기능에만
- 포인트 색은 그림의 3분의 1을 넘기지 않는다. 색을 못 보아도 모양만으로 알 수 있어야 한다.
- 선: 지금 그림은 `stroke-width="1.75"`, 끝·꺾임 둥글게(`round`). 바꿀 때도 한 벌은 같은 굵기로 맞춘다.
- 여백: 24 격자 안쪽 2px 정도는 비운다(큰 단추 24px, 작은 단추 18px로 보인다). 18px로 줄여도 알아볼 수 있게 선이 너무 촘촘하지 않게.
- 파일 이름: 영문 소문자, 이름 = 기능(아래 표). 새 그림은 새 이름으로 더하고 `index.html`에서 `data-icon="이름"`으로 쓴다.
- 금지: 한컴·마이크로소프트 오피스 등 다른 제품의 아이콘을 베끼거나 본뜨지 않는다. 다른 회사 로고·글자 상표도 넣지 않는다.
- 접근성: 그림은 꾸밈(`aria-hidden`)이고 뜻은 단추 글·`title`이 전한다. 그림만으로 뜻을 전하지 않는다.

앱은 빌드할 때 폴더의 SVG를 모두 읽어(`src/ui/icons.js`) `data-icon`이 붙은 단추 앞에 넣는다.

## 목록

| 파일 | 뜻 · 쓰는 곳 |
|---|---|
| `newdoc` | 새 문서 (홈) |
| `open` | 열기 (홈) |
| `save` | 저장 (홈) |
| `saveas` | 다른 이름으로 저장 (홈) |
| `print` | 인쇄 |
| `export` | 변환 = 다른 형식으로 저장 (홈) |
| `more` | 더 보기: PDF 탭으로 (홈) |
| `topdf` | PDF로 변환 (홈) |
| `shrink` | 용량 줄이기 |
| `prev` · `next` | 이전 쪽 · 다음 쪽 |
| `back` | 뒤로 (휴대폰) |
| `pin` | 최근 문서 고정 |
| `zoomin` · `zoomout` | 확대 · 축소 |
| `find` | 찾기 |
| `font` | (예비) 글꼴 불러오기, 0.2.1부터 설정 안으로 옮김 |
| `settings` | 설정 |
| `newtab` | 새 탭(Ctrl+T) |
| `merge` | PDF 합치기 |
| `pages` | PDF 페이지 편집 |
| `pdf2img` · `img2pdf` | PDF → 그림 · 그림 → PDF |
| `lock` | PDF 암호 |
| `pdf2hwp` | PDF → 한글·워드 (실험 기능) |
| `rotl` · `rotr` | 왼쪽·오른쪽으로 돌리기 (페이지 편집) |
| `del` | 쪽 지우기 |
| `extract` | 고른 쪽 새 PDF로 |
| `addpdf` | PDF 뒤에 붙이기 |
| `selectall` | 모든 쪽 고르기 |
| `fitwidth` · `fitpage` · `zoom100` | 폭 맞춤 · 쪽 맞춤 · 100% (보기) |
| `toc` | 목차 (보기) |
| `side` | 두 문서 나란히 보기 (보기) |
| `thumbs` | 쪽 목록 보이기 (보기) |
| `spread` | (예비) 두 쪽씩 보기, 0.3.5부터 '쪽 배열' 목록이 맡음 |
| `theme` | (예비) 밝게·어둡게, 0.2.1부터 설정에만 |
| `keys` | 단축키 목록 (도움말) |
| `info` | 문서 정보 · 두루두루는 (도움말) |
| `unpacksome` · `unpackto` | 고른 것 풀기 · 다른 폴더에 풀기 (압축) |
| `folderadd` · `arctest` · `checksum` | 폴더 넣기 · 압축 파일 검사 · 체크섬 (압축) |
| `foldertree` · `flatlist` · `folderup` | 폴더 목록 · 한꺼번에 보기 · 위 폴더로 (압축) |
| `collapse` · `expand` | 도구 모음 접기 · 펴기 |
| `home` | (예비) 홈 |
| `cut` · `copy` · `paste` · `brush` | 오려 두기 · 복사하기 · 붙이기 · 모양 복사 (편집) |
| `charshape` · `parashape` · `style` | 글자 모양 · 문단 모양 · 스타일 (편집) |
| `pagebreak` · `pagesetup` · `columns` | 쪽 나누기 · 편집 용지 · 단 (쪽) |
| `portrait` · `landscape` · `margins` | 용지 세로·가로 · 쪽 여백 (편집, 쪽) |
| `multicol` · `objectlock` | 단 설정 나누기 (쪽) · 개체 보호 (편집) |
| `colbreak` | 단 나누기 (편집) |
| `textbox` · `rectangle` · `ellipse` · `line` | 글상자 · 네모 · 타원 · 선 (편집) |
| `arc` · `sector` · `chord` · `polygon` · `curve` | 호 · 부채꼴 · 활꼴 · 다각형 · 곡선 (편집, 도형 목록) |
| `free` · `linkstraight` · `linkbent` · `linkcurved` | 자유선 · 곧은·꺾인·굽은 연결선 (도형 목록) |
| `points` | 점 고치기 (개체 메뉴) |
| `headset` · `sectionset` · `pagecopy` · `pagedel` | 머리말/꼬리말 마당 · 구역 설정 · 쪽 복사하기 · 쪽 지우기 (쪽) |
| `stylesets` · `band` | 스타일마당 · 문단 띠 (서식) |
| `hanjamine` · `romanize` | 한자 낱말 등록 · 로마자 표기 (입력) |
| `autotext` · `forms` | 저절로 바뀌는 글 · 양식 개체 (입력) |
| `notes` · `memoshape` · `hidden` · `hiddens` | 주석 바꾸기·저장 · 메모 모양 · 숨은 설명 · 숨은 설명 보기 (입력) |
| `shelf` · `capture` · `photofix` | 그림 모음 · 화면 갈무리 · 사진 보정 (입력, 개체 메뉴) |
| `indexmark` · `index` | 찾아보기 표시 · 찾아보기 만들기 (입력) |
| `group` | 여러 개체 묶기 (개체 메뉴) |
| `sort` · `letters` · `codes` | 정렬 · 글자 바꾸기 · 조판 부호 지우기 (편집) |
| `marks` · `ctrls` · `lines` | 문단 부호 · 조판 부호 · 투명 선 (보기) |
| `outline` · `ruler` · `grid` | 쪽 윤곽 · 눈금자 · 격자 (보기) |
| `table` · `picture` · `shape` · `chart` | 표 · 그림 · 도형 · 차트 (편집) |
| `replace` | 찾아 바꾸기 (편집) |
| `filter` | 필터 (표) |
| `rowabove` · `rowbelow` · `colleft` · `colright` | 위·아래에 줄, 왼쪽·오른쪽에 칸 추가 (표) |
| `rowdel` · `coldel` · `tabledel` | 줄 · 칸 · 표 지우기 (표) |
| `cellmerge` · `cellsplit` · `sameheight` · `samewidth` | 셀 합치기 · 나누기 · 높이 같게 · 너비 같게 (표) |
| `cellborder` · `cellfill` · `cellalign` · `cellblock` | 테두리 · 배경색 · 세로 맞춤 · 셀 고르기 (표) |
| `textstand` | 도형 안 글의 위아래 자리 |
| `undo` · `redo` | 되돌리기 · 다시 실행 (서식 도구 줄) |
| `bold` · `italic` · `underline` · `strike` · `textcolor` · `marker` | 굵게 · 기울임 · 밑줄 · 취소선 · 글자 색 · 형광펜 (서식 도구 줄). 글자 색·형광펜 아래의 색 줄은 앱이 고른 색으로 그리므로 그림에는 넣지 않는다 |
| `alignjustify` · `alignleft` · `aligncenter` · `alignright` · `aligndistribute` · `alignsplit` | 양쪽 · 왼쪽 · 가운데 · 오른쪽 · 배분 · 나눔 정렬 (서식 도구 줄) |
| `linespacing` | 줄 간격 (서식 도구 줄) |
| `colbreak` · `caption` · `cellprops` · `celldiag` | 단 나누기 · 캡션 · 표/셀 속성 · 대각선 |
| `tablelooks` | 표마당 (표) |
| `calc` · `autofill` · `comma` | 계산식 · 자동 채우기 · 1,000 단위 쉼표 (표) |
| `tablesplit` · `tablejoin` · `transpose` · `tableobj` | 표 나누기 · 표 붙이기 · 줄/칸 바꾸기 · 표를 통째로 고르기 |
| `text2table` · `table2text` | 문자열을 표로 · 표를 문자열로 |
| `header` · `footer` · `pagenum` · `newnum` · `pagehide` | 머리말 · 꼬리말 · 쪽 번호 매기기 · 새 번호로 시작 · 현재 쪽만 감추기 (쪽) |
| `pageborder` · `section` | 쪽 테두리/배경 · 구역 나누기 (쪽) |
| `footnote` · `endnote` · `memo` | 각주 · 미주 · 메모 (입력) |
| `symbol` · `link` · `bookmark` · `date` | 문자표 · 하이퍼링크 · 책갈피 · 날짜 (입력) |
| `ruby` · `overlap` · `clickhere` | 덧말 · 글자 겹치기 · 누름틀 (입력) |
| `bullet` · `numbering` · `dropcap` · `styleedit` | 글머리표 · 문단 번호 · 문단 첫 글자 장식 · 스타일 고치기 (서식) |
| `heads` · `leveldown` · `levelup` | 글머리표·번호 모양 고르기 · 한 수준 아래로 · 한 수준 위로 (서식, 슬라이드) |
| `goto` · `pastespecial` · `stats` · `findformat` · `cellselect` | 찾아가기 · 골라 붙이기 · 문서 통계 · 서식 찾기 · 블록 (편집) |
| `crossref` · `refreshrefs` · `noteshape` · `toc` | 상호 참조 · 참조 번호 새로 고침 · 주석 모양 · 차례 (입력) |
| `equation` · `hanja` · `hanjamean` · `tohangul` | 수식 · 한자로 · 한자 찾기 · 한글로 (입력) |
| `insertfile` · `phrase` · `phrases` | 문서 끼워 넣기 · 상용구 넣기 · 상용구 내용 (입력) |
| `saveblock` | 블록 저장 (편집) |
| `guides` · `viewcolor` · `taskpane` | 안내선 · 문서 보기 색 · 작업 창 (보기) |
| `ccl` · `kogl` | CCL 넣기 · 공공누리 넣기 (입력) |
| `madang` · `mailmerge` · `mergemark` · `labels` | 문서마당 · 메일 머지 · 머지 표시 · 라벨 (쪽) |
| `masterpage` · `linenum` · `sectionjoin` · `outlinenum` | 바탕쪽 · 줄 번호 · 구역 합치기 · 개요 번호 (쪽·서식) |
| `textart` · `video` · `chartlook` | 글맵시 · 동영상과 소리 · 차트 모양 (입력, 개체 메뉴) |
| `track` | 변경 내용 목록 (검토) |
| `track-rec` | 변경 내용 추적 (검토) |
| `track-accept` | 받아들이기 (검토) |
| `track-reject` | 변경 되돌리기 (검토) |
| `track-prev` | 이전 변경 (검토) |
| `track-next` | 다음 변경 (검토) |
| `macro` · `macrorec` | 매크로 · 매크로 기록 (도구) |
| `compare` · `lockdoc` | 문서 비교 · 문서 암호 (편집) |
| `pen` · `eraser` · `checkmark` · `crossmark` · `circlemark` · `sign` | 펜 · 지우개 · 체크 · 가위표 · 동그라미 · 서명·도장 (PDF 편집·주석) |
| `manuscript` | 원고지 새 문서 (쪽) |
| `commandfind` · `browser` | 명령 찾기 (도움말) · 웹 브라우저로 보기 (홈) |
| `spell` | 맞춤법 (검토) |
| `panview` | 사진을 넓혀 보는 자리 옮기기 |
| `watermark` · `crop` · `ocr` | 워터마크 · 여백 자르기 · 스캔 글자 읽기 (PDF 쪽·편집) |
| `textedit` · `redact` · `redactsave` | 글 고치기 · 가리기 · 가리고 저장 (PDF 편집) |
| `lockwrite` | 쓰기 암호 (보안) |
| `privacy` | 개인 정보 가리기 (보안) |
| `shadeup` · `shadedown` | 음영 진하게 · 옅게 (표) |
| `titlemark` · `sources` · `addressbook` · `oldhangul` | 제목 차례 표시 · 참고 문헌 · 주소록 (도구) · 옛한글 코드 바꾸기 (편집) |
| `calctext` | 본문에서 고른 숫자 셈하기 (입력) |
| `distdoc` | 배포용 문서로 저장 (보안) |
| `findfiles` | 폴더에서 글로 문서 찾기 (홈) |
| `fullscreen` · `present` | 화면 가득 · 발표 화면 (보기) |
| `photos` · `facehide` · `album` | 사진 줄이기·바꾸기 · 가리기·꾸미기 · 활동 사진첩 (파일 도구) |
| `arrowmark` · `boxmark` | 화살표 · 네모 (사진 가리기·꾸미기) |
| `play` · `pause` | 재생 · 멈춤 (소리 자르기·잇기, 안드로이드의 소리) |
| `playprev` · `playnext` · `stop` | 이전 · 다음 · 정지 (영상과 음악) |
| `repeat` · `repeatone` · `shuffle` | 모두 반복 · 하나만 반복 · 섞어 재생 (음악) |
| `volume` · `mute` | 소리 켬 · 소리 끔 (영상) |
| `subtitle` · `repeatpart` · `playlist` | 자막 · 구간 반복 · 재생 목록 (영상) |
| `popout` · `popin` | 재생 목록을 창으로 떼기 · 붙이기 (영상) |
| `rewind` · `skip` | 10초 되감기 · 10초 건너뛰기 (안드로이드의 소리) |
| `sound` | 소리 자르기·잇기 (파일 도구) |
| `addfile` · `clear` · `remove` | 파일 추가 · 비우기 · 목록에서 빼기 (도구 창의 목록) |
| `up` · `down` | 위로 · 아래로 (도구 창의 목록) |
| `top` | 맨 위로 (문서 보기의 오른쪽 아래) |
| `archive` · `unpack` | 새로 압축, 압축 파일 탭 · 압축 파일 열기, 모두 풀기 (파일 도구) |

## 파일 종류 그림

탭·최근 문서·압축 목록·윈도우 탐색기에서 형식을 알아보게 하는 그림이다. 색 종이에 흰 상징과 확장자를 적는다.

- 원본: `src/ui/kind-art.js`(모양과 색), `src/ui/brand-mark.js`(상징), `src/ui/kind-glyphs.json`(확장자 글자. Pretendard Black의 윤곽선). 형식 목록은 `src/formats.json`이고, 새 형식을 더하면 그림도 저절로 생긴다.
- 그림에 적는 글은 네 글자까지. 뜻이 같은 확장자는 `formats.json`의 `art`로 같은 그림을 쓴다(`jpeg` → JPG).
- 24px보다 작은 자리에는 상징을 빼고 확장자를 크게 적은 그림을 쓴다.
- 윈도우용: `src-tauri/icons/files/<확장자>.ico`(16~256px)와 설치 목록 `src-tauri/nsis/file-icons.nsh`. `node tools/brand/make.mjs`가 만든다. 손으로 고치지 않는다.
- 탐색기의 그림은 등록 이름(ProgID)에 하나씩이라 확장자마다 등록 이름을 둔다(`OpenDuru.archive.7z`). 묶음 이름(`OpenDuru.archive`)은 예전에 기본 앱으로 골라 둔 분을 위해 남긴다.

| 묶음 | 색 | 묶음 | 색 |
|---|---|---|---|
| HWP·HML | `#2B6CB0` | HWPX | `#1A8FC4` |
| 워드 | `#3F51B5` | PDF | `#C8323C` |
| 엑셀 | `#2E7D4F` | 파워포인트 | `#D9622B` |
| 압축 | `#B7791F` | 텍스트와 자료 | `#75685A` |
| 사진 | `#7A5C99` | 영상 | `#4A5568` |
| 소리 | `#0E7C86` | | |

- 한컴·마이크로소프트·어도비의 문서 그림과 로고를 본뜨지 않는다.
