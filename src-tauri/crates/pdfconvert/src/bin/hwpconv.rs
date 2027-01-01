//! 오픈두루 변환 모듈 시험용 명령줄 도구.
//!   hwpconv check                          한글 설치 점검
//!   hwpconv [옵션] <파일|폴더> ...          설치된 한글로 PDF 변환
fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    std::process::exit(openduru_pdfconvert::cli::run(&args));
}
