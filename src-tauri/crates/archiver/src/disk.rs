//! 디스크에 쓰는 자리 살피기.
use openduru_archive::{Fail, Why};
use std::path::{Component, Path, PathBuf};

/// 파일을 읽고 쓰다 난 오류. 압축 파일이 깨진 것과 가른다
pub fn fail(e: std::io::Error) -> Fail {
    use std::io::ErrorKind as K;
    let why = match e.kind() {
        K::NotFound => "not-found",
        K::PermissionDenied => "denied",
        K::StorageFull | K::QuotaExceeded | K::FileTooLarge => "full",
        _ if matches!(e.raw_os_error(), Some(32 | 33)) && cfg!(windows) => "in-use",
        _ => return Fail::new(Why::Disk, e.to_string()),
    };
    Fail::new(Why::Disk, why)
}

/// 다 쓴 임시 파일을 제자리에 놓는다. 임시 파일을 같은 폴더에 썼으니 폴더에는 쓸 수 있고,
/// 윈도우가 막는다면 있던 파일을 다른 프로그램이 잡고 있거나 읽기 전용인 것이다
pub fn put(from: &Path, to: &Path) -> Result<(), Fail> {
    std::fs::rename(from, to).map_err(|e| {
        let old = std::fs::metadata(to).ok().filter(|m| cfg!(windows) && m.is_file());
        match old {
            Some(m) if e.kind() == std::io::ErrorKind::PermissionDenied => Fail::new(Why::Disk, if m.permissions().readonly() { "readonly" } else { "in-use" }),
            _ => fail(e),
        }
    })
}

/// base 안의 자리. 밖으로 나가거나(..) 윈도우의 딸린 자료(파일:이름)를 가리키는 이름은 받지 않는다
pub fn inside(base: &str, rel: &str) -> Result<PathBuf, Fail> {
    let no = |why: &str| Fail::new(Why::Disk, why.to_string());
    let (b, r) = (Path::new(base), Path::new(rel));
    if !b.is_absolute() {
        return Err(no("base"));
    }
    if rel.contains([':', '\\', '\0']) || r.components().any(|c| !matches!(c, Component::Normal(_))) {
        return Err(no("name"));
    }
    let all = b.join(r);
    if guarded(&all) {
        return Err(no("guarded"));
    }
    Ok(all)
}

/// 그 이름이 쓰이고 있는가. 가리키는 곳이 없어진 링크도 있는 것으로 본다(윈도우는 그 너머에 새 파일을 만든다)
pub fn there(p: &Path) -> bool {
    p.symlink_metadata().is_ok()
}

/// base 아래의 폴더 at을 한 층씩 만든다. 중간에 다른 곳으로 이어진 폴더(심볼릭 링크, 정션)가 있으면 따라가지 않는다.
/// base 자체가 이어진 것은 사용자가 고른 자리라 괜찮다. 원드라이브의 폴더는 이어진 것으로 치지 않는다
pub fn make(base: &Path, at: &Path) -> Result<(), Fail> {
    let mut p = base.to_path_buf();
    for c in at.strip_prefix(base).map_err(|_| Fail::new(Why::Disk, "name"))?.components() {
        p.push(c);
        // 없으면 만든다. 만드는 사이에 생겼으면 그것이 무엇인지 다시 본다
        if !there(&p) {
            if let Err(e) = std::fs::create_dir(&p) {
                if e.kind() != std::io::ErrorKind::AlreadyExists {
                    return Err(fail(e));
                }
            }
        }
        let m = p.symlink_metadata().map_err(fail)?;
        if m.is_symlink() {
            return Err(Fail::new(Why::Disk, "link"));
        }
        if !m.is_dir() {
            return Err(fail(std::io::ErrorKind::AlreadyExists.into()));
        }
    }
    Ok(())
}
/// base에서 at까지 가는 길에 이어진 폴더가 있는가(at 자신도 본다)
pub fn linked(base: &Path, at: &Path) -> bool {
    at.ancestors().take_while(|p| *p != base).any(|p| p.is_symlink())
}

