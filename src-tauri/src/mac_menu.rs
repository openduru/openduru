//! 맥의 메뉴 막대. 메뉴는 있는 기능을 부르기만 한다: 누른 항목의 이름을 화면에 'menu'로 보내고,
//! 화면(src/mac-menu.js)이 같은 글쇠를 눌러 늘 쓰던 단축키 처리가 하게 한다.
//! 오려 두기·복사·붙이기는 웹뷰의 기본 명령이 복사·붙이기 신호를 내므로 맥 것을 그대로 쓴다.
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Emitter, Manager, Runtime};

pub fn set<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    let name = openduru_pdfconvert::app_name();
    let item = |id: &str, text: &str, key: &str| MenuItem::with_id(app, id, text, true, Some(key));
    let sep = || PredefinedMenuItem::separator(app);
    let app_menu = Submenu::with_items(
        app,
        name,
        true,
        &[
            &PredefinedMenuItem::about(app, Some(&format!("{name} 정보")), None)?,
            &sep()?,
            &item("settings", "설정…", "CmdOrCtrl+,")?,
            &sep()?,
            &PredefinedMenuItem::services(app, Some("서비스"))?,
            &sep()?,
            &PredefinedMenuItem::hide(app, Some(&format!("{name} 가리기")))?,
            &PredefinedMenuItem::hide_others(app, Some("기타 가리기"))?,
            &PredefinedMenuItem::show_all(app, Some("모두 보기"))?,
            &sep()?,
            // 맥의 끝내기(terminate)는 창에 묻지 않고 끝나므로 쓰지 않는다
            &item("quit", &format!("{name} 끝내기"), "CmdOrCtrl+Q")?,
        ],
    )?;
    let edit = Submenu::with_items(
        app,
        "편집",
        true,
        &[
            &item("undo", "되돌리기", "CmdOrCtrl+Z")?,
            &item("redo", "다시 실행", "Shift+CmdOrCtrl+Z")?,
            &sep()?,
            &PredefinedMenuItem::cut(app, Some("오려 두기"))?,
            &PredefinedMenuItem::copy(app, Some("복사"))?,
            &PredefinedMenuItem::paste(app, Some("붙이기"))?,
            &item("selectAll", "모두 고르기", "CmdOrCtrl+A")?,
        ],
    )?;
    let window = Submenu::with_items(
        app,
        "창",
        true,
        &[
            &PredefinedMenuItem::minimize(app, Some("최소화"))?,
            &PredefinedMenuItem::maximize(app, Some("확대/축소"))?,
            &sep()?,
            &PredefinedMenuItem::fullscreen(app, Some("전체 화면"))?,
        ],
    )?;
    app.set_menu(Menu::with_items(app, &[&app_menu, &edit, &window])?)?;
    app.on_menu_event(|app, e| {
        let id = e.id().0.as_str();
        if id == "quit" {
            QUITTING.store(true, Ordering::Relaxed);
            // 창을 다 닫고 Dock에만 남아 있으면 닫을 창이 없으니 바로 끝낸다
            if app.webview_windows().is_empty() {
                app.exit(0);
            }
            // 창의 X와 같은 길: 창마다 저장하지 않은 문서를 묻고 닫는다. 모두 닫히면 앱이 끝난다
            for w in app.webview_windows().into_values() {
                let _ = w.close();
            }
        } else if let Some(w) = app.webview_windows().into_values().find(|w| w.is_focused().unwrap_or(false)) {
            // 앞에 있는 창에만 보낸다. 모두에 보내면 뒤에 있는 문서까지 되돌려진다
            let _ = app.emit_to(w.label(), "menu", id);
        }
    });
    Ok(())
}

/// 끝내기 메뉴를 눌렀는지. 마지막 창이 닫힐 때 앱을 끝낼지 Dock에 남길지 가른다
// shortcut: 끝내기 도중 저장을 묻는 창에서 취소해도 켜진 채로 남아, 그 뒤 마지막 창을 X로 닫으면 앱이 끝난다. 취소를 러스트가 알게 되면 끈다
static QUITTING: AtomicBool = AtomicBool::new(false);
pub fn quitting() -> bool {
    QUITTING.load(Ordering::Relaxed)
}
