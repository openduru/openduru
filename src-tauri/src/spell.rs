//! 맞춤법 큰 모드가 쓰는 말뭉치 모델(Kiwi, Apache-2.0)을 공식 배포처에서 한 번 내려받는다.
//! 주소는 여기에 적힌 것 하나뿐이고, 문서의 내용은 아무것도 보내지 않는다. 받은 파일이 맞는지는 화면 쪽이 해시로 확인한다.
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, RecvTimeoutError};
use std::time::{Duration, Instant};
use tauri::{Emitter, Manager};

const URL: &str = "https://github.com/bab2min/Kiwi/releases/download/v0.26.0/kiwi_model_v0.26.0_base.tgz";
const SIZE: u64 = 98_444_456;
const NAME: &str = "kiwi-0.26.0-base.tgz";
static STOP: AtomicBool = AtomicBool::new(false);
static BUSY: AtomicBool = AtomicBool::new(false);
/// 이만큼 아무것도 오지 않으면 끊긴 것으로 본다
#[cfg_attr(not(windows), allow(dead_code))]
const LIMIT: Duration = Duration::from_secs(30);
#[cfg_attr(not(windows), allow(dead_code))]
const SLOW: &str = "내려받는 중에 연결이 끊겼습니다. 다시 시도하십시오.";

fn place(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("spell").join(NAME))
}

/// 받아 둔 모델의 자리와 있는지
#[tauri::command]
pub fn spell_model_path(app: tauri::AppHandle) -> Result<(String, bool), String> {
    let p = place(&app)?;
    // 받다가 앱이 꺼져 남은 조각
    if !BUSY.load(Ordering::Acquire) { let _ = std::fs::remove_file(p.with_extension("part")); }
    let have = p.metadata().is_ok_and(|m| m.len() == SIZE);
    Ok((p.to_string_lossy().into_owned(), have))
}

/// 받아 둔 모델을 지운다
#[tauri::command]
pub fn spell_model_remove(app: tauri::AppHandle) -> Result<(), String> {
    match std::fs::remove_file(place(&app)?) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(format!("지우지 못했습니다: {e}")),
        _ => Ok(()),
    }
}

