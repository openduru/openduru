//! 압축 일꾼 띄우기와 말 전하기. 일은 crates/archiver가 따로 뜬 프로세스에서 한다.
//!
//! 압축 파일 탭 하나에 일꾼 하나. 일꾼이 멈추거나 죽어도 앱은 그대로이고, 화면이 다시 띄운다.
use serde::Serialize;
use std::collections::HashMap;
use std::io::{Read, Write};
use crate::leftover::peek_dir;
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::ipc::{Channel, Response};

pub(crate) struct Worker {
    /// 멈추라는 말은 답을 기다리는 동안에도 보내야 하므로 길을 따로 잠근다
    say: Mutex<ChildStdin>,
    hear: Mutex<ChildStdout>,
    child: Mutex<Child>,
    /// 마지막으로 답이 온 때(시작한 때부터 1000분의 1초)
    heard: AtomicU64,
    /// 하는 일이 만들고 있는 파일(.openduru-tmp). 일꾼을 끝내면 여기서 지운다
    temps: Mutex<Vec<PathBuf>>,
}
impl Worker {
    fn end(&self) {
        {
            let mut c = self.child.lock().unwrap_or_else(|e| e.into_inner());
            let _ = c.kill();
            let _ = c.wait();
        }
        for p in self.temps.lock().unwrap_or_else(|e| e.into_inner()).drain(..) {
            let _ = std::fs::remove_file(p);
        }
    }
    /// 멈추라고 하고 3초 기다린다. 그동안 답이 없으면 끝낸다
    fn halt(&self) {
        let t = now();
        let _ = say(self, br#"{"op":"stop"}"#);
        for _ in 0..60 {
            std::thread::sleep(Duration::from_millis(50));
            if self.hear.try_lock().is_ok() {
                return; // 일이 끝났다
            }
        }
        if self.heard.load(Ordering::Relaxed) <= t {
            self.end();
        }
    }
}
impl Drop for Worker {
    fn drop(&mut self) {
        self.end();
    }
}
fn now() -> u64 {
    static START: OnceLock<Instant> = OnceLock::new();
    START.get_or_init(Instant::now).elapsed().as_millis() as u64
}

#[derive(Default)]
pub struct Workers(Mutex<HashMap<u32, Arc<Worker>>>, AtomicU32);
impl Workers {
    pub(crate) fn get(&self, id: u32) -> Result<Arc<Worker>, String> {
        self.0.lock().unwrap().get(&id).cloned().ok_or_else(|| DEAD.into())
    }
}
/// 화면은 이 말을 받으면 일꾼을 새로 띄운다
const DEAD: &str = "DEAD";

fn spawn(exe: &Path) -> std::io::Result<Worker> {
    let mut cmd = Command::new(exe);
    cmd.arg("--archive").stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // 콘솔 창 없이
    }
    let mut child = cmd.spawn()?;
    Ok(Worker { say: Mutex::new(child.stdin.take().unwrap()), hear: Mutex::new(child.stdout.take().unwrap()), child: Mutex::new(child), heard: AtomicU64::new(now()), temps: Mutex::default() })
}
fn say(w: &Worker, b: &[u8]) -> std::io::Result<()> {
    let mut s = w.say.lock().unwrap();
    s.write_all(&(b.len() as u32).to_le_bytes())?;
    s.write_all(b)?;
    s.flush()
}
/// 답 하나: [JSON 길이][JSON][붙임]
fn hear(w: &Worker, out: &mut ChildStdout) -> std::io::Result<(usize, Vec<u8>)> {
    let mut n = [0u8; 8];
    out.read_exact(&mut n)?;
    let (a, b) = (u32::from_le_bytes(n[..4].try_into().unwrap()) as usize, u32::from_le_bytes(n[4..].try_into().unwrap()) as usize);
    let mut all = vec![0; 4 + a + b];
    all[..4].copy_from_slice(&n[..4]);
    out.read_exact(&mut all[4..])?;
    w.heard.store(now(), Ordering::Relaxed);
    Ok((a, all))
}

