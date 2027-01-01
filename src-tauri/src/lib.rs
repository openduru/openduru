// 안드로이드에서는 화면만 띄운다(android.rs). 아래의 윈도우 앱 쪽은 넣지 않는다.
#![cfg_attr(mobile, allow(dead_code, unused_imports))]
use std::path::PathBuf;

#[cfg(mobile)]
mod android;
#[cfg(desktop)]
mod archive;
#[cfg(desktop)]
mod doc_list;
#[cfg(desktop)]
mod docx;
#[cfg(desktop)]
mod font_dir;
#[cfg(desktop)]
mod leftover;
#[cfg(desktop)]
mod media;
#[cfg(target_os = "macos")]
mod mac_menu;
#[cfg(windows)]
mod drag;
#[cfg(windows)]
mod keys;
#[cfg(windows)]
mod mpv;
#[cfg(desktop)]
mod ocr;
#[cfg(desktop)]
mod pack_list;
#[cfg(desktop)]
mod photo;
#[cfg(all(desktop, test))]
mod rights;
#[cfg(desktop)]
mod shell;
#[cfg(windows)]
mod pop;
#[cfg(windows)]
mod recent;
#[cfg(desktop)]
#[cfg_attr(not(windows), allow(dead_code))]
mod snap;
#[cfg(desktop)]
mod spell;
#[cfg(desktop)]
mod taskbar;
#[cfg(desktop)]
mod wins;

#[cfg(desktop)]
pub use docx::child_main as docx_child_main;
#[cfg(desktop)]
pub use leftover::child_main as leftover_child_main;
#[cfg(desktop)]
pub use openduru_archiver::child_main as archive_child_main;
#[cfg(desktop)]
pub use shell::{child_main as shell_child_main, take_job, Take};

/// 인자 가운데 앱이 여는 형식(src/formats.json)의 경로만 고른다. 상대 경로는 cwd 기준으로 바꾼다.
#[cfg(desktop)]
fn doc_args<I: IntoIterator<Item = std::ffi::OsString>>(args: I, cwd: Option<&std::path::Path>) -> Vec<String> {
    args.into_iter()
        .filter(|a| a.to_str().is_none_or(|a| !a.starts_with("--")))
        .filter_map(|arg| {
            let mut path = PathBuf::from(arg);
            if path.is_relative() {
                if let Some(c) = cwd {
                    path = c.join(path);
                }
            }
            let ext = path.extension()?.to_string_lossy().to_lowercase();
            ((shell::all_exts().any(|e| e == ext) || media::is_media(&ext)) && path.is_file()).then(|| path.to_string_lossy().into_owned())
        })
        .collect()
}

/// 명령줄에서 온 파일과 할 일: 앞에 `--add`(재생 목록에 추가)나 `--convert`(PDF로 변환)가 있을 수 있다
#[cfg(desktop)]
fn from_args<I: IntoIterator<Item = std::ffi::OsString>>(args: I, cwd: Option<&std::path::Path>) -> Vec<wins::Item> {
    let args: Vec<_> = args.into_iter().collect();
    let act = match args.first().and_then(|a| a.to_str()) {
        Some("--add") => Some("add"),
        Some("--convert") => Some("pdf"),
        _ => None,
    };
    doc_args(args, cwd).iter().map(|f| wins::Item::file(f, act)).collect()
}
/// 탐색기 메뉴에서 모은 파일을 켜 둔 앱에 넘긴다. 앱이 맡을 일이 아니면 false
#[cfg(desktop)]
pub fn hand_over(job: &shell::Job) -> bool {
    let (Some(flag), Ok(exe)) = (shell::app_job(&job.what), std::env::current_exe()) else { return false };
    // 명령줄은 3만 2천 자까지다. 넘치면 나눠 부른다
    let (mut list, mut len) = (Vec::<&String>::new(), 0);
    let run = |l: &[&String]| {
        if !l.is_empty() {
            let _ = std::process::Command::new(&exe).args(Some(flag).filter(|f| !f.is_empty())).args(l).spawn();
        }
    };
    for p in &job.paths {
        len += p.encode_utf16().count() + 3;
        if len > 30_000 {
            run(&list);
            std::thread::sleep(std::time::Duration::from_millis(900));
            (list, len) = (Vec::new(), p.len());
        }
        list.push(p);
    }
    run(&list);
    true
}

