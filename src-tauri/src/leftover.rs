//! 문서의 내용이 든 임시 파일 치우기: 브라우저로 본 웹 문서, 압축 파일에서 꺼내 본 파일, PDF를 만들다 남은 것.
//!
//! 앱을 닫을 때 지운다. 방금 연 것은 브라우저나 다른 앱이 아직 읽는 중일 수 있어서, 뒤에 남은 일꾼(`openduru.exe --sweep`)이
//! 조금 뒤에 지운다. 앱이 갑자기 꺼졌거나 다른 프로그램이 쥐고 있어 못 지운 것은 다음에 켤 때 지운다.
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, SystemTime};

/// 연 지 이만큼 안 된 파일은 아직 읽는 중으로 본다
const WAIT: Duration = Duration::from_secs(20);

pub fn view_dir() -> PathBuf {
    std::env::temp_dir().join("openduru-view")
}
pub fn peek_dir() -> PathBuf {
    std::env::temp_dir().join("openduru-peek")
}

/// 다른 앱으로 연 파일과 그때의 고친 때. 그 앱에서 고쳤으면 닫을 때 지우지 않는다
static OPENED: Mutex<Option<HashMap<PathBuf, SystemTime>>> = Mutex::new(None);
pub fn opened(p: &Path) {
    if let (Ok(p), Ok(t)) = (p.canonicalize(), std::fs::metadata(p).and_then(|m| m.modified())) {
        OPENED.lock().unwrap().get_or_insert_with(HashMap::new).insert(p, t);
    }
}
fn edited(p: &Path) -> bool {
    let (Ok(p), Ok(now)) = (p.canonicalize(), std::fs::metadata(p).and_then(|m| m.modified())) else { return false };
    OPENED.lock().unwrap().as_ref().and_then(|m| m.get(&p)).is_some_and(|t| *t != now)
}
/// 만든 지 얼마 안 된 것. 압축 파일에서 꺼낸 파일의 고친 때는 옛날이므로 만든 때를 본다
fn young(p: &Path, wait: Duration) -> bool {
    #[cfg(not(target_os = "macos"))]
    let born = std::fs::symlink_metadata(p).and_then(|m| m.created().or_else(|_| m.modified()));
    // 맥은 고친 때를 옛날로 돌리면 만든 때도 함께 당긴다(#373). 대신 그 순간 바뀌는 상태 바뀐 때(ctime)를 본다
    #[cfg(target_os = "macos")]
    let born = std::fs::symlink_metadata(p).map(|m| {
        use std::os::unix::fs::MetadataExt;
        SystemTime::UNIX_EPOCH + Duration::new(m.ctime().max(0) as u64, m.ctime_nsec().clamp(0, 999_999_999) as u32)
    });
    born.is_ok_and(|t| t.elapsed().is_ok_and(|d| d < wait))
}

/// dir 안을 지운다. 지울 때가 안 된 파일은 later에 담아 둔다. 링크는 따라가지 않고 링크만 지운다
fn clear(dir: &Path, wait: Duration, later: &mut Vec<PathBuf>) {
    let Ok(all) = std::fs::read_dir(dir) else { return };
    for e in all.flatten() {
        let p = e.path();
        if e.file_type().is_ok_and(|t| t.is_dir()) {
            clear(&p, wait, later);
        } else if young(&p, wait) {
            later.push(p);
        } else if !edited(&p) {
            let _ = std::fs::remove_file(&p).or_else(|_| std::fs::remove_dir(&p));
        }
    }
    let _ = std::fs::remove_dir(dir); // 남은 것이 있으면 지워지지 않는다
}
/// PDF를 만드는 동안 쓰는 폴더. 만들다 앱이 꺼지면 남는다
fn pdf_dirs() -> Vec<PathBuf> {
    let of = |e: std::fs::DirEntry| (e.file_type().is_ok_and(|t| t.is_dir()) && e.file_name().to_string_lossy().starts_with(openduru_pdfconvert::TEMP_PREFIX)).then(|| e.path());
    std::fs::read_dir(std::env::temp_dir()).map(|d| d.flatten().filter_map(of).collect()).unwrap_or_default()
}

