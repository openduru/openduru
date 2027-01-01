# engines/ 제3자 구성 요소

두루두루 엔진 코드는 MIT. 아래 꾸러미는 crates.io에서 받아 쓰며, 배포할 때 각 라이선스 전문을 함께 넣는다.

| 꾸러미 | 판 | 라이선스 | 저장소 |
|---|---|---|---|
| rdocx (rdocx-html, rdocx-layout, rdocx-oxml) | 0.18.0 | MIT OR Apache-2.0 | https://github.com/tensorbee/rdocx |
| ↳ 함께 쓰는 oxml-* (chart, core, drawing, layout, media, opc, pdf, sml) | 0.16.0 | MIT OR Apache-2.0 | 위와 같음 |
| ↳ 고쳐 넣은 rdocx-oxml·rdocx-layout(0.18.0), oxml-layout(0.16.0) | + 두루두루 패치 | MIT OR Apache-2.0(원본 그대로) | engines/vendor/, 차이는 vendor/patches/, 설명은 vendor/PATCHES.md |
| rdocx에 든 글꼴(Carlito, Caladea, Liberation, Noto, Selawik, Gelasio) | | OFL-1.1 등(각 LICENSE-*) | 위 저장소 fonts/ |
| lopdf | 0.48.0 | MIT | https://github.com/J-F-Liu/lopdf |
| hayro (hayro-syntax, hayro-interpret 등) | 0.10.0 | MIT OR Apache-2.0 | https://github.com/LaurenzV/hayro |
| subsetter | 0.2.6 | MIT OR Apache-2.0 | https://github.com/typst/subsetter |
| png·weezl·zune-jpeg·jpeg-encoder(워드 엔진의 그림 손질: GIF·1비트 PNG 바꾸기, 그림 잘라내기) | 0.18.1·0.1.12·0.5.15·0.6.0 | MIT OR Apache-2.0(zune-jpeg는 OR Zlib도) | crates.io |
| ttf-parser·zip(글꼴 폭 맞추기·DOCX 손질) | 0.25·9 | MIT OR Apache-2.0 / MIT | crates.io |
| mimalloc(윈도우의 메모리 관리. Microsoft mimalloc을 묶은 것) | 0.1.52 | MIT | https://github.com/purpleprotocol/mimalloc_rust |
| skrifa | 0.50.0 | MIT OR Apache-2.0 | https://github.com/googlefonts/fontations |
| encoding_rs | 0.8 | (Apache-2.0 OR MIT) AND BSD-3-Clause | https://github.com/hsivonen/encoding_rs |

| betteroffice-pptx·betteroffice-xlsx와 딸린 꾸러미(파워포인트·엑셀 고치기) | 0.8.0 | Apache-2.0 | https://github.com/openooxml/betteroffice |
| ↳ 고쳐 넣은 betteroffice-pptx(-edit·-parse·-render), betteroffice-xlsx(-parse·-calc) | 0.8.0 + 두루두루 패치 | Apache-2.0(원본 그대로) | engines/vendor/, 차이는 vendor/patches/, 설명은 vendor/PATCHES.md |

참고만 하고 코드를 가져오지 않은 것: LibreOffice(MPL-2.0), ONLYOFFICE(AGPL-3.0), MuPDF(AGPL-3.0).
앞으로 jubarte(Apache-2.0)·docxide-pdf(Apache-2.0)에서 코드를 가져오면 이 표에 출처와 바꾼 내용을 적는다.
