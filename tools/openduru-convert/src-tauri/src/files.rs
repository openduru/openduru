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
            e == "hwp" || e == "hwpx"
        })
        .unwrap_or(false)
}

pub fn is_hwpx(path: &Path) -> bool {
    path.extension()
        .map(|e| e.to_string_lossy().eq_ignore_ascii_case("hwpx"))
        .unwrap_or(false)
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
    fn merged_name() {
        assert_eq!(merged_default_name(&[]), "합친 문서.pdf");
        assert_eq!(merged_default_name(&[PathBuf::from("x/가정통신문.hwp")]), "가정통신문.pdf");
        let v = vec![PathBuf::from("가정통신문.hwp"), PathBuf::from("b.hwpx"), PathBuf::from("c.hwp")];
        assert_eq!(merged_default_name(&v), "가정통신문 외 2건.pdf");
    }
}
