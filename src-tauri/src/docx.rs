//! 워드 문서(DOCX) 보기: 워드 엔진(engines/docx)으로 쪽을 배치해 PDF로 만들고, 화면은 그 PDF를 PDF 탭으로 보여 준다.
//!
//! 엔진은 문서마다 오픈두루 자신을 `--docx-render`로 따로 띄워 돌린다. 이상한 문서에 엔진이 멈추거나 죽어도
//! 앱(과 다른 탭의 저장하지 않은 내용)은 그대로이고, 엔진이 프로세스 전역에 두는 설정도 문서끼리 섞이지 않는다.
//! 문서는 표준 입력으로, PDF는 표준 출력으로 주고받아 디스크에 사본을 남기지 않는다.

use openduru_docx::Fonts;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::collections::HashMap;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::mpsc::{channel, Receiver};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};
use tauri::Manager;

const CHILD_ARG: &str = "--docx-render";
/// 문서를 연 채로 고치는 엔진(말을 주고받는 꼴은 engines/docx/src/session.rs)
const EDIT_ARG: &str = "--docx-edit";
/// 이보다 오래 걸리면 멈춘 것으로 본다(시험 문서 183개 가운데 가장 느린 것이 10초 안팎)
const TIMEOUT: Duration = Duration::from_secs(120);
const SUBST: &str = include_str!("../../src/font-subst-map.json");

/// `openduru.exe --docx-render <글꼴 폴더>…`로 뜬 프로세스의 일. 아니면 None(앱을 연다).
pub fn child_main() -> Option<i32> {
    let mut args = std::env::args_os().skip(1);
    let first = args.next()?;
    if first != CHILD_ARG && first != EDIT_ARG {
        return None;
    }
    let fonts = Fonts {
        dirs: args.map(PathBuf::from).collect(),
        installed: installed_font_dirs(),
        map: openduru_docx::FONT_MAP.into(),
        subst: SUBST.into(),
        widths: openduru_docx::WORD_WIDTHS.into(),
        fetch: None,
    };
    if first == EDIT_ARG {
        return Some(openduru_docx::session::serve(fonts, std::io::stdin().lock(), std::io::stdout().lock()).is_err() as i32);
    }
    let run = || -> Result<(), String> {
        let mut bytes = Vec::new();
        std::io::stdin().lock().read_to_end(&mut bytes).map_err(|e| e.to_string())?;
        let r = openduru_docx::render(&bytes, &fonts)?;
        let mut out = std::io::stdout().lock();
        out.write_all(&r.pdf).and_then(|_| out.flush()).map_err(|e| e.to_string())
    };
    Some(match run() {
        Ok(()) => 0,
        Err(e) => {
            eprintln!("{e}");
            1
        }
    })
}

/// 윈도우에 글꼴이 깔리는 두 폴더(모든 사용자·이 사용자). 문서가 부르는 글꼴이 있으면 대체 글꼴보다 먼저 쓴다.
/// 윈도우 글꼴은 그 윈도우에서만 쓸 수 있으므로 다른 운영체제에서는 비워 두고 대체 글꼴로 그린다.
fn installed_font_dirs() -> Vec<PathBuf> {
    if !cfg!(windows) {
        return Vec::new();
    }
    [("SystemRoot", "Fonts"), ("LOCALAPPDATA", "Microsoft\\Windows\\Fonts")]
        .into_iter()
        .filter_map(|(var, sub)| Some(PathBuf::from(std::env::var_os(var)?).join(sub)))
        .filter(|d| d.is_dir())
        .collect()
}

/// 엔진이 받지 않는 파일을 먼저 알아본다. 암호를 건 DOCX와 옛 DOC는 둘 다 OLE 파일이다.
fn check_package(bytes: &[u8]) -> Result<(), String> {
    if bytes.starts_with(&[0xD0, 0xCF, 0x11, 0xE0]) {
        return Err("암호가 걸린 문서나 DOC 파일은 열 수 없습니다. DOCX로 저장한 뒤 여십시오.".into());
    }
    if !bytes.starts_with(b"PK") {
        return Err("워드 문서(DOCX)가 아닙니다.".into());
    }
    Ok(())
}

/// 앱에 든 대체 글꼴(woff2)을 엔진이 읽는 TTF로 풀어 둔 폴더. 버전마다 처음 한 번만 푼다.
fn font_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    static LOCK: Mutex<()> = Mutex::new(());
    let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let root = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("docx-fonts");
    let version = app.package_info().version.to_string();
    let dir = root.join(&version);
    std::fs::create_dir_all(&dir).map_err(|e| format!("글꼴 폴더를 만들지 못했습니다: {e}"))?;
    let todo: Vec<String> = openduru_docx::font_files(openduru_docx::FONT_MAP, SUBST).into_iter().filter(|f| !dir.join(f).is_file()).collect();
    std::thread::scope(|s| {
        let jobs: Vec<_> = todo.iter().map(|f| s.spawn(|| unpack_font(app, &dir, f))).collect();
        jobs.into_iter().try_for_each(|j| j.join().unwrap_or_else(|_| Err("글꼴을 풀지 못했습니다".into())))
    })?;
    // 예전 버전이 풀어 둔 글꼴은 지운다
    for e in std::fs::read_dir(&root).into_iter().flatten().flatten() {
        if e.file_name() != version.as_str() {
            let _ = std::fs::remove_dir_all(e.path());
        }
    }
    Ok(dir)
}

