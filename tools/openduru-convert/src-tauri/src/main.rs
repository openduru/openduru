//! openduru-convert — 한글 없이 HWP·HWPX를 PDF로 바꾸는 명령줄 변환기.
//!
//! 오픈두루 앱의 "PDF로 변환 → 오픈두루 방식"과 같은 코드(고친 rhwp 엔진 + 인쇄용 SVG + WebView2 PrintToPdf)를
//! 보이지 않는 창에서 돌린다. 그래서 결과가 오픈두루 앱과 같다. 윈도우 10·11(WebView2 런타임)에서 돈다.
//!
//! 흐름: 인자 → 파일 모으기·저장 위치(files.rs, hwp2pdf-plus 규칙) → 파일 머리 검사(sniff.rs)
//!       → 보이지 않는 창(src/main.js)이 job을 받아 차례로 변환 → 결과를 줄마다 출력 → 종료 코드

mod args;
#[allow(dead_code)]
mod files;
mod job;
mod sniff;

use job::{build_job, Job, Options};
use serde_json::{json, Value};
use std::collections::HashSet;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

const VERSION: &str = env!("CARGO_PKG_VERSION");
const ENGINE_INFO: &str = include_str!("../../src/engine-info.json");

struct Shared {
    job: Job,
    json: bool,
    readable: HashSet<PathBuf>,
    writable: HashSet<PathBuf>,
    temp: PathBuf,
    timeout: Duration,
    beat: Mutex<Instant>,
    finished: AtomicBool,
}

static SEQ: AtomicU32 = AtomicU32::new(0);

fn out_line(json: bool, v: &Value) {
    let mut o = std::io::stdout().lock();
    if json {
        let _ = writeln!(o, "{}", v);
    } else if let Some(t) = human(v) {
        let _ = writeln!(o, "{t}");
    }
    let _ = o.flush();
}

/// 사람이 읽는 출력(hwpconv와 같은 모양)
fn human(v: &Value) -> Option<String> {
    let s = |k: &str| v.get(k).and_then(Value::as_str).unwrap_or("").to_string();
    match v.get("event")?.as_str()? {
        "start" => Some(format!(
            "오픈두루 변환기 {VERSION} (엔진 rhwp {}, 오픈두루 {}) — {}개",
            v["engine"]["rhwp"].as_str().unwrap_or("?"),
            v["engine"]["openduru"].as_str().unwrap_or("?"),
            v["total"]
        )),
        "file" => {
            let src = s("src");
            Some(match s("status").as_str() {
                "ok" => {
                    let q = if s("quality") == "image" { "이미지 PDF" } else { "글자 PDF" };
                    let to = v.get("pdf").and_then(Value::as_str).map(|p| format!(" → {p}")).unwrap_or_default();
                    let mut t = format!("OK   {src}{to} ({q}, {}쪽)", v["pages"]);
                    for w in v["warnings"].as_array().into_iter().flatten() {
                        t.push_str(&format!("\n     ! {}", w.as_str().unwrap_or("")));
                    }
                    t
                }
                "skip" => format!("SKIP {src} — {}", s("message")),
                _ => format!("FAIL {src} — {}", s("error")),
            })
        }
        "merged" => Some(match v.get("output").and_then(Value::as_str) {
            Some(o) => format!("합침 {o} ({}개 파일, {}쪽)", v["parts"], v["pages"]),
            None => "합칠 PDF가 없습니다".into(),
        }),
        "done" => Some(format!("완료 {}, 실패 {}, 건너뜀 {}", v["ok"], v["fail"], v["skip"])),
        "fatal" => Some(format!("오류: {}", s("error"))),
        "check" => Some(format!(
            "점검 통과\n  WebView2: {}\n  엔진: rhwp {} (오픈두루 {}, 패치 {})",
            v["webview2"].as_str().unwrap_or("?"),
            v["engine"]["rhwp"].as_str().unwrap_or("?"),
            v["engine"]["openduru"].as_str().unwrap_or("?"),
            v["engine"]["patches"]
        )),
        _ => None,
    }
}

fn fatal(json: bool, msg: &str, code: i32) -> ! {
    if json {
        out_line(true, &json!({ "event": "fatal", "error": msg, "exitCode": code }));
    } else {
        eprintln!("오류: {msg}");
    }
    std::process::exit(code)
}