/// 사용자가 고른(다른 PC에서 받아 온) 모델 파일을 제자리에 둔다
#[tauri::command]
pub async fn spell_model_take(app: tauri::AppHandle, from: String) -> Result<(), String> {
    let to = place(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        if !std::fs::metadata(&from).is_ok_and(|m| m.len() == SIZE) {
            return Err(format!("{}에서 쓰는 모델 파일이 아닙니다.", openduru_pdfconvert::app_name()));
        }
        let dir = to.parent().unwrap();
        std::fs::create_dir_all(dir).and_then(|_| std::fs::copy(&from, &to)).map(|_| ()).map_err(|e| format!("파일을 옮기지 못했습니다: {e}"))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn spell_model_stop() {
    STOP.store(true, Ordering::Relaxed);
}

/// 내려받는다. 받는 동안 'spell-model' 알림으로 [받은 크기, 전체 크기]를 보낸다
#[tauri::command]
pub async fn spell_model_get(app: tauri::AppHandle) -> Result<(), String> {
    if BUSY.swap(true, Ordering::AcqRel) {
        return Err("이미 받는 중입니다.".into());
    }
    STOP.store(false, Ordering::Relaxed);
    let r = tauri::async_runtime::spawn_blocking(move || {
        let to = place(&app)?;
        let part = to.with_extension("part");
        std::fs::create_dir_all(to.parent().unwrap()).map_err(|e| format!("저장할 폴더를 만들지 못했습니다: {e}"))?;
        let done = fetch(&part, |got| { let _ = app.emit("spell-model", (got, SIZE)); });
        let ok = done.and_then(|got| if got == SIZE { std::fs::rename(&part, &to).map_err(|e| format!("파일을 저장하지 못했습니다: {e}")) } else { Err("파일을 끝까지 받지 못했습니다. 다시 하십시오.".into()) });
        if ok.is_err() { let _ = std::fs::remove_file(&part); }
        ok
    })
    .await
    .map_err(|e| e.to_string())
    .and_then(|x| x);
    BUSY.store(false, Ordering::Release);
    r
}

/// 답이 올 때까지 기다린다. 그만두라고 하면 곧바로("STOP"), limit 동안 오지 않으면 그때 그만둔다
#[cfg_attr(not(windows), allow(dead_code))]
fn wait<T>(answer: &Receiver<T>, stop: &AtomicBool, limit: Duration) -> Result<T, String> {
    let end = Instant::now() + limit;
    loop {
        if stop.load(Ordering::Relaxed) { return Err("STOP".into()) }
        match answer.recv_timeout(Duration::from_millis(100)) {
            Ok(v) => return Ok(v),
            Err(RecvTimeoutError::Timeout) if Instant::now() < end => {}
            Err(_) => return Err(SLOW.into()),
        }
    }
}

#[cfg(windows)]
fn fetch(part: &std::path::Path, tell: impl Fn(u64)) -> Result<u64, String> {
    use std::io::Write;
    use windows::{core::HSTRING, Foundation::Uri, Storage::Streams::{Buffer, DataReader, InputStreamOptions}, Web::Http::{HttpClient, HttpCompletionOption}};
    let net = |e: windows::core::Error| format!("내려받지 못했습니다. 인터넷 연결을 확인하십시오. ({:08x})", e.code().0);
    // 기다리는 동안에도 그만둘 수 있게, 끝나면 알려 달라고 하고 기다린다. 그만두면 받던 것도 끊는다
    macro_rules! get {
        ($op:expr) => {{
            let op = $op.map_err(net)?;
            let (done, answer) = std::sync::mpsc::channel();
            op.when(move |_| { let _ = done.send(()); }).map_err(net)?;
            match wait(&answer, &STOP, LIMIT) {
                Ok(()) => op.GetResults().map_err(net)?,
                Err(e) => { let _ = op.Cancel(); return Err(e) }
            }
        }};
    }
    let mut out = std::io::BufWriter::new(std::fs::File::create(part).map_err(|e| format!("파일을 저장하지 못했습니다: {e}"))?);
    let client = HttpClient::new().map_err(net)?;
    let answer = get!(client.GetWithOptionAsync(&Uri::CreateUri(&HSTRING::from(URL)).map_err(net)?, HttpCompletionOption::ResponseHeadersRead));
    if !answer.IsSuccessStatusCode().map_err(net)? {
        return Err(format!("서버에서 파일을 받지 못했습니다. ({})", answer.StatusCode().map_err(net)?.0));
    }
    let stream = get!(answer.Content().map_err(net)?.ReadAsInputStreamAsync());
    let buf = Buffer::Create(1 << 18).map_err(net)?;
    let (mut got, mut told) = (0u64, 0u64);
    let mut bytes = vec![];
    loop {
        let read = get!(stream.ReadAsync(&buf, 1 << 18, InputStreamOptions::Partial));
        let n = read.Length().map_err(net)? as usize;
        if n == 0 { break }
        bytes.resize(n, 0);
        DataReader::FromBuffer(&read).map_err(net)?.ReadBytes(&mut bytes).map_err(net)?;
        out.write_all(&bytes).map_err(|e| format!("파일을 저장하지 못했습니다: {e}"))?;
        got += n as u64;
        if got > SIZE { return Err("받은 파일이 올바르지 않습니다.".into()) }
        if got - told > 500_000 || got == SIZE { told = got; tell(got) }
    }
    out.flush().map_err(|e| format!("파일을 저장하지 못했습니다: {e}"))?;
    Ok(got)
}
#[cfg(not(windows))]
fn fetch(_: &std::path::Path, _: impl Fn(u64)) -> Result<u64, String> {
    let _ = URL;
    Err("바로 내려받을 수 없습니다. ‘받아 둔 파일 고르기’를 쓰십시오.".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn stops_while_waiting() {
        static HALT: AtomicBool = AtomicBool::new(false);
        let (tx, rx) = std::sync::mpsc::channel::<u8>();
        let t = Instant::now();
        std::thread::spawn(|| { std::thread::sleep(Duration::from_millis(150)); HALT.store(true, Ordering::Relaxed); });
        assert_eq!(wait(&rx, &HALT, Duration::from_secs(60)).unwrap_err(), "STOP");
        assert!(t.elapsed() < Duration::from_secs(5));
        HALT.store(false, Ordering::Relaxed);
        assert_eq!(wait(&rx, &HALT, Duration::from_millis(50)).unwrap_err(), SLOW);
        tx.send(7).unwrap();
        assert_eq!(wait(&rx, &HALT, Duration::from_millis(50)), Ok(7));
    }
}
