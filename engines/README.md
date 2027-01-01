# 오픈두루 엔진 (engines/)

한글(HWP·HWPX)은 rhwp에 오픈두루 패치를 더한 엔진을 쓴다. 이 폴더는 같은 방식으로 키울 **워드(DOCX)** 와
**PDF** 엔진이다. 바탕 엔진은 그대로 두고 오픈두루가 고친 것을 위에 쌓는다. 화면과 무료 대체 글꼴은 세 엔진이 함께 쓴다.

| 폴더 | 이름 | 바탕(라이선스) | 지금 하는 일 |
|---|---|---|---|
| `docx/` | `odocx` | rdocx 0.18 (MIT OR Apache-2.0) | DOCX를 읽어 쪽을 배치하고 PDF로 내보냄. 글꼴 짝 표로 없는 글꼴을 무료 글꼴로 대신함 |
| `word-web/` | `openduru-word-web` | 위의 `docx/` | 같은 엔진을 안드로이드와 웹의 일꾼에서 돌리는 wasm(`tools/word/build.sh`). 주고받는 말은 `docx/src/session.rs`와 같다 |
| `pdf/` | `odpdf` | lopdf 0.48 (MIT) + hayro 0.10 (MIT OR Apache-2.0) + subsetter 0.2 (MIT OR Apache-2.0) | PDF 한 줄 안의 글자 고치기(글꼴 4단계 판단), 고친 뒤 그려서 줄 밖이 그대로인지 확인 |
| `slides/` | `openduru-slides` | BetterOffice pptx 0.8 (Apache-2.0) | PPTX를 읽어 슬라이드마다 그릴 목록을 만들고, 고치고, 고친 부분만 바꿔 저장. wasm. 화면은 `src/slides/`, 설명은 [docs/OFFICE-EDIT.md](../docs/OFFICE-EDIT.md) |
| `sheet/` | `openduru-sheet` | rxls (MIT) | 엑셀 파일 읽기(보기). wasm |
| `sheet-edit/` | `openduru-sheet-edit` | BetterOffice xlsx 0.8 (Apache-2.0) | XLSX 칸 고치기·계산·저장. 처음 고칠 때만 불러온다. wasm |
| `word-test-kit/` | | | PC에 설치된 워드로 정답 PDF를 만드는 키트(start.bat) |
| `tools/` | | | `compare-docx.py`(워드 정답 ↔ odocx 쪽 비교), `edit-trial.py`(PDF 고치기 일괄 시험) |

## 원칙

- 다른 엔진의 좋은 점은 라이선스에 맞게만 가져온다. Apache·MIT(jubarte, docxide-pdf 등)는 출처를 적고 코드도 가져올 수 있다.
  LibreOffice(MPL)·ONLYOFFICE(AGPL)·MuPDF(AGPL)는 코드를 가져오지 않고, 정품과 견줄 때처럼 결과 동작만 참고한다.
- 정품 워드·한글·글꼴 파일은 분석하지 않는다. 정품이 만든 PDF와 결과만 견준다(클린룸).
- PDF 고치기는 글자가 이상해질 위험이 있으면 고치지 않는다. 원본은 그대로 두고 언제나 새 파일로 저장한다.

## 워드 엔진 `odocx`

```sh
cargo build --release -p openduru-docx
odocx render 문서.docx 결과.pdf --fonts <대체 글꼴 ttf 폴더> --map docx/font-map.json --subst ../src/font-subst-map.json
odocx sample 시험.docx
```

- 글꼴 순서: 문서에 넣은 글꼴 → `--fonts` 폴더 → 짝 표 → rdocx에 든 무료 글꼴. 시스템 글꼴은 쓰지 않아 결과가 PC마다 같다.
- rdocx에 든 한국어 글꼴은 일곱 글자짜리 시험용이라, 한국어 문서는 짝 표(오픈두루 대체 글꼴)가 꼭 있어야 한다.
- `font-map.json`의 맑은 고딕·바탕·굴림 짝은 폭을 맞춘 것이 아니라 한글이 보이게 하는 임시 짝이다. 정품과 같은 쪽 나눔을 보려면
  같은 글꼴로 그려야 하므로, 다음 단계는 사용자 PC에서 그 PC 글꼴로 그리는 Windows 실행 파일이다.

