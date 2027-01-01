//! 꾸러미에는 실행 파일이 하나 있어야 한다. 누르면 두루두루를 띄우기만 한다.
#![windows_subsystem = "windows"]
fn main() {
    #[cfg(windows)]
    if let Some(m) = openduru_menu::start::menu() {
        let _ = openduru_menu::start::run(&format!("\"{}\"", m.exe));
    }
}