/// 맥: 파인더에서 연 파일. 켜지는 도중에 온 것은 wins가 모아 두었다가 첫 창과 함께 연다
#[cfg(target_os = "macos")]
fn opened(app: &tauri::AppHandle, urls: &[tauri::Url]) {
    let files = doc_args(urls.iter().filter_map(|u| u.to_file_path().ok()).map(Into::into), None);
    if !files.is_empty() {
        wins::open(app, files.iter().map(|f| wins::Item::file(f, None)).collect());
    }
}

/// 사용자가 고른 글꼴 폴더 안의 글꼴 이름 → 경로 목록. 이 PC 안에서만 읽어 쓰려고 쓴다.
#[cfg(desktop)]
#[tauri::command]
async fn font_dir_list(dir: String) -> Vec<font_dir::FontFile> {
    tauri::async_runtime::spawn_blocking(move || font_dir::scan(std::path::Path::new(&dir)))
        .await
        .unwrap_or_default()
}

/// 오픈두루 정보 창의 링크를 기본 브라우저로 연다. 정해 둔 주소만 연다(다른 주소는 무시).
const OPEN_LINKS: [&str; 5] = [
    "https://gomgom.net",
    "https://github.com/openduru/openduru",
    "https://openduru.com",
    // 함초롬 글꼴 받기 안내(한컴 다운로드 센터)
    "https://www.hancom.com/support/downloadCenter/download",
    "mailto:help@openduru.com",
];
#[tauri::command]
fn open_link(url: String) -> bool {
    if !OPEN_LINKS.contains(&url.as_str()) {
        return false;
    }
    open_in_browser(&url)
}

fn open_in_browser(url: &str) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // explorer에 주소를 주면 기본 브라우저로 연다(창 없이)
        return std::process::Command::new("explorer.exe").arg(url).creation_flags(0x0800_0000).spawn().is_ok();
    }
    #[cfg(target_os = "macos")]
    {
        return std::process::Command::new("open").arg(url).spawn().is_ok();
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        std::process::Command::new("xdg-open").arg(url).spawn().is_ok()
    }
}

/// 우리가 만든 웹 문서를 임시 폴더에 두고 기본 브라우저로 연다. 앞에 본 것은 지우고, 이것은 앱을 닫을 때 지운다(leftover.rs).
/// 화면이 이름이나 자리를 정하지 못하므로 다른 파일을 덮어쓰거나 프로그램을 열 수 없다.
#[cfg(desktop)]
#[tauri::command]
fn view_html(request: tauri::ipc::Request<'_>) -> bool {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else { return false };
    leftover::old_views();
    let dir = leftover::view_dir();
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis());
    let file = dir.join(format!("view-{stamp}.html"));
    if std::fs::create_dir_all(&dir).is_err() || std::fs::write(&file, bytes).is_err() {
        return false;
    }
    open_in_browser(&file.to_string_lossy())
}

/// 문서에 든 링크를 기본 브라우저(메일 앱)로 연다. 화면에서 주소를 보여 주고 허락을 받은 뒤에만 부른다.
/// 웹 주소와 전자 우편만 열고, 파일·프로그램을 가리키거나 명령줄에 끼어들 수 있는 글자가 든 주소는 거절한다.
#[tauri::command]
fn open_doc_link(url: String) -> bool {
    if !safe_link(&url) {
        return false;
    }
    open_in_browser(&url)
}

fn safe_link(url: &str) -> bool {
    let low = url.to_ascii_lowercase();
    let rest = ["https://", "http://", "mailto:"].iter().find_map(|p| low.strip_prefix(p));
    rest.is_some_and(|r| !r.is_empty() && !r.starts_with(['/', '\\', '.']))
        && url.chars().count() <= 2000
        && !url.chars().any(|c| c.is_control() || c.is_whitespace() || "\"'<>`^|\\{}".contains(c))
}

#[cfg(test)]
mod link_tests {
    #[test]
    fn only_web_and_mail() {
        for ok in ["https://a.kr/x?q=1&b=2#z", "http://한글.kr/", "mailto:a@b.kr"] {
            assert!(super::safe_link(ok), "{ok}");
        }
        for no in ["file:///c:/a.exe", "C:\\a.exe", "javascript:alert(1)", "https:///x", "https://a.kr/\" /c", "https://a.kr b", "\\\\srv\\x", "ms-settings:", "https://"] {
            assert!(!super::safe_link(no), "{no}");
        }
    }
}

