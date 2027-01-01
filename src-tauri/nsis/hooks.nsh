; 두루두루(OpenDuru) 설치 프로그램 훅 (UTF-8 BOM으로 저장해야 한글 이름이 깨지지 않는다)
; - 설치 폴더·등록 이름은 언제나 영문 OpenDuru다. 바꾸면 다른 앱으로 깔리고 설정이 이어지지 않는다.
; - 사람에게 보이는 이름(바로 가기, 앱 목록, 설치 화면)은 $(odAppName): 한국어 윈도우면 두루두루, 아니면 OpenDuru (docs/BRAND.md 1절)
; - 0.1.3(한글 폴더 "오픈두루"), 0.1.4(바로 가기 "OpenDuru"), 0.6.0 시험판 1까지(바로 가기 "오픈두루")가 남긴 것을 정리한다

!define OD_KO_NAME "두루두루"
!define OD_OLD_NAME "오픈두루"

; 환영·설치 위치·마침 화면 문구는 NSIS 기본 문구를 그대로 쓴다

; 이전 버전 자동 정리: 환영 화면에서 [다음]을 누르면, 예전 버전(이 설치 파일보다 낮은 버전)이 있을 때
; 따로 묻지 않고 그 버전의 제거 프로그램을 조용히(/S) 돌린 뒤 새로 설치한다.
; /DELETEAPPDATA를 주지 않으므로 설정·최근 문서 목록·복구 사본(앱 데이터)은 그대로 남는다.
; 같은 버전·더 새 버전이 있을 때는 예전처럼 다시 설치·지우기 화면이 나온다.
; (함수 몸통은 VERSION·UNINSTKEY가 정의된 뒤라야 해서 NSIS_HOOK_PREFINISHPAGE 안에 둔다)
; 첫 화면의 글(언어 파일에 있다)
!define MUI_WELCOMEPAGE_TITLE "$(odWelcomeTitle)"
!define MUI_WELCOMEPAGE_TEXT "$(odWelcomeText)"
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE OdAutoUpgrade
; 화면 배율(125% 등)에 맞는 그림: 환영 화면이 보일 때 그 배율 크기로 만든 그림으로 바꿔 끼운다(늘려서 흐려지지 않게).
; 마침 화면은 같은 파일($PLUGINSDIR\modern-wizard.bmp)을 읽으므로 따라 바뀐다. (PRE는 Tauri가 이미 쓴다)
!define MUI_PAGE_CUSTOMFUNCTION_SHOW OdArtShow
; 그림 폴더: Tauri가 넘겨주는 TAURIDIR(tauri.conf.json이 있는 폴더) 아래 nsis.
; 윈도우의 makensis에서는 ${__FILEDIR__}로 이 파일의 폴더를 얻지 못해 "no files found"로 멈춘다.
; 경로 구분은 역슬래시(윈도우 makensis는 그대로, 리눅스 makensis는 / 로 바꿔 읽는다).
!ifdef TAURIDIR
  !define OD_ART_DIR "${TAURIDIR}\nsis"
!else
  !define OD_ART_DIR "${__FILEDIR__}"
!endif
!if ! /FileExists "${OD_ART_DIR}\sidebar-ko-100.bmp"
  !error "설치 그림을 찾지 못함: ${OD_ART_DIR}\sidebar-ko-100.bmp (src-tauri/nsis/make-art.py 참고)"
!endif
!define OD_OLD_UNINST "Software\Microsoft\Windows\CurrentVersion\Uninstall\${OD_OLD_NAME}"
; 바로 가기 아이콘 파일. 이름에 버전을 넣어, 윈도우 아이콘 캐시가 예전 그림(같은 경로의 exe)을 계속 보여 주지 않게 한다.
!define OD_ICON_FILE "$INSTDIR\openduru-${VERSION}.ico"

; 바로 가기를 새로 만든다(이름 바꾸기 대신): 대상 exe + 버전 붙은 아이콘 파일
!macro OdMakeShortcut LNK
  Delete "${LNK}"
  CreateShortcut "${LNK}" "$INSTDIR\${MAINBINARYNAME}.exe" "" "${OD_ICON_FILE}" 0
  !insertmacro SetLnkAppUserModelId "${LNK}"
!macroend

; 탐색기에 보이는 파일 그림: 확장자마다 다른 ico를 설치 폴더에 두고(file-icons.nsh) 등록 이름(HWP·HWPX·PDF)의 DefaultIcon을 그것으로 바꾼다.
; 나머지 형식의 DefaultIcon은 앱이 적는다(shell/plan.rs).
; 파일 이름에 버전을 넣는 까닭은 바로 가기 아이콘과 같다(윈도우 아이콘 캐시).
!macro OdFileIcon KIND CLASS
  WriteRegStr SHCTX "Software\Classes\${CLASS}\DefaultIcon" "" "$\"$INSTDIR\openduru-${KIND}-${VERSION}.ico$\",0"
