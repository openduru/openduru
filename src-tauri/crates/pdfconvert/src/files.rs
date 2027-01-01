//! 변환할 파일 모으기와 PDF 저장 위치 정하기. 운영체제와 상관없는 부분이라 리눅스에서도 시험한다.
//!
//! hwp2pdf-plus(MIT, © 2026 gomgom)의 동작을 그대로 옮겼다.
//! - 폴더를 넣으면 하위 폴더까지 .hwp/.hwpx를 모은다.
//! - 같은 파일은 한 번만 넣는다(윈도우처럼 대소문자를 가리지 않는다).
//! - PDF는 원본 옆에 같은 이름으로, 출력 폴더를 고르면 그 폴더에 모은다.
//! - 같은 이름의 PDF가 있으면 기본은 건너뛰고, "덮어쓰기"를 켜면 다시 만든다.
//! 오픈두루에서 더한 것: 출력 폴더에서 이름이 겹치면(다른 폴더의 같은 이름 파일) "이름 (2).pdf"로 피한다.

use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::{Path, PathBuf};

/// 한글 문서인지(확장자만 본다)
pub fn is_hwp_file(path: &Path) -> bool {
    path.extension()
        .map(|e| {
            let e = e.to_string_lossy().to_lowercase();
            e == "hwp" || e == "hwpx" || e == "odt" // ODT는 두루두루가 바꾼다
        })
        .unwrap_or(false)
}

pub fn is_hwpx(path: &Path) -> bool {
    path.extension()
        .map(|e| e.to_string_lossy().eq_ignore_ascii_case("hwpx"))
        .unwrap_or(false)
}

/// 파일 내용이 정말 한글 문서인지(HWP는 OLE 머리 D0 CF 11 E0, HWPX는 ZIP 머리 PK). 웹페이지를 .hwp로 받은 경우를 걸러 낸다.
pub fn sniff_doc(path: &Path) -> Result<(), String> {
    use std::io::Read;
    let mut head = [0u8; 8];
    let n = std::fs::File::open(path).and_then(|mut f| f.read(&mut head)).map_err(|e| format!("파일을 읽을 수 없습니다 ({e})"))?;
    let ole = n >= 8 && head == [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1];
    let zip = n >= 4 && head[..4] == [0x50, 0x4B, 0x03, 0x04];
    if ole || zip {
        Ok(())
    } else {
        let looks_html = head.iter().take(n).any(|b| *b == b'<');
        Err(if looks_html {
            "한글 문서가 아닙니다(웹 페이지)".into()
        } else {
            "한글 문서가 아닙니다".into()
        })
    }
}

/// HWP(5.x) 파일 머리(FileHeader)의 속성. 배포용 문서·변경 추적 문서를 알려 준다. HWPX나 읽지 못하면 None.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct HwpFlags {
    /// 속성 비트 2: 배포용 문서(작성자가 인쇄·복사를 막았을 수 있다)
    pub distributed: bool,
    /// 속성 비트 14: 변경 추적 문서
    pub track_changes: bool,
}

pub fn hwp_flags(path: &Path) -> Option<HwpFlags> {
    let bytes = std::fs::read(path).ok()?;
    flags_from_bytes(&bytes)
}

/// FileHeader 스트림은 "HWP Document File"(32바이트 칸) + 버전 4바이트 + 속성 4바이트로 시작한다.
fn flags_from_bytes(bytes: &[u8]) -> Option<HwpFlags> {
    if bytes.len() < 8 || bytes[..4] != [0xD0, 0xCF, 0x11, 0xE0] {
        return None;
    }
    let sig = b"HWP Document File";
    let pos = bytes.windows(sig.len()).position(|w| w == sig)?;
    let at = pos + 36;
    let prop = u32::from_le_bytes(bytes.get(at..at + 4)?.try_into().ok()?);
    Some(HwpFlags { distributed: prop & 0x4 != 0, track_changes: prop & 0x4000 != 0 })
}