/// 앱 창이 옮겨 가도 되는 주소인가. 앱 화면 자신뿐이고, 문서나 붙인 글이 앱 창을 바깥 누리집으로 바꾸지 못한다.
fn stays_in_app(url: &tauri::Url) -> bool {
    match url.scheme() {
        "tauri" | "about" | "blob" => true,
        "http" | "https" => url.host_str() == Some("tauri.localhost") || (cfg!(debug_assertions) && url.host_str() == Some("localhost")),
        _ => false,
    }
}

#[cfg(test)]
mod window_tests {
    #[test]
    fn window_never_leaves_the_app() {
        for (url, ok) in [("http://tauri.localhost/index.html", true), ("about:blank", true), ("https://gomgom.net/", false), ("http://tauri.localhost.a.kr/", false), ("file:///c:/a.html", false), ("data:text/html,x", false)] {
            assert_eq!(super::stays_in_app(&url.parse().unwrap()), ok, "{url}");
        }
    }
}

/// 지금 앞 창이 누구 것인지("self"·"hangul"·"other"·"none"). 변환이 끝났을 때 앞으로 나올지 정한다.
#[cfg(desktop)]
#[tauri::command]
fn foreground_owner() -> String {
    openduru_pdfconvert::hangul::foreground_owner().to_string()
}

/// 한자를 간체(simple)나 번체로. 윈도우에 든 글자표를 쓴다. 글자 수는 그대로다.
#[tauri::command]
fn han_variant(text: String, simple: bool) -> Result<String, String> {
    #[cfg(windows)]
    {
        #[link(name = "kernel32")]
        extern "system" {
            fn LCMapStringEx(
                locale: *const u16, flags: u32, src: *const u16, src_len: i32, dest: *mut u16, dest_len: i32,
                version: *const std::ffi::c_void, reserved: *const std::ffi::c_void, sort: isize,
            ) -> i32;
        }
        let src: Vec<u16> = text.encode_utf16().collect();
        if src.is_empty() || src.len() > 100_000 {
            return Ok(text);
        }
        let locale: Vec<u16> = "zh-CN\0".encode_utf16().collect();
        let mut out = vec![0u16; src.len()];
        // LCMAP_SIMPLIFIED_CHINESE · LCMAP_TRADITIONAL_CHINESE. 길이가 같은 자리에만 적으므로 넘치지 않는다
        let flags = if simple { 0x0200_0000 } else { 0x0400_0000 };
        let n = unsafe {
            LCMapStringEx(locale.as_ptr(), flags, src.as_ptr(), src.len() as i32, out.as_mut_ptr(), out.len() as i32, std::ptr::null(), std::ptr::null(), 0)
        };
        if n as usize != src.len() {
            return Err("han_variant".into());
        }
        return String::from_utf16(&out).map_err(|e| e.to_string());
    }
    #[cfg(not(windows))]
    {
        let _ = (text, simple);
        Err("han_variant".into())
    }
}

/// 한글로 PDF를 만드는 동안 다른 프로그램(한글·Hancom PDF 창)이 맨 앞으로 나와 포커스를 가져가지 못하게 잠근다.
/// 윈도우 규칙상 지금 앞 창인 프로그램(오픈두루)이 부를 때만 효과가 있다. 오픈두루를 맨 위에 고정하지는 않는다.
#[tauri::command]
fn focus_lock(lock: bool) -> bool {
    #[cfg(windows)]
    {
        #[link(name = "user32")]
        extern "system" {
            fn LockSetForegroundWindow(code: u32) -> i32;
        }
        // LSFW_LOCK = 1, LSFW_UNLOCK = 2
        return unsafe { LockSetForegroundWindow(if lock { 1 } else { 2 }) } != 0;
    }
    #[cfg(not(windows))]
    {
        let _ = lock;
        false
    }
}

/// 첫 화면을 다 그린 뒤 앱이 부른다: 숨겨 둔 창을 보인다
#[cfg(desktop)]
#[tauri::command]
fn app_ready(window: tauri::WebviewWindow) {
    wins::show(&window);
}

