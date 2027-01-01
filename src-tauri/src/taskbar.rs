//! 창마다 다른 아이콘. 윈도우 작업 표시줄에서도 압축 창과 사진·영상 창이 문서 창과 따로 묶이게 한다.
//! 맥은 앱 하나에 Dock 아이콘 하나가 보통이라 그대로 둔다.
use crate::wins::Kind;

#[cfg(not(windows))]
pub fn dress(_: &tauri::WebviewWindow, _: Kind) {}

/// 문서 창은 앱의 것을 그대로 쓴다(시작 메뉴와 작업 표시줄에 고정한 그림과 같이 묶이게)
#[cfg(windows)]
pub fn dress(w: &tauri::WebviewWindow, kind: Kind) {
    let (name, ico): (&str, &'static [u8]) = match kind {
        Kind::Doc => return,
        Kind::Archive => ("com.openduru.app.archive", include_bytes!("../icons/window-archive.ico")),
        Kind::Media => ("com.openduru.app.media", include_bytes!("../icons/window-media.ico")),
    };
    let win = w.clone();
    // 창의 것은 그 창을 만든 줄기에서 바꾼다
    let _ = w.run_on_main_thread(move || {
        if let Ok(h) = win.hwnd() {
            icons(h.0 as _, ico);
            if let Err(e) = group(h.0 as _, name) {
                eprintln!("작업 표시줄: {e}");
            }
        }
    });
}

#[cfg(windows)]
fn group(hwnd: *mut core::ffi::c_void, name: &str) -> windows::core::Result<()> {
    use windows::Win32::Foundation::{HWND, PROPERTYKEY};
    use windows::Win32::System::Com::StructuredStorage::PROPVARIANT;
    use windows::Win32::UI::Shell::PropertiesSystem::{IPropertyStore, SHGetPropertyStoreForWindow};
    const fn key(pid: u32) -> PROPERTYKEY {
        PROPERTYKEY { fmtid: windows::core::GUID::from_u128(0x9F4C2855_9F79_4B39_A8D0_E1D42DE1D5F3), pid }
    }
    unsafe {
        let s: IPropertyStore = SHGetPropertyStoreForWindow(HWND(hwnd))?;
        // 이 묶음은 작업 표시줄에 고정하지 못한다(고정해도 파일 없이는 띄울 것이 없다). 이름보다 먼저 적어야 듣는다
        s.SetValue(&key(9), &PROPVARIANT::from(true))?;
        s.SetValue(&key(5), &PROPVARIANT::from(name))
    }
}

/// ICO에서 크기에 맞는 그림을 골라 창의 작은 그림(제목 줄)과 큰 그림(작업 표시줄, Alt+Tab)으로
#[cfg(windows)]
fn icons(hwnd: *mut core::ffi::c_void, ico: &'static [u8]) {
    use core::ffi::c_void;
    #[link(name = "user32")]
    extern "system" {
        fn CreateIconFromResourceEx(bits: *const u8, len: u32, icon: i32, ver: u32, cx: i32, cy: i32, flags: u32) -> *mut c_void;
        fn SendMessageW(hwnd: *mut c_void, msg: u32, w: usize, l: isize) -> isize;
        fn GetDpiForWindow(hwnd: *mut c_void) -> u32;
    }
    const WM_SETICON: u32 = 0x0080;
    let dpi = unsafe { GetDpiForWindow(hwnd) }.max(96) as i32;
    for (which, base) in [(0usize, 16), (1, 32)] {
        let want = base * dpi / 96;
        let Some(b) = pick(ico, want) else { continue };
        unsafe {
            let h = CreateIconFromResourceEx(b.as_ptr(), b.len() as u32, 1, 0x0003_0000, want, want, 0);
            if !h.is_null() {
                SendMessageW(hwnd, WM_SETICON, which, h as isize); // 창이 닫힐 때까지 쓴다
            }
        }
    }
}
/// want보다 작지 않은 것 가운데 가장 작은 그림
#[cfg(any(windows, test))]
fn pick(ico: &[u8], want: i32) -> Option<&[u8]> {
    let u32_at = |o: usize| Some(u32::from_le_bytes(ico.get(o..o + 4)?.try_into().ok()?) as usize);
    let n = u16::from_le_bytes(ico.get(4..6)?.try_into().ok()?) as usize;
    let all = (0..n).filter_map(|i| {
        let e = 6 + i * 16;
        let px = match *ico.get(e)? { 0 => 256, x => x as i32 };
        let (len, at) = (u32_at(e + 8)?, u32_at(e + 12)?);
        Some((px, ico.get(at..at + len)?))
    });
    let all: Vec<_> = all.collect();
    all.iter().filter(|x| x.0 >= want).min_by_key(|x| x.0).or_else(|| all.iter().max_by_key(|x| x.0)).map(|x| x.1)
}

#[cfg(test)]
mod tests {
    #[test]
    fn picks_the_right_size() {
        for ico in [&include_bytes!("../icons/window-archive.ico")[..], &include_bytes!("../icons/window-media.ico")[..]] {
            let wide = |want| { let b = super::pick(ico, want).unwrap(); if b.starts_with(b"\x89PNG") { u32::from_be_bytes(b[16..20].try_into().unwrap()) } else { u32::from_le_bytes(b[4..8].try_into().unwrap()) } };
            assert_eq!([wide(16), wide(20), wide(30), wide(56), wide(999)], [16, 20, 32, 64, 256]);
        }
    }
}
