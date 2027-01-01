# 두루두루 (OpenDuru) : 오픈소스 파일 오프너

한글, 워드, 엑셀, PDF부터 사진, 영상, 압축까지. 광고와 로그인 없이 열고, 고치고, 바꿉니다.

[홈페이지](https://openduru.com) · [웹에서 바로 쓰기](https://web.openduru.com) · [내려받기](https://github.com/openduru/openduru/releases) · [English](README.en.md)

## 할 수 있는 일

| 파일 | 보기 | 고치기 |
|---|---|---|
| **한글** (HWP, HWPX), ODT | 됨 | 글, 서식, 표, 그림. HWP나 HWPX로 저장 |
| **PDF** | 됨 | 쪽 순서, 합치기, 나누기, 형광펜과 메모, 양식, 암호 |
| **워드** (DOCX) | 됨 | 실험 기능 ([되는 것](docs/WORD-EDIT.md)) |
| **엑셀** (XLSX, XLS, XLSB, ODS) | 됨 | 실험 기능 (XLSX, XLSM) |
| **파워포인트** (PPTX) | 됨 | 실험 기능 |
| **사진** (JPG, PNG, HEIC, WEBP, TIFF 등) | 됨 | 자르기, 돌리기, 화살표, 얼굴과 이름 가리기 |
| **영상, 소리** | 됨 | 소리 자르기와 잇기 ([설명](docs/MEDIA.md)) |
| **압축** (ZIP, 7Z, RAR, EGG, ALZ 등) | 됨 | 풀기, ZIP과 7Z 만들기 |
| **글** (TXT, 마크다운, CSV) | 됨 | 됨 |

- **바꾸기:** 한글·워드·이미지를 PDF로, PDF를 이미지로, PDF를 한글·워드로(실험 기능) ([설명](docs/PDF-CONVERT.md))
- **맞춤법 검사:** 기기 안에서만 합니다
- **개인정보:** 파일은 기기 안에서만 열고 고칩니다. 웹에서도 파일을 올리지 않습니다

모든 문서가 한컴오피스나 마이크로소프트 오피스와 똑같이 보이지는 않습니다. 중요한 파일은 원본을 따로 보관해 주세요.

## 설치

- **윈도우 10, 11:** [릴리스](https://github.com/openduru/openduru/releases)에서 설치 파일을 받습니다. 아직 서명이 없어 파란 경고가 나옵니다. **추가 정보**를 누른 뒤 **실행**을 누르면 설치됩니다. 릴리스에 적힌 SHA-256 체크섬으로 원본인지 확인할 수 있습니다.
- **안드로이드:** [홈페이지](https://openduru.com/#download)에서 안내합니다.
- **웹:** [web.openduru.com](https://web.openduru.com). 크롬과 엣지에서는 앱처럼 설치할 수도 있습니다.
- **맥, 아이폰:** 준비 중입니다.

## 만들기

Node.js 22.13 이상이 필요합니다.

```bash
npm install
npm test            # 시험
npm run dev         # 브라우저로 보기: http://localhost:5173
npm run web         # 웹 묶음 만들기(dist-web)
```

윈도우 앱은 윈도우에서 만듭니다. Rust(MSVC), Visual Studio C++ Build Tools, WebView2가 더 필요합니다.

```bash
node tools/mpv/get.mjs # 영상 재생기 받기(처음 한 번)
npm run tauri dev   # 윈도우 앱으로 보기
npm run tauri build # 설치 파일 만들기
```

준비는 [BUILD-windows.md](docs/BUILD-windows.md)를 보세요.

| 폴더 | 내용 |
|---|---|
| `src/` | 화면(순수 JavaScript) |
| `src-tauri/` | 윈도우와 안드로이드 앱의 껍데기(Tauri 2, Rust) |
| `engines/`, `vendor/` | 문서 엔진의 소스와 고친 빌드 ([고친 내용](docs/ENGINE-PATCHES.md)) |
| `tests/` | 시험 |
| `tools/` | 빌드, 글꼴, 아이콘을 만드는 도구 |
| `docs/` | 설계와 개발 기록 |

## 기여하기

크기와 상관없이 PR을 받습니다. [CONTRIBUTING.md](CONTRIBUTING.md)를 보세요. 보안 문제는 [SECURITY.md](SECURITY.md)에 적은 방법으로 알려 주세요.

그 밖의 문의: [help@openduru.com](mailto:help@openduru.com)

## 라이선스

[MIT](LICENSE). 함께 쓰는 오픈소스와 상표 고지는 [NOTICE.md](NOTICE.md)에 있습니다.

본 제품은 한글과컴퓨터의 한글 문서 파일(.hwp) 공개 문서를 참고하여 개발하였습니다.