/// setup()에서 깜빡임을 줄이려 숨긴 창을 작업 영역 크기로 키웠으므로,
/// 최대화를 풀었을 때(복원 단추) 돌아갈 보통 창 크기를 size(배율을 곱하기 전)로 되돌려 둔다.
#[cfg(windows)]
fn set_normal_bounds(window: &tauri::WebviewWindow, size: (f64, f64)) {
    #[repr(C)]
    struct Point { x: i32, y: i32 }
    #[repr(C)]
    struct Rect { left: i32, top: i32, right: i32, bottom: i32 }
    #[repr(C)]
    struct WindowPlacement {
        length: u32,
        flags: u32,
        show_cmd: u32,
        min_pos: Point,
        max_pos: Point,
        normal_pos: Rect,
    }
    #[link(name = "user32")]
    extern "system" {
        fn GetWindowPlacement(hwnd: *mut core::ffi::c_void, lpwndpl: *mut WindowPlacement) -> i32;
        fn SetWindowPlacement(hwnd: *mut core::ffi::c_void, lpwndpl: *const WindowPlacement) -> i32;
    }
    let Ok(hwnd) = window.hwnd() else { return };
    let scale = window.scale_factor().unwrap_or(1.0);
    let (w, h) = ((size.0 * scale).round() as i32, (size.1 * scale).round() as i32);
    let (left, top) = match window.current_monitor().or_else(|_| window.primary_monitor()) {
        Ok(Some(m)) => {
            let wa = m.work_area();
            (
                wa.position.x + ((wa.size.width as i32 - w) / 2).max(0),
                wa.position.y + ((wa.size.height as i32 - h) / 2).max(0),
            )
        }
        _ => (100, 80),
    };
    let mut wp = WindowPlacement {
        length: core::mem::size_of::<WindowPlacement>() as u32,
        flags: 0,
        show_cmd: 0,
        min_pos: Point { x: 0, y: 0 },
        max_pos: Point { x: 0, y: 0 },
        normal_pos: Rect { left: 0, top: 0, right: 0, bottom: 0 },
    };
    unsafe {
        if GetWindowPlacement(hwnd.0 as *mut core::ffi::c_void, &mut wp) != 0 {
            wp.normal_pos = Rect { left, top, right: left + w, bottom: top + h };
            let _ = SetWindowPlacement(hwnd.0 as *mut core::ffi::c_void, &wp);
        }
    }
}

#[cfg(desktop)]
#[cfg(not(windows))]
fn set_normal_bounds(_window: &tauri::WebviewWindow, _size: (f64, f64)) {}

/// 문서를 고치는 중인지(커서가 글에 있는지). 이때만 Alt+Space를 창 메뉴 대신 고정폭 빈칸으로 쓴다.
/// 창마다 따로 적는다
static TYPING: std::sync::Mutex<Vec<String>> = std::sync::Mutex::new(Vec::new());

#[tauri::command]
fn typing(window: tauri::WebviewWindow, on: bool) {
    let mut all = TYPING.lock().unwrap_or_else(|e| e.into_inner());
    all.retain(|l| l != window.label());
    if on {
        all.push(window.label().into());
    }
}

/// Alt+Space는 웹 화면에 오지 않고 윈도우가 창 메뉴를 연다. 글을 치는 중이면 메뉴를 막고 화면에 `alt-space`로 알린다.
#[cfg(windows)]
fn watch_alt_space(window: &tauri::WebviewWindow) {
    use core::ffi::c_void;
    type Proc = unsafe extern "system" fn(*mut c_void, u32, usize, isize, usize, usize) -> isize;
    #[link(name = "comctl32")]
    extern "system" {
        fn SetWindowSubclass(hwnd: *mut c_void, proc: Proc, id: usize, data: usize) -> i32;
        fn DefSubclassProc(hwnd: *mut c_void, msg: u32, w: usize, l: isize) -> isize;
    }
    unsafe extern "system" fn proc(hwnd: *mut c_void, msg: u32, w: usize, l: isize, _id: usize, data: usize) -> isize {
        const WM_NCDESTROY: u32 = 0x0082;
        const WM_SYSCOMMAND: u32 = 0x0112;
        const SC_KEYMENU: usize = 0xF100;
        if msg == WM_NCDESTROY {
            drop(Box::from_raw(data as *mut (tauri::AppHandle, String)));
            return DefSubclassProc(hwnd, msg, w, l);
        }
        if msg == WM_SYSCOMMAND && w & 0xFFF0 == SC_KEYMENU && l == 0x20 {
            use tauri::Emitter;
            let (app, label) = &*(data as *const (tauri::AppHandle, String));
            if TYPING.lock().unwrap_or_else(|e| e.into_inner()).contains(label) {
                let _ = app.emit_to(label, "alt-space", ());
                return 0;
            }
        }
        DefSubclassProc(hwnd, msg, w, l)
    }
    use tauri::Manager;
    let win = window.clone();
    // 창에 끼워 넣는 일은 그 창을 만든 줄기에서만 된다
    let _ = window.run_on_main_thread(move || {
        let Ok(hwnd) = win.hwnd() else { return };
        let data = Box::into_raw(Box::new((win.app_handle().clone(), win.label().to_string())));
        unsafe {
            if SetWindowSubclass(hwnd.0 as *mut c_void, proc, 1, data as usize) == 0 {
                drop(Box::from_raw(data));
            }
        }
    });
}

