//! 명령줄 모드. hwp2pdf-plus의 CLI를 그대로 따르고 옵션 몇 개를 더했다.
//!
//!   hwpconv check
//!   hwpconv "C:\문서\보고서.hwp"
//!   hwpconv "a.hwp" "b.hwpx"
//!   hwpconv "C:\문서폴더"                (하위 폴더 포함)
//!   hwpconv --out "D:\PDF" --skip-existing --use-saved "C:\문서폴더"
//!
//! 오픈두루 본체에서는 `openduru.exe --to-pdf <같은 인자>` 로 부른다.
//!
//! 종료 코드(hwp2pdf-plus와 같음): 0 전부 성공 · 2 실패 있음 · 1 대상 파일 없음
//! 더한 것: 3 한글을 시작하지 못함 · 4 인자 오류

use crate::files::{collect, plan, OutputOptions};
use crate::hangul::{self, JobState};
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;

pub const USAGE: &str = "사용법:
  hwpconv check                         한글 설치 점검
  hwpconv [옵션] <파일|폴더> ...         설치된 한글로 HWP·HWPX를 PDF로 변환

옵션:
  --out <폴더>        PDF를 이 폴더에 모아 저장 (기본: 원본 옆)
  --skip-existing     같은 이름의 PDF가 있으면 건너뜀 (기본: 다시 만듦)
  --use-saved         한글에 저장된 PDF 설정(범위 등)을 그대로 사용 (기본: 항상 문서 전체)

종료 코드: 0 전부 성공, 2 실패 있음, 1 대상 파일 없음, 3 한글 시작 실패, 4 인자 오류";

#[derive(Debug, Default, PartialEq)]
pub struct CliArgs {
    pub check: bool,
    pub help: bool,
    pub out_dir: Option<PathBuf>,
    pub skip_existing: bool,
    pub use_saved: bool,
    pub inputs: Vec<PathBuf>,
}

pub fn parse(args: &[String]) -> Result<CliArgs, String> {
    let mut a = CliArgs::default();
    let mut it = args.iter();
    while let Some(s) = it.next() {
        match s.as_str() {
            "check" if a.inputs.is_empty() => a.check = true,
            "-h" | "--help" | "/?" => a.help = true,
            "--out" | "-o" => a.out_dir = Some(PathBuf::from(it.next().ok_or("--out 뒤에 폴더가 필요합니다")?)),
            "--skip-existing" => a.skip_existing = true,
            "--overwrite" => a.skip_existing = false,
            "--use-saved" => a.use_saved = true,
            x if x.starts_with("--") => return Err(format!("모르는 옵션: {x}")),
            x => a.inputs.push(PathBuf::from(x)),
        }
    }
    Ok(a)
}

/// 명령줄 모드를 실행하고 종료 코드를 돌려준다.
pub fn run(args: &[String]) -> i32 {
    attach_console();
    let a = match parse(args) {
        Ok(a) => a,
        Err(e) => {
            eprintln!("{e}\n\n{USAGE}");
            return 4;
        }
    };
    if a.help || (!a.check && a.inputs.is_empty()) {
        println!("{USAGE}");
        return if a.help { 0 } else { 4 };
    }
    if a.check {
        let s = hangul::status();
        println!("{}", s.summary);
        println!("  설치: {}", if s.installed { "예" } else { "아니요" });
        if let Some(p) = &s.exe_path { println!("  실행 파일: {p}"); }
        if let Some(v) = &s.file_version { println!("  파일 버전: {v} ({})", s.product.as_deref().unwrap_or("제품 이름 모름")); }
        println!("  HWPX 변환 가능(추정): {}", if s.hwpx_likely { "예" } else { "아니요" });
        println!("  Hancom PDF 프린터: {}", if s.hancom_pdf_printer { "있음" } else { "없음" });
        println!("  자동화 보안 모듈: {}", if s.security_module { "등록됨" } else { "없음(파일마다 허용 창이 뜰 수 있음)" });
        return if s.installed { 0 } else { 1 };
    }

    for p in &a.inputs {
        if !p.exists() {
            eprintln!("찾을 수 없음: {}", p.display());
        }
    }
    let files: Vec<_> = collect(&a.inputs, &[]).into_iter().filter(|p| !crate::odt::is_odt(p) || crate::odt::ready()).collect(); // ODT는 한컴 ODT 편집기가 있을 때만
    if files.is_empty() {
        eprintln!("변환할 .hwp/.hwpx 파일이 없습니다.");
        return 1;
    }
    let jobs = plan(&files, &OutputOptions { out_dir: a.out_dir.clone(), overwrite: !a.skip_existing });
    let cancel = AtomicBool::new(false);
    let sum = hangul::convert_batch(&jobs, a.use_saved, &cancel, |p| {
        let src = jobs[p.index].src.display();
        match p.state {
            JobState::Done => match p.message.as_deref() {
                Some(m) => println!("OK   {src} — 참고: {m}"),
                None => println!("OK   {src}"),
            },
            JobState::Fail => println!("FAIL {src} — {}", p.message.as_deref().unwrap_or("")),
            JobState::Skip => println!("SKIP {src}"),
            _ => {}
        }
    });
    if let Some(f) = sum.fatal {
        eprintln!("{f}");
        return 3;
    }
    println!("완료 {}, 실패 {}, 건너뜀 {}", sum.ok, sum.fail, sum.skip);
    if sum.fail == 0 { 0 } else { 2 }
}

/// 오픈두루 본체는 창 프로그램이라 콘솔이 없다. 명령 프롬프트에서 불렀으면 그 창에 글을 쓴다.
fn attach_console() {
    #[cfg(windows)]
    unsafe {
        use windows::Win32::System::Console::{AttachConsole, ATTACH_PARENT_PROCESS};
        let _ = AttachConsole(ATTACH_PARENT_PROCESS);
    }
}

/// 오픈두루 본체 main()에서: `--to-pdf`로 시작했으면 명령줄 모드로 돌고 종료 코드를 돌려준다.
pub fn from_app_args() -> Option<i32> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let pos = args.iter().position(|a| a == "--to-pdf")?;
    let rest: Vec<String> = args.iter().enumerate().filter(|(i, _)| *i != pos).map(|(_, a)| a.clone()).collect();
    Some(run(&rest))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn s(v: &[&str]) -> Vec<String> {
        v.iter().map(|x| x.to_string()).collect()
    }

    #[test]
    fn parses_options() {
        let a = parse(&s(&["--out", "D:/PDF", "--skip-existing", "--use-saved", "a.hwp", "폴더"])).unwrap();
        assert_eq!(a.out_dir, Some(PathBuf::from("D:/PDF")));
        assert!(a.skip_existing && a.use_saved && !a.check);
        assert_eq!(a.inputs.len(), 2);
        assert!(parse(&s(&["check"])).unwrap().check);
        // 'check'라는 이름의 파일은 파일로 본다
        assert!(!parse(&s(&["a.hwp", "check"])).unwrap().check);
        assert!(parse(&s(&["--bad"])).is_err());
        assert!(parse(&s(&["--out"])).is_err());
    }

    #[test]
    fn no_files_exit_1() {
        assert_eq!(run(&s(&["/없는/경로/가.hwp"])), 1);
    }

    #[test]
    fn usage_exit_codes() {
        assert_eq!(run(&s(&["--help"])), 0);
        assert_eq!(run(&s(&[])), 4);
        assert_eq!(run(&s(&["--nope"])), 4);
    }
}