fn unpack_font(app: &tauri::AppHandle, dir: &Path, file: &str) -> Result<(), String> {
    let web = format!("fonts/subst/{}", file.replace(".ttf", ".woff2"));
    let woff2 = match app.asset_resolver().get(web.clone()) {
        Some(a) => a.bytes,
        // 개발 중(tauri dev)에는 앱 안에 파일이 없어 저장소의 public에서 읽는다
        None if cfg!(debug_assertions) => std::fs::read(Path::new(env!("CARGO_MANIFEST_DIR")).join("../public").join(&web)).map_err(|e| format!("{web}: {e}"))?,
        None => return Err(format!("앱 안에 글꼴이 없습니다: {web}")),
    };
    let ttf = wuff::decompress_woff2(&woff2).map_err(|e| format!("글꼴을 풀지 못했습니다: {file} ({e:?})"))?;
    // 다 쓴 뒤 이름을 바꿔, 쓰다 멈춘 파일을 다음에 글꼴로 읽지 않게 한다
    let tmp = dir.join(format!("{file}.{}.tmp", std::process::id()));
    std::fs::write(&tmp, ttf).and_then(|_| std::fs::rename(&tmp, dir.join(file))).map_err(|e| format!("글꼴을 풀지 못했습니다: {e}"))
}

/// 오픈두루 자신을 워드 엔진으로 띄울 준비
fn engine(exe: &Path, arg: &str, fonts: &Path) -> Command {
    let mut cmd = Command::new(exe);
    cmd.arg(arg).arg(fonts).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
    // 엔진 시험 변수(OPENDURU_…)가 PC에 켜져 있어도 앱 결과는 바뀌지 않게
    for (k, _) in std::env::vars_os().filter(|(k, _)| k.to_string_lossy().starts_with("OPENDURU_")) {
        cmd.env_remove(k);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // 콘솔 창 없이
    }
    cmd
}

fn run_child(exe: &Path, fonts: &Path, bytes: Vec<u8>) -> Result<Vec<u8>, String> {
    let mut child = engine(exe, CHILD_ARG, fonts).stderr(Stdio::piped()).spawn().map_err(|e| format!("워드 엔진을 시작하지 못했습니다: {e}"))?;
    let (mut stdin, mut stdout, mut stderr) = (child.stdin.take().unwrap(), child.stdout.take().unwrap(), child.stderr.take().unwrap());
    let input = std::thread::spawn(move || stdin.write_all(&bytes));
    let pdf = std::thread::spawn(move || {
        let mut b = Vec::new();
        stdout.read_to_end(&mut b).map(|_| b)
    });
    let message = std::thread::spawn(move || {
        let mut b = Vec::new();
        let _ = stderr.read_to_end(&mut b);
        String::from_utf8_lossy(&b).trim().to_string()
    });
    let start = Instant::now();
    let status = loop {
        match child.try_wait().map_err(|e| e.to_string())? {
            Some(s) => break s,
            None if start.elapsed() > TIMEOUT => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("문서가 너무 크거나 복잡해서 표시하지 못했습니다.".into());
            }
            None => std::thread::sleep(Duration::from_millis(15)),
        }
    };
    let _ = input.join();
    let pdf = pdf.join().ok().and_then(Result::ok).unwrap_or_default();
    let message = message.join().unwrap_or_default();
    if status.success() && pdf.starts_with(b"%PDF") {
        return Ok(pdf);
    }
    // 알 만한 까닭은 엔진이 한 줄로 알려 준다. 엔진이 죽었으면(panic) 그 자세한 글은 보이지 않는다.
    let why = if status.code() == Some(1) { message.lines().last().unwrap_or_default() } else { "" };
    Err(if why.is_empty() { "문서를 표시하지 못했습니다.".into() } else { format!("표시할 수 없는 워드 문서입니다. ({why})") })
}

