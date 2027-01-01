//! 윈도우 탐색기와 잇기: '연결 프로그램', '기본 앱' 목록, 오른쪽 단추 메뉴.
//!
//! - 무엇을 등록할지는 `plan`이 정하고(운영체제와 상관없는 셈이라 어디서나 시험한다), `registry`가 적는다.
//! - 모두 지금 사용자의 자리(HKCU)에 적어 관리자 권한이 필요 없다. 쓰는 사람의 기본 프로그램은 바꾸지 않는다.
//! - 바꿀 때마다 두루두루가 적은 것을 모두 지우고 다시 적는다. 앱을 지울 때도 같은 목록으로 지운다.
mod gather;
#[cfg_attr(not(windows), allow(dead_code))]
mod plan;
#[cfg(windows)]
mod registry;

pub use gather::{take_job, Job, Take};
pub use plan::{all_exts, app_job, archive_exts, Config};
use std::path::PathBuf;

const ID: &str = "com.openduru.app";
/// 윈도우 11 새 메뉴 꾸러미의 이름. crates/shellmenu/pack/AppxManifest.xml의 Name과 Publisher에서 나온다
#[cfg(windows)]
const FAMILY: &str = "OpenDuru.ExplorerMenu_z2fwe9c7ebjsm";
/// 설정을 두는 파일. 설치 프로그램이 화면 없이 부를 때도 읽으므로 앱의 자리를 직접 찾는다(tauri의 app_config_dir과 같은 곳)
pub fn config_dir() -> Option<PathBuf> {
    let base = if cfg!(windows) { std::env::var_os("APPDATA").map(PathBuf::from) } else { std::env::var_os("XDG_CONFIG_HOME").map(PathBuf::from).or_else(|| Some(PathBuf::from(std::env::var_os("HOME")?).join(".config"))) }?;
    Some(base.join(ID))
}
fn config_file() -> Option<PathBuf> {
    config_dir().map(|d| d.join("shell.json"))
}
fn saved() -> Config {
    config_file().and_then(|f| std::fs::read(f).ok()).and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

/// `--shell-register`(설치한 뒤)와 `--shell-unregister`(지우기 전). 설치 프로그램이 부른다
pub fn child_main() -> Option<i32> {
    let first = std::env::args_os().nth(1)?;
    let on = if first == "--shell-register" { true } else if first == "--shell-unregister" { false } else { return None };
    Some(set(on.then(saved)).is_err() as i32)
}

/// 등록을 새로 한다. None이면 지우기만 한다
fn set(config: Option<Config>) -> Result<(), String> {
    #[cfg(windows)]
    {
        let exe = std::env::current_exe().map_err(|e| e.to_string())?.to_string_lossy().trim_start_matches(r"\\?\").to_string();
        return registry::apply(&config.map(|c| plan::plan(&c, &exe, openduru_pdfconvert::app_name() != "OpenDuru", registry::has_package(FAMILY))).unwrap_or_default(), &exe).map_err(|e| e.to_string());
    }
    #[cfg(not(windows))]
    {
        let _ = config;
        Ok(())
    }
}

/// 설정에서 고른 대로 탐색기 등록을 바꾼다
#[tauri::command]
pub async fn shell_apply(app: tauri::AppHandle, config: Config) -> Result<(), String> {
    // 이름을 바꿔 만든 시험용 앱이 쓰고 있는 앱의 등록을 가로채지 않게 한다
    if app.config().identifier != ID {
        return Ok(());
    }
    tauri::async_runtime::spawn_blocking(move || {
        if let Some(f) = config_file() {
            let _ = std::fs::create_dir_all(f.parent().unwrap());
            std::fs::write(&f, serde_json::to_vec_pretty(&config).unwrap_or_default()).map_err(|e| e.to_string())?;
        }
        // 개발 중에 만든 앱이 설치한 앱의 등록을 가로채지 않게 한다
        if cfg!(debug_assertions) { Ok(()) } else { set(Some(config)) }
    })
    .await
    .map_err(|e| e.to_string())?
}

/// 확장자마다 지금 두 번 누르면 열리는 프로그램의 이름
#[tauri::command]
pub async fn shell_apps() -> std::collections::HashMap<String, String> {
    #[cfg(windows)]
    {
        return tauri::async_runtime::spawn_blocking(|| all_exts().filter_map(|e| Some((e.to_string(), registry::app_of(e)?))).collect()).await.unwrap_or_default();
    }
    #[cfg(not(windows))]
    Default::default()
}

/// 윈도우 설정의 '기본 앱'에서 두루두루 쪽을 연다
#[tauri::command]
pub fn shell_default_apps() -> bool {
    #[cfg(windows)]
    {
        // 탐색기(explorer.exe)에 건네면 주소를 모르고 폴더 창을 띄우는 PC가 있어 윈도우에 바로 맡긴다. 주소는 여기에 적은 것뿐이다
        use windows::{core::{w, HSTRING, PCWSTR}, Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL}};
        let open = |url: String| unsafe { ShellExecuteW(None, w!("open"), &HSTRING::from(url), PCWSTR::null(), PCWSTR::null(), SW_SHOWNORMAL) }.0 as usize > 32;
        return open(format!("ms-settings:defaultapps?registeredAppUser={}", plan::REGISTERED)) || open("ms-settings:defaultapps".into());
    }
    #[cfg(not(windows))]
    false
}
