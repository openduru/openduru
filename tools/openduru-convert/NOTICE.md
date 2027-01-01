# 고지 (NOTICE) — openduru-convert

openduru-convert(오픈두루 변환기)는 MIT 라이선스입니다. Copyright (c) 2026 OpenDuru contributors.
오픈두루(https://github.com/openduru/openduru)의 일부로, 오픈두루 앱과 같은 코드·엔진으로 HWP·HWPX를 PDF로 바꿉니다.

| 구성 요소 | 라이선스 | 용도 |
| --- | --- | --- |
| [rhwp (@rhwp/core)](https://github.com/edwardkim/rhwp) | MIT (포함된 Rust 크레이트 고지는 `THIRD_PARTY_LICENSES/`) | HWP·HWPX 읽기와 쪽 그리기. 오픈두루가 고친 빌드(`ENGINE-PATCHES.md`) |
| [pdf-lib](https://github.com/Hopding/pdf-lib) | MIT | PDF 합치기·책갈피·이미지 PDF |
| [Tauri 2](https://github.com/tauri-apps/tauri) | MIT 또는 Apache-2.0 | 보이지 않는 WebView2 창 |
| [windows-rs](https://github.com/microsoft/windows-rs), [webview2-com](https://github.com/wravery/webview2-rs) | MIT 또는 Apache-2.0 / MIT | WebView2 PrintToPdf |
| WebView2Loader.dll (Microsoft Edge WebView2 SDK) | Microsoft WebView2 SDK 라이선스(재배포 허용 파일) | WebView2 런타임 찾기·시작 (exe 옆에 함께 둠) |
| [hwp2pdf-plus](https://github.com/gomgom/hwp2pdf-plus) | MIT, Copyright (c) 2026 gomgom | 파일 모으기·저장 위치 규칙, 명령줄 모양·종료 코드(`src-tauri/src/files.rs`, `args.rs`) |

본 제품은 한글과컴퓨터의 한글 문서 파일(.hwp) 공개 문서를 참고하여 개발하였습니다.
"한글", "한컴", "HWP", "HWPX"는 주식회사 한글과컴퓨터의 등록 상표입니다. 오픈두루는 한글과컴퓨터와 제휴, 후원, 승인 관계가 없는 독립적인 오픈소스 프로젝트입니다.
이 프로그램은 한컴의 코드·글꼴을 넣지 않습니다. 문서의 글꼴은 PC에 설치된 글꼴을 먼저 쓰고, PC에 없는 한컴 글꼴은
**오픈두루 대체 글꼴**(OpenDuru Myeongjo 01–07, OpenDuru Gothic 01–08, SIL Open Font License 1.1)로 그립니다.
글자 모양은 Noto Serif KR(Copyright 2012 Google Inc.)·Gothic A1(© HanYang I&C Co.,Ltd.)의 것이고, 글자 폭만 정품 한글이 낸 PDF의 배치를 재어 맞췄습니다.
라이선스 원문과 만든 과정: `THIRD_PARTY_LICENSES/OpenDuru-fonts-OFL.txt`, `OpenDuru-fonts-FONTLOG.txt`. `--fonts system`이면 쓰지 않습니다.
광고·추적·네트워크 연결이 없습니다. 문서는 PC 밖으로 나가지 않습니다.