#[cfg(not(windows))]
fn watch_alt_space(_window: &tauri::WebviewWindow) {}

/// '문제 알리기'에 담을, 마지막으로 멈춘 자리 한 줄(note_panics가 적은 것). 없으면 빈 글
#[tauri::command]
fn last_panic(app: tauri::AppHandle) -> String {
    use tauri::Manager;
    app.path().app_log_dir().ok().and_then(|d| std::fs::read_to_string(d.join("last-panic.txt")).ok()).unwrap_or_default()
}

/// 앱 안에서 잘못된 곳이 있으면 자리(소스 파일과 줄)만 적어 둔다. 문서 이름이나 내용은 적지 않는다.
fn note_panics(app: &tauri::App) {
    use tauri::Manager;
    let Ok(dir) = app.path().app_log_dir() else { return };
    let before = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        if let Some(at) = info.location() {
            let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs());
            let _ = std::fs::create_dir_all(&dir);
            // 마지막 것만 남긴다
            let _ = std::fs::write(dir.join("last-panic.txt"), format!("{} {now} {}:{}:{}\n", env!("CARGO_PKG_VERSION"), at.file(), at.line(), at.column()));
        }
        before(info);
    }));
}

#[cfg(desktop)]
pub fn run() {
    use openduru_pdfconvert::tauri_glue as pdfconv;
    let builder = tauri::Builder::default();
    // 이미 떠 있을 때 다른 파일을 두 번 누르면 그 종류의 창으로 보낸다
    let builder = builder.manage(archive::Workers::default()).manage(wins::Wins::new()).plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
        wins::open(app, from_args(args.into_iter().skip(1).map(std::ffi::OsString::from), Some(std::path::Path::new(&cwd))));
    }));
    builder
        .manage(pdfconv::ConvertState::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri::plugin::Builder::<tauri::Wry>::new("stay").on_navigation(|_, url| stays_in_app(url)).build())
        .setup(|app| {
            #[cfg(windows)]
            recent::at_start(&app.config().identifier);
            note_panics(app);
            #[cfg(target_os = "macos")]
            mac_menu::set(app.handle())?;
            // 지난번에 갑자기 꺼져 남은 사본을 지운다
            leftover::at_start();
            wins::start(app.handle(), from_args(std::env::args_os().skip(1), None));
            Ok(())
        })
        .on_window_event(|w, e| {
            #[cfg(windows)]
            mpv::on_event(w, e);
            wins::on_event(w, e);
        })
        .manage(docx::Engines::default())
        .invoke_handler(handler())
        .build(app_context())
        .expect("앱을 시작하지 못했습니다")
        .run(|_app, event| {
            #[cfg(target_os = "macos")]
            match &event {
                tauri::RunEvent::Opened { urls } => opened(_app, urls),
                // 맥은 마지막 창을 닫아도 앱이 Dock에 남는다. 끝내기 메뉴(⌘Q)로만 끝난다
                tauri::RunEvent::ExitRequested { code: None, api, .. } if !mac_menu::quitting() => api.prevent_exit(),
                // Dock 그림을 눌렀는데 보이는 창이 없으면 홈 창을 띄운다
                tauri::RunEvent::Reopen { has_visible_windows: false, .. } => wins::open(_app, vec![]),
                _ => {}
            }
            if let tauri::RunEvent::Exit = event {
                leftover::at_exit();
            }
        });
}