/// DOCX 바이트(요청 본문 그대로)를 받아 PDF 바이트를 돌려준다.
#[tauri::command]
pub async fn docx_to_pdf(app: tauri::AppHandle, request: tauri::ipc::Request<'_>) -> Result<tauri::ipc::Response, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("문서 내용을 받지 못했습니다.".into());
    };
    check_package(bytes)?;
    let bytes = bytes.clone();
    let pdf = tauri::async_runtime::spawn_blocking(move || {
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        run_child(&exe, &font_dir(&app)?, bytes)
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(tauri::ipc::Response::new(pdf))
}

// ---------------- 워드 문서 고치기: 문서마다 엔진 하나를 띄워 둔다 ----------------

struct Engine {
    child: Arc<Mutex<Child>>,
    stdin: ChildStdin,
    answers: Receiver<Vec<u8>>,
}
impl Drop for Engine {
    fn drop(&mut self) {
        end(&self.child);
    }
}
fn end(child: &Mutex<Child>) {
    let mut c = lock(child);
    let _ = c.kill();
    let _ = c.wait();
}
/// 답을 기다리는 동안에는 Engine이 잠겨 있다. 닫을 때 바로 끝낼 수 있게 프로세스는 밖에서도 들고 있는다
type Held = (Arc<Mutex<Engine>>, Arc<Mutex<Child>>);
#[derive(Default)]
pub struct Engines {
    next: AtomicU32,
    list: Mutex<HashMap<u32, Held>>,
}
fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

/// 답 하나([글 길이][붙임 길이][글][붙임])를 통째로 읽는다
fn read_answer(out: &mut impl Read) -> std::io::Result<Vec<u8>> {
    let mut b = vec![0; 8];
    out.read_exact(&mut b)?;
    let len = |k: usize| u32::from_le_bytes(b[k..k + 4].try_into().unwrap()) as usize;
    let all = 8 + len(0) + len(4);
    b.resize(all, 0);
    out.read_exact(&mut b[8..])?;
    Ok(b)
}

/// 고칠 워드 문서를 맡을 엔진을 띄운다 → 번호
#[tauri::command]
pub async fn word_open(app: tauri::AppHandle) -> Result<u32, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        let mut child = engine(&exe, EDIT_ARG, &font_dir(&app)?).spawn().map_err(|e| format!("워드 엔진을 시작하지 못했습니다: {e}"))?;
        let (stdin, mut stdout) = (child.stdin.take().unwrap(), child.stdout.take().unwrap());
        let child = Arc::new(Mutex::new(child));
        let (tx, answers) = channel();
        std::thread::spawn(move || while read_answer(&mut stdout).is_ok_and(|a| tx.send(a).is_ok()) {});
        let all = app.state::<Engines>();
        let id = all.next.fetch_add(1, Ordering::Relaxed) + 1;
        lock(&all.list).insert(id, (Arc::new(Mutex::new(Engine { child: child.clone(), stdin, answers })), child));
        Ok(id)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// 엔진에 묻고 답을 그대로 돌려준다. 엔진이 죽거나 너무 오래 걸리면 치우고 "DEAD"로 알린다(앱이 새로 띄워 이어 간다).
#[tauri::command]
pub async fn word_call(app: tauri::AppHandle, request: tauri::ipc::Request<'_>) -> Result<tauri::ipc::Response, String> {
    let id: u32 = request.headers().get("x-word").and_then(|v| v.to_str().ok()?.parse().ok()).ok_or("엔진 번호가 없습니다.")?;
    let tauri::ipc::InvokeBody::Raw(ask) = request.body() else {
        return Err("요청한 내용이 없습니다.".into());
    };
    let ask = ask.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let all = app.state::<Engines>();
        let one = lock(&all.list).get(&id).map(|h| h.0.clone()).ok_or("DEAD")?;
        let mut e = lock(&one);
        let sent = e.stdin.write_all(&ask).and_then(|_| e.stdin.flush());
        match sent.ok().and_then(|_| e.answers.recv_timeout(TIMEOUT).ok()) {
            Some(a) => Ok(tauri::ipc::Response::new(a)),
            None => {
                lock(&all.list).remove(&id);
                Err("DEAD".into())
            }
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn word_close(engines: tauri::State<'_, Engines>, id: u32) {
    let held = lock(&engines.list).remove(&id);
    if let Some((_, child)) = held {
        end(&child); // 묻고 있던 일도 바로 끝난다
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tells_apart_files_that_are_not_docx() {
        assert!(check_package(b"PK\x03\x04").is_ok());
        assert!(check_package(&[0xD0, 0xCF, 0x11, 0xE0, 0xA1]).unwrap_err().contains("암호"));
        assert!(check_package(b"<html>").is_err());
    }

    #[test]
    fn answers_are_read_whole() {
        let one = [&3u32.to_le_bytes()[..], &2u32.to_le_bytes(), b"abcde"].concat();
        let mut two = &[one.clone(), one.clone()].concat()[..];
        assert_eq!(read_answer(&mut two).unwrap(), one);
        assert_eq!(read_answer(&mut two).unwrap(), one);
        assert!(read_answer(&mut two).is_err());
    }

    #[test]
    fn every_mapped_font_ships_with_the_app() {
        let public = Path::new(env!("CARGO_MANIFEST_DIR")).join("../public/fonts/subst");
        let files = openduru_docx::font_files(openduru_docx::FONT_MAP, SUBST);
        assert!(!files.is_empty());
        for f in files {
            let woff2 = std::fs::read(public.join(f.replace(".ttf", ".woff2"))).unwrap_or_else(|e| panic!("{f}: {e}"));
            assert_eq!(&wuff::decompress_woff2(&woff2).unwrap()[..4], &[0, 1, 0, 0], "{f}");
        }
    }
}
