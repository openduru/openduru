// 윈도우 릴리스 빌드에서 콘솔 창이 뜨지 않게 한다.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // openduru.exe --to-pdf <파일|폴더> … : 창 없이 설치된 한글로 PDF 변환 (hwp2pdf-plus CLI와 같은 종료 코드)
    if let Some(code) = openduru_pdfconvert::cli::from_app_args() {
        std::process::exit(code);
    }
    // openduru.exe --docx-render <글꼴 폴더>: 앱이 워드 문서를 PDF로 바꿀 때 스스로 띄우는 프로세스
    if let Some(code) = openduru_lib::docx_child_main() {
        std::process::exit(code);
    }
    // openduru.exe --archive: 압축을 풀고 묶는 일꾼(앱이 스스로 띄운다)
    // openduru.exe --sweep: 앱이 닫힌 뒤 방금 브라우저로 본 임시 파일을 지운다
    // openduru.exe --shell-register | --shell-unregister: 탐색기 등록(설치 프로그램이 부른다)
    if let Some(code) = openduru_lib::archive_child_main().or_else(openduru_lib::shell_child_main).or_else(openduru_lib::leftover_child_main) {
        std::process::exit(code);
    }
    // openduru.exe --shell-job <일> <파일>…: 탐색기 오른쪽 단추 메뉴. 앱과 따로 작은 창 하나로 한다
    // 재생·열기·PDF로 변환은 켜 둔 앱이 맡으므로 모은 파일을 들고 다시 뜬다
    match openduru_lib::take_job() {
        Some(openduru_lib::Take::Mine(job)) if openduru_lib::hand_over(&job) => return,
        Some(openduru_lib::Take::Mine(job)) => return openduru_lib::run_job(job),
        Some(openduru_lib::Take::Given) => return,
        None => {}
    }
    openduru_lib::run()
}