/// 켤 때 저절로 실행되는 폴더와 접속 열쇠 폴더에는 풀지 않는다(src-tauri/capabilities/default.json과 같은 규칙)
pub fn guarded(p: &Path) -> bool {
    let s = p.to_string_lossy().replace('\\', "/").to_lowercase() + "/";
    s.contains("/start menu/programs/startup/") || s.contains("/.ssh/")
}

/// 그 자리의 드라이브에 남은 크기. 모르면 None
pub fn free(at: &str) -> Option<u64> {
    #[cfg(windows)]
    {
        #[link(name = "kernel32")]
        extern "system" {
            fn GetDiskFreeSpaceExW(dir: *const u16, mine: *mut u64, total: *mut u64, free: *mut u64) -> i32;
        }
        // 아직 만들지 않은 폴더면 있는 곳까지 올라간다
        let mut p = Path::new(at);
        while !p.exists() {
            p = p.parent()?;
        }
        let w: Vec<u16> = p.as_os_str().to_string_lossy().encode_utf16().chain([0]).collect();
        let (mut mine, mut a, mut b) = (0, 0, 0);
        return (unsafe { GetDiskFreeSpaceExW(w.as_ptr(), &mut mine, &mut a, &mut b) } != 0).then_some(mine);
    }
    #[cfg(not(windows))]
    {
        let _ = at;
        None
    }
}

/// 인터넷에서 받은 파일이라는 표시(Zone.Identifier). 윈도우는 이 표시가 있는 프로그램을 실행하기 전에 한 번 더 묻는다
pub fn zone_of(p: &str) -> Option<Vec<u8>> {
    if !cfg!(windows) {
        return None;
    }
    std::fs::read(format!("{p}:Zone.Identifier")).ok().filter(|b| b.len() < 65536)
}
pub fn mark_zone(p: &Path, zone: &[u8]) {
    if cfg!(windows) {
        let mut s = p.as_os_str().to_os_string();
        s.push(":Zone.Identifier");
        let _ = std::fs::write(s, zone); // NTFS가 아니면(USB 등) 적을 자리가 없다
    }
}

/// 이미 있는 이름이면 '이름 (2).hwp'
pub fn numbered(p: &Path) -> PathBuf {
    if there(p) { next_name(p, |_| false) } else { p.into() }
}
/// 디스크에도 없고 used도 아닌 다음 번호의 이름
pub fn next_name(p: &Path, used: impl Fn(&Path) -> bool) -> PathBuf {
    let (stem, ext) = (p.file_stem().unwrap_or_default().to_string_lossy().into_owned(), p.extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default());
    (2..).map(|n| p.with_file_name(format!("{stem} ({n}){ext}"))).find(|p| !there(p) && !used(p)).unwrap()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(windows)]
    #[test]
    fn tells_a_busy_file_from_a_closed_folder() {
        use std::os::windows::fs::OpenOptionsExt;
        let dir = std::env::temp_dir().join(format!("openduru-put-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let (a, b) = (dir.join("새것"), dir.join("있던 것"));
        std::fs::write(&a, "새").unwrap();
        std::fs::write(&b, "옛").unwrap();
        let hold = std::fs::OpenOptions::new().read(true).share_mode(1).open(&b).unwrap();
        assert_eq!(put(&a, &b).unwrap_err().detail, "in-use");
        drop(hold);
        put(&a, &b).unwrap();
        assert_eq!(std::fs::read_to_string(&b).unwrap(), "새");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn never_leaves_the_folder() {
        let base = if cfg!(windows) { "C:\\풀기" } else { "/풀기" };
        assert!(inside(base, "a/b.txt").is_ok());
        for no in ["../a", "a/../../b", "/etc/x", "C:/x", "a.txt:Zone.Identifier", "a\\..\\b", "./a/.."] {
            assert!(inside(base, no).is_err(), "{no}");
        }
        assert!(inside("상대", "a").is_err());
        let start = if cfg!(windows) { "C:\\Users\\a\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs" } else { "/x/Start Menu/Programs" };
        assert!(inside(start, "Startup/a.exe").is_err());
    }
}
