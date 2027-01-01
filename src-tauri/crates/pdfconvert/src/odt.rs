//! ODT를 한컴 방식으로 PDF로. 정품 한글은 자동화로 ODT를 열지 못하지만, 한컴오피스에 함께 깔리는 ODT 편집기의
//! 부품(ActiveX)은 문서를 열고 'Hancom PDF'로 찍는다. 그 부품은 32비트뿐이라 도우미(odt/openduru-odt.cs)를 따로 띄운다.
use std::path::Path;

pub fn is_odt(p: &Path) -> bool {
    p.extension().is_some_and(|e| e.eq_ignore_ascii_case("odt"))
}

#[cfg(not(windows))]
mod imp {
    use super::*;
    pub fn ready() -> bool {
        false
    }
    pub fn convert(_: &Path, _: &Path, _: &dyn Fn() -> bool) -> Result<(), String> {
        Err("윈도우에서만 할 수 있습니다".into())
    }
}

#[cfg(windows)]
mod imp {
    use super::*;
    use crate::hangul::{has_printer, reg_string};
    use std::io::Read;
    use std::os::windows::process::CommandExt;
    use std::path::PathBuf;
    use std::process::{Command, Stdio};
    use std::time::{Duration, Instant};
    use windows::Win32::System::Registry::HKEY_CLASSES_ROOT;

    /// 도우미는 120초가 지나면 스스로 그만둔다. 그마저 안 되면 끝낸다
    const LIMIT: Duration = Duration::from_secs(125);
    /// 한컴 부품도 표준 출력에 글을 쓴다. 이 표 뒤가 도우미의 말이다
    const MARK: &str = "\n[두루두루] ";

    fn helper() -> Option<PathBuf> {
        Some(std::env::current_exe().ok()?.parent()?.join("odt").join("openduru-odt.exe")).filter(|p| p.is_file())
    }

    /// 한컴 ODT 편집기, 'Hancom PDF' 프린터, 도우미가 모두 있다
    pub fn ready() -> bool {
        let control = "WOW6432Node\\CLSID\\{BD9C32E4-3155-4691-8972-097D53B10052}\\InprocServer32";
        helper().is_some() && has_printer("Hancom PDF") && reg_string(HKEY_CLASSES_ROOT, control, None).is_some_and(|p| Path::new(p.trim_matches('"')).is_file())
    }

    /// pdf는 아직 없는 자리여야 한다. stop이 참이 되면 도우미를 끝낸다
    pub fn convert(src: &Path, pdf: &Path, stop: &dyn Fn() -> bool) -> Result<(), String> {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let mut p = Command::new(helper().ok_or("ODT 도우미가 없습니다")?)
            .args([src, pdf])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("ODT 도우미를 시작하지 못했습니다 ({e})"))?;
        // 부품의 글이 길어도 도우미가 막히지 않게 도는 동안 읽는다
        let mut out = p.stdout.take().ok_or("ODT 도우미의 말을 들을 수 없습니다")?;
        let said = std::thread::spawn(move || {
            let mut b = Vec::new();
            let _ = out.read_to_end(&mut b);
            b
        });
        let start = Instant::now();
        let done = loop {
            match p.try_wait() {
                Ok(Some(s)) => break s,
                Ok(None) if !stop() && start.elapsed() < LIMIT => std::thread::sleep(Duration::from_millis(50)),
                r => {
                    let _ = p.kill();
                    let _ = p.wait();
                    return Err(match r {
                        Err(e) => e.to_string(),
                        _ if stop() => "취소됨".into(),
                        _ => "한컴 ODT 편집기가 답하지 않습니다".into(),
                    });
                }
            }
        };
        if done.success() {
            return Ok(());
        }
        let said = said.join().unwrap_or_default();
        Err(String::from_utf8_lossy(&said).rsplit_once(MARK).map_or("한컴 ODT 편집기가 멈췄습니다", |x| x.1).into())
    }
}
pub use imp::*;