// ---------------- 화면(JS)에서 부르는 명령 ----------------

#[tauri::command]
fn job(st: State<'_, Arc<Shared>>) -> Job {
    st.job.clone()
}

#[tauri::command]
fn heartbeat(st: State<'_, Arc<Shared>>, index: usize) {
    let _ = index;
    *st.beat.lock().unwrap() = Instant::now();
}

#[tauri::command]
fn emit(st: State<'_, Arc<Shared>>, event: Value) {
    *st.beat.lock().unwrap() = Instant::now();
    let mut event = event;
    if event.get("event").and_then(Value::as_str) == Some("start") {
        event["tool"] = json!("openduru-convert");
        event["version"] = json!(VERSION);
        event["schema"] = json!(1);
    }
    out_line(st.json, &event);
}

#[tauri::command]
fn read_file(st: State<'_, Arc<Shared>>, path: String) -> Result<tauri::ipc::Response, String> {
    let p = PathBuf::from(&path);
    if !st.readable.contains(&p) && !p.starts_with(&st.temp) {
        return Err(format!("읽기 허용되지 않은 경로: {path}"));
    }
    std::fs::read(&p).map(tauri::ipc::Response::new).map_err(|e| format!("파일을 읽지 못했습니다: {path} ({e})"))
}

#[tauri::command]
fn write_file(st: State<'_, Arc<Shared>>, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let raw = request.headers().get("x-path").and_then(|v| v.to_str().ok()).ok_or("x-path 머리글이 없습니다")?;
    let path = PathBuf::from(percent_decode(raw));
    if !st.writable.contains(&path) {
        return Err(format!("쓰기 허용되지 않은 경로: {}", path.display()));
    }
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else { return Err("내용이 바이트가 아닙니다".into()) };
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| format!("폴더를 만들지 못했습니다: {} ({e})", dir.display()))?;
    }
    // 반쯤 쓴 PDF가 남지 않게 임시 이름으로 쓰고 바꾼다
    let tmp = path.with_extension(format!("pdf.part{}", std::process::id()));
    std::fs::write(&tmp, bytes).map_err(|e| format!("PDF를 쓰지 못했습니다(열려 있거나 권한 없음): {} ({e})", path.display()))?;
    let _ = std::fs::remove_file(&path);
    std::fs::rename(&tmp, &path).map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        format!("PDF를 저장하지 못했습니다(다른 프로그램이 열고 있나요?): {} ({e})", path.display())
    })
}

#[tauri::command]
fn temp_path(st: State<'_, Arc<Shared>>, name: String) -> String {
    let n = SEQ.fetch_add(1, Ordering::SeqCst);
    let clean: String = name.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '.' || *c == '-').collect();
    st.temp.join(format!("{n}-{clean}")).to_string_lossy().into_owned()
}

#[tauri::command]
fn remove_temp(st: State<'_, Arc<Shared>>, path: String) {
    let p = PathBuf::from(path);
    if p.starts_with(&st.temp) {
        let _ = std::fs::remove_file(p);
    }
}

#[tauri::command]
async fn print_pdf(window: WebviewWindow, st: State<'_, Arc<Shared>>, path: String, width_mm: f64, height_mm: f64) -> Result<(), String> {
    if !Path::new(&path).starts_with(&st.temp) {
        return Err("임시 폴더 밖에는 인쇄할 수 없습니다".into());
    }
    print_impl::print(window, path, width_mm, height_mm).await
}

#[tauri::command]
fn finish(app: AppHandle, st: State<'_, Arc<Shared>>, summary: Value) {
    st.finished.store(true, Ordering::SeqCst);
    let code = summary.get("exitCode").and_then(Value::as_i64).unwrap_or(3) as i32;
    if let Some(f) = summary.get("fatal").and_then(Value::as_str) {
        out_line(st.json, &json!({ "event": "fatal", "error": f, "exitCode": code }));
    } else if let Some(c) = summary.get("check") {
        let mut v = json!({ "event": "check", "ok": true, "tool": "openduru-convert", "version": VERSION, "webview2": webview2_version() });
        v["engine"] = c["engine"].clone();
        v["userAgent"] = c["userAgent"].clone();
        out_line(st.json, &v);
    } else {
        let mut v = summary.clone();
        v["event"] = json!("done");
        out_line(st.json, &v);
    }
    let _ = std::fs::remove_dir_all(&st.temp);
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(3));
        std::process::exit(code);
    });
    app.exit(code);
}

fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn webview2_version() -> Option<String> {
    #[cfg(windows)]
    unsafe {
        use webview2_com::Microsoft::Web::WebView2::Win32::GetAvailableCoreWebView2BrowserVersionString;
        use windows::core::{PCWSTR, PWSTR};
        let mut p = PWSTR::null();
        if GetAvailableCoreWebView2BrowserVersionString(PCWSTR::null(), &mut p).is_ok() && !p.is_null() {
            return Some(webview2_com::take_pwstr(p));
        }
        None
    }
    #[cfg(not(windows))]
    None
}

// ---------------- 시작 ----------------

fn main() {
    let argv: Vec<String> = std::env::args().skip(1).collect();
    let a = match args::parse(&argv) {
        Ok(a) => a,
        Err(e) => {
            eprintln!("{e}\n\n{}", args::USAGE);
            std::process::exit(4);
        }
    };
    if a.help {
        println!("{}", args::USAGE);
        return;
    }
    if a.version {
        let engine: Value = serde_json::from_str(ENGINE_INFO).unwrap_or(Value::Null);
        if a.json {
            out_line(true, &json!({ "event": "version", "tool": "openduru-convert", "version": VERSION, "schema": 1, "engine": engine }));
        } else {
            println!("openduru-convert {VERSION} (rhwp {}, 오픈두루 {})", engine["rhwp"].as_str().unwrap_or("?"), engine["openduru"].as_str().unwrap_or("?"));
        }
        return;
    }
    if !a.check && a.inputs.is_empty() {
        eprintln!("{}", args::USAGE);
        std::process::exit(4);
    }
    #[cfg(windows)]
    if webview2_version().is_none() {
        fatal(a.json, "WebView2 런타임이 없습니다. https://developer.microsoft.com/microsoft-edge/webview2/ 에서 설치하거나 한글 방식을 쓰세요.", 3);
    }

    let (planned_job, readable, writable) = if a.check {
        (Job { check: true, items: vec![], options: Options { quality: a.quality, dpi: a.dpi, distribution: "skip", subst_fonts: a.subst_fonts, merge: None } }, HashSet::new(), HashSet::new())
    } else {
        match build_job(&a) {
            Ok(x) => x,
            Err(code) => {
                if a.json {
                    out_line(true, &json!({ "event": "done", "ok": 0, "fail": 0, "skip": 0, "exitCode": code, "message": "변환할 .hwp/.hwpx 파일이 없습니다" }));
                } else {
                    eprintln!("변환할 .hwp/.hwpx 파일이 없습니다.");
                }
                std::process::exit(code);
            }
        }
    };

    let temp = std::env::temp_dir().join(format!("openduru-convert-{}", std::process::id()));
    if let Err(e) = std::fs::create_dir_all(&temp) {
        fatal(a.json, &format!("임시 폴더를 만들지 못했습니다: {e}"), 3);
    }
    let shared = Arc::new(Shared {
        job: planned_job,
        json: a.json,
        readable,
        writable,
        temp,
        timeout: Duration::from_secs(a.timeout_secs),
        beat: Mutex::new(Instant::now()),
        finished: AtomicBool::new(false),
    });

    // 엔진이 한 파일에서 멈추면(끝나지 않는 계산 등) 시간이 지나 끝낸다
    let wd = shared.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(1));
        if wd.finished.load(Ordering::SeqCst) {
            return;
        }
        if wd.beat.lock().unwrap().elapsed() > wd.timeout + Duration::from_secs(30) {
            let _ = std::fs::remove_dir_all(&wd.temp);
            fatal(wd.json, &format!("{}초 동안 진행이 없어 멈췄습니다(문서 하나가 너무 크거나 엔진이 멈춤)", wd.timeout.as_secs() + 30), 2);
        }
    });

    let show = a.show_window;
    let json_mode = a.json;
    let app = tauri::Builder::default()
        .manage(shared)
        .invoke_handler(tauri::generate_handler![job, heartbeat, emit, read_file, write_file, temp_path, remove_temp, print_pdf, finish])
        .setup(move |app| {
            let mut b = WebviewWindowBuilder::new(app, "convert", WebviewUrl::App("index.html".into()))
                .title("오픈두루 변환기")
                .inner_size(900.0, 700.0)
                .visible(show)
                .focused(show)
                .skip_taskbar(!show);
            if !show {
                b = b.initialization_script("window.__OD_HIDDEN__ = true;");
            }
            if let Err(e) = b.build() {
                fatal(json_mode, &format!("변환 창(WebView2)을 만들지 못했습니다: {e}"), 3);
            }
            let _ = app.get_webview_window("convert");
            Ok(())
        })
        .build(tauri::generate_context!());
    match app {
        Ok(app) => app.run(|_, _| {}),
        Err(e) => fatal(json_mode, &format!("변환기를 시작하지 못했습니다: {e}"), 3),
    }
}

