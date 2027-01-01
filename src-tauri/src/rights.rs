//! 앱 창의 파일 권한(capabilities/default.json)이 할 일은 막지 않고, 하지 않는 일은 막는지. fs 플러그인과 같은 도구로 견준다.
use serde_json::Value;
use std::path::{Path, PathBuf};
use tauri::scope::fs::Scope;
use tauri::utils::config::FsScope;
use tauri::Manager;

struct Rights(tauri::App<tauri::test::MockRuntime>, Value);
impl Rights {
    fn new() -> Self {
        let app = tauri::test::mock_builder().build(tauri::test::mock_context(tauri::test::noop_assets())).unwrap();
        Rights(app, serde_json::from_str(include_str!("../capabilities/default.json")).unwrap())
    }
    fn list(&self, id: &str, key: &str) -> Vec<PathBuf> {
        let all = self.1["permissions"].as_array().unwrap();
        all.iter().filter(|p| p["identifier"] == id).flat_map(|p| p[key].as_array().cloned().unwrap_or_default()).map(|e| e["path"].as_str().unwrap().into()).collect()
    }
    /// 창에서 고르지 않은 파일에 그 일을 할 수 있는가
    fn may(&self, what: &str, p: impl AsRef<Path>) -> bool {
        let deny = self.list("fs:scope", "deny");
        assert!(self.list("fs:scope", "allow").is_empty() && !deny.is_empty());
        let s = Scope::new(&self.0, &FsScope::Scope { allow: self.list(&format!("fs:allow-{what}"), "allow"), deny, require_literal_leading_dot: Some(false) }).unwrap();
        s.is_allowed(&p) && !s.is_forbidden(&p)
    }
}

#[test]
fn opens_what_the_app_handles() {
    let r = Rights::new();
    let dir = std::env::temp_dir().join(format!("openduru-rights-{}", std::process::id())).join("새 폴더 (1)[가]");
    std::fs::create_dir_all(&dir).unwrap();
    // 있는 파일은 진짜 자리(윈도우는 \\?\로 시작한다)로 견준다
    for n in ["가.HWP", "나.hwpx", "성적.XlsX", "다.pdf", "사진.JPG", "글꼴.ttf"] {
        std::fs::write(dir.join(n), b"x").unwrap();
        assert!(r.may("read-file", dir.join(n)), "{n}");
    }
    for n in ["비밀.key", "Login Data", "a.exe", "설정.json", ".gitconfig"] {
        std::fs::write(dir.join(n), b"x").unwrap();
        assert!(!r.may("read-file", dir.join(n)) && !r.may("write-file", dir.join(n)) && !r.may("remove", dir.join(n)), "{n}");
        assert!(r.may("exists", dir.join(n)) || n == "a.exe", "{n}");
    }
    // 저장: 새 파일, 바꿔 끼우기, 옆에 두는 백업
    for n in ["새 문서.hwpx", "나.hwpx.openduru-tmp", "나.hwpx.bak", "쪽_1.png", "성적 (고치기 전).xlsx", "수업.ppsm", "틀.potx"] {
        assert!(r.may("write-file", dir.join(n)), "{n}");
    }
    assert!(r.may("rename", dir.join("나.hwpx.openduru-tmp")) && r.may("rename", dir.join("나.hwpx")));
    assert!(r.may("remove", dir.join("나.hwpx.1a2b3c4d.openduru-tmp")), "저장하다 만 임시 파일을 치운다");
    assert!(!r.may("remove", dir.join("나.hwpx")), "사용자의 문서는 지우지 못한다");
    std::fs::remove_dir_all(dir.parent().unwrap()).unwrap();
}

#[test]
fn other_drives_and_shares() {
    let r = Rights::new();
    let all: &[&str] = if cfg!(windows) { &[r"\\학교서버\공유\3학년\가.hwp", r"\\?\UNC\srv\공유\가.hwp", r"E:\가.hwp", r"\\?\D:\문서\가.hwp", "D:/문서/가.hwp"] } else { &["/mnt/usb/가.hwp", "/가.hwp"] };
    for p in all {
        assert!(r.may("read-file", p) && r.may("write-file", p), "{p}");
    }
}

#[test]
fn never_programs() {
    let r = Rights::new();
    let d = if cfg!(windows) { r"C:\Users\a\" } else { "/home/a/" };
    // 끝에 점이나 빈칸, 딸린 자료 이름을 붙이면 윈도우는 a.exe로 만든다
    for n in ["a.exe", "a.EXE", "a.exe.", "a.exe ", "a.exe::$DATA", "a.lnk", "a.ps1", "a", "a.ini", "a.json"] {
        for what in ["read-file", "write-file", "rename", "remove"] {
            assert!(!r.may(what, format!("{d}{n}")), "{what} {n}");
        }
    }
    let start = if cfg!(windows) { r"C:\Users\a\AppData\Roaming\Microsoft\Windows\Start Menu\Programs\Startup\가.html" } else { "/x/Start Menu/Programs/Startup/가.html" };
    assert!(!r.may("write-file", start));
}

#[test]
fn keeps_recovery_and_backups() {
    let r = Rights::new();
    let data = r.0.path().app_data_dir().unwrap();
    // 처음 켠 때처럼 폴더가 아직 없어도 된다
    for (what, at, ok) in [
        ("mkdir", "recovery", true), ("mkdir", "backup", true), ("write-file", "recovery/list.json", true), ("write-file", "recovery/0a1b2c3d.hwp", true), ("read-file", "recovery/list.json", true),
        ("write-file", "backup/20260101-000000-가.이상한꼴", true), ("remove", "recovery/0a1b2c3d.json", true), ("remove", "backup/가.hwp", false), ("rename", "recovery/list.json", true), ("rename", "recovery/list.json.openduru-tmp", true), ("mkdir", "다른 것", false), ("write-file", "formats.json", false),
    ] {
        assert_eq!(r.may(what, data.join(at)), ok, "{what} {at}");
    }
}
