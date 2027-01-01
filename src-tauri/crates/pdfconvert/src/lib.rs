//! 오픈두루 HWP·HWPX → PDF 변환 모듈
//!
//! - `files`: 변환할 파일 모으기, PDF 저장 위치·건너뛰기 정하기 (모든 운영체제)
//! - `hangul`: 설치된 한글을 자동화로 움직여 PDF 저장, 한글 설치 점검 (윈도우)
//! - `cli`: `hwpconv`와 `openduru --to-pdf` 명령줄 모드
//! - `tauri_glue` (feature "tauri"): 오픈두루 화면에서 부르는 명령, WebView2 PrintToPdf
//!
//! 한글 자동화 부분은 hwp2pdf-plus(MIT, © 2026 gomgom)를 옮긴 것이다. NOTICE.md 참고.

/// 사람에게 보이는 앱 이름(docs/BRAND.md 1절). 윈도우 표시 언어가 한국어면 두루두루, 아니면 OpenDuru.
/// 화면 쪽은 `src/app-name.js`, 설치 프로그램은 `$(odAppName)`이 같은 기준으로 고른다.
pub fn app_name() -> &'static str {
    #[cfg(windows)]
    let lang = unsafe { windows::Win32::Globalization::GetUserDefaultUILanguage() };
    #[cfg(not(windows))]
    let lang = 0x0412;
    name_for(lang)
}

/// 언어 번호의 아래 10비트가 큰 갈래다(0x12 = 한국어)
fn name_for(lang: u16) -> &'static str {
    if lang & 0x3ff == 0x12 { "두루두루" } else { "OpenDuru" }
}

#[cfg(test)]
#[test]
fn 이름은_언어를_따른다() {
    assert_eq!((name_for(0x0412), name_for(0x0409), name_for(0x0411)), ("두루두루", "OpenDuru", "OpenDuru"));
}

/// PDF를 만드는 동안 쓰는 임시 폴더 이름의 앞말. 본체가 남은 것을 치울 때도 쓴다
pub const TEMP_PREFIX: &str = "openduru-pdf-";

pub mod cli;
pub mod files;
pub mod hangul;
pub mod odt;

#[cfg(feature = "tauri")]
pub mod tauri_glue;