## PDF 엔진 `odpdf`

```sh
cargo build --release -p openduru-pdf
odpdf lines 문서.pdf --page 1
odpdf edit 문서.pdf 새파일.pdf --page 1 --find 옛글 --replace 새글 \
      --fonts <PC 글꼴 폴더> --fonts <대체 글꼴 폴더> --subst ../src/font-subst-map.json --subst docx/font-map.json \
      [--accept-look-change] [--allow-wider] [--preview <그림 폴더>]
```

글꼴 4단계(고칠 줄 조각마다):

1. **같은 글꼴**: 새 글자가 문서 속 글꼴에 모두 있으면 그 글꼴의 글자 번호로 바꾼다. 모양이 그대로다.
2. **이 PC 글꼴**: 없는 글자가 있으면 `--fonts`에서 같은 이름(굵기 포함)의 TrueType 글꼴을 찾아, 넣기 허용(OS/2 fsType)이면 필요한 글자만 잘라 넣고 그 조각을 다시 쓴다.
3. **대체 글꼴**: 그것도 없으면 짝 표의 오픈두루 폭 맞춤 대체 글꼴로 다시 쓴다. 짝이 없으면 한글 기본 대체 글꼴을 쓴다. 모양이 달라지므로 `--accept-look-change` 없이는 고치지 않고 경고만 낸다(앱에서는 미리보기와 함께 한 번 묻는다).
4. **고칠 수 없음**: 글자 정보(ToUnicode)가 없는 글꼴, 이름이 없는 Type3 글꼴(한글 프로그램의 HFT 글꼴 등)에 없는 글자, 글꼴이 섞인 조각. 이유를 알리고 고치지 않는다. Type3라도 문서에 이미 있는 글자로는 고칠 수 있다.

안전장치: 새 글이 원래 자리보다 넓으면 뒤 글자와 겹칠 수 있어 `--allow-wider` 없이는 고치지 않는다. 고친 뒤 고치기 전후 쪽을
hayro로 그려 바뀐 픽셀이 그 줄 높이 안에만 있는지 확인하고, 밖까지 바뀌면 저장하지 않는다.

종료 코드: 0 고침, 3 확인 필요(2·3단계 경고, 넓어짐), 4 고칠 수 없음·못 찾음, 1 오류. 결과는 한 줄 JSON.

아직 안 되는 것: 여러 줄 문단 다시 흘리기, Form XObject 안의 글자, TJ 글자 사이 조정값 보존(고친 조각은 Tj 하나로 바뀜),
CFF(OTF) 글꼴 넣기, 스캔 PDF, 그림 지우기·넣기·글상자(다음 단계).

## 시험 결과 (2026-12-21)

- `odocx`: 한국어 표본 문서(맑은 고딕·바탕 40문단)를 5쪽 PDF로 만듦. 워드 정답 PDF와의 비교는 키트 결과를 받은 뒤.
- `odpdf` 일괄 시험(`tools/edit-trial.py`, 1쪽에서 두 글자 낱말을 같은 쪽 글자로 한 번, 문서에 없는 글자로 한 번 바꿈):
  - 정책브리핑 PDF 39개(한글 2024가 만든 PDF): 78번 모두 고침(1단계 24, 3단계 54), 줄 밖이 바뀐 경우 0
  - 에듀넷 입상작 PDF 16개(옛 한글, Type3 글꼴 섞임): 32번 중 27번 고침, 5번은 Type3 글꼴이라 4단계로 막음, 줄 밖이 바뀐 경우 0
