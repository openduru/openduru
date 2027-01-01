# 윈도우에서 두루두루(OpenDuru) 빌드하기

## 방법 A. 내 PC에서 직접 (처음 한 번 30분쯤)

1. **Node.js 22 LTS** 설치: https://nodejs.org
2. **Rust** 설치: https://rustup.rs 에서 `rustup-init.exe`를 받아 기본값으로 설치
3. **Visual Studio Build Tools 2022** 설치: https://visualstudio.microsoft.com/ko/visual-cpp-build-tools/
   설치 화면에서 **"C++를 사용한 데스크톱 개발"** 하나만 고르면 됩니다.
4. WebView2는 윈도우 10·11에 이미 들어 있습니다.
5. 이 폴더에서 PowerShell을 열고:

```powershell
npm install
node tools/mpv/get.mjs   # 영상 재생기 받기(처음 한 번)
npm test                 # 엔진 시험
npm run tauri dev        # 개발용 창 열기 (고치면 바로 반영)
npm run tauri build      # 설치 파일 만들기
```

설치 파일은 `src-tauri\target\release\bundle\nsis\OpenDuru_버전_x64-setup.exe`에 생깁니다. MSI는 만들지 않습니다. 앱을 지울 때 탐색기 메뉴와 연결을 치우고, 옛 이름을 정리하는 일이 이 설치 파일(NSIS)에만 들어 있습니다.
설치하면 .hwp·.hwpx·.pdf 파일을 두루두루로 열 수 있게 연결됩니다(기본 프로그램 지정은 윈도우 설정에서 사용자가 고름).

빌드하면서 생기는 중간 파일은 30GB를 넘기도 합니다. 자리가 넉넉한 다른 드라이브에 두려면 빌드 전에 폴더를 정합니다.
설치 파일도 그 폴더 아래 `release\bundle\nsis`에 생기고, 경로 확인도 그쪽 파일로 합니다. 안드로이드 빌드도 같습니다.

```powershell
$env:CARGO_TARGET_DIR = 'C:\openduru-target\win'
```

## 방법 B. GitHub이 대신 빌드 (저장소를 만든 뒤)

`.github/workflows/windows.yml`이 들어 있습니다. 저장소의 **Actions → Windows build → Run workflow**를 누르면
10~20분 뒤 설치 파일이 Artifacts로 올라옵니다. 공개 저장소는 무료입니다.

## 서명에 대해

서명하지 않은 설치 파일은 처음 실행할 때 윈도우 SmartScreen이 "알 수 없는 게시자" 경고를 띄웁니다.
"추가 정보 → 실행"으로 넘어갈 수 있습니다. 널리 배포할 때는 코드 서명 인증서(유료) 또는
Microsoft Store 등록을 검토합니다.

## 웹 데모만 보기

```powershell
npm install
npm run dev              # http://localhost:5173 을 브라우저로 열기
```

## 배포 zip 만들기

설치 파일·도구를 zip으로 묶을 때는 `scripts/zip-utf8.py 출력.zip 파일…`(또는 폴더)을 쓴다. 한글 파일 이름(예: `시험방법.txt`)에
UTF-8 표시(일반 목적 비트 11)를 켜서, 한국어 윈도우의 탐색기와 .NET `ZipFile`(기본 CP949)에서 이름이 깨지지 않는다.
리눅스의 Info-ZIP `zip`은 빌드에 따라 이 표시를 켜지 않는다(0.1.7의 hwpconv zip·변환기 zip이 그랬다).
