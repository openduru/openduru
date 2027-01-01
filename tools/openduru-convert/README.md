# openduru-convert — 한글 없이 HWP·HWPX → PDF

오픈두루 앱의 "PDF로 변환 → 오픈두루 방식"을 **따로 실행되는 명령줄 프로그램**으로 만든 것입니다.
한컴오피스가 없는 윈도우 PC에서도 HWP·HWPX를 PDF로 바꿉니다. hwp2pdf-plus 같은 다른 프로그램이 불러 쓰라고 만들었습니다.

- 엔진: 오픈두루가 고친 rhwp(MIT). 오픈두루 앱과 **같은 코드**(인쇄용 SVG, 굵은 글자 처리, 큰 그림 JPEG 압축)로 그려서 결과가 같습니다.
- 글자 PDF(기본): WebView2로 바로 PDF 저장 → 글자를 고르고 찾을 수 있음. 이 PC의 글꼴을 씀.
- 이미지 PDF: 쪽을 그림(150/200/300dpi)으로. 회색 쪽은 한 채널로 압축.
- 파일 머리 검사: 웹페이지·다른 형식은 엔진에 넣지 않고 이유를 알림, 암호 문서 알림, 배포용 문서는 기본 건너뜀.
- 요구: 윈도우 10·11 + Microsoft Edge WebView2 런타임(대부분 이미 있음). 설치 없이 exe 하나.

## 쓰는 법
```bat
openduru-convert "C:\문서\보고서.hwp"
openduru-convert --out "D:\PDF" --skip-existing "C:\문서폴더"
openduru-convert --quality image --dpi 300 a.hwp b.hwpx
openduru-convert --merge "D:\모음.pdf" "C:\문서폴더"
openduru-convert --json "C:\문서폴더"        ← 다른 프로그램이 부를 때
openduru-convert check                       ← WebView2·엔진 점검
openduru-convert --fonts system a.hwp        ← 무료 대체 글꼴 대신 운영체제 대체 글꼴로
```
PC에 없는 한컴 글꼴은 기본으로 **오픈두루 대체 글꼴**(SIL OFL 1.1, 글자 폭을 정품 배치에 맞춤)로 그려 줄바꿈·쪽 나눔이 정품에 가깝게 나와요.
옵션·출력 규격·종료 코드는 `openduru-convert --help`와 인계 묶음의 `INTEGRATION.md`를 보세요.

## 빌드 (리눅스에서 윈도우용 교차 빌드, 또는 윈도우에서)
```bash
scripts/sync-from-openduru.sh <오픈두루 저장소>   # 화면 코드·고친 rhwp 엔진·버전 가져오기
npm install
scripts/make-release.sh                           # dist/ 빌드 → exe → zip + openduru-convert.json(SHA-256)
```
윈도우에서 직접: `npm run build` 뒤 `cd src-tauri && cargo build --release` (MSVC). 리눅스 교차 빌드는 `rustup target add x86_64-pc-windows-gnu`, `mingw-w64` 필요.

## 시험
- `cargo test`가 리눅스에서 GTK를 요구하므로, 인자·파일 검사·작업 계획 시험은 `src-tauri/src/{args,sniff,files,job}.rs`를 따로 묶어 돌립니다: `cd tests/unit && cargo test`.
- `tests/browser.test.mjs`: 빌드한 화면을 헤드리스 크로미움에 띄워 실제 공공 문서로 글자·이미지 PDF, 건너뛰기, 배포용, 가짜 문서, 합치기를 확인합니다.

## 구조
```
src/main.js            보이지 않는 창: Rust가 준 작업을 받아 변환
src/job.js             변환 순서(파일마다 결과 JSON)
src/shared/            오픈두루에서 그대로 가져온 코드(sync 스크립트가 덮어씀, 직접 고치지 말 것)
vendor/rhwp-core/      오픈두루가 고친 rhwp 빌드(sync 스크립트가 덮어씀)
src-tauri/src/main.rs  명령줄·보이지 않는 창·WebView2 PrintToPdf·결과 출력·시간 초과
src-tauri/src/job.rs   인자 → 작업(파일 모으기, PDF 경로, 파일 머리 검사)
```