#[tauri::command]
pub fn arc_start(state: tauri::State<Workers>) -> Result<u32, String> {
    let w = spawn(&std::env::current_exe().map_err(|e| e.to_string())?).map_err(|e| format!("압축 엔진을 시작하지 못했습니다: {e}"))?;
    let id = state.1.fetch_add(1, Ordering::Relaxed) + 1;
    state.0.lock().unwrap().insert(id, Arc::new(w));
    Ok(id)
}

/// 일꾼과 말 한 번을 주고받는다: 답이 올 때까지 기다리고, 얼마나 했는지는 step으로
pub(crate) fn converse(w: &Worker, ask: &str, mut step: impl FnMut(serde_json::Value)) -> Result<Vec<u8>, ()> {
    let mut out = w.hear.lock().map_err(|_| ())?;
    say(w, ask.as_bytes()).map_err(|_| ())?;
    loop {
        let (a, all) = hear(w, &mut out).map_err(|_| ())?;
        let text = &all[4..4 + a];
        if text.starts_with(b"{\"temp\"") {
            let at = serde_json::from_slice::<serde_json::Value>(text).ok().and_then(|v| v["temp"].as_str().map(PathBuf::from));
            w.temps.lock().unwrap().extend(at.filter(|p| p.to_string_lossy().contains(".openduru-tmp")));
            continue;
        }
        if !text.starts_with(b"{\"at\"") {
            w.temps.lock().unwrap().clear(); // 일을 마치면 일꾼이 스스로 치운다
            return Ok(all);
        }
        if let Ok(v) = serde_json::from_slice(text) {
            step(v);
        }
    }
}

/// 일 하나를 시키고 답을 기다린다. 얼마나 했는지는 step으로 온다
#[tauri::command]
pub async fn arc_ask(state: tauri::State<'_, Workers>, id: u32, ask: String, step: Channel<serde_json::Value>) -> Result<Response, String> {
    let w = state.get(id)?;
    let r = tauri::async_runtime::spawn_blocking(move || {
        converse(&w, &ask, |v| {
            let _ = step.send(v);
        })
    })
    .await;
    match r {
        Ok(Ok(all)) => Ok(Response::new(all)),
        _ => {
            state.0.lock().unwrap().remove(&id);
            Err(DEAD.into())
        }
    }
}

/// 하던 일을 멈춘다. 엔진이 답하지 못할 만큼 굳었으면 일꾼을 끝낸다
#[tauri::command]
pub async fn arc_stop(state: tauri::State<'_, Workers>, id: u32) -> Result<(), String> {
    let Ok(w) = state.get(id) else { return Ok(()) };
    let _ = tauri::async_runtime::spawn_blocking(move || w.halt()).await;
    Ok(())
}

#[tauri::command]
pub fn arc_close(state: tauri::State<Workers>, id: u32) {
    if let Some(w) = state.0.lock().unwrap().remove(&id) {
        if w.hear.try_lock().is_ok() {
            w.end();
        } else {
            std::thread::spawn(move || {
                w.halt(); // 쓰던 파일을 치울 틈을 준다
                w.end();
            });
        }
    }
}

#[derive(Serialize)]
pub struct Place {
    exists: bool,
    dir: bool,
    size: u64,
}
/// 그 자리에 무엇이 있는지(풀거나 묶을 자리를 정할 때)
#[tauri::command]
pub fn arc_place(paths: Vec<String>) -> Vec<Place> {
    paths.iter().map(|p| std::fs::metadata(p).map_or(Place { exists: false, dir: false, size: 0 }, |m| Place { exists: true, dir: m.is_dir(), size: m.len() })).collect()
}

