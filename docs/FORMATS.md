# 형식 고르기의 틀

두루두루가 다루는 형식은 `src/formats.json` 하나에 적는다. 화면(`src/formats.js`)과 윈도우 등록(`src-tauri/src/shell`)이 같은 파일을 읽으므로, 여기에 더하면 아래가 저절로 따라온다.

- 열기 대화상자의 파일 종류, 명령줄과 두 번 누르기로 받는 확장자
- 설정 › 형식과 연결: 묶음마다 '이 형식 열기'와 '확장자 연결' 스위치, 확장자 하나씩 고르기. 한글과 PDF도 끌 수 있다
- 윈도우의 '연결 프로그램'과 '기본 앱' 목록에 등록. **쓰는 사람의 기본 프로그램은 바꾸지 않는다**
- 설정 › 형식과 연결의 위 단추로 문서·영상·소리·사진·압축을 한꺼번에 켜고 끈다. 마지막으로 기본 앱을 정하는 일은 윈도우 설정에서만 된다(앱이 스스로 바꿀 수 없다)
- 연결한 확장자에는 오른쪽 단추 메뉴의 '재생', '재생 목록에 추가', '열기', 'PDF로 변환'도 함께 나온다

## 새 형식 더하기

1. `src/formats.json`에 묶음을 더하거나, 있는 묶음의 `exts`에 확장자를 더한다.

   ```json
   { "id": "video", "title": "영상", "does": "바로 봐요.", "icon": "video", "prog": "OpenDuru.video",
     "exts": [{ "ext": "mp4", "name": "MP4 영상" }, { "ext": "avi", "name": "AVI 영상", "link": false }] }
   ```

   | 이름 | 뜻 |
   |---|---|
   | `id` | 묶음 이름. 저장된 설정이 이 이름을 쓰므로 나중에 바꾸지 않는다 |
   | `icon` | `src/ui/icons`의 그림 이름. `hwp`·`pdf`·`docx`·`xlsx`는 `src/ui/kind-art.js`의 색 그림을 쓴다 |
   | `prog` | 윈도우에 등록할 이름. `OpenDuru.`로 시작한다 |
   | `link: false` | 처음에는 탐색기에 연결하지 않는다. 다른 프로그램으로 여는 일이 더 많은 형식(TXT, 사진, 영상)에 쓴다 |
   | `mac: false` | 윈도우에서는 연결하지만 맥에서는 연결하지 않는다. 맥이 열지 못하는 형식(AVI, WMV)에 쓴다 |

2. `src/main.js`의 `openBytes`에 그 확장자를 여는 줄을 더한다. 꺼 둔 형식은 그 앞의 `formatReady`가 먼저 묻는다.
3. 도구 모음의 묶음에는 `data-format="묶음 id"`를, `src/tools/tool-list.js`의 도구에는 `format: '묶음 id'`를 붙인다. 끄면 저절로 감춰진다.
4. 끌어다 놓기는 `src/drop.js`, 압축 파일 안에서 바로 열기는 `src/archive/view.js`의 `canOpen`을 본다.
5. `node tests/formats.test.mjs`를 돌린다.

## 저장되는 값

`settings.formats = { off: ['sound'], link: { egg: false } }`. 처음 값과 다른 것만 적는다.
