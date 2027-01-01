# 정품 파워포인트·엑셀 정답 자료

오픈두루의 PPTX 읽기와 XLSX 편집 결과를 정품 Microsoft Office와 비교하기 위해 직접 만든 가상 시험 파일과 정답(PNG·JSON) 모음입니다.
실제 학교 문서, 학생·교사 이름, 인터넷 파일, 글꼴 파일, PDF는 포함되어 있지 않습니다.

## 생성 환경

- **오피스**: Microsoft Office `ProPlus2024Volume` (x64), `VersionToReport`: `16.0.17932.21236`
  - PowerPoint COM: `Version 16.0`, `Build 17932`
  - Excel COM: `Version 16.0`, `Build 17932`
- **운영체제**: Microsoft Windows 11 Pro (`10.0.26300`)
- **윈도우 디스플레이 배율**: `125%` (`AppliedDPI = 120`, 참고: `Graphics.DpiX` 기본 시스템 DPI 96)
- **생성 스크립트**:
  - `tools/office-samples/generate-pptx-samples.ps1`
  - `tools/office-samples/generate-xlsx-samples.ps1`

## 다시 만드는 방법

Windows PowerShell 5.1 환경에서 실행합니다(설치·윈도우 설정 변경·매크로 보안 변경 없음).

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools/office-samples/generate-pptx-samples.ps1
powershell.exe -STA -NoProfile -ExecutionPolicy Bypass -File tools/office-samples/generate-xlsx-samples.ps1
```

- **파워포인트 PNG**: `Slide.Export(..., "PNG", 1920, heightPx)`로 슬라이드마다 폭 1920px 내보내기 (16:9는 `1920x1080`, 4:3은 `1920x1440`).
- **파워포인트 JSON**: 슬라이드 크기, 도형별 위치·크기·회전·겹친 순서(`ZOrderPosition`), 글 상자의 줄(`TextRange.Lines`)별 `boundLeft/boundTop/boundWidth/boundHeight`, 글꼴·크기·굵게·기울임(단위 `pt`).
- **엑셀 PNG**: 저장 후 읽기 전용으로 다시 열어 `UsedRange`와 도형(차트)을 모두 포함하는 범위를 `CopyPicture(xlScreen, xlBitmap)` → 클립보드 이미지로 저장(반드시 `-STA` 필요).
- **엑셀 JSON**: 시트별 `usedRange`, `exportRange`, 칸별 주소·값·보이는 글(`Range.Text`)·수식·숫자 서식·너비/높이(`pt` 및 문자 단위)·병합 범위·숨김 행 여부.

## 파일 목록

### 파워포인트 (`tests/fixtures/office/pptx/`)

| 파일 | 슬라이드 | PNG | 담는 내용 |
|---|---:|---|---|
| `01-text.pptx` | 1 | `01-text.slide1.png` | 제목·본문, `맑은 고딕`, 굵게·기울임·밑줄·색, 크기(36/24/18/14/11pt) |
| `02-wrap.pptx` | 1 | `02-wrap.slide1.png` | 긴 한글 문단 줄 바꿈, 영어·숫자 혼합, 줄 간격 3가지(1.0/1.3/1.8배) |
| `03-bullets.pptx` | 1 | `03-bullets.slide1.png` | 글머리표와 번호 매기기, 3단계 들여쓰기 |
| `04-align.pptx` | 1 | `04-align.slide1.png` | 왼쪽·가운데·오른쪽·양쪽 맞춤, 위·중간·아래 맞춤, 세로쓰기 |
| `05-autofit.pptx` | 1 | `05-autofit.slide1.png` | 상자보다 긴 글의 크기 자동 맞춤 켬(`autoSize=2`) / 끔(`autoSize=0`) |
| `06-shapes.pptx` | 1 | `06-shapes.slide1.png` | 네모·둥근 네모·원·화살표·말풍선·직선 연결선, 테두리(점선 포함), 단색·그러데이션 채우기, 그림자, 회전(+25°/-15°) |
| `07-table.pptx` | 1 | `07-table.slide1.png` | 4×4 표, 가로·세로 병합, 칸 색, 테두리 두께·색 |
| `08-picture.pptx` | 1 | `08-picture.slide1.png` | 직접 그린 가상 그림(400×300), 자르기, 투명도 50%(`Fill.UserPicture` + `Fill.Transparency = 0.5`) |
| `09-master.pptx` | 2 | `09-master.slide1.png`, `.slide2.png` | 테마 색, 슬라이드 마스터 상단 띠·배지, 바닥글과 쪽 번호 |
| `10-chart.pptx` | 3 | `10-chart.slide1~3.png` | 막대(`xlColumnClustered`), 꺾은선(`xlLineMarkers`), 원(`xlPie`) 차트 |
| `11-group.pptx` | 1 | `11-group.slide1.png` | 겹친 도형 3개(`ZOrderPosition`), 묶은 도형(그룹 회전 10°) |
| `12-sizes.pptx` | 1 | `12-sizes.slide1.png` | 4:3 표준 슬라이드 크기(`720 × 540 pt`), 나머지는 모두 16:9(`960 × 540 pt`) |

각 `.pptx`와 같은 이름의 `.json` 파일에 측정값이 저장되어 있습니다.

### 엑셀 (`tests/fixtures/office/xlsx/`)

| 파일 | 시트 | PNG | 담는 내용 |
|---|---:|---|---|
| `01-edit-basic.xlsx` | 1 (`기본표`) | `01-edit-basic.sheet1.png` | 글·숫자(`#,##0`)·날짜(`yyyy-mm-dd`)·백분율(`0.0%`)·통화(`₩#,##0`) 표 |
| `02-formula.xlsx` | 2 (`집계`, `기준표`) | `02-formula.sheet1.png`, `.sheet2.png` | `SUM`, `AVERAGE`, `IF`, `VLOOKUP`, `COUNTIF`, 다른 시트 직접 참조(`=기준표!B2`) |
| `03-keep.xlsx` | 1 (`보존시험`) | `03-keep.sheet1.png` | 조건부 서식(`> 80`), 데이터 유효성 목록, 메모(`A2`), 틀 고정(1행), 자동 필터, 숨긴 줄(5행), 막대 차트, 이름 정의(`가상수량목록`) |
| `03-keep.saved-by-excel.xlsx` | 1 (`보존시험`) | `03-keep.saved-by-excel.sheet1.png` | `03-keep.xlsx`에서 `C2` 한 칸만 `85` → `95`로 고쳐 정품 엑셀로 다시 저장한 비교본(`editDiff` 기록) |
| `04-merge.xlsx` | 1 (`병합서식`) | `04-merge.sheet1.png` | 가로·세로·2×2 병합, 자동 줄 바꿈, 굵은 외곽·점선 내부 테두리, 열 너비·행 높이 지정 |

각 `.xlsx`와 같은 이름의 `.json` 파일에 측정값이 저장되어 있습니다.

## 용량 및 안 된 것

- **전체 용량**: 약 1.88 MB (`tests/fixtures/office/` + `tools/office-samples/` 합계, 20MB 한도 이내).
- **안 된 것 / 참고 사항**:
  - 요청한 PPTX 12종, XLSX 4종, 저장 비교 1종, PNG, JSON을 모두 정품 COM으로 생성했습니다.
  - `08-picture.pptx`의 투명도 50%는 PowerPoint COM에서 일반 그림 개체(`AddPicture`) 대신 도형 채우기(`Fill.UserPicture` + `Fill.Transparency = 0.5`) 방식으로 적용했습니다(적용 방식은 `08-picture.json`에도 기록됨).
  - `03-keep.xlsx`의 틀 고정·데이터 유효성 목록·이름 정의는 파일 안에 포함되어 있으나 정적 PNG 캡처(`CopyPicture`)에는 화면 동작 자체가 보이지 않습니다.
  - 엑셀 PNG는 화면 캡처가 아닌 `CopyPicture(xlScreen, xlBitmap)` 출력이며, 참고용 OS 디스플레이 배율은 `125%`입니다.