/// PDF 쪽 수(쪽 개체 "/Type /Page" 수를 센다. 압축된 개체 스트림 안에 있으면 못 셀 수 있어 None).
/// PDF 쪽 수. 쪽 나무 맨 위 `/Type /Pages`의 `/Count`(가장 큰 값)를 읽는다.
/// 한컴 PDF는 개체를 압축된 개체 흐름(FlateDecode)에 넣어 두므로 흐름을 풀어서도 찾는다.
/// 못 찾으면 `/Type /Page` 개수로, 그것도 없으면 None(확인 건너뜀).
pub fn pdf_page_count(path: &Path) -> Option<usize> {
    let b = std::fs::read(path).ok()?;
    pdf_page_count_bytes(&b)
}

pub fn pdf_page_count_bytes(b: &[u8]) -> Option<usize> {
    let mut texts: Vec<std::borrow::Cow<[u8]>> = vec![std::borrow::Cow::Borrowed(b)];
    let mut i = 0usize;
    while let Some(p) = find(&b[i..], b"/FlateDecode") {
        let at = i + p + 12;
        i = at;
        // 같은 사전 안의 stream 시작
        let Some(s) = find(&b[at..b.len().min(at + 4096)], b"stream") else { continue };
        let mut start = at + s + 6;
        if b.get(start) == Some(&b'\r') { start += 1; }
        if b.get(start) == Some(&b'\n') { start += 1; }
        let Some(e) = find(&b[start..], b"endstream") else { continue };
        let end = start + e;
        if end <= start + 2 { continue; }
        if let Ok(out) = miniz_oxide::inflate::decompress_to_vec_zlib_with_limit(&b[start..end], 8_000_000) {
            texts.push(std::borrow::Cow::Owned(out));
        }
        i = end;
    }
    let mut best = 0usize;
    for t in &texts {
        best = best.max(pages_count_in(t));
    }
    if best > 0 {
        return Some(best);
    }
    let n = texts.iter().map(|t| page_objects_in(t)).sum::<usize>();
    (n > 0).then_some(n)
}

fn find(hay: &[u8], needle: &[u8]) -> Option<usize> {
    hay.windows(needle.len()).position(|w| w == needle)
}

fn skip_ws(t: &[u8], mut j: usize) -> usize {
    while j < t.len() && matches!(t[j], b' ' | b'\r' | b'\n' | b'\t') {
        j += 1;
    }
    j
}

/// `/Type /Pages` 가 든 사전(<< … >>, 안쪽 사전은 건너뜀)에서 /Count 의 가장 큰 값.
fn pages_count_in(t: &[u8]) -> usize {
    let mut best = 0usize;
    let mut i = 0usize;
    while let Some(p) = find(&t[i..], b"/Type") {
        let ty = i + p;
        let j = skip_ws(t, ty + 5);
        i = j;
        if !t[j..].starts_with(b"/Pages") || t.get(j + 6).is_some_and(|c| c.is_ascii_alphabetic()) {
            continue;
        }
        // 이 사전의 시작(가장 가까운 앞 <<)과 끝(같은 깊이의 >>)
        let Some(open) = t[..ty].windows(2).rposition(|w| w == b"<<") else { continue };
        let mut depth = 0i32;
        let mut k = open;
        let mut close = None;
        while k + 1 < t.len() {
            if &t[k..k + 2] == b"<<" { depth += 1; k += 2; continue; }
            if &t[k..k + 2] == b">>" { depth -= 1; if depth == 0 { close = Some(k); break; } k += 2; continue; }
            k += 1;
        }
        let Some(close) = close else { continue };
        let dict = &t[open..close];
        if let Some(c) = find(dict, b"/Count") {
            let s = skip_ws(dict, c + 6);
            let digits: Vec<u8> = dict[s..].iter().take_while(|c| c.is_ascii_digit()).copied().collect();
            if let Ok(n) = std::str::from_utf8(&digits).unwrap_or("").parse::<usize>() {
                best = best.max(n);
            }
        }
    }
    best
}