// ---------------- WebView2 PrintToPdf (오픈두루 tauri_glue.rs와 같음) ----------------

#[cfg(not(windows))]
mod print_impl {
    use tauri::WebviewWindow;
    pub async fn print(_: WebviewWindow, _: String, _: f64, _: f64) -> Result<(), String> {
        Err("글자 PDF(바로 PDF 저장)는 윈도우(WebView2)에서만 됩니다".into())
    }
}

#[cfg(windows)]
mod print_impl {
    use std::sync::mpsc;
    use tauri::WebviewWindow;
    use webview2_com::Microsoft::Web::WebView2::Win32::{ICoreWebView2Environment6, ICoreWebView2_7, COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT};
    use webview2_com::PrintToPdfCompletedHandler;
    use windows::core::{Interface, HSTRING};

    pub async fn print(window: WebviewWindow, path: String, width_mm: f64, height_mm: f64) -> Result<(), String> {
        let (tx, rx) = mpsc::channel::<Result<(), String>>();
        let tx_err = tx.clone();
        window
            .with_webview(move |wv| {
                let started = (|| -> windows::core::Result<()> {
                    unsafe {
                        let core = wv.controller().CoreWebView2()?;
                        let core7: ICoreWebView2_7 = core.cast()?;
                        let env6: ICoreWebView2Environment6 = wv.environment().cast()?;
                        let s = env6.CreatePrintSettings()?;
                        s.SetOrientation(COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT)?;
                        s.SetPageWidth(width_mm / 25.4)?;
                        s.SetPageHeight(height_mm / 25.4)?;
                        s.SetMarginTop(0.0)?;
                        s.SetMarginBottom(0.0)?;
                        s.SetMarginLeft(0.0)?;
                        s.SetMarginRight(0.0)?;
                        s.SetScaleFactor(1.0)?;
                        s.SetShouldPrintBackgrounds(true)?;
                        s.SetShouldPrintHeaderAndFooter(false)?;
                        let handler = PrintToPdfCompletedHandler::create(Box::new(move |hr, ok| {
                            let r = match (hr, ok) {
                                (Ok(()), true) => Ok(()),
                                (Ok(()), false) => Err("WebView2가 PDF를 저장하지 못했습니다".to_string()),
                                (Err(e), _) => Err(format!("PDF 저장 오류: {e}")),
                            };
                            let _ = tx.send(r);
                            Ok(())
                        }));
                        core7.PrintToPdf(&HSTRING::from(path.as_str()), &s, &handler)?;
                    }
                    Ok(())
                })();
                if let Err(e) = started {
                    let _ = tx_err.send(Err(format!("이 WebView2는 바로 PDF 저장을 지원하지 않습니다({e})")));
                }
            })
            .map_err(|e| e.to_string())?;
        tauri::async_runtime::spawn_blocking(move || rx.recv().unwrap_or_else(|_| Err("PDF 저장이 끝나지 않았습니다".into())))
            .await
            .map_err(|e| e.to_string())?
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn decode() {
        assert_eq!(percent_decode("C%3A%5C%EB%AC%B8%EC%84%9C%5Ca.pdf"), "C:\\문서\\a.pdf");
        assert_eq!(percent_decode("abc%"), "abc%");
    }
}
