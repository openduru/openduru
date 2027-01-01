//! 레지스트리 읽고 쓰기(윈도우). 지금 사용자의 자리만 다룬다.
use super::plan::{self, Put, VERB};
use std::io::{ErrorKind, Result};
use winreg::enums::{HKEY_CURRENT_USER, KEY_READ, KEY_WRITE};
use winreg::RegKey;

const CLASSES: &str = r"Software\Classes";

/// 두루두루가 적은 것을 모두 지우고 새로 적는다
pub fn apply(puts: &[Put], exe: &str) -> Result<()> {
    let user = RegKey::predef(HKEY_CURRENT_USER);
    clear(&user);
    let mut last: Option<(String, RegKey)> = None;
    for p in puts {
        if last.as_ref().is_none_or(|(k, _)| *k != p.key) {
            last = Some((p.key.clone(), user.create_subkey(&p.key)?.0));
        }
        last.as_ref().unwrap().1.set_value(p.name, &p.value)?;
    }
    documents(&user, puts, exe);
    // 탐색기에 바뀐 것을 알린다
    #[link(name = "shell32")]
    extern "system" {
        fn SHChangeNotify(event: i32, flags: u32, a: *const core::ffi::c_void, b: *const core::ffi::c_void);
    }
    unsafe { SHChangeNotify(0x0800_0000, 0, std::ptr::null(), std::ptr::null()) };
    Ok(())
}

fn drop_tree(root: &RegKey, key: &str) {
    if let Err(e) = root.delete_subkey_all(key) {
        if e.kind() != ErrorKind::NotFound {
            eprintln!("{key}: {e}");
        }
    }
}

fn clear(user: &RegKey) {
    for place in plan::menu_places() {
        let Ok(k) = user.open_subkey_with_flags(&place, KEY_READ | KEY_WRITE) else { continue };
        for name in k.enum_keys().flatten().filter(|n| n.starts_with(VERB)).collect::<Vec<_>>() {
            drop_tree(&k, &name);
        }
    }
    for set in plan::SETS {
        drop_tree(user, &format!(r"{CLASSES}\{VERB}menu.{set}"));
    }
    for p in plan::prog_ids() {
        drop_tree(user, &format!(r"{CLASSES}\{p}"));
    }
    for e in plan::all_exts() {
        if let Ok(k) = user.open_subkey_with_flags(format!(r"{CLASSES}\.{e}\OpenWithProgids"), KEY_READ | KEY_WRITE) {
            for p in plan::prog_ids().chain(["HWP", "HWPX", "PDF"].map(String::from)) {
                let _ = k.delete_value(&p);
            }
        }
    }
    drop_tree(user, r"Software\OpenDuru\Capabilities");
    drop_tree(user, plan::MODERN);
    // 설치 프로그램도 이 자리를 쓴다. 비었을 때만 지운다
    if user.open_subkey(r"Software\OpenDuru").is_ok_and(|k| k.enum_keys().next().is_none() && k.enum_values().next().is_none()) {
        let _ = user.delete_subkey(r"Software\OpenDuru");
    }
    if let Ok(k) = user.open_subkey_with_flags(r"Software\RegisteredApplications", KEY_WRITE) {
        let _ = k.delete_value(plan::REGISTERED);
    }
}

/// HWP·HWPX·PDF는 설치 프로그램이 확장자의 기본값도 적는다(앞의 값은 'HWP_backup'에 남긴다).
/// 연결을 끄면 앞의 값으로 되돌리고, 켜면 다시 적는다. 사용자가 고른 기본 앱이 있으면 윈도우는 이 값을 보지 않는다
fn documents(user: &RegKey, puts: &[Put], exe: &str) {
    if puts.is_empty() {
        return; // 지우기 전: 설치 프로그램이 스스로 되돌린다
    }
    for (ext, prog) in [("hwp", "HWP"), ("hwpx", "HWPX"), ("pdf", "PDF")] {
        let Ok(k) = user.open_subkey_with_flags(format!(r"{CLASSES}\.{ext}"), KEY_READ | KEY_WRITE) else { continue };
        // 설치 프로그램이 만든 이름이 이 앱을 가리킬 때만 손댄다
        let ours = user.open_subkey(format!(r"{CLASSES}\{prog}\shell\open\command")).and_then(|c| c.get_value::<String, _>("")).is_ok_and(|c| c.to_lowercase().contains(&exe.to_lowercase()));
        if !ours {
            continue;
        }
        let now: String = k.get_value("").unwrap_or_default();
        let on = puts.iter().any(|p| p.name == prog && p.key.ends_with(&format!(r"\.{ext}\OpenWithProgids")));
        let back = format!("{prog}_backup");
        if !on && now == prog {
            let _ = k.set_value("", &k.get_value::<String, _>(&back).unwrap_or_default());
        } else if on && now != prog && k.get_raw_value(&back).is_ok() {
            let _ = k.set_value(&back, &now).and_then(|_| k.set_value("", &prog));
        }
    }
}

/// 새 메뉴 꾸러미가 이 사용자에게 깔려 있는가
pub fn has_package(family: &str) -> bool {
    #[link(name = "kernel32")]
    extern "system" {
        fn GetPackagesByPackageFamily(family: *const u16, count: *mut u32, names: *mut *mut u16, len: *mut u32, buffer: *mut u16) -> i32;
    }
    let name: Vec<u16> = family.encode_utf16().chain([0]).collect();
    let (mut count, mut len) = (0u32, 0u32);
    unsafe { GetPackagesByPackageFamily(name.as_ptr(), &mut count, std::ptr::null_mut(), &mut len, std::ptr::null_mut()) };
    count > 0
}

/// 확장자를 지금 여는 프로그램의 이름
pub fn app_of(ext: &str) -> Option<String> {
    #[link(name = "shlwapi")]
    extern "system" {
        fn AssocQueryStringW(flags: u32, what: i32, assoc: *const u16, extra: *const u16, out: *mut u16, len: *mut u32) -> i32;
    }
    let assoc: Vec<u16> = format!(".{ext}\0").encode_utf16().collect();
    let (mut out, mut len) = ([0u16; 512], 512u32);
    // ASSOCSTR_FRIENDLYAPPNAME = 4, ASSOCF_NOTRUNCATE = 0x20
    let r = unsafe { AssocQueryStringW(0x20, 4, assoc.as_ptr(), std::ptr::null(), out.as_mut_ptr(), &mut len) };
    let name = String::from_utf16_lossy(&out[..(len as usize).saturating_sub(1).min(511)]);
    let own = name.eq_ignore_ascii_case("openduru") || name.eq_ignore_ascii_case("openduru.exe") || name == "두루두루" || name.starts_with("광고 없는 무료");
    (r == 0 && !name.is_empty()).then(|| if own { openduru_pdfconvert::app_name().into() } else { name })
}
