//! 앱 창보다 큰 메뉴(윈도우). 작은 음악 창에서 연 메뉴가 창 안에 갇혀 잘리지 않게, 화면 전체를 덮는 비치는 창에 그린다.
//!
//! 메뉴의 모양과 글쇠는 앱 창과 같은 것(src/ui/menu.js)을 쓴다. 여기서는 자리만 맞춘다. 보이고 숨기는 일은 그 창의 화면(src/ui/menu-pop.js)이 한다.
use serde::Serialize;
use tauri::{AppHandle, Manager, WebviewWindow};

#[derive(Serialize)]
pub struct Spot {
    /// 메뉴 창 안의 자리(화소)
    x: i32,
    y: i32,
    /// 이제 막 만들어서 화면이 준비됐다고 알릴 때까지 기다려야 한다
    fresh: bool,
}

/// 메뉴 창을 누른 자리가 있는 화면에 맞춘다. 없으면 만든다. x, y: 앱 창 안쪽의 화소
#[tauri::command]
pub async fn pop_menu(app: AppHandle, window: WebviewWindow, x: i32, y: i32) -> Result<Spot, String> {
    let e = |e: tauri::Error| e.to_string();
    let p = window.inner_position().map_err(e)?;
    let (sx, sy) = (p.x + x, p.y + y);
    let m = app.monitor_from_point(sx as f64, sy as f64).map_err(e)?.or(window.current_monitor().map_err(e)?).ok_or("monitor")?;
    let label = format!("pop-{}", window.label());
    let old = app.get_webview_window(&label);
    let fresh = old.is_none();
    let w = match old {
        Some(w) => w,
        None => tauri::WebviewWindowBuilder::new(&app, &label, tauri::WebviewUrl::App("menu.html".into()))
            .title(openduru_pdfconvert::app_name())
            .decorations(false)
            .transparent(true)
            .shadow(false)
            .resizable(false)
            .skip_taskbar(true)
            .focused(false)
            .visible(false)
            .parent(&window)
            .map_err(e)?
            .build()
            .map_err(e)?,
    };
    let wa = *m.work_area();
    // 배율이 다른 화면으로 옮기면 크기가 바뀌므로 자리를 먼저 맞춘다
    w.set_position(wa.position).map_err(e)?;
    w.set_size(wa.size).map_err(e)?;
    let _ = w.set_always_on_top(window.is_always_on_top().unwrap_or(false));
    Ok(Spot { x: sx - wa.position.x, y: sy - wa.position.y, fresh })
}
