//! 사진·영상·소리 보기. 화면은 여기서 허락받은 파일만 `asset:` 주소로 바로 읽는다(큰 영상을 메모리에 다 담지 않는다).
//! 형식 목록은 화면 쪽 `src/media/formats.js`와 같아야 한다(tests/media.test.mjs가 견준다).

use serde::Serialize;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

const PICTURE: &[&str] = &["jpg", "jpeg", "jfif", "png", "gif", "webp", "avif", "bmp", "svg", "ico", "heic", "heif", "tif", "tiff"];
const VIDEO: &[&str] = &["mp4", "m4v", "mov", "webm", "mkv", "3gp", "avi", "wmv", "asf", "flv", "mpg", "mpeg", "mts", "m2ts"];
const AUDIO: &[&str] = &["mp3", "m4a", "aac", "wav", "ogg", "oga", "opus", "flac", "weba", "mka", "aif", "aiff", "wma", "amr"];
/// 앞뒤 토막 하나의 크기
const PIECE: u64 = 1024 * 1024;
const MOST: usize = 5_000;

fn ext(path: &Path) -> String {
    path.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default()
}
pub fn is_media(ext: &str) -> bool {
    PICTURE.contains(&ext) || VIDEO.contains(&ext) || AUDIO.contains(&ext)
}
/// 보기가 여는 형식의 진짜 파일일 때만 그 자리
fn media(path: &str) -> Option<PathBuf> {
    let p = PathBuf::from(path);
    (p.is_absolute() && is_media(&ext(&p)) && p.is_file()).then_some(p)
}

/// 이름으로 본 소리 파일인지
pub fn is_sound(name: &str) -> bool {
    AUDIO.contains(&ext(Path::new(name)).as_str())
}
/// 영상이나 소리일 때만 그 자리(mpv.rs)
#[cfg(windows)]
pub fn playable(path: &str) -> Option<PathBuf> {
    media(path).filter(|p| !PICTURE.contains(&ext(p).as_str()))
}

/// 화면이 이 파일을 바로 읽게 허락한다 → 크기
#[tauri::command]
pub async fn media_open(app: tauri::AppHandle, path: String) -> Result<u64, String> {
    use tauri::Manager;
    let p = media(&path).ok_or("none")?;
    let size = p.metadata().map_err(|e| e.to_string())?.len();
    app.asset_protocol_scope().allow_file(&p).map_err(|e| e.to_string())?;
    Ok(size)
}

#[derive(Serialize)]
pub struct Item {
    name: String,
    path: String,
    size: u64,
}

/// 같은 폴더의 사진·영상·소리. 아래 폴더는 보지 않는다
#[tauri::command]
pub async fn media_beside(path: String) -> Vec<Item> {
    tauri::async_runtime::spawn_blocking(move || beside(&path)).await.unwrap_or_default()
}
fn beside(path: &str) -> Vec<Item> {
    let Some(dir) = media(path).and_then(|p| p.parent().map(Path::to_path_buf)) else { return Vec::new() };
    let Ok(all) = std::fs::read_dir(dir) else { return Vec::new() };
    all.flatten()
        .filter(|e| is_media(&ext(&e.path())))
        .filter_map(|e| {
            let m = e.metadata().ok()?;
            let name = e.file_name().to_string_lossy().into_owned();
            // 맥에서 온 숨은 짝 파일은 사진이 아니다
            (m.is_file() && !name.starts_with("._")).then(|| Item { name, path: e.path().to_string_lossy().into_owned(), size: m.len() })
        })
        .take(MOST)
        .collect()
}

