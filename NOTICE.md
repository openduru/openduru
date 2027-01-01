# 고지 (NOTICE)

두루두루(OpenDuru)는 MIT 라이선스로 배포됩니다. 아래 오픈소스를 함께 씁니다.

| 구성 요소 | 라이선스 | 용도 |
| --- | --- | --- |
| [@rhwp/core](https://github.com/edwardkim/rhwp) | MIT (포함된 Rust 크레이트 고지는 `node_modules/@rhwp/core/notices/`) | HWP·HWPX 읽기·그리기·저장. 두루두루가 일부 고친 빌드 사용(docs/ENGINE-PATCHES.md) |
| [이음오피스](https://github.com/pblsketch/ieumoffice)의 rhwp 패치 | Apache-2.0 (원문 `vendor/rhwp-core/notices/ieumoffice/LICENSE`, 저작권 고지 `NOTICE`) | 위 rhwp에 얹은 고침 97개 가운데 95개를 합쳐 고쳐 씀. 가져온 커밋 `49b2171`, 목록과 달라진 곳은 `docs/IEUM-PATCHES.md` |
| [rdocx](https://crates.io/crates/rdocx) (rdocx-oxml·rdocx-layout·oxml-layout·oxml-pdf 포함) | MIT 또는 Apache-2.0 | 워드 문서(DOCX) 쪽 배치·PDF 만들기. 두루두루가 일부 고침(`engines/vendor/PATCHES.md`). 안드로이드 앱에 든 엔진의 딸린 꾸러미 원문은 앱의 `word/NOTICES.txt` |
| [wuff](https://github.com/nicoburns/wuff) | MIT | 앱에 든 대체 글꼴(woff2)을 워드 엔진이 읽는 형식으로 풀기 |
| [mimalloc](https://github.com/microsoft/mimalloc) ([Rust 묶음](https://github.com/purpleprotocol/mimalloc_rust)) | MIT | 윈도우에서 엔진의 메모리 관리 |
| [pdf.js (pdfjs-dist)](https://github.com/mozilla/pdf.js) | Apache-2.0. 함께 싣는 자료: 글자 표(cmaps, Adobe, BSD), 기본 글꼴(Foxit, BSD / Liberation, OFL), JBIG2·OpenJPEG·QCMS 풀개(BSD·MIT). 원문은 앱의 `pdfjs/` 폴더 | PDF 보기, PDF→HWP |
| [pdf-lib](https://github.com/Hopding/pdf-lib) | MIT | PDF 쪽 편집·저장 |
| [@pdf-lib/standard-fonts](https://github.com/Hopding/standard-fonts), [@pdf-lib/upng](https://github.com/Hopding/upng) | MIT | PDF 기본 글꼴의 폭, PNG 그림 읽기(pdf-lib가 씀) |
| [@pdf-lib/fontkit](https://github.com/Hopding/fontkit) | MIT | PDF에 쓴 글자만큼 글꼴 넣기 |
| [Tauri 2](https://github.com/tauri-apps/tauri) | MIT 또는 Apache-2.0 | 윈도우·안드로이드 앱 껍데기 |
| [hwp2pdf-plus](https://github.com/gomgom/hwp2pdf-plus) | MIT, Copyright (c) 2026 gomgom (원문 `docs/hwp2pdf-plus-LICENSE.txt`) | "PDF로 변환"의 한글 자동화 변환 순서·옵션, 파일 모으기·저장 위치 규칙, 명령줄 모드, 변환 창 기능 구성을 옮겨 고침(`src-tauri/crates/pdfconvert/`, `src/convert/`) |
| [windows-rs](https://github.com/microsoft/windows-rs), [webview2-com](https://github.com/wravery/webview2-rs) | MIT 또는 Apache-2.0 / MIT | 한글 자동화(COM)·레지스트리·스캔 글자 읽기, WebView2 바로 PDF 저장. 앱에 든 러스트 라이브러리 전체와 원문은 `src-tauri/NOTICES.txt`(앱의 '오픈소스 고지'에도 나옴) |
| [Pretendard](https://github.com/orioncactus/pretendard) | SIL Open Font License 1.1 | 앱 화면 글꼴, PDF에 적은 글·양식·쪽 번호의 글꼴(한글 문서 글꼴로는 쓰지 않음) |
| [libhangul](https://github.com/libhangul/libhangul)의 한자 사전(`data/hanja/hanja.txt`) | BSD 3조항, Copyright (c) 2005,2006 Choe Hwanjin (원문은 `public/hanja/hanja.txt` 첫머리) | 한자로 바꾸기·한글로 바꾸기·한자 새김. 줄 꼴을 바꾸고 한글이 섞인 낱말을 뺐음(`tools/make-hanja.mjs`) |
| [Unicode Han Database(Unihan)](https://www.unicode.org/charts/unihan.html) | Unicode License V3, Copyright © 1991-2026 Unicode, Inc. (원문은 `public/hanja/radicals.txt` 첫머리) | 부수·획수로 한자 찾기. 부수와 획수만 뽑아 줄 꼴을 바꿨고, 뜻풀이와 다른 항목은 넣지 않음(`tools/make-radicals.mjs`). 유니코드 협회의 추천이나 보증을 받은 것이 아님 |
| 국립국어원 [표준국어대사전](https://stdict.korean.go.kr)·[한국어기초사전](https://krdict.korean.go.kr) | CC BY-SA 2.0 KR | 맞춤법 검사의 낱말 자료 `public/spell/ko.dic`. 낱말·품사·활용·표준어 안내만 뽑아 줄였고, 뜻풀이·예문은 넣지 않음. 만든 파일도 같은 조건(`public/spell/README.txt`) |
| 「행정업무의 운영 및 혁신에 관한 규정」과 시행규칙([국가법령정보센터](https://www.law.go.kr)) | 법령(저작권법 제7조) | 공문서 쓰는 법 살피기의 근거. 규칙과 까닭은 우리가 새로 씀(`docs/SPELLING.md`) |
| [matchum](https://github.com/sjw0328/matchum) | MIT, Copyright (c) 2026 sjw0328 | 맞춤법 규칙. `src/spell/rules/tables.js`·`patterns.js`로 옮겨 다듬음 |
| [GeulLint](https://github.com/binibinibin123/geullint) | MIT, Copyright (c) 2026 GeulLint contributors | 맞춤법 낱말 목록의 일부(`src/spell/rules/more.js`) |
| [Kiwi](https://github.com/bab2min/Kiwi) 형태소 분석기(`kiwi-nlp` 0.26.0) | Apache-2.0 | 맞춤법 큰 모드. 프로그램만 함께 넣고, 모델(98MB)은 사용자가 켤 때 공식 배포처에서 받음. 원문은 `public/spell/Apache-2.0.txt` |
| 압축 엔진: [zip](https://github.com/zip-rs/zip2), [sevenz-rust2](https://github.com/hasenbanck/sevenz-rust2), [rar-reader](https://crates.io/crates/rar-reader), [unegg](https://crates.io/crates/unegg)·[unalz](https://crates.io/crates/unalz), [delharc](https://github.com/royaltm/rust-delharc), [lzxd](https://crates.io/crates/lzxd) 등 | MIT·Apache-2.0·BSD. RAR 푸는 부분은 libarchive를 Rust로 옮긴 것(BSD 2조항)이고, 기능을 제한하는 UnRAR 조건의 코드는 쓰지 않음. 72개의 원문은 앱의 `archive/NOTICES.txt` | 압축 파일 열기·풀기·묶기(`engines/archive/`) |
| 파워포인트 보기·고치기와 엑셀 고치기: [BetterOffice](https://github.com/openooxml/betteroffice)(betteroffice-pptx·betteroffice-xlsx 0.8) | Apache-2.0. 고친 조각은 `engines/vendor/PATCHES.md`. 딸린 꾸러미의 원문은 앱의 `slides/NOTICES.txt`·`sheet-edit/NOTICES.txt` | 파워포인트 문서(PPTX) 보기·고치기(`engines/slides/`), 엑셀 칸 고치기와 계산(`engines/sheet-edit/`) |
| 엑셀 읽기: [rxls](https://github.com/HyunjoJung/rxls), [office-crypto](https://crates.io/crates/office-crypto) 등 | MIT(rxls는 Copyright Hyunjo Jung) 등. 66개의 원문은 앱의 `sheet/NOTICES.txt` | 엑셀 파일(XLS·XLSX·XLSB·ODS) 보기와 암호 풀기(`engines/sheet/`). 그리는 코드는 새로 씀 |
| 소리 읽기: [symphonia](https://github.com/pdeljanov/Symphonia) 0.6.1 | MPL-2.0. 고치지 않고 그대로 씀. 소스를 받을 곳은 앱의 `sound/NOTICES.txt` | 소리와 동영상 파일의 소리 읽기(`engines/sound/`) |
| MP3 만들기: [rusty_mp3](https://crates.io/crates/rusty_mp3) 1.8.1 | Apache-2.0. MP3의 특허는 2017년에 끝남. LGPL인 lame·shine은 쓰지 않음 | 자르고 이은 소리를 MP3로 저장 |
| 소리 크기 재기: [ebur128](https://github.com/sdroege/ebur128) 등 | MIT 등. 39개의 원문은 앱의 `sound/NOTICES.txt` | 소리 크기 고르게 |
| [UTIF.js](https://github.com/photopea/UTIF.js) 3.1.0 | MIT, Copyright (c) 2017 Photopea. 안의 JPEG 풀개는 pdf.js(Apache-2.0)에서 온 것 | 사진 보기의 TIFF(스캔·팩스) 읽기 |
| [YuNet](https://huggingface.co/opencv/face_detection_yunet) 얼굴 찾기 모델 | MIT, Copyright (c) 2020 Shiqi Yu (원문 `vendor/openduru-faces/YuNet-LICENSE.txt`) | 사진에서 얼굴 자리 찾기. 모델의 수(50,854개)만 담고 셈하는 코드는 새로 씀(`engines/faces/`). 누구인지는 알아보지 않고, 사진은 기기 밖으로 나가지 않음 |
| 글자 읽기: [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR)의 PP-OCRv5 한국어 모델 | Apache-2.0, Copyright (c) PaddlePaddle Authors (원문 `public/ocr/NOTICES.txt`) | 사진의 이름 찾아 가리기, 그림과 스캔의 글자 읽기. 수를 반 크기로 적어 담음(`tools/ocr/pack.py`). 앞뒤의 셈은 새로 씀(`src/ocr/`). 그림은 기기 밖으로 나가지 않음 |
| 글자 읽기 실행: [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) 1.31.1 | MIT, Copyright (c) Microsoft Corporation (원문 `public/ocr/NOTICES.txt`) | 위 모델을 돌림. `vendor/onnxruntime/`에 배포 파일을 그대로 둠(PC는 그래픽 가속 판, 휴대폰은 CPU 판. 주소 주석 한 줄만 뺌) |
| [rarfile](https://github.com/markokr/rarfile)의 시험 파일 | ISC (원문 `tests/fixtures/archive/rarfile-LICENSE.txt`) | RAR 시험에만 씀(배포물에는 들어가지 않음) |
| 윈도우 영상 재생기: [mpv](https://mpv.io) v0.42.0-321 (`libmpv-2.dll`, 안에 [FFmpeg](https://ffmpeg.org) N-131206) | mpv LGPL-2.1 이상, FFmpeg LGPL-3 이상 (원문과 소스 주소 `src-tauri/mpv/`, 설치본 안 `mpv/`) | 윈도우 앱의 영상 재생. 고치지 않은 파일을 따로 두고 실행 중에 읽는다. 다른 빌드로 바꿔 넣을 수 있음 |
| [libloading](https://github.com/nagisa/rust_libloading) 0.9 | ISC | 위 DLL 읽기 |
| [Vite](https://github.com/vitejs/vite) | MIT | 화면 빌드 도구 (배포물에는 들어가지 않음) |

[이음오피스](https://github.com/pblsketch/ieumoffice)(Apache-2.0)의 공개 설계 결정(수식 글꼴 대체, 변경 추적 문서 저장, 안전한 저장·복구 사본, 저장 때 미리보기)과 한컴 단축키 표(hancom-keys)를 참고해 두루두루 코드로 새로 썼습니다. 한글 엔진의 고침은 0.6.4부터 코드를 가져와 합쳤습니다(위 표). 이음오피스는 두루두루에 영감을 준 프로젝트이며, 두 프로젝트는 제휴나 보증 관계가 없습니다.

본 제품은 한글과컴퓨터의 한글 문서 파일(.hwp) 공개 문서를 참고하여 개발하였습니다.

"한글", "한컴", "HWP", "HWPX"는 주식회사 한글과컴퓨터의 등록 상표입니다. 두루두루는 한글과컴퓨터와 제휴, 후원, 승인 관계가 없는 독립적인 오픈소스 프로젝트입니다.
"Microsoft", "Windows", "Office"는 Microsoft Corporation의 상표이고, "Android", "Google Play"는 Google LLC의 상표입니다. 그 밖의 이름도 각 회사의 상표입니다. 두루두루의 탭형 도구 모음은 문서 프로그램에서 널리 쓰는 배치 방식을 따랐을 뿐, 다른 제품의 아이콘·화면 그림·이름을 쓰지 않습니다(도구 그림은 `src/ui/icons/`, 직접 그림).

"PDF로 변환"의 한글 방식은 사용자 PC에 이미 설치된 한글(ODT는 한컴 ODT 편집기)을 자동화(COM)로 부를 뿐이며, 한컴의 코드·타입 라이브러리·글꼴을 넣거나 재배포하지 않습니다.

## 글꼴

두루두루 설치 파일에는 한컴 글꼴을 넣지 않습니다. 대신 **두루두루 대체 글꼴**(OpenDuru Myeongjo 01–08, OpenDuru Gothic 01–09)을 넣습니다.
이 글꼴은 SIL Open Font License 1.1로 배포하는 새 글꼴로, 글자 모양은 나눔명조, Noto Serif KR, Noto Sans KR, Gothic A1, Pretendard의 것이고(글꼴마다의 바탕과 저작권은 `FONTLOG.txt`·`OFL.txt`),
글자마다 진행 폭만 정품 한글이 내보낸 PDF의 글자 배치(결과물)를 재어 맞췄습니다. 한컴 글꼴 파일이나 PDF 안의 글꼴 데이터는 열거나 쓰지 않았습니다.
라이선스 원문과 만든 과정은 `public/fonts/subst/OFL.txt`, `FONTLOG.txt`(설치본 안 `fonts/subst/`)에 있습니다. 문서에 적힌 한컴 글꼴 이름과 대체 글꼴의 대응은
`src/font-subst-map.json`에만 있고, 글꼴 파일 안 이름에는 한컴 이름을 쓰지 않았습니다. PC에 그 글꼴이 정말 있으면 대체 글꼴을 쓰지 않고, 설정에서 끌 수 있습니다.

문서의 글꼴은 PC에 설치된 글꼴을 먼저 쓰고, 없으면 사용자가 직접 고른 글꼴 파일이나 설정에서 켠 "내 글꼴 폴더"(사용자가 고른 폴더, 기본 꺼짐)의 글꼴을 그 창에서만 불러와 씁니다. 특정 프로그램의 설치 폴더를 스스로 찾지 않고, 글꼴 파일을 복사·저장·전송하지 않습니다. 함초롬 글꼴을 함께 배포하려면 한컴의 사용 조건(비상업 재배포만 허용)을 확인하고 MIT 코드와 따로 묶어야 합니다.