/// 앱이 모르는 파일을 꺼내 두는 자리. 앱을 닫을 때 비운다
#[tauri::command]
pub fn arc_peek_dir() -> String {
    // 켤 때마다, 꺼낼 때마다 다른 자리에 두어 이름이 겹치지 않게 한다
    static N: AtomicU32 = AtomicU32::new(0);
    peek_dir().join(format!("{}-{}", std::process::id(), N.fetch_add(1, Ordering::Relaxed))).to_string_lossy().into_owned()
}
/// 누르면 프로그램이 실행되거나 설정이 바뀌는 종류. 압축 파일 안에서 바로 열지 않는다
const RUNS: [&str; 44] = [
    "exe", "com", "scr", "pif", "cpl", "msi", "msp", "mst", "bat", "cmd", "ps1", "ps1xml", "psm1", "psc1", "vbs", "vbe", "vb", "js", "jse", "ws", "wsf", "wsc", "wsh", "hta", "lnk", "url", "reg", "inf", "jar", "dll", "ocx", "sys",
    "appref-ms", "application", "gadget", "msc", "chm", "hlp", "iso", "img", "vhd", "vhdx", "scf", "library-ms",
];
/// 맥의 `open`이 실행하거나 설치하거나 다른 곳을 여는 형식
const MAC_RUNS: [&str; 24] = [
    "app", "command", "tool", "sh", "zsh", "bash", "csh", "ksh", "pkg", "mpkg", "dmg", "terminal", "workflow", "action", "scpt", "scptd", "applescript",
    "prefpane", "webloc", "inetloc", "fileloc", "kext", "osax", "service",
];
pub(crate) fn runs_on_mac(p: &Path) -> bool {
    let ext = p.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    cfg!(target_os = "macos") && MAC_RUNS.contains(&ext.as_str())
}
fn may_open(p: &Path) -> bool {
    let ext = p.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    p.is_file() && !ext.is_empty() && !RUNS.contains(&ext.as_str()) && !runs_on_mac(p)
}
/// 꺼내 둔 파일을 이 PC의 기본 앱으로 연다. 꺼내 두는 자리 안의 것만, 프로그램이 아닌 것만
#[tauri::command]
pub fn arc_open_outside(path: String) -> bool {
    let (Ok(root), Ok(p)) = (peek_dir().canonicalize(), Path::new(&path).canonicalize()) else { return false };
    if !p.starts_with(root) || !may_open(&p) {
        return false;
    }
    crate::leftover::opened(&p);
    #[cfg(windows)]
    {
        return Command::new("explorer.exe").arg(path.replace('/', "\\")).spawn().is_ok();
    }
    #[cfg(target_os = "macos")]
    {
        return Command::new("open").arg(p).spawn().is_ok();
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        Command::new("xdg-open").arg(p).spawn().is_ok()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn opens_only_what_it_took_out() {
        let d = peek_dir().join(format!("t{}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        for n in ["가.exe", "나.LNK", "다", "라.txt"] {
            std::fs::write(d.join(n), b"x").unwrap();
        }
        assert!(!may_open(&d.join("가.exe")) && !may_open(&d.join("나.LNK")) && !may_open(&d.join("다")) && may_open(&d.join("라.txt")));
        assert!(!arc_open_outside("/etc/hostname".into()) && !arc_open_outside(d.join("가.exe").to_string_lossy().into_owned()));
        std::fs::remove_dir_all(d).unwrap();
    }
    #[cfg(target_os = "macos")]
    #[test]
    fn mac_does_not_open_what_runs() {
        let d = peek_dir().join(format!("m{}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        for n in ["가.command", "나.PKG", "다.webloc", "라.pdf"] {
            std::fs::write(d.join(n), b"x").unwrap();
        }
        assert!(!may_open(&d.join("가.command")) && !may_open(&d.join("나.PKG")) && !may_open(&d.join("다.webloc")) && may_open(&d.join("라.pdf")));
        assert!(runs_on_mac(Path::new("/x/가.app")) && !runs_on_mac(Path::new("/x/사진")));
        std::fs::remove_dir_all(d).unwrap();
    }
}
