//! odocx: 오픈두루 워드(DOCX) 엔진 명령줄. 엔진은 lib.rs.
//!
//! 쓰는 법
//!   odocx render 문서.docx 결과.pdf [--fonts 폴더]... [--map font-map.json] [--subst 한컴짝.json]
//!                [--installed 이 PC의 글꼴 폴더]...
//!   odocx trace 문서.docx 결과.json [글꼴 인자]   (그린 글자 ↔ 원본 문단·글자 자리)
//!   odocx serve [글꼴 인자]               (문서를 열어 둔 채 고치기. 주고받는 꼴은 session.rs)
//!   odocx sample 시험문서.docx            (한국어 시험 문서 만들기)
use openduru_docx::Fonts;
use std::path::{Path, PathBuf};

fn usage() -> ! {
    eprintln!("odocx render <in.docx> <out.pdf> [--fonts DIR]... [--map font-map.json] [--subst font-subst-map.json] [--installed DIR]...");
    eprintln!("odocx sample <out.docx>");
    std::process::exit(2)
}

fn fail(m: String) -> ! {
    eprintln!("{m}");
    std::process::exit(1)
}

/// 글꼴 관련 인자를 읽는다
fn font_args(args: &[String]) -> Fonts {
    let read = |p: &Path| std::fs::read_to_string(p).unwrap_or_default();
    let mut fonts = Fonts::default();
    let mut i = 2;
    while i < args.len() {
        let Some(value) = args.get(i + 1).map(PathBuf::from) else { usage() };
        match args[i].as_str() {
            "--fonts" => fonts.dirs.push(value),
            "--installed" => fonts.installed.push(value),
            "--map" => {
                fonts.map = read(&value);
                if fonts.widths.is_empty() { fonts.widths = read(&value.with_file_name("word-widths.json")); }
            }
            "--subst" => fonts.subst = read(&value),
            "--widths" => fonts.widths = read(&value),
            _ => usage(),
        }
        i += 2;
    }
    fonts
}

/// 그린 글자마다 원본의 어느 문단 몇 번째 글자인지 적는다(편집용)
fn trace(args: &[String]) {
    if args.len() < 2 { usage() }
    let bytes = std::fs::read(&args[0]).unwrap_or_else(|e| fail(format!("읽기 실패: {e}")));
    let map = openduru_docx::text_map(&bytes, &font_args(args)).unwrap_or_else(|e| fail(e));
    std::fs::write(&args[1], map.to_json().to_string()).unwrap_or_else(|e| fail(format!("쓰기 실패: {e}")));
}

/// 문서를 열어 둔 채 표준 입력으로 명령을 받는다(session.rs)
fn serve(args: &[String]) {
    // font_args는 앞의 두 인자(문서, 결과)를 건너뛴다
    let args = [vec![String::new(); 2], args.to_vec()].concat();
    openduru_docx::session::serve(font_args(&args), std::io::stdin().lock(), std::io::stdout().lock()).unwrap_or_else(|e| fail(e.to_string()));
}

fn render(args: &[String]) {
    if args.len() < 2 { usage() }
    let fonts = font_args(args);
    let bytes = std::fs::read(&args[0]).unwrap_or_else(|e| fail(format!("읽기 실패: {e}")));
    let t0 = std::time::Instant::now();
    let r = openduru_docx::render(&bytes, &fonts).unwrap_or_else(|e| fail(e));
    std::fs::write(&args[1], &r.pdf).unwrap_or_else(|e| fail(format!("쓰기 실패: {e}")));
    let report = serde_json::json!({
        "input": Path::new(&args[0]).file_name().map(|s| s.to_string_lossy().to_string()),
        "pages": r.pages,
        "ms": t0.elapsed().as_millis() as u64,
        "pdf_bytes": r.pdf.len(),
        "fonts_used": r.fonts_used,
        "font_files_not_found": r.font_files_not_found,
        "diagnostics": r.diagnostics,
    });
    println!("{report}");
}

fn sample(args: &[String]) {
    if args.is_empty() { usage() }
    let mut doc = rdocx::Document::new();
    {
        let mut p = doc.add_paragraph("");
        p.add_run("오픈두루 워드 엔진 시험 문서").bold(true).font("맑은 고딕");
    }
    for k in 0..40 {
        let text = format!(
            "{}. 대한민국 초등학교 교육과정은 학생이 스스로 배우고 함께 살아가는 힘을 기르도록 구성되어 있습니다. \
             The quick brown fox jumps over the lazy dog 0123456789. 가나다라마바사 아자차카타파하.",
            k + 1
        );
        let mut p = doc.add_paragraph("");
        p.add_run(&text).font(if k % 2 == 0 { "맑은 고딕" } else { "바탕" });
    }
    {
        let mut p = doc.add_paragraph("");
        p.add_run("끝.").font("굴림");
    }
    doc.save(&args[0]).unwrap_or_else(|e| { eprintln!("저장 실패: {e}"); std::process::exit(1) });
    println!("만듦: {}", args[0]);
}

fn main() {
    let a: Vec<String> = std::env::args().collect();
    match a.get(1).map(|s| s.as_str()) {
        Some("render") => render(&a[2..]),
        Some("sample") => sample(&a[2..]),
        Some("trace") => trace(&a[2..]),
        Some("serve") => serve(&a[2..]),
        _ => usage(),
    }
}
