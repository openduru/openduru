//! 안드로이드·iOS 앱. 문서를 여는 일은 모두 화면(src/mobile/)과 코틀린(src-tauri/android/)·스위프트(src-tauri/ios/)가 하고, 여기서는 창만 띄운다.

#[tauri::mobile_entry_point]
pub fn run() {
    let stay = tauri::plugin::Builder::<tauri::Wry>::new("stay").on_navigation(|_, url| super::stays_in_app(url));
    #[cfg(target_os = "ios")]
    let stay = stay.js_init_script(include_str!("../ios/bridge.js"));
    tauri::Builder::default()
        .plugin(stay.build())
        .setup(|_app| {
            #[cfg(target_os = "ios")]
            {
                use tauri::Manager;
                // 스위프트가 사진·영상·소리를 올려 두는 곳(DuruBridge.swift의 shelf)만 asset:// 로 읽게 한다
                let _ = _app.asset_protocol_scope().allow_directory(std::env::temp_dir().join("media"), true);
                if let Some(w) = _app.get_webview_window("main") {
                    w.with_webview(|v| attach_bridge(v.inner(), v.view_controller()))?;
                }
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("앱을 시작하지 못했습니다")
        .run(|_app, _event| {
            // 다른 앱에서 '두루두루로 열기'로 보낸 파일(Info.ios.plist: 앱 안에 사본을 받는다)
            #[cfg(target_os = "ios")]
            if let tauri::RunEvent::Opened { urls } = _event {
                urls.iter().filter_map(|u| u.to_file_path().ok()).for_each(|p| open_path(&p));
            }
        });
}

/// 받은 파일을 스위프트(DuruBridge.openPath:)에 넘긴다
#[cfg(target_os = "ios")]
fn open_path(path: &std::path::Path) {
    use std::ffi::{c_char, c_void, CString};
    extern "C" {
        fn objc_getClass(name: *const c_char) -> *mut c_void;
        fn sel_registerName(name: *const c_char) -> *mut c_void;
        fn objc_msgSend();
    }
    let Ok(p) = CString::new(path.to_string_lossy().as_bytes()) else { return };
    unsafe {
        let class = objc_getClass(c"DuruBridge".as_ptr());
        if class.is_null() { return; }
        let send: extern "C" fn(*mut c_void, *mut c_void, *const c_char) = std::mem::transmute(objc_msgSend as *const ());
        send(class, sel_registerName(c"openPath:".as_ptr()), p.as_ptr());
    }
}

/// 스위프트 다리(DuruBridge.attachWeb:host:)를 창에 붙인다. 링크할 때 스위프트를 찾지 않도록 objc 런타임으로 부른다(cdylib도 만들기 때문)
#[cfg(target_os = "ios")]
fn attach_bridge(web: *mut std::ffi::c_void, host: *mut std::ffi::c_void) {
    use std::ffi::{c_char, c_void};
    extern "C" {
        fn objc_getClass(name: *const c_char) -> *mut c_void;
        fn sel_registerName(name: *const c_char) -> *mut c_void;
        fn objc_msgSend();
    }
    unsafe {
        let class = objc_getClass(c"DuruBridge".as_ptr());
        if class.is_null() { return; } // 스위프트 파일을 잇지 않은 빌드(tools/ios/prepare.mjs)
        let send: extern "C" fn(*mut c_void, *mut c_void, *mut c_void, *mut c_void) = std::mem::transmute(objc_msgSend as *const ());
        send(class, sel_registerName(c"attachWeb:host:".as_ptr()), web, host);
    }
}