/// 앱의 창이 부르는 일 모두
#[cfg(desktop)]
fn handler() -> impl Fn(tauri::ipc::Invoke) -> bool + Send + Sync + 'static {
    use openduru_pdfconvert::tauri_glue as pdfconv;
    tauri::generate_handler![
        app_ready,
        wins::window_start,
        wins::window_route,
        wins::window_give,
        wins::window_take,
        wins::window_tabs,
        wins::window_home,
        wins::window_rules,
        wins::list_window,
        wins::media_shape,
        typing,
        last_panic,
        foreground_owner,
        han_variant,
        view_html,
        font_dir_list,
        doc_list::doc_list,
        pack_list::pack_list,
        pack_list::show_folder,
        photo::photo_pixels,
        media::media_open,
        media::media_beside,
        media::media_peek,
        media::media_subs,
        media::media_sub,
        media::media_outside,
        #[cfg(windows)]
        pop::pop_menu,
        #[cfg(windows)]
        drag::arc_drag,
        #[cfg(windows)]
        recent::recent_add,
        #[cfg(windows)]
        recent::recent_drop,
        #[cfg(windows)]
        mpv::mpv_open,
        #[cfg(windows)]
        mpv::mpv_place,
        #[cfg(windows)]
        mpv::mpv_set,
        #[cfg(windows)]
        mpv::mpv_shot,
        #[cfg(windows)]
        mpv::mpv_info,
        #[cfg(windows)]
        mpv::mpv_close,
        docx::docx_to_pdf,
        docx::word_open,
        docx::word_call,
        docx::word_close,
        ocr::ocr_state,
        ocr::ocr_page,
        spell::spell_model_path,
        spell::spell_model_get,
        spell::spell_model_stop,
        spell::spell_model_take,
        spell::spell_model_remove,
        open_link,
        open_doc_link,
        focus_lock,
        pdfconv::hangul_status,
        pdfconv::hwp_collect,
        pdfconv::hwp_plan,
        pdfconv::hangul_convert,
        pdfconv::hangul_cancel,
        pdfconv::pdf_temp_dir,
        pdfconv::pdf_temp_cleanup,
        pdfconv::webview_print_pdf,
        shell::shell_apply,
        shell::shell_apps,
        shell::shell_default_apps,
        #[cfg(desktop)]
        archive::arc_start,
        #[cfg(desktop)]
        archive::arc_ask,
        #[cfg(desktop)]
        archive::arc_stop,
        #[cfg(desktop)]
        archive::arc_close,
        #[cfg(desktop)]
        archive::arc_place,
        #[cfg(desktop)]
        archive::arc_peek_dir,
        #[cfg(desktop)]
        archive::arc_open_outside,
    ]
}
/// 탐색기 메뉴의 작은 창이 부르는 일. 압축을 풀고 묶는 데 드는 것만 둔다(tests/rights.test.mjs가 화면 쪽과 견준다)
#[cfg(desktop)]
fn job_handler() -> impl Fn(tauri::ipc::Invoke) -> bool + Send + Sync + 'static {
    tauri::generate_handler![
        job_take,
        pack_list::pack_list,
        pack_list::show_folder,
        archive::arc_start,
        archive::arc_ask,
        archive::arc_stop,
        archive::arc_close,
        archive::arc_place,
    ]
}
/// 탐색기 메뉴에서 온 일. 작은 창의 화면이 한 번 물어본다
#[cfg(desktop)]
#[tauri::command]
fn job_take(job: tauri::State<std::sync::Mutex<Option<shell::Job>>>) -> Option<shell::Job> {
    job.lock().unwrap().take()
}

/// 앱 설정. 맥은 부를 때마다 Info.plist를 같은 이름의 심볼로 박으므로 이 함수 한 곳에서만 부른다
#[cfg(desktop)]
fn app_context() -> tauri::Context<tauri::Wry> {
    tauri::generate_context!()
}

/// 탐색기 메뉴의 일을 작은 창으로 한다. 떠 있는 앱과 문서에는 손대지 않는다(다른 프로세스, 다른 창)
#[cfg(desktop)]
pub fn run_job(job: shell::Job) {
    let mut context = app_context();
    context.config_mut().app.windows.clear();
    let wide = matches!(job.what.as_str(), "pack" | "unpack" | "hash");
    tauri::Builder::default()
        .manage(archive::Workers::default())
        .manage(std::sync::Mutex::new(Some(job)))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri::plugin::Builder::<tauri::Wry>::new("stay").on_navigation(|_, url| stays_in_app(url)).build())
        .setup(move |app| {
            note_panics(app);
            let (w, h) = if wide { (560.0, 520.0) } else { (460.0, 190.0) };
            tauri::WebviewWindowBuilder::new(app, "job", tauri::WebviewUrl::App("job.html".into()))
                .title(openduru_pdfconvert::app_name())
                .inner_size(w, h)
                .resizable(wide)
                .maximizable(false)
                .center()
                .visible(false)
                .focused(true)
                .build()?;
            Ok(())
        })
        .invoke_handler(job_handler())
        .run(context)
        .expect("작은 창을 열지 못했습니다");
}