!macroend

!include "${OD_ART_DIR}\file-icons.nsh"

; DIR에 있는 이 앱의 바로 가기를 이름과 관계없이 모두 지운다(옛 이름, 언어를 바꿔 다시 깐 것)
!macro OdDeleteShortcuts DIR
  Delete "${DIR}\${PRODUCTNAME}.lnk"
  Delete "${DIR}\${OD_KO_NAME}.lnk"
  Delete "${DIR}\${OD_OLD_NAME}.lnk"
!macroend
; DIR에 이 앱의 바로 가기가 하나라도 있으면 지금 이름 하나로 새로 만든다. ALWAYS가 1이면 없어도 만든다
!macro OdRenewShortcut DIR ALWAYS
  ${If} ${ALWAYS} = 1
  ${OrIf} ${FileExists} "${DIR}\${PRODUCTNAME}.lnk"
  ${OrIf} ${FileExists} "${DIR}\${OD_KO_NAME}.lnk"
  ${OrIf} ${FileExists} "${DIR}\${OD_OLD_NAME}.lnk"
    !insertmacro OdDeleteShortcuts "${DIR}"
    !insertmacro OdMakeShortcut "${DIR}\$(odAppName).lnk"
  ${EndIf}
!macroend

!macro NSIS_HOOK_PREFINISHPAGE
  ; 설치 화면에 나오는 이름(Tauri가 정한 영문 이름 대신)
  Name "$(odAppName)"
  Function OdArtShow
    ; 창의 DPI(96 = 100%). 윈도우 10 1607 미만이면 0이 나와 화면 전체 DPI를 쓴다
    System::Call 'user32::GetDpiForWindow(p $HWNDPARENT) i .r0'
    ${If} $0 = 0
      System::Call 'user32::GetDC(p 0) p .r1'
      System::Call 'gdi32::GetDeviceCaps(p r1, i 88) i .r0'
      System::Call 'user32::ReleaseDC(p 0, p r1)'
    ${EndIf}
    ; 배율 고르기(100·125·150·175·200%)
    ${If} $0 <= 108
      StrCpy $1 100
    ${ElseIf} $0 <= 132
      StrCpy $1 125
    ${ElseIf} $0 <= 156
      StrCpy $1 150
    ${ElseIf} $0 <= 180
      StrCpy $1 175
    ${Else}
      StrCpy $1 200
    ${EndIf}
    ; 한국어 화면은 그림 칸 가로세로 비가 달라(맑은 고딕 대화상자) 그 비율로 그린 그림을 쓴다.
    ; 영어 그림을 넣으면 칸에 맞춰 늘어나 가로로 퍼져 보인다.
    ${If} $LANGUAGE = 1042
      ${Select} $1
        ${Case} 100
          File "/oname=$PLUGINSDIR\modern-wizard.bmp" "${OD_ART_DIR}\sidebar-ko-100.bmp"
        ${Case} 125
          File "/oname=$PLUGINSDIR\modern-wizard.bmp" "${OD_ART_DIR}\sidebar-ko-125.bmp"
        ${Case} 150
          File "/oname=$PLUGINSDIR\modern-wizard.bmp" "${OD_ART_DIR}\sidebar-ko-150.bmp"
        ${Case} 175
          File "/oname=$PLUGINSDIR\modern-wizard.bmp" "${OD_ART_DIR}\sidebar-ko-175.bmp"
        ${CaseElse}
          File "/oname=$PLUGINSDIR\modern-wizard.bmp" "${OD_ART_DIR}\sidebar-ko-200.bmp"
      ${EndSelect}
    ${ElseIf} $1 = 100
      Return
    ${Else}
      ${Select} $1
        ${Case} 125
          File "/oname=$PLUGINSDIR\modern-wizard.bmp" "${OD_ART_DIR}\sidebar-125.bmp"
        ${Case} 150
          File "/oname=$PLUGINSDIR\modern-wizard.bmp" "${OD_ART_DIR}\sidebar-150.bmp"
        ${Case} 175
          File "/oname=$PLUGINSDIR\modern-wizard.bmp" "${OD_ART_DIR}\sidebar-175.bmp"
        ${CaseElse}
          File "/oname=$PLUGINSDIR\modern-wizard.bmp" "${OD_ART_DIR}\sidebar-200.bmp"
      ${EndSelect}
    ${EndIf}
    ${If} $LANGUAGE = 1042
      ${Select} $1
        ${Case} 100
          File "/oname=$PLUGINSDIR\od-header.bmp" "${OD_ART_DIR}\header-ko-100.bmp"
        ${Case} 125
          File "/oname=$PLUGINSDIR\od-header.bmp" "${OD_ART_DIR}\header-ko-125.bmp"
        ${Case} 150
          File "/oname=$PLUGINSDIR\od-header.bmp" "${OD_ART_DIR}\header-ko-150.bmp"
        ${Case} 175
          File "/oname=$PLUGINSDIR\od-header.bmp" "${OD_ART_DIR}\header-ko-175.bmp"
        ${CaseElse}
          File "/oname=$PLUGINSDIR\od-header.bmp" "${OD_ART_DIR}\header-ko-200.bmp"
      ${EndSelect}
    ${Else}
      ${Select} $1
        ${Case} 100
          File "/oname=$PLUGINSDIR\od-header.bmp" "${OD_ART_DIR}\header-100.bmp"
        ${Case} 125
          File "/oname=$PLUGINSDIR\od-header.bmp" "${OD_ART_DIR}\header-125.bmp"
        ${Case} 150
          File "/oname=$PLUGINSDIR\od-header.bmp" "${OD_ART_DIR}\header-150.bmp"
        ${Case} 175
          File "/oname=$PLUGINSDIR\od-header.bmp" "${OD_ART_DIR}\header-175.bmp"
        ${CaseElse}
          File "/oname=$PLUGINSDIR\od-header.bmp" "${OD_ART_DIR}\header-200.bmp"
      ${EndSelect}
    ${EndIf}
    ; 지금 보이는 환영 화면 그림을 다시 넣고, 머리 그림(다음 화면들 위쪽)도 같은 배율 그림으로 바꾼다
    ${NSD_FreeImage} $mui.WelcomePage.Image.Bitmap
    ${NSD_SetStretchedImage} $mui.WelcomePage.Image "$PLUGINSDIR\modern-wizard.bmp" $mui.WelcomePage.Image.Bitmap
    GetDlgItem $1 $HWNDPARENT 1046
    ${NSD_SetStretchedImage} $1 "$PLUGINSDIR\od-header.bmp" $2
  FunctionEnd
  Var OdOldUninst
  Var OdOldVersion
  Var OdOldDir
  Var OdCmp
  Function OdAutoUpgrade
    ${If} $PassiveMode = 1
    ${OrIf} $UpdateMode = 1
      Return
    ${EndIf}
    ReadRegStr $OdOldUninst SHCTX "${UNINSTKEY}" "UninstallString"
    ReadRegStr $OdOldVersion SHCTX "${UNINSTKEY}" "DisplayVersion"
    ${If} $OdOldUninst == ""
    ${OrIf} $OdOldVersion == ""
      Return
    ${EndIf}
    nsis_tauri_utils::SemverCompare "${VERSION}" $OdOldVersion
    Pop $OdCmp
    ${If} $OdCmp <> 1
      Return
    ${EndIf}
    ; "C:\...\uninstall.exe" -> 폴더
    StrCpy $OdOldDir $OdOldUninst -1 1
    ${GetParent} $OdOldDir $OdOldDir
    Banner::show /set 76 "$(odUpgradeTitle)" "$(odUpgradeText)"
    ExecWait '$OdOldUninst /S _?=$OdOldDir'
    Banner::destroy
    ; _?= 로 돌리면 제거 프로그램 자신은 남는다
    Delete "$OdOldDir\uninstall.exe"
  FunctionEnd

  ; 마침 화면의 "바탕화면에 바로 가기 만들기"가 한글 이름으로 만들게 한다
  !undef MUI_FINISHPAGE_SHOWREADME_FUNCTION
  !define MUI_FINISHPAGE_SHOWREADME_FUNCTION OdCreateDesktopShortcut
  Function OdCreateDesktopShortcut
    !insertmacro OdRenewShortcut "$DESKTOP" 1
    System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
  FunctionEnd
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ; 아이콘 파일을 설치 폴더에 두고(예전 버전 것은 지움) 바로 가기가 이것을 쓰게 한다
  Delete "$INSTDIR\openduru-*.ico"
  File "/oname=${OD_ICON_FILE}" "${INSTALLERICON}"
  WriteRegStr SHCTX "${UNINSTKEY}" "DisplayIcon" "${OD_ICON_FILE}"
  ; 시작 메뉴와 바탕화면 바로 가기: Tauri가 만든 OpenDuru.lnk와 옛 이름 대신 지금 이름 하나만 둔다
  StrCpy $R9 1
  ${If} $NoShortcutMode = 1
    StrCpy $R9 0
  ${EndIf}
  !insertmacro OdRenewShortcut "$SMPROGRAMS" $R9
  !insertmacro OdRenewShortcut "$DESKTOP" 0
  ; 워드·엑셀·압축 등은 기본 프로그램을 바꾸지 않고 '연결 프로그램' 목록에만 올리고, 탐색기 오른쪽 단추 메뉴를 만든다.
  ; 무엇을 올릴지는 앱이 안다(src/formats.json과 쓰던 설정). 그래서 앱에게 시킨다(src-tauri/src/shell).
  ; 파일 그림은 여기서 둔다. 이름은 shell/plan.rs의 icon_file과 같아야 한다
  !insertmacro OdFileIcons
  ExecWait '"$INSTDIR\${MAINBINARYNAME}.exe" --shell-register'
  ; 기본 앱으로 연결된 파일의 그림(지울 때는 등록 이름째 지워진다)
  !insertmacro OdFileIcon "hwp" "HWP"
  !insertmacro OdFileIcon "hwpx" "HWPX"
  !insertmacro OdFileIcon "pdf" "PDF"
  ; 앱 목록(설정 > 앱)에 보이는 이름
  WriteRegStr SHCTX "${UNINSTKEY}" "DisplayName" "$(odAppName)"
  ; '연결 프로그램' 목록에 보이는 이름. 예전에 기억해 둔 이름은 지워 다시 읽게 한다
  WriteRegStr SHCTX "Software\Classes\Applications\${MAINBINARYNAME}.exe" "FriendlyAppName" "$(odAppName)"
  DeleteRegValue HKCU "Software\Classes\Local Settings\Software\Microsoft\Windows\Shell\MuiCache" "$INSTDIR\${MAINBINARYNAME}.exe.FriendlyAppName"
  ; 탐색기 오른쪽 단추 메뉴의 "두루두루로 열기"
  WriteRegStr SHCTX "Software\Classes\HWP\shell\open" "" "$(odOpenWith)"
  WriteRegStr SHCTX "Software\Classes\HWPX\shell\open" "" "$(odOpenWith)"
  WriteRegStr SHCTX "Software\Classes\PDF\shell\open" "" "$(odOpenWith)"
  ; 작업 표시줄의 최근 문서에 나오게 한다(shell/plan.rs의 APP_ID와 같은 이름)
  WriteRegStr SHCTX "Software\Classes\HWP" "AppUserModelID" "${BUNDLEID}"
  WriteRegStr SHCTX "Software\Classes\HWPX" "AppUserModelID" "${BUNDLEID}"
  WriteRegStr SHCTX "Software\Classes\PDF" "AppUserModelID" "${BUNDLEID}"
  ; 0.1.3이 한글 폴더에 남긴 파일과 등록 정보 정리(이번 설치 폴더가 아닐 때만)
  ${If} "$INSTDIR" != "$LOCALAPPDATA\${OD_OLD_NAME}"
    Delete "$LOCALAPPDATA\${OD_OLD_NAME}\${MAINBINARYNAME}.exe"
    Delete "$LOCALAPPDATA\${OD_OLD_NAME}\uninstall.exe"
    Delete "$LOCALAPPDATA\${OD_OLD_NAME}\WebView2Loader.dll"
    RMDir "$LOCALAPPDATA\${OD_OLD_NAME}"
    DeleteRegKey HKCU "${OD_OLD_UNINST}"
    DeleteRegKey HKCU "${MANUKEY}\${OD_OLD_NAME}"
  ${EndIf}
  ; 0.3대가 넣던 파일. 지금은 앱 안에 들어 있다
  Delete "$INSTDIR\WebView2Loader.dll"
  ; 탐색기·시작 메뉴에 아이콘을 다시 읽게 알린다(아이콘 캐시 새로 고침)
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  ; 앱이 탐색기에 등록한 것을 앱이 지운다(연결 프로그램 목록, 기본 앱 목록, 오른쪽 단추 메뉴)
  ExecWait '"$INSTDIR\${MAINBINARYNAME}.exe" --shell-unregister'
  !insertmacro OdDeleteShortcuts "$SMPROGRAMS"
  !insertmacro OdDeleteShortcuts "$DESKTOP"
  DeleteRegValue SHCTX "Software\Classes\Applications\${MAINBINARYNAME}.exe" "FriendlyAppName"
  DeleteRegKey /ifempty SHCTX "Software\Classes\Applications\${MAINBINARYNAME}.exe"
  Delete "$INSTDIR\openduru-*.ico"
  Delete "$INSTDIR\WebView2Loader.dll"
!macroend
