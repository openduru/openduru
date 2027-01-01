//! 명령줄 인자 → 변환 작업(파일 목록, PDF 경로, 파일 머리 검사 결과). 창·Tauri와 떨어져 있어 리눅스에서도 시험한다.

use crate::args::{Args, Quality};
use crate::{files, sniff};
use serde::Serialize;
use std::collections::HashSet;
use std::path::PathBuf;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Item {
    pub index: usize,
    pub src: PathBuf,
    pub pdf: PathBuf,
    pub skip: bool,
    pub kind: &'static str,
    pub distributed: bool,
    pub problem: Option<sniff::Problem>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MergeOpt {
    pub out: PathBuf,
    pub bookmarks: bool,
    pub duplex: bool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Options {
    pub quality: Quality,
    pub dpi: u32,
    pub distribution: &'static str,
    pub subst_fonts: bool,
    pub merge: Option<MergeOpt>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Job {
    pub check: bool,
    pub items: Vec<Item>,
    pub options: Options,
}

pub fn build_job(a: &Args) -> Result<(Job, HashSet<PathBuf>, HashSet<PathBuf>), i32> {
    for p in &a.inputs {
        if !p.exists() && !a.json {
            eprintln!("찾을 수 없음: {}", p.display());
        }
    }
    let srcs = files::collect(&a.inputs, &[]);
    if srcs.is_empty() {
        return Err(1);
    }
    let planned = files::plan(&srcs, &files::OutputOptions { out_dir: a.out_dir.clone(), overwrite: !a.skip_existing });
    let merge = a.merge.as_ref().map(|m| MergeOpt { out: files::absolute(m), bookmarks: a.bookmarks, duplex: a.duplex });
    let mut readable = HashSet::new();
    let mut writable = HashSet::new();
    let items = planned
        .into_iter()
        .enumerate()
        .map(|(index, j)| {
            readable.insert(j.src.clone());
            let skip = merge.is_none() && j.skip;
            let (kind, distributed, problem) = if skip {
                ("unknown", false, None)
            } else {
                match std::fs::read(&j.src) {
                    Ok(b) => {
                        let s = sniff::sniff(&b);
                        (s.kind, s.distributed, s.problem)
                    }
                    Err(e) => ("unknown", false, Some(sniff::Problem { reason: "read", message: format!("파일을 읽을 수 없습니다 ({e})") })),
                }
            };
            if merge.is_none() {
                writable.insert(j.pdf.clone());
            }
            Item { index, src: j.src, pdf: j.pdf, skip, kind, distributed, problem }
        })
        .collect();
    if let Some(m) = &merge {
        writable.insert(m.out.clone());
    }
    let options = Options { quality: a.quality, dpi: a.dpi, distribution: if a.allow_distribution { "allow" } else { "skip" }, subst_fonts: a.subst_fonts, merge };
    Ok((Job { check: false, items, options }, readable, writable))
}

