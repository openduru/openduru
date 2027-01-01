//! 묶을 파일 목록: 고른 파일과 폴더 안에 든 것. 이름·크기·고친 때만 읽고 내용은 화면 쪽이 하나씩 읽는다.

use serde::Serialize;
use std::path::Path;

#[derive(Serialize, Debug, PartialEq)]
pub struct Item {
    /// 압축 파일 속 자리. 고른 폴더의 이름부터 '/'로 나눠 적는다
    name: String,
    path: String,
    size: u64,
    /// 고친 때(1970년부터 초)
    time: u64,
    dir: bool,
}

#[derive(Serialize, Debug, Default)]
pub struct List {
    items: Vec<Item>,
    /// 너무 많아 다 담지 못했다
    more: bool,
}

const MAX: usize = 200_000;

fn walk(path: &Path, name: String, depth: usize, out: &mut List) {
    if out.items.len() >= MAX {
        out.more = true;
        return;
    }
    // 고른 것 안의 링크는 따라가지 않는다(폴더 밖의 파일이 묶이거나 끝없이 돌 수 있다)
    let Ok(m) = std::fs::symlink_metadata(path) else { return };
    if m.file_type().is_symlink() {
        return;
    }
    let time = m.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |d| d.as_secs());
    let at = path.to_string_lossy().into_owned();
    if !m.is_dir() {
        out.items.push(Item { name, path: at, size: m.len(), time, dir: false });
        return;
    }
    out.items.push(Item { name: name.clone(), path: at, size: 0, time, dir: true });
    if depth >= 32 {
        return;
    }
    let Ok(rd) = std::fs::read_dir(path) else { return };
    let mut all: Vec<_> = rd.flatten().collect();
    all.sort_by_key(|e| e.file_name());
    for e in all {
        walk(&e.path(), format!("{name}/{}", e.file_name().to_string_lossy()), depth + 1, out);
    }
}

#[tauri::command]
pub async fn pack_list(paths: Vec<String>) -> List {
    tauri::async_runtime::spawn_blocking(move || {
        let mut out = List::default();
        for p in &paths {
            let p = Path::new(p);
            // 드라이브 전체(이름이 없는 자리)는 받지 않는다
            if let Some(name) = p.file_name() {
                walk(p, name.to_string_lossy().into_owned(), 0, &mut out);
            }
        }
        out
    })
    .await
    .unwrap_or_default()
}

/// 압축을 푼 폴더를 탐색기로 연다. 폴더일 때만 열어, 이 길로 파일이나 프로그램이 실행되지 않는다.
#[tauri::command]
pub fn show_folder(path: String) -> bool {
    let p = Path::new(&path);
    if !p.is_absolute() || !p.is_dir() {
        return false;
    }
    #[cfg(windows)]
    {
        // 탐색기는 '/'로 적은 자리를 알아보지 못한다
        return std::process::Command::new("explorer.exe").arg(path.replace('/', "\\")).spawn().is_ok();
    }
    #[cfg(target_os = "macos")]
    {
        // 앱 꾸러미(.app 등) 폴더는 열면 실행되므로 Finder에서 가리키기만 한다
        // 바로 가기(심볼릭 링크)는 가리키는 곳으로 본다
        if p.canonicalize().map_or(true, |r| crate::archive::runs_on_mac(&r)) {
            return std::process::Command::new("open").arg("-R").arg(p).spawn().is_ok();
        }
        return std::process::Command::new("open").arg(p).spawn().is_ok();
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        std::process::Command::new("xdg-open").arg(p).spawn().is_ok()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_folders_with_their_names() {
        let dir = std::env::temp_dir().join(format!("openduru-packlist-{}", std::process::id())).join("과제");
        std::fs::create_dir_all(dir.join("1반")).unwrap();
        std::fs::write(dir.join("1반/가.txt"), b"abc").unwrap();
        std::fs::write(dir.join("나.txt"), b"x").unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink("/etc", dir.join("링크")).unwrap();
        let mut out = List::default();
        walk(&dir, "과제".into(), 0, &mut out);
        let got: Vec<_> = out.items.iter().map(|i| (i.name.as_str(), i.size, i.dir)).collect();
        assert_eq!(got, [("과제", 0, true), ("과제/1반", 0, true), ("과제/1반/가.txt", 3, false), ("과제/나.txt", 1, false)]);
        std::fs::remove_dir_all(dir.parent().unwrap()).unwrap();
    }

    #[test]
    fn opens_folders_only() {
        assert!(!show_folder("C:\\Windows\\notepad.exe".into()));
        assert!(!show_folder("https://openduru.com".into()));
        assert!(!show_folder(std::env::current_exe().unwrap().to_string_lossy().into_owned()));
    }
}
