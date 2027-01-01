# 오픈두루가 고친 rdocx 조각

워드(DOCX) 엔진은 [rdocx](https://crates.io/crates/rdocx) 0.18(MIT OR Apache-2.0)을 바탕으로 한다.
고쳐야 하는 크레이트만 `vendor/` 아래에 원본 그대로 복사하고, 루트 `Cargo.toml`의
`[patch.crates-io]`로 바꿔 끼운다. 원본 저작권·라이선스 표시는 각 크레이트의 `Cargo.toml`에 그대로 둔다.

- 원본과의 차이: `vendor/patches/<크레이트>.patch` (`tools/vendor-diff.sh`로 다시 만든다)
- 고친 곳은 코드에 `OPENDURU PATCH 00NN` 주석으로 표시한다.
- 규칙: 워드가 따르는 일반 규칙만 넣는다(문서 하나만을 위한 예외 금지). 고칠 때마다 시험 문서 183개를
  전후로 견주어 나빠진 문서가 없어야 한다. 정품 프로그램·글꼴 파일은 뜯어보지 않고, 워드가 만든 PDF
  결과만 보고 맞춘다(클린룸).

| 번호 | 크레이트 | 워드 규칙 | 확인한 문서 |
|---|---|---|---|
| 0001 | rdocx-oxml | 속성 없는 `<w:pgMar>` 안에 `<w:pgMar>`가 또 들어 있으면 워드는 안쪽 값으로 쪽 여백을 잡는다. | 학습지 19개: 첫 줄 77pt 어긋남 → 5pt |
| 0002 | rdocx-layout | 구역만 끝내는 빈 문단(필드 코드와 그 안의 탭만 있어도 빈 문단)은, 다음 구역이 같은 쪽에 이어지고(`continuous`) 쪽 크기·여백·단이 같으면 높이 0이다. 줄도, 문단 뒤 간격도 차지하지 않는다. | LO-tdf169986_bottomSpacing(117pt→0.3pt), LO-tdf92157(22.5pt→0.1pt), LO-fdo73596_RunInStyle(45pt→0.1pt) |
| 0003 | rdocx-layout | 문서 기본값·스타일·글자 어디에도 글자 크기가 없으면 워드는 10pt로 그린다(rdocx는 11pt). | 183개 중 94개 해당. LO-wDateValueFormat 줄 어긋남 → 0.1pt, 쪽 수 맞음 |
| 0004 | docx/src/normalize.rs | `<w:sz w:val="22"></w:sz>`처럼 사이가 빈 여닫는 꼴을 워드는 `<w:sz w:val="22"/>`와 똑같이 읽는다. rdocx 파서는 여러 속성에서 빈 꼴만 알아들어, 읽기 전에 패키지 XML을 빈 꼴로 바꾼다(사이에 공백이라도 있으면 그대로). | 사회자 대본: 글자 10pt로 잘못 그리던 것 → 워드와 같은 11pt |
| 0005 | docx/src/main.rs, font-map.json `_줄높이` | 워드는 동아시아 글꼴 한 줄을 글꼴 높이(hhea 위+아래)에 30%를 더해 잡는다(rdocx도 이 규칙을 따름). 그래서 대체 글꼴의 세로 값(hhea·OS/2)을 원래 글꼴 높이로 바꿔 등록한다. 워드 PDF에서 같은 문단 안 줄 간격을 재어 얻은 값: 맑은 고딕 1.333em, 굴림·굴림체·돋움·돋움체·바탕 1.0em, 나눔고딕 1.151em. | 쪽 수 맞는 문서 97→126, 거의 같은 쪽 76→105. 사회자 대본 기준선 0.1pt 안쪽 |
| 0006 | oxml-layout | 한글이 없는 글꼴(Arial·Calibri·宋体 등)로 쓴 한글을 워드는 바탕으로 그린다(시험 문서 23개에서 모두 그랬음). 호출 쪽이 `OpenDuru Korean Fallback` 가족으로 등록한 글꼴을 다른 어떤 글꼴보다 먼저 찾는다. odocx는 바탕 대체 글꼴을 이 이름으로 등록. | 일본 친구 편지 학습지 19개 |
| 0007 | docx/src/main.rs, docx/word-widths.json, font-map.json `_폭` | 대체 글꼴의 글자 전진 폭(hmtx)을 워드가 원래 글꼴로 찍은 폭으로 바꿔 등록한다(윤곽선은 그대로). 폭은 tools/word-widths.py로 워드 PDF에서 잰다. 맑은 고딕(굵게 포함)·바탕·바탕체·굴림·굴림체·돋움·돋움체·나눔고딕(굵게 포함). | 사회자 대본: 글자 폭 워드와 같음(한글 0.94em, 빈칸 0.28em) |
| 0008 | oxml-layout, rdocx-layout | 워드는 한글을 어절(빈칸) 단위로 줄을 바꾸고, 문단의 `w:wordWrap`이 꺼져 있을 때만(한글 단어 잘림 허용) 글자 단위로 바꾼다. 워드 PDF 줄 바꿈 333곳 중 꺼짐이 아닌 문단에서 낱말 가운데서 바꾼 곳은 2곳뿐, 꺼진 문단은 절반 이상이 낱말 가운데. 한글이 든 글자·숫자 덩어리 안의 줄 바꿈 자리를 지운다. | |
| 0009 | rdocx-oxml(theme), rdocx-layout, docx/src/main.rs | 테마 글꼴 `minorEastAsia`·`majorEastAsia`는 테마의 `a:ea` 글꼴, 비었으면 문서의 `w:themeFontLang/@w:eastAsia` 언어에 맞는 스크립트 글꼴(ko→Hang, ja→Jpan, zh→Hans/Hant)이다. rdocx는 이 둘을 읽지 못하고 라틴 글꼴로 대신했다. 언어가 없으면 한국어로 본다. | 52ddf05…: 한글이 바탕 대체로 그려지던 것 → 워드처럼 맑은 고딕 |
| 0010 | oxml-layout, rdocx-layout | 글자의 동아시아 글꼴에 그 글자가 없으면 워드는 같은 글자의 영문(`w:ascii`·`w:hAnsi`) 글꼴을 먼저 써 보고, 그래도 없을 때만 대체 글꼴로 간다(`w:eastAsia="Times New Roman"`, `w:ascii="Malgun Gothic"`인 한글은 맑은 고딕). | 52ddf05… 한글 135자 |
| 0011 | (없음) | 테두리 `w:val="none"`의 `w:space`를 문단 간격에 넣어 보았으나 문서마다 좋아지고 나빠짐이 섞여 되돌림. 번호만 비워 둠. | — |
| 0012 | rdocx-layout | `w:hint="eastAsia"`여도 7비트 글자(영문 기호·숫자·빈칸)는 워드가 `w:ascii` 글꼴로 그린다. | 12-3 Hidden Ninjas: `=`·`)`가 맑은 고딕으로 그려지던 것 → 워드처럼 Calibri |
| 0013 | docx/src/gif.rs, docx/src/normalize.rs | 워드는 문서 속 GIF 그림을 그리지만 rdocx의 PDF 출력은 GIF를 건너뛴다. 읽기 전에 GIF 첫 장면을 PNG로 바꾼다(공개 GIF89a 규격, 압축은 weezl). | 서식01·서식02·9c45b47·LO-FDO78292 그림이 나옴 |
| 0014 | oxml-layout(font), docx/src/main.rs | 호환 설정 `w:balanceSingleByteDoubleByteWidth`가 켜진 문서에서 워드는 동아시아 글꼴의 빈칸을 그 글꼴 한글 한 글자 폭의 절반으로 띄운다. 앞뒤가 모두 라틴 글자일 때는 글꼴 폭 그대로. 설정이 꺼진 문서는 늘 글꼴 폭(워드 PDF 182개에서 잼). | 사회자 대본 줄 일치 14%→88%, El Dorado 그림 사이 간격 |
| 0015 | rdocx-layout | `w:smallCaps` 글 조각에 대문자가 없으면(소문자·빈칸) 워드처럼 대문자로 바꾸고 크기를 반 포인트 단위로 내린 80%로(14→11pt, 11→8.5pt). | El Dorado 1~6 빈 밑줄 칸 폭 |
| 0016 | oxml-layout(line, font) | 0014가 켜진 문서에서 줄이 조금 넘치면 워드는 동아시아 글꼴의 라틴 낱말 사이 빈칸을 줄여 그 줄에 넣는다. 빈칸 폭의 4분의 1까지 줄일 수 있는 것으로 본다(맑은 고딕 0.352→0.32·0.25em, 돋움 0.334→0.27em 관측). | 9cc9eed(아주대 서식) 머리글 줄 일치 52%→93% |
| 0017 | rdocx-layout | 글자 폭 비율 `w:w`(장평)를 엔진이 읽기만 하고 쓰지 않았다. 워드처럼 글자 전진 폭에 곱한다(글자 모양 자체는 아직 그대로). | fa97ef2 공증 서식, 1c2f12d 쪽 수 2→1(워드와 같음) |
| 0018 | docx/src/vml.rs, docx/src/normalize.rs | 본문의 옛 VML 그림(`w:pict`·`w:object` 안 `v:shape`+`v:imagedata`)을 같은 뜻의 DrawingML 그림으로 바꿔 읽힌다. `position:absolute`면 떠 있는 그림(위치·기준·z-index·w10:wrap), 아니면 글자처럼. `mc:Fallback` 안과 글 상자는 그대로. | LO-tdf87569 그림 20개, 5e0978a 그림 1개가 나옴 |
| 0019 | rdocx-oxml(drawing), rdocx-layout(block, engine, paginator) | `wp:anchor/@layoutInCell`(없으면 켜짐)을 읽어, 표 칸 안의 떠 있는 그림은 쪽·여백 기준 가로 위치도 칸을 기준으로 잰다. | LO-tdf87569 그림 가로 위치가 워드와 같음 |
| 0020 | docx/src/gif.rs, docx/src/normalize.rs | 8비트가 아닌 PNG(1·2·4·16비트)를 8비트로 바꾼다. rdocx의 PDF 출력은 8비트 PNG만 그린다. | LO-fdo43573 흑백 그림 31개가 나옴 |
| 0021 | docx/src/tblprex.rs, docx/src/normalize.rs, docx/src/main.rs | 행 속성 예외(`w:tblPrEx`)의 표 테두리·칸 여백을 엔진이 읽기만 하고 쓰지 않았다. 워드처럼 그 행의 칸마다 빈 쪽을 채운다(첫 행 위=top, 아니면 insideH; 끝 행 아래=bottom, 아니면 insideH; 첫 칸 왼쪽=left, 아니면 insideV; 끝 칸 오른쪽=right, 아니면 insideV). 칸에 이미 있는 쪽은 그대로. | 1527abbf 첫 표 테두리가 나옴(선 위치 맞음 0.07→0.29) |
| 0022 | rdocx-layout(block, table) | 문단에 직접 준 테두리가 `val="none"`이어도 워드는 그 `w:space`를 본문 문단 위아래 간격으로 둔다(nil은 0). 보이지 않는 테두리만 가진 문단끼리는 들여쓰기가 달라도 한 묶음(맨 위·맨 아래에만). 표 칸 안은 0025가 정하고, 스타일에서 온 `none`·`nil` 테두리의 거리도 두지 않는다(styles.xml에서 0으로; d5441). | bd0af3 쪽 일치 0→1(줄 위치 맞음 0.05→0.82), ec58ea87 1→2, d81bb9f9 0→1 (스타일에서 온 거리를 0으로 하던 부분은 0078에서 없앰.) |
| 0023 | oxml-layout(line, font) | `balanceSingleByteDoubleByteWidth`가 켜진 문서에서 줄이 2화소(600dpi, 0.24pt) 안쪽으로 넘치면 워드는 끝 글자 간격을 화소 단위로 줄여 그 줄에 넣는다(워드 PDF: 80.16pt 글을 80.0pt 칸에 넣고 끝 두 글자를 0.12pt씩 당김). 꺼진 문서는 그대로 다음 줄(0.12pt로 모든 문서에 주면 LO-fdo68607이 나빠짐, 0.5pt면 사회자 대본이 나빠짐). | 1c2f12 표 칸 '학부생/석사과정' 한 줄, 쪽 수 맞음(2→1). 183개 중 나빠진 문서 0 |
| 0024 | oxml-layout(font), rdocx-layout(engine), docx/src/main.rs, docx/font-map.json `_평균폭` | 장평(`w:w`)을 워드처럼: 워드는 글꼴을 600dpi에서 평균 글자 폭 N화소(굵게를 흉내 내는 글꼴은 N+1)로 만들고 floor(N·w/100)화소로 줄이며, 글자 크기도 화소로 맞춘다(14pt→14.04). 그래서 휴먼명조 14pt 92%는 0.92가 아니라 54/59, 바탕 굵게 12pt 90%는 45/51. 평균 폭은 워드 PDF의 장평 글자 비율에서 거꾸로 잼(바탕·굴림·돋움·휴먼명조·휴먼고딕·HY헤드라인M·HY견고딕 0.5, 맑은 고딕 0.4635/굵게 0.49, 나눔고딕 0.4667, Times New Roman 0.401/0.427, Cambria 0.41, 한컴 고딕 0.39). 표에 없는 글꼴은 w% 그대로. 조각에 동아시아 글자가 있으면 동아시아 칸 글꼴, 없으면 라틴 칸 글꼴로 계산. | 1c2f12 픽셀 0.377→0.340. 장평 쓰는 16개 문서 중 나빠진 문서 0 |
| 0025 | (0078에서 없앰) | 0022와 함께 잘못 잰 규칙. 워드는 테두리가 스타일에서 왔는지 직접 준 것인지 가리지 않는다. 처음 적은 것: 표 칸 안 문단의 보이지 않는(`none`) 테두리 거리: 스타일에서 온 것은 워드가 칸 안에서 위아래 간격으로 두고(d5441 바탕글11 스타일 1pt+1pt, 표 행마다 2pt), 문단에 직접 준 것은 두지 않는다(ac5ff). 0022가 styles.xml에서 0으로 바꾸므로, 칸 안 문단에는 스타일의 원래 테두리를 직접 속성으로 옮겨 적고 직접 준 것은 거리를 0으로 한다(0022의 칸 안 예외를 대신함). | 183개: 거의 같은 쪽 182→184, d5441 줄 위치 맞음 64→138줄, 떨어진 문서 0 |
| 0026 | rdocx-layout(paginator) | 쪽 나누기(`w:br type=page`) 뒤에 빈 문단 끝만 남으면 워드는 그 빈 줄을 새 쪽에 두지 않는다(문단 표시가 나누기와 같은 줄). 선이 없는(none) 테두리만 가진 문단도 테두리 없는 문단처럼 본다. | 183개: 거의 같은 쪽 184→204, 좋아진 문서 13(서식02 같은 쪽 6→18, Directions-Flashcards 1→3), 떨어진 문서 3은 줄 위치가 워드 쪽으로 옮겨 가며 픽셀 점수만 내려감(LO-tdf166850 41pt→21pt 차이) |
| 0027 | oxml-layout(font), rdocx-layout(engine), docx/src/main.rs, docx/font-map.json `_자간두배` | `balanceSingleByteDoubleByteWidth`가 켜진 문서에서 워드는 바탕·굴림·돋움(·체)·궁서·HY·휴먼 글꼴의 전각 글자(한글·한자 등)에 자간(`w:spacing`)을 두 번 준다. 워드 PDF 12개 문서 실측: 휴먼명조 −0.3pt→글자 간격 −0.6, 굴림 −0.4→−0.84, HY중고딕 −0.45→−0.96, HY견고딕 −0.9→−1.8; 맑은 고딕·함초롬바탕은 한 번. 라틴 글자·빈칸은 한 번. | 183개: 쪽 수 같은 문서 141→143, 거의 같은 쪽 204→210, d5441 47→43쪽(워드 43), 떨어진 문서 0 |
| 0028 | rdocx-layout(paginator) | 이어지는(`continuous`) 구역이 앞 구역과 쪽 모양(여백 등)이 달라 새 쪽에서 시작할 때, 그 구역 첫 문단이 쪽 나누기 하나뿐이면 워드는 그 나누기를 앞 쪽에서 쓴 것으로 본다(빈 쪽 없음). | 서식01 26→25쪽(워드 25), 183개 중 떨어진 문서 0 |
| 0029 | rdocx-layout(engine), oxml-layout(font), docx/src/main.rs, docx/word-widths.json `cjk`, docx/font-map.json | 문단의 autoSpaceDE·autoSpaceDN이 켜져 있으면(기본값) 워드는 한글·가나·한자와 라틴 글자·숫자 사이에 동아시아 글자 크기의 4분의 1(600dpi 화소로 맞춤)을 띄운다(워드 PDF 50개 문서 실측, 스타일에서 끈 문서는 0). 동아시아 글꼴을 라틴 글꼴(Arial 등)로 지정해 한글을 대신 글꼴로 그리는 글자에는 두지 않는다(일본 친구 편지 학습지). 또 문서 글꼴 Migu 2M(PC에 없음)을 워드는 유고딕으로 그리므로 유고딕 글자 폭(가나·한자 1em, word-widths.json 새 키 `cjk`)과 줄 높이(1.29em)를 넣음. | 번역 결과 35→37쪽(워드 37) 같은 쪽 0→28; 183개 거의 같은 쪽 210→238 |
| 0038 | rdocx-layout(paginator) | 단이 하나인 구역에서는 워드가 단 나누기(`w:br type=column`)를 쪽 나누기로 쓴다. | LO-FDO77715 29→47쪽(워드 46), 183개 중 떨어진 문서 0 |
| 0030 | docx/src/fx.rs, docx/src/normalize.rs | 묶음 도형의 `a:chExt`가 0이면(폭이나 높이) 워드는 자식을 배율 1로 제자리에 그린다(워드 PDF에서 확인). rdocx 쪽 변환 계산은 0으로 나누므로 `a:ext` 값으로 바꿔 둔다. | LO-tdf154478·tdf154481 글 상자 16개 위치 |
| 0031 | docx/src/fx.rs, docx/src/normalize.rs | rdocx는 떠 있는 묶음 도형(`wpg:wgp`)을 도형 하나로 보고 한 실행(run)에 떠 있는 그림 하나만 그린다. 묶음을 풀어 자식(`wps:wsp`·`pic:pic`·중첩 묶음)마다 쪽 위치를 계산한 떠 있는 그림을 저마다의 실행에 둔다. 글 감싸기가 있으면 보이지 않는 같은 크기 상자가 감싸기를 맡는다. `mc:AlternateContent`는 Choice 쪽을 풀고 Fallback을 버린다. 회전·뒤집힌 묶음, 정렬(align) 위치, 캔버스·표 틀 자식은 그대로 둔다. | 6-9 Global 그림·도형이 나옴(줄 일치 0.10→0.68) |
| 0032 | rdocx-layout(block, engine, paginator) | 글 상자 글이 `wps:bodyPr`의 안쪽 여백(lIns·tIns·rIns·bIns, 기본 7.2/3.6pt)과 세로 맞춤(anchor t·ctr·b)을 따르고, 상자 안쪽을 넘친 글은 워드처럼 잘려 안 보인다. | LO-tdf154478 빈 상자(워드 PDF에서 글이 안 보임) |
| 0033 | docx/src/fx.rs, docx/src/normalize.rs | 도형 속성에 채움·선이 없으면 `wps:style`의 fillRef·lnRef(색과 테마 선 굵기, schemeClr·sysClr·tint·shade·lumMod/lumOff)를 풀어 도형 속성에 적는다. rdocx는 스타일 참조를 읽지 않는다. | El Dorado 1~5 같은 쪽 0→1, Directions 바탕색 |
| 0034 | rdocx-layout(openduru_geom, block, engine, paginator) | 사각형·선이 아닌 도형(사용자 모양 `a:custGeom` 경로, roundRect·ellipse·triangle·diamond·parallelogram 등)을 그 경로로 채우고 긋는다(ECMA-376 정의, 뒤집기 반영). rdocx는 이 몸체를 그리지 않았다. | Directions-Flashcards 둥근 카드(픽셀 차 0.84→0.36) |
| 0035 | rdocx-layout(paginator) | 0019(표 칸 안 그림은 칸 기준)를 머리말·꼬리말 문단에는 쓰지 않는다. 칸이 아닌데 layoutInCell(기본값 켜짐) 때문에 쪽 기준 그림이 여백만큼 밀렸다. | Directions 머리말 배경이 쪽 왼쪽 끝부터 |
| 0036 | docx/src/crop.rs, docx/src/normalize.rs, docx/Cargo.toml | 그림 자르기 `a:srcRect`(l·t·r·b; 음수는 둘레를 빈칸으로 늘림 — PNG는 투명, JPEG는 흰색)를 반영해, 잘라 낸 그림을 새 미디어 파일·관계로 더하고 그 그림을 가리키게 한다(원본은 그대로). PNG는 PNG, JPEG는 JPEG(품질 92)로. 이미 Cargo.lock에 있던 zune-jpeg·jpeg-encoder를 씀. | kpop·El Dorado 6·12-3 사람 그림이 워드처럼 잘림 |
| 0037 | docx/src/crop.rs | 그림 효과 흑백 2단계 `a:blip/a:biLevel thresh`: 밝기(0.299R+0.587G+0.114B)가 문턱 이상이면 흰색, 아니면 검정. 0036과 같은 방식으로 새 그림을 만든다(알파는 그대로). | 6-9 Global 픽셀 차 0.437→0.053, kpop 제목 그림이 워드처럼 검정 |
| 0040 | docx/font-map.json `_줄높이` | 컴퓨터에 없어 대체 글꼴로 그리는 한국어 글꼴의 한 줄 높이를 워드 PDF에서 재어 넣음: 휴먼명조·휴먼고딕 1.05, 함초롬바탕(HCR Batang) 1.293, 함초롬돋움(HCR Dotum) 1.318, 바탕체 1.0 em. 같은 조건(한 줄 간격, 20pt)으로 오픈두루 줄 간격을 재고 워드/오픈두루 비율을 곱해 구함. 라틴 글꼴(Arial Narrow·Nirmala UI·Georgia)은 엔진 내장 대체 글꼴이라 이 표로는 못 바꿔 뺌. | 183개: 쪽 수 같은 문서 137→140, 거의 같은 쪽 177→182 |
| 0041 | docx/src/normalize.rs | 스타일 부분(`word/styles.xml`)이 없는 문서는 워드(한국어판)가 기본 글자를 맑은 고딕 11pt로 둔다. 그 기본값만 담은 스타일 부분을 넣는다(ascii·hAnsi·cs만; eastAsia는 비워 한국어 대체 글꼴은 그대로). 관계·콘텐츠 형식도 더함. | 일본 친구 편지 학습지 10여 개 첫 쪽 밀림 −6~−10pt → 0 |
| 0042 | rdocx-layout(paginator) | (보류했다가 0071과 함께 켬) 칸 세로 가운데·아래 맞춤에서 남는 높이를 칸 위·아래 여백을 둘 다 빼고 잰다(rdocx는 아래 여백을 빼지 않아 가운데 맞춤 글이 아래 여백의 절반만큼 내려갔다). El Dorado 머리말 제목 +2.9pt → 0. 켜면 굴림·함초롬바탕 칸의 줄 기준선 차이(옛 실수가 가려 옴)가 드러나 7개 문서가 0.5~2pt 나빠져, 그 기준선을 먼저 맞춘 뒤 켠다. | El Dorado 1~6 머리말 |
| 0043 | rdocx-layout(convert) | 그림과 빈칸만 있는 줄에서 그림이 글보다 크면 워드는 줄 간격 배수(`auto`)의 덧높이를 더하지 않는다. 그림만 있는 줄은 지금처럼 문단 표시 높이로 더한다(서식02·LO-fdo43573이 그 증거). | El Dorado 1~6 줄 일치 0.14→1.0, 픽셀 차 0.08~0.25→0.01 |
| 0044 | rdocx-layout(paginator) | 본문에서 글이 비켜 가는(`wrap≠none`) 그림이 문단·줄 기준 음수 오프셋 때문에 위 여백보다 위로 가면 워드는 위 여백에 붙인다(글도 그만큼 내려감). 비켜 가지 않는 그림은 그대로(2d3949). 호환 모드 15 미만의 문서도 그대로 둔다(문서 4개로 확인, 2026-12-23). | 3cce370 첫 쪽 −30pt → 1pt 안, 같은 쪽 1→2 |
| 0045 | rdocx-layout(convert) | '최소'(`atLeast`) 줄 간격이 더하는 높이를 워드는 글 위에 둔다(기준선이 내려감). 처음에는 0042와 함께 보류했다가, 0053에서 줄 높이를 다시 재어 확인하고 켰다. | LO-tdf159032 표 제목 0.1pt 안 |
| 0046 | rdocx-layout(table) | (0071로 바뀜. 시험 변수는 없앰) 처음 잰 것: 워드는 trHeight가 정한 행(최소 높이+칸 위아래 여백)에 행 사이 테두리 두께를 따로 더한다(rdocx는 둘째 행부터 칸 여백이 테두리를 흡수한다고 봄). 행 사이 테두리 높이는 아래 행의 위 테두리로 잰다(위 행의 굵은 아래 테두리와 겹쳐도). 0042와 함께 켜면 c566e74e·d3a61610·45c3f4ce·ec58ea87·4ba8ffbc 등 칸 줄이 워드에 2pt 안으로 붙지만, 183개 중 4~6개(4. 2024 추천서·ab13223b·c167135d·d5441da 쪽 수)가 나빠져 아직 기본으로 켜지 않음. | c566e74e 2pt 안 줄 29→83/83, 4ba8ffbc 217/219 |
| 0047 | docx/src/glyphs.rs, docx/src/lib.rs, docx/word-widths.json, docx/font-map.json, tools/word-width-docs.py, tools/word-width-table.py | 대체 글꼴 폭 표를 글꼴마다 약 1만 7천 자(KS X 1001, 한글 음절 전체, 라틴·기호)로 다시 재고 궁서·궁서체·새굴림을 더함(0007의 표는 시험 문서에 나온 글자만 있었다). 대체 글꼴에 없는 묶음 빈칸·전각 빈칸·– — •은 직접 그려 넣는다: 글자 하나가 없으면 그 글 조각이 통째로 다른 글꼴로 넘어가기 때문. | 대체 글꼴만 쓸 때 거의 같은 쪽 244→250/701, 좋아진 문서 6·나빠진 문서 1 |
| 0048 | docx/src/installed.rs, docx/src/lib.rs, oxml-layout(font, line), rdocx-layout(engine) | 깔린 글꼴을 쓸 때 글꼴 고르기를 워드처럼. (1) 글 하나에 글꼴 하나가 아니라 글자마다 제 자리(w:ascii·hAnsi·eastAsia) 글꼴로 그린다: 한글 사이의 마침표·괄호·빈칸·숫자는 라틴 자리 글꼴. (2) 제 글꼴에 없는 글자는 글자마다 한글 대체 글꼴 → 새굴림 → MS 명조 → Microsoft YaHei → Segoe UI Symbol 차례로 찾는다(무료 대체 글꼴로 그리는 글은 빼고, 워드 PDF에 나온 글꼴과 글자 목록이 이 차례와 맞음). (3) 글꼴 이름은 이름표 1번으로 찾는다(`Arial Narrow`, `KoPub바탕체 Medium`). (4) 깔려 있지 않은 이름은 문서 글꼴 표의 `w:altName`, 없으면 폭이 같은 복제 글꼴의 원본(Liberation Sans → Arial 등), 모르는 라틴 이름은 Calibri로. (5) ttf-parser 0.25는 글리프 번호가 32768 이상인 글자를 없다고 하므로(바탕의 `一`·`日`·`私` 등) 그때는 글자표를 직접 읽는다. (6) 줄이 0.24pt 안쪽으로 넘칠 때 봐주는 0023을, 끊는 자리가 한글·한자·가나면 모든 문서에(서식01: 0.134pt 넘친 줄을 워드가 한 줄에 둠). | 일본어 편지 두 개의 □가 없어지고 글자마다 워드와 같은 글꼴. 깔린 글꼴을 쓸 때 거의 같은 쪽 298→319/701, 좋아진 문서 14. **나빠진 문서 3**: ab13223b(첫 쪽은 줄 위치가 가까워졌으나, 넘어가야 할 끝 줄 하나가 첫 쪽에 남음), d5441da(43→42쪽), 서식01(본문 줄은 0.1pt 안으로 맞지만 구역·쪽 나누기만 든 빈 문단이 넘쳐 빈 쪽이 생김 25→28쪽). 셋 다 예전에 다른 글꼴의 줄 높이로 우연히 맞던 것 |
| 0049 | docx/src/lib.rs | PC에 없는 글꼴을 워드는 문서 글꼴 표(`word/fontTable.xml`)의 `w:charset`과 `w:family`로 대신한다(글꼴 표 366조합을 워드 PDF로 잼). 80→유고딕, 81→roman이면 바탕·아니면 맑은 고딕, 86→SimSun/Microsoft YaHei, 88→PMingLiU/Microsoft JhengHei, 그 밖은 roman이면 Cambria·아니면 Calibri. 항목이 없으면 한글 이름은 바탕, 라틴 이름은 Cambria. 기호 글꼴(02)은 바꾸지 않는다. 몇 글꼴은 표와 상관없이 이름으로 정한다(Arial Unicode MS·Liberation Sans·Helvetica Neue→Arial, Myriad Pro·Lucida Grande·Droid Sans→Segoe UI, Liberation Serif→Times New Roman, DejaVu Sans→Verdana, Futura→Century Gothic). | 새 시험 묶음에서 글 폭이 통째로 다르던 문서들 |
| 0050 | oxml-layout(font) | 워드는 한중일 글꼴의 한 줄을 usWinAscent+usWinDescent의 1.3배로 잡는다(hhea가 아님). 두 값이 다른 글꼴에서만 차이가 난다. | 깔린 글꼴로 그릴 때 줄 높이 |
| 0051 | rdocx-layout(engine) | 글자 격자 `w:docGrid/@w:charSpace`의 단위는 4096분의 1pt다. 엔진은 다른 단위로 읽어 글자 간격이 어긋났다. | linesAndChars 격자 문서 |
| 0052 | rdocx-layout(convert, engine), oxml-layout(font), docx/src/lib.rs | 줄 격자(`w:docGrid` lines·linesAndChars)를 워드처럼. 한 줄은 글 높이를 덮는 격자 수만큼(올림) 차지하고 글은 그 가운데에 놓인다. 배수 간격은 글 높이가 아니라 격자 간격에 곱한다. '최소'는 격자로 정한 높이와 견줘 큰 쪽, '고정'은 격자를 타지 않는다. 표 칸은 호환 설정 `w:adjustLineHeightInTable`이 켜졌을 때만 줄 격자를 쓰고(글자 격자는 늘), 글 상자는 쓰고, 머리말·꼬리말은 쓰지 않는다. 만든 문서 71가지와 162가지를 워드와 견주어 71·156가지가 0.2pt 안(나머지는 0055와 격자 경계 한 줄). | 일본어 문서 대부분. 0049~0053: 거의 같은 쪽 111→177/464 |
| 0053 | rdocx-layout(convert) | '고정' 줄의 기준선은 글꼴과 상관없이 줄 높이의 80% 자리다. 1보다 작은 배수 간격은 글 위쪽을 줄인다. '최소'가 더하는 높이는 글 위(0045를 켬). | 같음 |
| 0054 | rdocx-layout(engine) | 루비(`w:ruby`)가 든 줄의 높이는 `w:hpsRaise`에 루비 글꼴의 줄 위쪽 높이(0050의 여백 포함)를 더한 값이다. | 루비가 든 문서 12개. 0054·0055: 177→191쪽 |
| 0055 | oxml-layout(font) | Calibri·Constantia·Candara·Corbel도 기준선은 usWinAscent로 잡는다. 따로 두었던 hhea 비율을 없앴다. | Calibri 20pt 격자 줄 |
| 0056 | oxml-layout(east_asian, line, font), rdocx-layout(convert, engine, paginator) | 양끝 맞춤 문단에서 `w:overflowPunct`가 켜져 있으면(기본값) 줄 끝의 닫는 부호 하나가 오른쪽 여백 밖으로 나간다. 둘은 나가지 않는다. 나갈 수 있는 부호는 동아시아 언어마다 다르다(일본어 `、。，．）」』】］｝’”,.`, 한국어는 `.,)!?」』〉》】〕］｝）’”:;]}%` 와 전각 짝). 작은 가나와 `ー‐–…‥`는 줄 머리에 올 수 있다. 부호 104가지를 호환 모드·맞춤별로 잼. | 0056·0057: 191→207쪽 |
| 0057 | oxml-layout(east_asian), rdocx-layout(paginator), docx/src/lib.rs | 양끝 맞춤에서 남는 폭을 나누는 자리. 빈칸이 있으면 빈칸만, 없으면 한자·가나 이웃 사이만 벌린다. 한글만 있고 빈칸이 없는 줄은 벌리지 않는다. 호환 모드 15 미만의 한글 없는 일본어·중국어 줄은 모든 글자 사이를 고르게 벌린다. | 같음 |
| 0058 | rdocx-layout(engine), oxml-layout(line) | (1) 문단에 직접 적은 `w:kinsoku`·`w:wordWrap`·`w:overflowPunct`·`w:topLinePunct`·`w:autoSpaceDE`·`w:autoSpaceDN`·`w:snapToGrid`를 합치지 않고 버리고 있었다. (2) 기본 문단 스타일(`w:default="1"`)이 없는 문서는 워드가 한글을 글자 단위로 끊는다(스타일·설정 유무 27가지로 확인). (3) 글자 단위로 끊는 낱말 가운데에서는 0016의 빈칸 줄이기를 하지 않는다. | 183개: 거의 같은 쪽 321→346/701 |
| 0059 | oxml-layout(line) | 한 줄보다 긴 낱말은 줄을 넘치게 두지 않고 글자 사이에서 끊는다. 한자·가나·전각 글자가 든 묶음은 이미 글자 사이에서 끊기므로 그대로 둔다. | 좁은 표 칸의 긴 주소·한글 덩어리 |
| 0060 | rdocx-layout(engine) | 전각 문장 부호 둘이 붙으면 앞 부호의 폭이 반 칸이 된다. 괄호는 모든 언어가 같고 쉼표·마침표·쌍점은 언어마다 다르다(일본어 `、。，．`·`・：；`, 한국어 `，．`·`：；`, 중국어 간체·번체도 따로). 언어마다 324쌍을 잼. `w:characterSpacingControl`과는 무관하고, `w:noPunctuationKerning`이 켜진 문서는 줄이지 않는다. | 일본어 줄 바꿈. 0049~0060을 모두 넣은 결과: 새 묶음 111→212/464쪽, 줄 일치 0.323→0.542, 예전 묶음 319→345/701쪽, 0.508→0.590 |
| 0061 | docx/src/vmlshape.rs, docx/src/vml.rs, docx/src/normalize.rs | 옛 도형(VML `v:shape`·`v:rect`·`v:roundrect`·`v:oval`·`v:line`·`v:group`)을 읽기 전에 DrawingML 도형으로 바꾼다: 도형 틀의 경로와 수식, 채움·선, 글 상자와 안쪽 여백, 돌리기·뒤집기, 감싸기, 정렬. 묶음은 낱개로 풀고, 세로 글은 90도 돌린 투명한 글 상자로 놓는다. 그림의 자르기(`crop…`)·흑백(`grayscale`)·투명색(`chromakey`)도 옮긴다. | 띄운 개체가 많은 문서. 0061~0063: 새 묶음 212→220/464쪽, 줄 일치 0.542→0.585 |
| 0062 | docx/src/vmlshape.rs, rdocx-layout(engine) | 워드아트(`v:textpath`)를 글꼴 윤곽으로 그린다. 글자처럼 놓인 도형도 사각형이 아니면 0034의 경로로 채우고 긋는다. | 같음 |
| 0063 | docx/src/crop.rs | 색 성분이 하나뿐인 JPEG를 RGB로 바꾼다. 회색조(`a:grayscl`)는 밝기만 남긴다. | 흑백 그림이 빠지거나 색으로 나오던 것 |
| 0064 | rdocx-layout(block, engine, paginator) | 띄운 개체를 문서 차례가 아니라 겹침 순서(`relativeHeight`)대로 쌓는다. 표 칸 안과 머리말·꼬리말은 아직 문서 차례. | 상자가 그림을 덮던 문서. 0044의 조건 바꿈까지: 220→227쪽 |
| 0065 | docx/src/crop.rs | 한 색을 투명하게(`a:clrChange`). 투명해야 하므로 JPEG도 PNG로 쓴다. | 그림의 흰 바탕이 옆 글을 가리던 것 |
| 0066 | rdocx-layout(paginator) | 배분 정렬(`w:jc="distribute"`)은 마지막 줄까지 모든 글자 사이를 고르게 벌린다. | 낱말 찾기 표. 0065·0066: 227→229쪽, 예전 묶음 줄 일치 0.591→0.593 |
| 0067 | rdocx-layout(paginator) | '정확히' 높이의 표 행이 잘라 내는 것은 글뿐이다. 띄운 그림·도형은 칸 밖까지 그대로 보인다. | 다음 행으로 내려간 그림이 사라지던 것 |
| 0068 | oxml-layout(east_asian, line), rdocx-layout(engine), docx/src/lib.rs | `w:characterSpacingControl`이 compressPunctuation이면 넘치는 줄의 전각 부호를 줄여 글자를 더 넣는다. 줄이는 폭은 한 줄에 반 글자까지 고르게(호환 15는 양쪽 맞춤만, 0.83글자까지). 줄 끝의 닫는 부호는 먼저 반 칸이 되고, 그래도 넘치면 밖에 걸친다(0056). | 일본어 문서 |
| 0069 | docx/src/mathfix.rs | 수식의 함수(`m:func`)·막대·상자·묶음 부호·여러 줄 식을 엔진이 통째로 빼고 있었다. 읽기 전에 엔진이 아는 꼴로 다시 적는다. 상자의 테두리와 가로 중괄호는 아직 그리지 않는다. | log·sin이 사라지던 문서 |
| 0070 | docx/src/hidden.rs | 문단 표시가 숨김(`w:vanish`)인 빈 문단은 뒤에 문단이나 표가 이어지면 자리를 차지하지 않는다. | 표 사이의 숨긴 문단 |
| 0071 | rdocx-layout(table) | 표 행 높이. 한 행의 칸은 가장 큰 위·아래 여백을 함께 쓴다. 최소 높이 행은 적힌 높이+위아래 여백+위 테두리, 고정 행은 적힌 높이+아래 여백이다. 윗행의 아래 테두리는 아랫행의 위 여백이 빨아들인다. 겹선은 종류마다 두께가 다르다. 세로 합침 안에서는 칸이 직접 받은 테두리만 센다. | 표가 든 문서 전반 |
| 0072 | oxml-layout(line), rdocx-layout(engine) | 호환 15의 양쪽 맞춤 문단은 낱말 사이를 1/4까지 좁혀 낱말 하나를 더 넣는다. | 영어·한국어 본문 |
| 0073 | rdocx-layout(paginator) | `w:doNotExpandShiftReturn`이면 줄 바꿈으로 끝난 줄을 양끝으로 벌리지 않는다. | 시험 묶음 215개가 이 설정 |
| 0074 | rdocx-layout(paginator, block, convert) | 띄운 표·그림 둘레의 글. 옆자리가 18.5pt 이하이거나 첫 낱말이 안 들어가면 그 줄이 개체 아래로 내려간다. 밀린 문단은 앞 간격을 다시 가진다. 이어진 띄운 표는 겹치지 않고 쌓인다. 띄운 표는 첫 행이 안 들어갈 때만 통째로 넘기고 아니면 행에서 나눈다. 나뉜 행은 양쪽 모두 가로선을 그린다. | 띄운 표가 겹치던 문서. 호환 12·14·15에서 0.6pt 안 |
| 0075 | rdocx-layout(engine, paginator) | 첫 글자 장식(`w:dropCap="drop"`)을 틀로 다뤄 글이 옆으로 흐른다. `margin`은 아직. | 같음 |
| 0076 | oxml-layout(line) | 글자처럼 놓인 그림·도형의 앞뒤에서 줄을 바꿀 수 있다(수식과 닫는 부호 앞은 아님). | 나란한 그림이 종이 밖으로 나가 안 보이던 것 |
| 0077 | rdocx-layout(paginator) | 쪽을 넘는 세로 합침 칸은 쪽 끝에서 자르고, 남은 글을 다음 쪽의 그 칸에서 이어 놓는다. 합침 칸 때문에 늘어난 마지막 행은 남은 글만큼 다시 재고, 쪽 끝에서 나뉜다. | 쪽 밖으로 나가 안 보이던 글. 여섯 가지가 워드와 같음 |
| 0078 | rdocx-layout(convert), docx/src/tblprex.rs, docx/src/normalize.rs | 빈칸(반각·전각)의 글자 크기는 줄 높이에 들지 않는다. 빈칸만 있는 마지막 줄은 문단 부호의 높이다. 줄 바꿈 없는 빈칸(U+00A0)은 글자로 센다. 이것을 몰라 잘못 넣었던 0022·0025의 '스타일에서 온 테두리' 규칙을 없앴다. | 빈칸 크기를 바꿔 잰 21가지 가운데 줄 바꿈 부호 크기가 다른 2가지만 다름 |
| 0079 | rdocx-layout(paginator) | 쪽을 넘어 나뉜 행은 앞뒤 조각 모두 칸 여백과 가로 테두리를 갖는다. 마지막 줄 뒤에 아래 여백·테두리·문단 뒤 간격이 들어가지 않으면 그 줄을 넘긴다. 닫는 테두리가 안 들어가는 행도 넘긴다(세로 합침 아래의 행은 빼고). 남은 조각도 최소 높이를 다시 요구한다. | 쪽을 넘는 표. 0078~0080: 284→298쪽, 404→435쪽 |
| 0080 | rdocx-layout(engine) | 문단 부호에 걸린 글자 스타일(`w:rStyle`)을 읽는다. | 빈 문단의 높이 |
| 0081 | rdocx-layout(openduru_geom, block, engine, paginator), docx/src/vmlshape.rs | 선과 연결선(곧은 것·꺾인 것·굽은 것), 점선 열 가지, 화살촉 다섯 가지(`a:prstDash`·`a:headEnd`·`a:tailEnd`, `v:stroke`의 `dashstyle`·`startarrow`·`endarrow`)를 그린다. 화살촉은 굵기 2pt까지는 2pt로 보고 그 2·3·5배, 열린 화살은 30도로 벌린 두 획. | DrawingML 선이 아예 안 나오던 것. 36가지를 워드 PDF와 견줌 |
| 0082 | rdocx-layout(paginator) | 표 칸·머리말 안에서도 한 문단에 매인 개체끼리는 겹침 순서대로 그린다. | 0064의 나머지 |
| 0083 | docx/src/fx.rs | 도형 속성에 바로 적힌 테마 색(`a:schemeClr`)을 풀어 적는다. | 테두리만 있는 체크 상자·둥근 상자가 안 보이던 것 |
| 0084 | rdocx-layout(paginator) | 글 상자 안에 글자처럼 놓인 도형·워드아트·수식도 상자를 따라 옮긴다. | 쪽 왼쪽 위에 놓이거나 상자에 잘려 안 보이던 것 |
| 0085 | rdocx-layout(table, paginator) | 호환 모드 15 미만에서 띄운 표의 가로 자리는 테두리가 아니라 첫 칸의 글이 맞춘다. 쪽 끝에서 나뉠 때는 그 쪽에 들어가는 행까지만 둔다. | 띄운 표의 자리·기준·높이를 바꿔 잰 문서. 0086과 함께 |
| 0086 | rdocx-layout(paginator) | 띄운 표끼리는 겹치지 않는다. 같은 자리의 이웃 표는 이어 붙고, 들어가지 않는 표는 다음 쪽으로 간다. | 같음 |
| 0087 | oxml-layout(line) | 낱말 가운데에서 글자 묶음(run)이 바뀌어도 거기서 줄을 바꾸지 않는다. | 굵게·언어·`w:hint`로 나뉜 낱말 |
| 0088 | oxml-layout(line, font) | 한글·한자·가나가 없는 낱말은 빈칸과 줄표 뒤에서만 끊는다. `/`, `…`, 닫는 부호 뒤에서는 끊지 않는다. 긴 줄표(—)는 낱말 끝에서도 앞 낱말에 붙어 다닌다. | 부호 하나하나를 넣고 폭을 바꿔 잰 문서 |
| 0089 | rdocx-layout(paginator) | 세로로 합친 칸이 든 행도 쪽 끝에서 나눈다. 다음 쪽에 남은 글은 칸의 세로 정렬과 상관없이 위에서 시작한다. | 합친 칸 19가지 |
| 0090 | rdocx-layout(paginator, table) | 외톨이 줄 막기가 켜진 세 줄 문단은 나누지 않고, 꺼지면 두 줄도 나눈다. 호환 모드 15 미만의 표 칸에는 외톨이 줄 막기가 없다. 띄운 개체에 밀린 문단도 쪽 나누기 뒤의 빈 줄을 새 쪽에 두지 않는다. | 줄 수·설정을 바꿔 잰 문서가 두 호환 모드에서 모두 같음 |
| 0091 | rdocx-layout(paginator) | 본문 영역 아래에 있는 틀(바닥글의 쪽 번호)은 본문 줄을 밀지 않는다. | 마지막 줄이 넘어가던 것 |
| 0092 | rdocx-layout(openduru_numbers, style_resolver), docx/src/lib.rs | 번호 모양을 모두 그린다(가나다·ㄱㄴㄷ·①·일이삼·하나둘·あいう·한자·키릴·아랍·히브리·태국 문자 등). 27번째 글자 번호는 `aa`다. | 번호 모양 전부를 넣은 문서. 안 되는 것은 아래 표 |
| 0093 | docx/src/normalize.rs | `w:smartTag`·`w:customXml`은 껍데기만 벗긴다. | 안에 든 글이 통째로 사라지던 것 |
| 0094 | rdocx-layout(paginator) | 표 안의 각주도 쪽 아래에 놓는다. 한 줄에 각주가 있으면 그 줄의 마지막 각주만 다음 쪽으로 나뉘고, 넘어온 각주가 먼저 온다. 구분선은 문서가 정한 높이만 차지한다. | 각주 표 안팎·긴 각주·여러 개 |
| 0095 | rdocx-layout(paginator) | 칸 안의 표가 쪽을 넘으면 그 표의 행에서, 필요하면 행 안에서 나눈다. 한 쪽보다 큰 행은 '나누지 않음'이어도 나눈다. | 표 한 칸에 문서 전체가 든 이력서: 첫 쪽 뒤의 글이 사라지던 것 |
| 0096 | oxml-layout(line), rdocx-layout(paginator) | 탭을 채우는 점·선은 빈틈없이 잇는다. 첫 점은 쪽 왼쪽 끝에서 글자 폭의 배수인 자리에 놓여 줄마다 자리가 맞는다. | 목차 4개, 점 간격과 첫 점 자리 |
| 0097 | docx/src/smallcaps.rs, docx/src/normalize.rs | 작은 대문자는 소문자와 빈칸만 작게 찍는다. 대문자·숫자·문장 부호는 제 크기다. 스타일에서 온 것도 같다. | LO-FDO77715 목차. 대문자가 섞이면 아무 일도 없던 것(0015의 나머지) |
| 0098 | docx/src/eqfield.rs, docx/src/normalize.rs | '원 문자'(`eq \o\ac(○,1)`)를 같은 뜻의 원 문자로 그린다. 크기는 워드보다 조금 크다. | 빈 괄호로 보이던 것 |
| 0099 | docx/src/normalize.rs | `a14:hiddenFill`·`hiddenLine`은 껐던 모양의 기록이라 그리지 않는다. | 채움 없는 글 상자가 색칠되던 것 |
| 0100 | oxml-layout(line, font) | 하이픈 뒤에서는 빼기표(-5)라도 끊는다. | 하이픈 앞뒤 글자 15가지 |
| 0101 | rdocx-layout(engine, lib) | 원본 문단에 적어 둔 번호(`odp`)와 그 문단의 글을 배치 결과에 싣는다. 머리말·꼬리말·각주·글상자도 준다. 그리는 모양은 바뀌지 않는다. | 시험 묶음 356개에서 원본 글자의 99.05%가 제자리와 이어짐(`odocx trace`) |
| 0102 | oxml-layout(font, lib) | 글꼴을 한 번만 담아 두고 이름표로 넘긴다. 다시 배치할 때마다 글꼴 수십 MB를 복사하고 견주지 않는다. 고치는 중에만 쓴다. | 글자 하나 칠 때의 시간 |
| 0103 | rdocx-layout(lib) | 앞 배치의 문단·표를 다음 배치가 다시 쓴다. 이어 써도 되는지는 원래 엔진이 스스로 견준다. 고치는 중에만 쓴다. | 글자 하나 칠 때의 시간 |
| 0104 | oxml-layout(east_asian), rdocx-layout(engine, paginator) | 고치는 중에는 줄마다 빈 자리 표시를 끼워 빈 문단과 줄 높이를 알게 한다. 그리기 전에 걷어 낸다. 떠 있는 것을 피해 다시 나눈 줄에도 넣는다. | 빈 줄의 커서 자리. 표시를 끈 그림은 0101과 같음 |
| 0105 | rdocx-layout(paginator) | 고치는 중에는 표 칸마다 그 자리를 적은 빈 표시를 끼운다. 그리기 전에 걷어 낸다. | 표 선을 끌 때와 칸을 고를 때의 자리. 그리는 모양은 바뀌지 않는다 |
| 0106 | rdocx-layout(block, engine, lib, paginator) | 요소 하나를 바꿀 때마다 쪽 전체를 다시 살피고 베끼던 것을 바뀐 데만 옮긴다. 책갈피는 문서를 한 번만 훑어 이름마다 찾는다. 각주가 든 표 줄이 들어갈 자리를 잴 때 볼 수 있는 앞부분만 거듭 나눠 본다. 고치는 중에는 그림을 풀어 보는 진단을 하지 않는다. | 속도만. 시험 묶음 358개의 그린 결과가 앞과 바이트까지 같다 |
| 0108 | rdocx-oxml(theme) | 테마 색의 밝게·어둡게(`tint`·`shade`)를 HSL 밝기로 셈한다. | 정품 PDF의 채움 색 |
| 0109 | rdocx-layout(table) | 칸 안 표 바로 뒤의 닫는 빈 문단은 높이가 없다. | 칸 안에 표가 든 문서 |
| 0110 | docx/src/fx.rs, docx/src/normalize.rs | 도형 글의 색은 도형 스타일의 `fontRef` 색에서 시작한다. | 색 채운 상자의 흰 글 |
| 0111 | docx/src/lib.rs | 없는 일본 글꼴은 깔려 있는 Yu Gothic으로 찍고, 일본어·중국어 다른 이름(`altName`)은 따르지 않는다. | 정품 PDF의 글꼴 이름 |
| 0112 | rdocx-layout(table) | `w:hideMark` 칸은 끝의 빈 문단이 행을 높이지 않는다. | 얇은 가로 띠 행 |
| 0113 | docx/src/normalize.rs | `w:rFonts` 하나에 글꼴 이름과 테마 글꼴이 함께 있으면 테마가 이긴다. | 정품 PDF의 글꼴 이름 |
| 0114 | oxml-layout(font) | `balanceSingleByteDoubleByteWidth`가 켜진 문서에서 한글·한자 옆 빈칸은 라틴 글꼴이어도 반 칸이다. 줄이 넘치면 그 빈칸을 넷에 하나까지 줄인다. 화살표·도형 기호는 전각 글자로 본다. | 정품 PDF의 빈칸 폭 0.51em, 줄인 것 0.39~0.41em |
| 0115 | rdocx-layout(engine) | 직접 준 서식이 없는 빈 문단 하나뿐인 머리말·꼬리말은 본문을 밀지 않는다. | 창 없는 정품으로 만든 사본, 양쪽 방향 |
| 0116 | docx/src/normalize.rs | 옛 번호(`w:legacy`)의 간격과 들여쓰기가 0이면 번호 뒤에 탭이 없다. | 정품 PDF의 글 자리 |
| 0117 | rdocx-layout(paginator) | 쪽 끝 줄은 0.25pt까지 넘쳐도 그 쪽에 둔다. | 0.1~0.2pt 모자라 밀리던 문서 2개 |
| 0118 | rdocx-oxml(drawing), oxml-layout(output) | 반투명 채움(`a:alpha`)을 그린다. 그전에는 상자가 빠졌다. | 정품 PDF의 상자 |
| 0119 | docx/src/normalize.rs | 글꼴 표(`fontTable.xml`)의 요소 차례가 표준과 다르면 바로잡는다. 엔진은 차례가 다르면 문서를 열지 않는다. | 열리지 않던 문서 2개 |
| 0120 | docx/src/crop.rs | 뒤집은 그림과 90도 단위로 돌린 그림을 돌려 둔 그림으로 바꾼다. 90도와 270도는 폭과 높이를 바꾼 자리를 차지한다(글자처럼 놓인 그림은 줄에서, 띄운 그림은 가운데를 두고). | 정품 PDF의 그림 자리와 같음(글자처럼 4개, 띄운 것 1개) |
| 0121 | rdocx-layout(paginator) | 머리말·꼬리말의 글 뒤 도형을 본문의 글 뒤 그림보다 먼저 그린다. 그전에는 쪽을 덮는 머리말 도형이 본문 그림을 가렸다. | 정품 PDF에 보이는 화살표가 나타남 |
| 0120 | rdocx-layout(engine, paginator) | 홀수·짝수 쪽에서 시작하는 구역을 따른다. 번호가 맞지 않으면 하나 올리고 빈 쪽을 둔다(번호를 직접 준 구역은 올리기만). 홀짝 머리말이나 맞보기 여백인 문서는 앞 쪽과 홀짝이 같으면 늘 빈 쪽을 둔다. | 정품으로 만든 시험 문서 14개 |
| 0121 | rdocx-layout(engine) | 줄 바꿈만 있는 줄의 높이는 그 줄 바꿈이 든 글자 묶음의 글꼴과 크기로 잰다. 줄 바꿈으로 끝나는 문단의 마지막 빈 줄은 문단 끝 표시의 크기로 잰다. | 정품으로 만든 시험 문서 15개 |
| 0122 | oxml-layout(line, font) | 0016의 빈칸 줄이기는 낱말이 온전히 들어갈 때만, 한글·한자·가나가 있는 줄에서만 한다. 줄여 담은 줄은 그릴 때도 그만큼 줄인다(그전에는 글이 여백을 넘었다). | 정품 PDF의 줄 끝과 빈칸 폭 |
| 0123 | rdocx-layout(paginator, engine) | 같은 쪽에 이어지는 구역은 단 수와 여백이 바뀌어도, 용지가 1pt 안에서 달라도 앞 구역 바로 아래에 이어 놓는다. 뒤 구역이 이어지면 단의 높이를 고르게 한다. 단 나누기는 단이 하나인 구역에서도 다음 단(다음 쪽)으로 넘긴다. 그전에는 구역마다 새 쪽을 열었다. | 정품 PDF가 있는 새 문서에서 424쪽 → 157쪽(정품 79쪽) 등 12개가 가까워짐, 앞선 묶음 357개에서 나빠진 문서 없이 쪽 수가 같은 문서 8개 늘어남. PDF에서 바꾼 문서는 줄 폭 차이로 아직 쪽이 많다 |

## 워드와 아직 다른 까닭 (2026-12-24, 큰 것부터)

개인 문서까지 더한 시험 묶음 358개를 이 PC의 워드가 만든 PDF와 견주어 찾은 것이다.

| 까닭 | 나타나는 모습 | 지금까지 안 것 |
|---|---|---|
| 글 상자 안의 워드아트 | 문서 1개에서 글 상자 둘 중 하나의 워드아트가 빠진다. | 바꾼 XML은 두 상자가 같은 꼴이다. 그리는 쪽을 봐야 한다. |
| 표 칸·머리말의 다른 문단에 매인 개체의 겹침 순서 | 겹친 개체의 앞뒤가 바뀔 수 있다. | 0082는 한 문단 안에서만 차례를 맞춘다. |
| 그림을 비켜 간 문단에 매인 개체의 단 기준 가로 자리 | 비킨 만큼 왼쪽에 놓인다. | 워드 2007 형식 문서에서 워드는 비켜 간 글의 왼쪽 끝부터 잰다(문서 하나에서 봄). |
| 띄운 개체가 든 문단의 줄 높이 | 그 문단부터 1.55pt씩 고르게 밀린다. | 개체를 담은 글자(11.5pt)가 줄 높이에 드는지로 보인다. 시험 문서를 워드가 열지 못해 아직 재지 못했다. |
| 맥 글꼴 이름(ヒラギノ) | 제목 폭이 다르다. | 글꼴 표 charset이 `4E`(맥 일본어)다. 같은 문서에서 고딕은 MS Gothic, 명조는 바탕이 되는데 이름만 옮긴 시험 문서는 둘 다 Calibri였다. 정하는 것이 무엇인지 모른다. |
| 클라우드 글꼴 | Aptos로 쓴 문서의 폭. | 워드가 오피스 계정으로 받아 쓰는 글꼴이라 오픈두루는 쓸 수 없다. |
| 글자 단위로 끊는 한글 줄 | 워드보다 한 글자가 더 들어간다. | 시험 묶음에 1개. 까닭을 모른다. |
| 옛 번호 매기기 `w:legacy` | 글머리표 뒤 간격. | 둘 다 0인 것은 0116에서 고쳤다. 0이 아닌 값은 아직 재지 않았다. |
| 소프트 하이픈·자동 하이픈 | 줄 끝에 `-`가 안 보인다. 자동으로 끊은 낱말이 없다. | 워드는 `w:softHyphen` 요소에서만 줄을 나누고 `-`를 그린다. U+00AD 글자는 나누지 않고 늘 `-`로 보인다. 시험 묶음에 각각 10개·7개. |
| 쪽보다 큰 최소 높이의 행 | 표 테두리가 아래 여백을 넘는다. | 워드는 쪽 끝에서 자른다. |
| 번호 모양 `hindiConsonants`·`hindiCounting`·`thaiCounting`·`vietnameseCounting` | 번호가 보이지 않는다. | 글자표를 아직 만들지 않았다. |
| 원고지 격자(`w:docGrid w:type="snapToChars"`) | 줄마다 드는 글자 수가 다르다. | 글자를 격자 칸에 맞추는 규칙을 아직 재지 않았다. |
| 글 상자보다 긴 글 | 대체 글꼴의 줄이 높으면 마지막 줄이 상자에 잘린다. | 글꼴이 없는 문서에서만 보았다. |

---

# 고친 BetterOffice 조각(파워포인트)

파워포인트 엔진(`engines/slides`)은 [betteroffice-pptx](https://crates.io/crates/betteroffice-pptx) 0.8.0(Apache-2.0)을 바탕으로 한다.
고친 크레이트는 `engines/slides/Cargo.toml`의 `[patch.crates-io]`로 바꿔 끼운다. 번호는 워드 쪽과 따로 센다.
규칙은 같다: 파워포인트가 따르는 일반 규칙만 넣고, 정품이 만든 그림과 결과(`tests/fixtures/office/pptx`)만 보고 맞춘다.
고친 뒤에는 `bash tools/slides/build.sh`, `node tests/slides.test.mjs`.

| 번호 | 크레이트 | 규칙 | 확인 |
|---|---|---|---|
| 0001 | betteroffice-pptx-render | 도형마다 글이 놓이는 네모(ECMA-376 `presetShapeDefinitions`의 `a:rect`)를 따른다. 원본은 둥근 네모와 타원만 알았다. 화살표·말풍선·순서도·별·리본 등 60여 가지 | 정품 06-shapes의 화살표 글 10pt 어긋남 → 0.1pt 안 |
| 0002 | betteroffice-pptx-render | 개체 틀에 직접 준 빠른 스타일(`p:style`)의 채우기·윤곽선이 레이아웃·마스터의 채우기·윤곽선보다 먼저다 | POI customGeo 48장의 파란 제목 상자가 나옴 |
| 0003 | betteroffice-pptx-render | 등록할 수 있는 글꼴 수를 256에서 2,048로. 고치는 동안 처음 치는 글자가 나올 때마다 폭 글꼴을 다시 등록한다 | `tests/slides-edit.test.mjs`의 처음 치는 글자 |
| 0004 | betteroffice-pptx, -edit, -parse, -render | 글머리표와 단계를 바꾸는 명령(`paragraph_lists`·`set_paragraph_list`·`put_paragraph_list`). 문단에 `hang`(왼쪽 여백·내어쓰기·글머리표 글꼴)을 두고 `marL`·`indent`·`buFont`로 저장한다. 내용 자리는 바탕의 값을 물려받고 `lvl`만 적으며, 글상자는 단계마다 457,200 EMU씩 들인다 | 표본 12개와 배치 10가지를 정품 파워포인트로 열어 단계·글머리표·들여쓰기가 모두 같음 |
| 0005 | betteroffice-pptx-edit | 고친 문단의 글머리표가 원본의 글머리표를 이긴다. 원본은 번호일 때만 그랬다 | `tests/slides-edit.test.mjs` |
| 0006 | betteroffice-drawingml(chart/geometry) | 값 축의 눈금 사이를 정품처럼 정한다. 간격 수는 축의 길이와 이름표 글자 크기에서 나오고(세로 `(h−1.8f+8)/(1.18f)`, 가로 `w/(3.55f)`, 1~10), 값의 폭이 최댓값의 1/6보다 작으면 0에서 시작하지 않는다 | 엑셀 차트 450개로 재었다. 모두 같다 |
| 0007 | betteroffice-drawingml(chart/geometry) | 꺾은선형과 분산형의 범례 기호는 네모가 아니라 선과 표식이다. 선이나 표식이 없는 계열은 있는 것만 그린다 | 정품 `10-chart` 2쪽 |
| 0008 | betteroffice-drawingml(chart/geometry), betteroffice-pptx-render(chart) | 제목, 이름표, 범례가 차지하는 높이를 글꼴의 줄 높이에 맞춘다(맑은 고딕, 메이리오, 바탕·돋움·굴림·궁서). 원본은 어느 글꼴이든 같은 높이로 보았다. 테마 글꼴(`+mn-lt`)은 진짜 이름으로 바꿔 넘긴다 | 엑셀 차트 180개. 정품 `10-chart`와 1pt 안 |
| 0009 | betteroffice-drawingml(chart/geometry) | 원형 차트는 둘레에 11pt만 비우고 꽉 채운다. 원본은 남은 자리의 90%였다 | 엑셀 원 72개. 정품 `10-chart` 3쪽과 1pt 안 |
| 0010 | betteroffice-drawingml(chart/geometry) | 눈금선은 파일에 적힌 색과 굵기로 그린다 | 정품 `10-chart` |
| 0011 | betteroffice-pptx-parse, -edit, -render(layout) | 문단의 `latinLnBrk`(한글 단어 잘림 허용)가 켜져 있지 않으면, 언어가 한국어인 글은 빈칸에서만 줄을 바꾼다. 그 글에 섞인 한자·가나·로마자도 같다. 한 줄보다 긴 낱말만 글자에서 끊는다. `eaLnBrk`는 줄바꿈을 바꾸지 않는다 | 정품에서 설정 8가지, 글 4가지×언어 4가지로 재었다. `tests/slides.test.mjs` |
| 0012 | betteroffice-pptx-edit·parse·render | 문단의 줄 간격(`set_line_spacing`)과 도형 안 글의 위아래 자리(`set_shape_text_anchor`)를 바꾸고, 바뀐 것만 `a:lnSpc`와 `a:bodyPr/@anchor`에 적는다 | 정품 파워포인트가 읽은 값이 같음, `tests/slides-edit.test.mjs` |
| 0013 | betteroffice-pptx-render | 빈 문단의 커서를 가운데·오른쪽 맞춤에 맞춰 놓는다. 원본은 늘 왼쪽에 놓았다 | 새 문서의 빈 제목 |
| 0014 | betteroffice-pptx-parse, -render(layout, pattern) | 파일 안의 이름은 대소문자를 가리지 않는다(`ppt/Media`). 선으로 그리는 무늬에 `dkUpDiag`·`dkDnDiag`·`wdDnDiag`를 더하고, 나머지 무늬는 두 색을 섞은 한 색으로 칠한다. 여러 조각으로 그리는 도형도 섞은 색으로 칠한다. 원본은 이런 도형을 칠하지 않았다 | 정품 PDF의 그림과 상자 색, `tests/slides.test.mjs` |

원본의 `[[test]]`·`[[example]]` 절은 들여오지 않은 파일을 가리켜 `Cargo.toml`에서 뺐다. 코드에서 고친 곳에는 `OpenDuru:` 주석이 있다.

---

# 고친 BetterOffice 조각(엑셀)

엑셀 고치기 엔진(`engines/sheet-edit`)은 [betteroffice-xlsx](https://crates.io/crates/betteroffice-xlsx) 0.8.0(Apache-2.0)을 바탕으로 한다.
끼우는 방법과 규칙은 파워포인트와 같다. 고친 뒤에는 `bash tools/sheet-edit/build.sh`, `node tests/sheet-filter.test.mjs`, `node tests/sheet-edit.test.mjs`.

| 번호 | 크레이트 | 규칙 | 확인 |
|---|---|---|---|
| 0001 | betteroffice-xlsx | 필터의 범위와 조건을 바꾸는 명령을 받는다(원본은 파일의 필터를 읽기만 했다) | 정품 엑셀에서 조건·숨은 줄·'다시 적용'·'모두 보기'가 같음 |
| 0002 | betteroffice-xlsx-parse | 숨긴 줄에 높이 0을 적지 않는다. 적으면 엑셀에서 필터를 풀어도 줄이 보이지 않는다 | 정품 엑셀의 '모두 보기' |
| 0003 | betteroffice-xlsx-calc | `SUBTOTAL` 1~11은 필터로 걸러진 줄을 빼고, 101~111은 손으로 숨긴 줄도 뺀다. `AGGREGATE`의 1·3·5·7은 숨긴 줄을 뺀다 | 정품 엑셀이 다시 셈한 값과 같음 |
| 0004 | betteroffice-xlsx | 조건부 서식 가운데 식을 쓰는 규칙마다 맞는 칸을 돌려준다(`conditional_hits`). 원본은 자기 화면에 덧입힌 모양만 내준다. 날짜 규칙(`timePeriod`)도 파일에 함께 적힌 식으로 셈한다 | 정품 엑셀의 칸마다 보이는 색·굵기와 같음(`tests/fixtures/sheet/선과 조건.xlsx`) |

`engines/sheet-edit/Cargo.toml`에서 `unstable-track-visibility`를 켠다. 끄면 줄과 열 숨기기가 거절된다.

# 고친 rxls(엑셀 읽기)

엑셀 보기 엔진(`engines/sheet`)은 [rxls](https://crates.io/crates/rxls) 0.3.0(MIT)을 바탕으로 한다. 시험과 보기 파일은 빼고 `src/`만 그대로 옮겼다.
고친 뒤에는 `bash tools/sheet/build.sh`, `node tests/sheet.test.mjs`.

| 번호 | 규칙 | 확인 |
|---|---|---|
| 0001 | 점선 테두리의 종류 아홉 가지를 버리지 않는다. 원본은 XLSX·XLSB·ODS에서는 실선으로 바꾸고, XLS에서는 없앤다 | 정품 엑셀이 만든 XLSX와 XLS |
| 0002 | '글 포함', '빈칸', '오류', '날짜' 규칙을 버리지 않는다. 엑셀이 같은 뜻의 식을 함께 적어 두므로 식 규칙으로 읽는다 | 위 표의 0004와 같은 파일 |
| 0003 | 번호만 적힌 표시 형식(5~8, 14~17, 22~81)을 한국어판 엑셀의 뜻으로 읽는다. 원본은 41~44(회계)를 그대로 수로 보이고 날짜와 시각을 한 가지 꼴로 보인다 | `engines/numfmt/tests/truth.tsv`(정품이 보인 글 3,356개) |
| 0004 | 양쪽 맞춤과 균등 분할을 왼쪽·가운데로 바꾸지 않고 그대로 내준다 | 정품이 만든 PDF의 글 자리 |
| 0005 | '선택 영역의 가운데로' 맞춤을 가운데 맞춤과 가려 준다(`across`). XLS는 이 맞춤을 아예 버렸다 | 정품 PDF의 제목 자리 |

표시 형식을 글로 바꾸는 일은 rxls가 아니라 `engines/numfmt`가 한다. 보기 엔진과 고치기 엔진이 함께 쓴다. ODS는 보일 글이 파일에 적혀 있어 그것을 쓴다.
