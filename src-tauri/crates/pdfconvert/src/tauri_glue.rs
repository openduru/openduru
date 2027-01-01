//! 오픈두루 본체(Tauri 2)에 붙이는 부분. `features = ["tauri"]`로 켠다.
//!
//! 본체 lib.rs에서:
//! ```ignore
//! tauri::Builder::default()
//!     .manage(openduru_pdfconvert::tauri_glue::ConvertState::default())
//!     .invoke_handler(tauri::generate_handler![
//!         launch_file,
//!         openduru_pdfconvert::tauri_glue::hangul_status,
//!         openduru_pdfconvert::tauri_glue::hwp_collect,
//!         openduru_pdfconvert::tauri_glue::hwp_plan,
//!         openduru_pdfconvert::tauri_glue::hangul_convert,
//!         openduru_pdfconvert::tauri_glue::hangul_cancel,
//!         openduru_pdfconvert::tauri_glue::pdf_temp_dir,
//!         openduru_pdfconvert::tauri_glue::pdf_temp_cleanup,
//!         openduru_pdfconvert::tauri_glue::webview_print_pdf,
//!     ])
//! ```
//! 본체 main.rs 맨 앞에서: `if let Some(code) = openduru_pdfconvert::cli::from_app_args() { std::process::exit(code) }`

use crate::files::{self, OutputOptions, PlannedJob};
use crate::hangul::{self, HangulStatus, Summary};
use serde::Serialize;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Runtime, State, WebviewWindow};

#[derive(Default)]
pub struct ConvertState {
    cancels: Mutex<HashMap<String, Arc<AtomicBool>>>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ProgressEvent {
    batch_id: String,
    #[serde(flatten)]
    progress: hangul::Progress,
}

/// 한글 설치 점검(레지스트리·파일 버전만 읽어서 빠르다)
#[tauri::command]
pub fn hangul_status() -> HangulStatus {
    hangul::status()
}

/// 끌어다 놓은 파일·폴더 → 변환할 한글 문서 목록(하위 폴더 포함, 중복 제거)
#[tauri::command]
pub fn hwp_collect(paths: Vec<String>, already: Vec<String>) -> Vec<String> {
    let p: Vec<PathBuf> = paths.into_iter().map(PathBuf::from).collect();
    let a: Vec<PathBuf> = already.into_iter().map(PathBuf::from).collect();
    files::collect(&p, &a).into_iter().map(|p| p.to_string_lossy().into_owned()).collect()
}

/// 파일마다 PDF 경로와 건너뛰기 여부
#[tauri::command]
pub fn hwp_plan(sources: Vec<String>, options: OutputOptions) -> Vec<PlannedJob> {
    let s: Vec<PathBuf> = sources.into_iter().map(PathBuf::from).collect();
    files::plan(&s, &options)
}

/// 설치된 한글로 차례로 변환. 진행은 "hwp-convert-progress" 이벤트로 알린다.
#[tauri::command]
pub async fn hangul_convert<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, ConvertState>,
    batch_id: String,
    jobs: Vec<PlannedJob>,
    use_saved: bool,
) -> Result<Summary, String> {
    let cancel = Arc::new(AtomicBool::new(false));
    state.cancels.lock().unwrap().insert(batch_id.clone(), cancel.clone());
    let id = batch_id.clone();
    let app2 = app.clone();
    let summary = tauri::async_runtime::spawn_blocking(move || {
        hangul::convert_batch(&jobs, use_saved, &cancel, |progress| {
            let _ = app2.emit("hwp-convert-progress", ProgressEvent { batch_id: id.clone(), progress });
        })
    })
    .await
    .map_err(|e| e.to_string())?;
    state.cancels.lock().unwrap().remove(&batch_id);
    Ok(summary)
}

/// 지금 파일이 끝나면 멈춘다
#[tauri::command]
pub fn hangul_cancel(state: State<'_, ConvertState>, batch_id: String) {
    if let Some(c) = state.cancels.lock().unwrap().get(&batch_id) {
        c.store(true, Ordering::SeqCst);
    }
}

static TEMP_SEQ: AtomicU32 = AtomicU32::new(0);

/// 합치기 전에 파일별 PDF를 잠깐 둘 폴더
#[tauri::command]
pub fn pdf_temp_dir() -> Result<String, String> {
    let n = TEMP_SEQ.fetch_add(1, Ordering::SeqCst);
    let d = std::env::temp_dir().join(format!("{}{}-{n}", crate::TEMP_PREFIX, std::process::id()));
    std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    Ok(d.to_string_lossy().into_owned())
}

/// pdf_temp_dir로 만든 폴더인가
fn is_temp(d: &std::path::Path) -> bool {
    d.parent() == Some(std::env::temp_dir().as_path()) && d.file_name().is_some_and(|n| n.to_string_lossy().starts_with(crate::TEMP_PREFIX))
}

/// pdf_temp_dir로 만든 폴더만 지운다
#[tauri::command]
pub fn pdf_temp_cleanup(dir: String) -> Result<(), String> {
    let d = PathBuf::from(&dir);
    if !is_temp(&d) {
        return Err(format!("{}의 임시 폴더가 아닙니다", crate::app_name()));
    }
    std::fs::remove_dir_all(&d).map_err(|e| e.to_string())
}

/// 지금 창의 인쇄용 화면(@media print)을 PDF 파일로 바로 저장한다(WebView2 PrintToPdf, 대화상자 없음).
/// 글자가 그대로 남는(선택·검색되는) PDF가 나오고, 이 PC에 설치된 글꼴을 쓴다. pdf_temp_dir로 만든 폴더에만 쓴다.
#[tauri::command]
pub async fn webview_print_pdf<R: Runtime>(window: WebviewWindow<R>, path: String, width_mm: f64, height_mm: f64) -> Result<(), String> {
    let p = std::path::Path::new(&path);
    if !p.parent().is_some_and(is_temp) || !path.ends_with(".pdf") {
        return Err(format!("{}가 만든 임시 폴더가 아닙니다", crate::app_name()));
    }
    print_impl::print(window, path, width_mm, height_mm).await
}

#[cfg(not(windows))]
mod print_impl {
    use tauri::{Runtime, WebviewWindow};
    pub async fn print<R: Runtime>(_: WebviewWindow<R>, _: String, _: f64, _: f64) -> Result<(), String> {
        Err("PDF 저장은 윈도우에서만 할 수 있습니다".into())
    }
}

#[cfg(windows)]
mod print_impl {
    use std::sync::mpsc;
    use tauri::{Runtime, WebviewWindow};
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2Environment6, ICoreWebView2_7, COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT,
    };
    use webview2_com::PrintToPdfCompletedHandler;
    use windows::core::{Interface, HSTRING};

    pub async fn print<R: Runtime>(window: WebviewWindow<R>, path: String, width_mm: f64, height_mm: f64) -> Result<(), String> {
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
                                (Ok(()), false) => Err("PDF를 저장하지 못했습니다. 파일이 열려 있는지 확인하십시오.".to_string()),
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
                    let _ = tx_err.send(Err(format!("이 WebView2는 PDF 저장을 지원하지 않습니다({e}). 인쇄 창을 쓰십시오.")));
                }
            })
            .map_err(|e| e.to_string())?;
        tauri::async_runtime::spawn_blocking(move || rx.recv().unwrap_or_else(|_| Err("PDF 저장이 끝나지 않았습니다".into())))
            .await
            .map_err(|e| e.to_string())?
    }
}