const SUBS: &[&str] = &["smi", "srt", "vtt", "ass", "ssa"];
fn sub(path: &Path) -> bool {
    path.is_absolute() && SUBS.contains(&ext(path).as_str()) && path.is_file()
}
/// 영상과 이름이 같은 자막: `영화.smi`, `영화.ko.srt`
#[tauri::command]
pub async fn media_subs(path: String) -> Vec<Item> {
    tauri::async_runtime::spawn_blocking(move || subs(&path)).await.unwrap_or_default()
}
fn subs(path: &str) -> Vec<Item> {
    let Some(p) = media(path) else { return Vec::new() };
    let (Some(dir), Some(stem)) = (p.parent(), p.file_stem().map(|s| s.to_string_lossy().to_lowercase())) else { return Vec::new() };
    let Ok(all) = std::fs::read_dir(dir) else { return Vec::new() };
    let mut out: Vec<Item> = all
        .flatten()
        .filter(|e| e.file_name().to_string_lossy().to_lowercase().strip_prefix(&stem).is_some_and(|r| r.starts_with('.')) && sub(&e.path()))
        .filter_map(|e| Some(Item { name: e.file_name().to_string_lossy().into_owned(), path: e.path().to_string_lossy().into_owned(), size: e.metadata().ok()?.len() }))
        .take(20)
        .collect();
    out.sort_by(|a, b| (a.name.len(), &a.name).cmp(&(b.name.len(), &b.name)));
    out
}
/// 자막 파일 하나를 읽는다
#[tauri::command]
pub async fn media_sub(path: String) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let p = PathBuf::from(path);
        if !sub(&p) || p.metadata().map_or(true, |m| m.len() > 16 * 1024 * 1024) {
            return Err("none".to_string());
        }
        std::fs::read(&p).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
    .map(tauri::ipc::Response::new)
}

/// 재생하지 못하는 까닭을 알려고 앞뒤를 1MB씩 읽는다(같은 크기의 두 토막을 이어 준다)
#[tauri::command]
pub async fn media_peek(path: String) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || peek(&path)).await.map_err(|e| e.to_string())?.map(tauri::ipc::Response::new)
}
fn peek(path: &str) -> Result<Vec<u8>, String> {
    let p = media(path).ok_or("none")?;
    let read = || -> std::io::Result<Vec<u8>> {
        let mut f = std::fs::File::open(&p)?;
        let n = f.metadata()?.len().min(PIECE);
        let mut out = Vec::with_capacity(n as usize * 2);
        (&mut f).take(n).read_to_end(&mut out)?;
        f.seek(SeekFrom::End(-(n as i64)))?;
        f.take(n).read_to_end(&mut out)?;
        Ok(out)
    };
    read().map_err(|e| e.to_string())
}

/// 여기서 재생하지 못하는 영상과 소리를 이 PC의 기본 앱으로 연다. 다른 형식은 열지 않아 프로그램이 실행되지 않는다
#[tauri::command]
pub fn media_outside(path: String) -> bool {
    let Some(p) = media(&path).filter(|p| !PICTURE.contains(&ext(p).as_str())) else { return false };
    #[cfg(windows)]
    {
        // 탐색기는 '/'로 적은 자리를 알아보지 못한다
        return std::process::Command::new("explorer.exe").arg(p.to_string_lossy().replace('/', "\\")).spawn().is_ok();
    }
    #[cfg(target_os = "macos")]
    {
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
    fn looks_only_at_media_beside_it() {
        let dir = std::env::temp_dir().join(format!("openduru-media-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("안쪽.mp4")).unwrap();
        for n in ["가.JPG", "나.mp4", "다.txt", "라.exe", "._가.JPG"] {
            std::fs::write(dir.join(n), n.as_bytes()).unwrap();
        }
        let at = |n: &str| dir.join(n).to_string_lossy().into_owned();
        let mut got: Vec<_> = beside(&at("가.JPG")).into_iter().map(|i| i.name).collect();
        got.sort();
        assert_eq!(got, ["가.JPG", "나.mp4"]);
        assert!(beside(&at("다.txt")).is_empty());
        assert!(media("가.JPG").is_none());
        assert!(media(&at("안쪽.mp4")).is_none());
        let b = peek(&at("나.mp4")).unwrap();
        assert_eq!(b, "나.mp4나.mp4".as_bytes());
        assert!(peek(&at("라.exe")).is_err());
        for n in ["라.exe", "다.txt", "가.JPG", "없음.mp4"] {
            assert!(!media_outside(at(n)), "{n}");
        }
        for n in ["나.smi", "나.ko.SRT", "나비.srt", "나.txt"] {
            std::fs::write(dir.join(n), b"x").unwrap();
        }
        assert_eq!(subs(&at("나.mp4")).into_iter().map(|i| i.name).collect::<Vec<_>>(), ["나.smi", "나.ko.SRT"]);
        std::fs::remove_dir_all(dir).unwrap();
    }
}