fn page_objects_in(t: &[u8]) -> usize {
    let mut n = 0usize;
    let mut i = 0usize;
    while let Some(p) = find(&t[i..], b"/Type") {
        let j = skip_ws(t, i + p + 5);
        if t[j..].starts_with(b"/Page") && !t[j..].starts_with(b"/Pages") {
            n += 1;
        }
        i = j;
    }
    n
}

fn key(path: &Path) -> String {
    path.to_string_lossy().replace('\\', "/").to_lowercase()
}

fn walk(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    let mut entries: Vec<PathBuf> = rd.filter_map(|e| e.ok().map(|e| e.path())).collect();
    entries.sort_by_key(|p| key(p));
    for p in entries {
        if p.is_dir() {
            walk(&p, out);
        } else if is_hwp_file(&p) {
            out.push(p);
        }
    }
}

/// 상대 경로를 절대 경로로. 한글은 자기 프로그램 폴더를 기준으로 경로를 읽으므로 반드시 절대 경로를 넘겨야 한다
/// (hwp2pdf-plus도 Path.GetFullPath로 바꿔 넘긴다).
pub fn absolute(p: &Path) -> PathBuf {
    std::path::absolute(p).unwrap_or_else(|_| p.to_path_buf())
}

/// 끌어다 놓은 파일·폴더에서 변환할 한글 문서를 모은다(절대 경로로). `already`에 있는 것과 서로 겹치는 것은 뺀다.
pub fn collect(inputs: &[PathBuf], already: &[PathBuf]) -> Vec<PathBuf> {
    let mut seen: HashSet<String> = already.iter().map(|p| key(&absolute(p))).collect();
    let mut found = Vec::new();
    for p in inputs {
        let p = &absolute(p);
        if p.is_dir() {
            walk(p, &mut found);
        } else if p.is_file() && is_hwp_file(p) {
            found.push(p.clone());
        }
    }
    found.into_iter().filter(|p| seen.insert(key(p))).collect()
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OutputOptions {
    /// None이면 원본과 같은 폴더
    pub out_dir: Option<PathBuf>,
    /// 같은 이름의 PDF가 있어도 다시 만든다
    pub overwrite: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlannedJob {
    pub src: PathBuf,
    pub pdf: PathBuf,
    /// 덮어쓰기를 끈 상태에서 PDF가 이미 있어 건너뛸 파일
    pub skip: bool,
}

/// 파일마다 PDF를 어디에 쓸지 정한다.
pub fn plan(sources: &[PathBuf], opt: &OutputOptions) -> Vec<PlannedJob> {
    let mut taken: HashSet<String> = HashSet::new();
    sources
        .iter()
        .map(|src| {
            let stem = src.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
            let dir = match &opt.out_dir {
                Some(d) => d.clone(),
                None => src.parent().map(Path::to_path_buf).unwrap_or_default(),
            };
            let dir = absolute(&dir);
            let mut pdf = dir.join(format!("{stem}.pdf"));
            let mut n = 2;
            while taken.contains(&key(&pdf)) {
                pdf = dir.join(format!("{stem} ({n}).pdf"));
                n += 1;
            }
            taken.insert(key(&pdf));
            let skip = !opt.overwrite && pdf.exists();
            PlannedJob { src: src.clone(), pdf, skip }
        })
        .collect()
}

/// 여러 파일을 한 PDF로 합칠 때 저장할 기본 이름: 첫 파일 이름 + " 외 N건.pdf"
pub fn merged_default_name(sources: &[PathBuf]) -> String {
    match sources.first() {
        None => "합친 문서.pdf".into(),
        Some(first) => {
            let stem = first.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
            if sources.len() == 1 {
                format!("{stem}.pdf")
            } else {
                format!("{stem} 외 {}건.pdf", sources.len() - 1)
            }
        }
    }
}

/// 끝까지 쓰인 PDF인지: 머리가 `%PDF-`이고 끝 1KB 안에 `%%EOF`가 있다
pub fn whole_pdf(path: &Path) -> bool {
    use std::io::{Read, Seek, SeekFrom};
    let read = || -> std::io::Result<bool> {
        let mut f = std::fs::File::open(path)?;
        let len = f.metadata()?.len();
        let mut head = [0u8; 5];
        f.read_exact(&mut head)?;
        f.seek(SeekFrom::Start(len.saturating_sub(1024)))?;
        let mut tail = Vec::new();
        f.read_to_end(&mut tail)?;
        Ok(&head == b"%PDF-" && find(&tail, b"%%EOF").is_some())
    };
    read().unwrap_or(false)
}

/// 새 PDF를 만드는 임시 자리. 다 만들어 확인한 뒤에야 있던 PDF와 바꾸므로, 실패하거나 멈춰도 있던 것이 남는다.
/// 저장할 폴더 안에 임시 폴더를 만들고 파일 이름은 그대로 쓴다(한컴 PDF는 파일 이름을 문서 제목으로 적는다).
pub struct Draft {
    dir: Option<PathBuf>,
    tmp: PathBuf,
    to: PathBuf,
}

impl Draft {
    pub fn new(to: &Path) -> Result<Draft, String> {
        static SEQ: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
        let to = absolute(to);
        let (Some(parent), Some(name)) = (to.parent(), to.file_name()) else { return Err("저장할 자리가 올바르지 않습니다".into()) };
        loop {
            let n = SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
            let tag = format!("~od{:x}-{n:x}", std::process::id());
            let dir = parent.join(&tag);
            let tmp = dir.join(name);
            // 윈도우의 경로 길이(260자)를 넘기면 한글이 쓰지 못한다. 그때는 폴더 없이 짧은 이름으로 만든다
            if tmp.to_string_lossy().encode_utf16().count() >= 259 {
                let tmp = parent.join(format!("{tag}.pdf"));
                if tmp.exists() {
                    continue;
                }
                return Ok(Draft { dir: None, tmp, to });
            }
            match std::fs::create_dir(&dir) {
                Ok(()) => return Ok(Draft { dir: Some(dir), tmp, to }),
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
                Err(e) => return Err(format!("저장할 폴더에 쓸 수 없습니다: {e}")),
            }
        }
    }

    /// 여기에 PDF를 만든다
    pub fn path(&self) -> &Path {
        &self.tmp
    }

    /// 다 만들어졌는지 보고 제자리에 옮긴다. 백신이 잠깐 붙잡는 일이 있어 2초까지 다시 해 본다
    pub fn finish(self) -> Result<(), String> {
        for left in (0..10).rev() {
            let e = if !whole_pdf(&self.tmp) {
                "PDF가 끝까지 만들어지지 않았습니다".to_string()
            } else {
                match std::fs::rename(&self.tmp, &self.to) {
                    Ok(()) => return Ok(()),
                    Err(e) if self.to.exists() => format!("같은 이름의 PDF를 바꾸지 못했습니다. 열려 있으면 닫고 다시 하십시오 ({e})"),
                    Err(e) => format!("PDF를 저장하지 못했습니다 ({e})"),
                }
            };
            if left == 0 {
                return Err(e);
            }
            std::thread::sleep(std::time::Duration::from_millis(200));
        }
        unreachable!()
    }
}

impl Drop for Draft {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.tmp);
        if let Some(d) = &self.dir {
            let _ = std::fs::remove_dir(d);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn tmp(tag: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("odconv-{}-{tag}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn collects_recursively_and_dedupes() {
        let d = tmp("collect");
        fs::create_dir_all(d.join("하위/더아래")).unwrap();
        for f in ["가.hwp", "나.HWPX", "메모.txt", "하위/다.hwpx", "하위/더아래/라.hwp", "하위/그림.pdf"] {
            fs::write(d.join(f), b"x").unwrap();
        }
        let got = collect(&[d.clone(), d.join("가.hwp")], &[]);
        let names: Vec<String> = got.iter().map(|p| p.file_name().unwrap().to_string_lossy().into_owned()).collect();
        assert_eq!(names.len(), 4, "{names:?}");
        assert!(names.contains(&"나.HWPX".to_string()));
        assert!(!names.iter().any(|n| n.ends_with(".txt") || n.ends_with(".pdf")));
        // 이미 목록에 있는 파일은 다시 넣지 않는다(없는 파일도 넣지 않는다)
        let again = collect(&[d.join("가.hwp"), d.join("새.hwp")], &got);
        assert!(again.is_empty());
        fs::remove_dir_all(&d).ok();
    }

    #[test]
    fn sniffs_and_reads_flags() {
        let dir = std::env::temp_dir().join(format!("odc-sniff-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let html = dir.join("a.hwp");
        std::fs::write(&html, b"<!DOCTYPE html><html>").unwrap();
        assert!(sniff_doc(&html).unwrap_err().contains("웹 페이지"));
        let mut hwp = vec![0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1];
        hwp.extend(vec![0u8; 100]);
        let mut fh = b"HWP Document File".to_vec();
        fh.resize(32, 0);
        fh.extend([0, 0, 1, 5]); // 버전
        fh.extend(0x4005u32.to_le_bytes());
        hwp.extend(&fh);
        let p = dir.join("b.hwp");
        std::fs::write(&p, &hwp).unwrap();
        assert!(sniff_doc(&p).is_ok());
        assert_eq!(hwp_flags(&p), Some(HwpFlags { distributed: true, track_changes: true }));
        let pdf = dir.join("c.pdf");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(&pdf, b"1 0 obj<</Type /Pages/Count 2>>endobj 2 0 obj<</Type /Page>>endobj 3 0 obj<</Type/Page>>endobj").unwrap();
        assert_eq!(pdf_page_count(&pdf), Some(2));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn plans_next_to_source_and_skips_existing() {
        let d = tmp("plan");
        fs::write(d.join("a.hwp"), b"x").unwrap();
        fs::write(d.join("b.hwpx"), b"x").unwrap();
        fs::write(d.join("a.pdf"), b"old").unwrap();
        let src = vec![d.join("a.hwp"), d.join("b.hwpx")];
        let p = plan(&src, &OutputOptions::default());
        assert_eq!(p[0].pdf, d.join("a.pdf"));
        assert!(p[0].skip);
        assert_eq!(p[1].pdf, d.join("b.pdf"));
        assert!(!p[1].skip);
        let p = plan(&src, &OutputOptions { out_dir: None, overwrite: true });
        assert!(!p[0].skip);
        fs::remove_dir_all(&d).ok();
    }

    #[test]
    fn out_dir_avoids_name_clash() {
        let d = tmp("clash");
        let out = d.join("모음");
        let src = vec![d.join("1/보고서.hwp"), d.join("2/보고서.hwpx"), d.join("3/보고서.hwp")];
        let p = plan(&src, &OutputOptions { out_dir: Some(out.clone()), overwrite: false });
        assert_eq!(p[0].pdf, out.join("보고서.pdf"));
        assert_eq!(p[1].pdf, out.join("보고서 (2).pdf"));
        assert_eq!(p[2].pdf, out.join("보고서 (3).pdf"));
        fs::remove_dir_all(&d).ok();
    }

    #[test]
    fn relative_paths_become_absolute() {
        let d = tmp("rel");
        fs::write(d.join("상대.hwpx"), b"x").unwrap();
        let old = std::env::current_dir().unwrap();
        std::env::set_current_dir(&d).unwrap();
        let got = collect(&[PathBuf::from("상대.hwpx")], &[]);
        let p = plan(&got, &OutputOptions::default());
        std::env::set_current_dir(old).unwrap();
        assert_eq!(got.len(), 1);
        assert!(got[0].is_absolute(), "{:?}", got[0]);
        assert!(p[0].pdf.is_absolute() && p[0].pdf.ends_with("상대.pdf"));
        fs::remove_dir_all(&d).ok();
    }

    #[test]
    fn draft_keeps_the_old_pdf_until_the_new_one_is_whole() {
        let d = tmp("draft");
        let to = d.join("보고서.pdf");
        fs::write(&to, b"old").unwrap();
        let only_old = || fs::read_dir(&d).unwrap().count() == 1 && fs::read(&to).unwrap() == b"old";
        // 아무것도 안 만들었거나, 만들다 멈췄거나, 반쪽만 만든 때
        drop(Draft::new(&to).unwrap());
        assert!(only_old());
        let half = Draft::new(&to).unwrap();
        assert_eq!(half.path().file_name(), to.file_name(), "한컴 PDF의 제목이 되는 이름은 그대로");
        fs::write(half.path(), b"%PDF-1.4 half").unwrap();
        assert!(fs::read(&to).unwrap() == b"old");
        assert!(half.finish().is_err());
        assert!(only_old());
        // 다 만든 때. 둘이 함께 만들어도 자리가 겹치지 않는다
        let (a, b) = (Draft::new(&to).unwrap(), Draft::new(&to).unwrap());
        assert_ne!(a.path(), b.path());
        fs::write(a.path(), b"%PDF-1.4 new\n%%EOF\n").unwrap();
        a.finish().unwrap();
        drop(b);
        assert_eq!(fs::read(&to).unwrap(), b"%PDF-1.4 new\n%%EOF\n");
        assert_eq!(fs::read_dir(&d).unwrap().count(), 1);
        // 있던 것이 없어도 되고, 바꿀 수 없는 자리(폴더)면 오류
        let fresh = Draft::new(&d.join("새.pdf")).unwrap();
        fs::write(fresh.path(), b"%PDF-1.4\n%%EOF").unwrap();
        fresh.finish().unwrap();
        assert!(whole_pdf(&d.join("새.pdf")) && !whole_pdf(&d.join("없음.pdf")));
        assert!(Draft::new(&d.join("없는 폴더/a.pdf")).is_err());
        // 경로가 길면 폴더 없이 짧은 이름으로
        let long = d.join(format!("{}.pdf", "a".repeat(245 - d.to_string_lossy().len())));
        let l = Draft::new(&long).unwrap();
        assert!(l.path().parent() == long.parent() && l.path().to_string_lossy().len() < 259);
        fs::remove_dir_all(&d).ok();
    }

    #[test]
    fn merged_name() {
        assert_eq!(merged_default_name(&[]), "합친 문서.pdf");
        assert_eq!(merged_default_name(&[PathBuf::from("x/가정통신문.hwp")]), "가정통신문.pdf");
        let v = vec![PathBuf::from("가정통신문.hwp"), PathBuf::from("b.hwpx"), PathBuf::from("c.hwp")];
        assert_eq!(merged_default_name(&v), "가정통신문 외 2건.pdf");
    }
}

#[cfg(test)]
mod pdf_count_corpus {
    /// OD_PDF_DIR 에 든 PDF마다 "이름\t쪽수"를 찍는다(평소에는 아무것도 안 함).
    #[test]
    fn print_counts() {
        let Ok(dir) = std::env::var("OD_PDF_DIR") else { return };
        let mut v: Vec<_> = std::fs::read_dir(dir).unwrap().filter_map(|e| e.ok()).map(|e| e.path())
            .filter(|p| p.extension().is_some_and(|x| x == "pdf")).collect();
        v.sort();
        for p in v {
            println!("ODCOUNT\t{}\t{:?}", p.file_name().unwrap().to_string_lossy(), super::pdf_page_count(&p));
        }
    }
}
