//! 사용자가 고른 폴더 안의 문서 목록(폴더에서 글로 문서 찾기). 이름·크기·고친 때만 읽는다.

use serde::Serialize;
use std::path::Path;

#[derive(Serialize, Debug)]
pub struct Doc {
    path: String,
    size: u64,
    /// 고친 때(1970년부터 밀리초)
    time: u64,
}

const MAX: usize = 20_000;

fn walk(dir: &Path, depth: usize, deep: bool, out: &mut Vec<Doc>) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        if out.len() >= MAX {
            return;
        }
        // 링크로 이어진 폴더는 따라가지 않는다(끝없이 돌 수 있다)
        let Ok(kind) = e.file_type() else { continue };
        let (p, name) = (e.path(), e.file_name().to_string_lossy().into_owned());
        if kind.is_dir() {
            if deep && depth < 16 && !name.starts_with('.') && !name.starts_with('$') {
                walk(&p, depth + 1, deep, out);
            }
            continue;
        }
        let ext = p.extension().map(|x| x.to_string_lossy().to_lowercase()).unwrap_or_default();
        // ~$로 시작하는 것은 워드가 여는 동안 두는 잠금 파일
        if !matches!(ext.as_str(), "hwp" | "hwpx" | "odt" | "pdf" | "docx") || name.starts_with("~$") {
            continue;
        }
        let Ok(m) = e.metadata() else { continue };
        let time = m.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis() as u64);
        out.push(Doc { path: p.to_string_lossy().into_owned(), size: m.len(), time });
    }
}

#[tauri::command]
pub async fn doc_list(dir: String, deep: bool) -> Vec<Doc> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut out = Vec::new();
        walk(Path::new(&dir), 0, deep, &mut out);
        out.sort_by(|a, b| b.time.cmp(&a.time));
        out
    })
    .await
    .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_documents_only() {
        let dir = std::env::temp_dir().join(format!("openduru-doclist-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("안쪽")).unwrap();
        for n in ["가.hwpx", "나.HWP", "그림.png", "~$다.docx", "안쪽/라.pdf"] {
            std::fs::write(dir.join(n), b"x").unwrap();
        }
        let names = |deep| {
            let mut out = Vec::new();
            walk(&dir, 0, deep, &mut out);
            out.len()
        };
        assert_eq!((names(true), names(false)), (3, 2));
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
