//! 사용자가 설정에서 직접 고른 '내 글꼴 폴더'의 글꼴 목록(기본은 꺼짐).
//! 특정 프로그램의 설치 폴더를 스스로 찾아 들어가지 않는다. 파일은 복사·저장·전송하지 않고,
//! 문서에 필요한 글꼴만 이 PC 안에서 그 자리에서 읽어 이 창에서만 쓴다.
//! 여기서는 파일마다 이름 표('name')만 읽어 "글꼴 이름 → 파일 경로" 목록을 만든다(파일 전체를 읽지 않음).

use serde::Serialize;
use std::collections::HashSet;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

#[derive(Serialize, Clone, Debug)]
pub struct FontFile {
    pub path: String,
    pub names: Vec<String>,
}

fn be16(b: &[u8], o: usize) -> Option<u16> {
    Some(u16::from_be_bytes([*b.get(o)?, *b.get(o + 1)?]))
}
fn be32(b: &[u8], o: usize) -> Option<u32> {
    Some(u32::from_be_bytes([*b.get(o)?, *b.get(o + 1)?, *b.get(o + 2)?, *b.get(o + 3)?]))
}

fn read_at(f: &mut std::fs::File, off: u64, len: usize) -> Option<Vec<u8>> {
    f.seek(SeekFrom::Start(off)).ok()?;
    let mut buf = vec![0u8; len];
    f.read_exact(&mut buf).ok()?;
    Some(buf)
}

/// 한 글꼴(오프셋 `base`의 표 목록)의 이름들(가족 1·전체 4·대표 가족 16).
fn names_at(f: &mut std::fs::File, base: u64, out: &mut Vec<String>) -> Option<()> {
    let head = read_at(f, base, 12)?;
    let n = be16(&head, 4)? as usize;
    let dir = read_at(f, base + 12, n.min(64) * 16)?;
    let (mut off, mut len) = (0u32, 0u32);
    for i in 0..n.min(64) {
        if &dir[i * 16..i * 16 + 4] == b"name" {
            off = be32(&dir, i * 16 + 8)?;
            len = be32(&dir, i * 16 + 12)?;
        }
    }
    if off == 0 || len == 0 || len > 4 * 1024 * 1024 {
        return None;
    }
    let t = read_at(f, off as u64, len as usize)?;
    let count = be16(&t, 2)? as usize;
    let str_off = be16(&t, 4)? as usize;
    for i in 0..count {
        let r = 6 + i * 12;
        let (platform, encoding, id) = (be16(&t, r)?, be16(&t, r + 2)?, be16(&t, r + 6)?);
        if !matches!(id, 1 | 4 | 16) {
            continue;
        }
        let (l, o) = (be16(&t, r + 8)? as usize, be16(&t, r + 10)? as usize);
        let Some(bytes) = t.get(str_off + o..str_off + o + l) else { continue };
        let s = match platform {
            0 | 3 => String::from_utf16_lossy(&bytes.chunks_exact(2).map(|c| u16::from_be_bytes([c[0], c[1]])).collect::<Vec<_>>()),
            // 맥 이름은 로마자(인코딩 0)만: 한국어 맥 이름(EUC-KR)은 윈도우 이름에 이미 있다
            1 if encoding == 0 && bytes.is_ascii() => bytes.iter().map(|&c| c as char).collect(),
            _ => continue,
        };
        let s = s.trim_matches(char::from(0)).trim().to_string();
        if !s.is_empty() && !out.contains(&s) {
            out.push(s);
        }
    }
    Some(())
}

pub fn font_names(path: &Path) -> Vec<String> {
    let mut out = Vec::new();
    let Ok(mut f) = std::fs::File::open(path) else { return out };
    let Some(head) = read_at(&mut f, 0, 12) else { return out };
    if &head[0..4] == b"ttcf" {
        let n = be32(&head, 8).unwrap_or(0).min(32) as usize;
        if let Some(offs) = read_at(&mut f, 12, n * 4) {
            for i in 0..n {
                if let Some(o) = be32(&offs, i * 4) {
                    let _ = names_at(&mut f, o as u64, &mut out);
                }
            }
        }
    } else {
        let _ = names_at(&mut f, 0, &mut out);
    }
    out
}

fn walk(dir: &Path, depth: usize, out: &mut Vec<PathBuf>) {
    if depth > 8 {
        return;
    }
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let p = e.path();
        if p.is_dir() {
            walk(&p, depth + 1, out);
        } else if let Some(ext) = p.extension().map(|x| x.to_string_lossy().to_lowercase()) {
            if matches!(ext.as_str(), "ttf" | "ttc" | "otf") {
                out.push(p);
            }
        }
    }
}

/// 사용자가 고른 폴더(하위 폴더 포함)의 글꼴 목록을 만든다. 파일은 읽기만 하고 복사·저장하지 않는다.
pub fn scan(dir: &Path) -> Vec<FontFile> {
    let mut files = Vec::new();
    if dir.is_dir() {
        walk(dir, 0, &mut files);
    }
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for p in files {
        let key = p.to_string_lossy().to_lowercase();
        if !seen.insert(key) {
            continue;
        }
        let names = font_names(&p);
        if !names.is_empty() {
            out.push(FontFile { path: p.to_string_lossy().into_owned(), names });
        }
    }
    out
}

#[cfg(test)]
mod tests {
    #[test]
    fn reads_names_of_system_font() {
        // 시험 환경에 있는 아무 TTF 하나로 이름 읽기를 확인한다
        let dirs = ["/usr/share/fonts", "/usr/local/share/fonts"];
        let mut files = Vec::new();
        for d in dirs {
            super::walk(std::path::Path::new(d), 0, &mut files);
        }
        let Some(f) = files.into_iter().next() else { return };
        let names = super::font_names(&f);
        assert!(!names.is_empty(), "{f:?}");
    }
}