/// 앞에 본 웹 문서를 지운다(방금 연 것은 둔다)
pub fn old_views() {
    clear(&view_dir(), WAIT, &mut vec![]);
}
/// 앱을 켤 때
pub fn at_start() {
    let later = &mut vec![];
    for d in [view_dir(), peek_dir()].iter().chain(&pdf_dirs()) {
        clear(d, WAIT, later);
    }
}
/// 앱을 닫을 때
pub fn at_exit() {
    let (mut later, mut half) = (vec![], vec![]);
    for d in [view_dir(), peek_dir()] {
        clear(&d, WAIT, &mut later);
    }
    for d in pdf_dirs() {
        clear(&d, Duration::ZERO, &mut half);
    }
    if later.is_empty() {
        return;
    }
    let Ok(exe) = std::env::current_exe() else { return };
    let mut cmd = std::process::Command::new(exe);
    // 명령줄이 길어지지 않게. 넘친 것은 다음에 켤 때 지운다
    cmd.arg("--sweep").args(later.iter().take(100)).current_dir(std::env::temp_dir());
    cmd.stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // 콘솔 창 없이
    }
    let _ = cmd.spawn();
}

/// 앱이 닫힌 뒤 남은 일꾼. 우리 임시 폴더 안의 파일만 지운다
pub fn child_main() -> Option<i32> {
    let mut args = std::env::args_os().skip(1);
    if args.next()? != "--sweep" {
        return None;
    }
    sweep(args.map(PathBuf::from).collect(), WAIT);
    Some(0)
}
fn sweep(files: Vec<PathBuf>, wait: Duration) {
    let roots: Vec<_> = [view_dir(), peek_dir()].iter().filter_map(|d| d.canonicalize().ok()).collect();
    let files: Vec<_> = files.iter().filter_map(|p| p.canonicalize().ok()).filter(|p| p.is_file() && roots.iter().any(|r| p.starts_with(r))).collect();
    for p in &files {
        opened(p);
    }
    std::thread::sleep(wait);
    for p in files.iter().filter(|p| !edited(p)) {
        let _ = std::fs::remove_file(p);
        // 빈 폴더도 함께
        for d in p.ancestors().skip(1).take_while(|d| roots.iter().any(|r| d.starts_with(r))) {
            if std::fs::remove_dir(d).is_err() {
                break;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clears_what_was_seen() {
        let dir = std::env::temp_dir().join(format!("openduru-left-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("안/쪽")).unwrap();
        let (a, b, c) = (dir.join("가.html"), dir.join("안/쪽/나.xlsx"), dir.join("안/고침.txt"));
        for p in [&a, &b, &c] {
            std::fs::write(p, b"x").unwrap();
            // 압축 파일에서 꺼낸 것은 고친 때가 옛날이다
            std::fs::File::options().write(true).open(p).unwrap().set_modified(SystemTime::UNIX_EPOCH + Duration::from_secs(1_000_000_000)).unwrap();
            opened(p);
        }
        std::fs::write(&c, b"xy").unwrap();
        let mut later = vec![];
        clear(&dir, Duration::from_secs(600), &mut later);
        assert_eq!((later.len(), a.exists(), b.exists()), (3, true, true), "방금 연 것은 둔다");
        later.clear();
        clear(&dir, Duration::ZERO, &mut later);
        assert_eq!((later.len(), a.exists(), b.exists(), c.exists()), (0, false, false, true), "다른 앱에서 고친 것만 남는다");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn worker_stays_in_our_folders() {
        let mine = view_dir().join(format!("t{}", std::process::id()));
        std::fs::create_dir_all(&mine).unwrap();
        let (ours, other) = (mine.join("view.html"), std::env::temp_dir().join(format!("openduru-other-{}.txt", std::process::id())));
        std::fs::write(&ours, b"x").unwrap();
        std::fs::write(&other, b"x").unwrap();
        sweep(vec![ours.clone(), other.clone(), mine.join("../..").join(other.file_name().unwrap())], Duration::ZERO);
        assert!(!ours.exists() && !mine.exists() && other.exists());
        std::fs::remove_file(other).unwrap();
    }
}
