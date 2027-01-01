//! 압축 일꾼: 파일을 디스크에서 바로 읽고 바로 쓴다.
//!
//! - 남이 만든 압축 파일은 앱과 다른 프로세스에서 다룬다(`openduru.exe --archive`). 엔진이 멈추거나 죽어도 앱과 열어 둔 문서는 그대로다.
//! - 앱과는 표준 입출력으로 말한다. 물음은 [길이][JSON], 답은 [JSON 길이][붙임 길이][JSON][붙임].
//! - 일하는 동안에는 얼마나 했는지(`"at"`)를 0.1초마다 알린다. `{"op":"stop"}`을 받으면 쓰던 파일을 치우고 멈춘다.
//! - 어디에 어떤 이름으로 쓸지는 화면(src/archive/names.js)이 정하지만, 여기서도 정한 폴더 밖으로 나가지 못하게 다시 본다.
mod disk;
mod extract;
mod hash;
mod pack;

use openduru_archive::{Archive, Charset, Fail, Limits, Source, Why};
use serde::Deserialize;
use serde_json::{json, Value};
use std::io::{Read, Write};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{channel, Receiver};
use std::sync::Arc;
use std::time::{Duration, Instant};

type Result<T> = std::result::Result<T, Fail>;

/// 앱과 말하는 길
pub struct Talk<'a> {
    out: &'a mut dyn Write,
    stop: Arc<AtomicBool>,
    last: Instant,
    pub total: u64,
    pub done: u64,
}
impl Talk<'_> {
    fn answer(&mut self, v: &Value, blob: &[u8]) -> std::io::Result<()> {
        let text = serde_json::to_vec(v)?;
        self.out.write_all(&(text.len() as u32).to_le_bytes())?;
        self.out.write_all(&(blob.len() as u32).to_le_bytes())?;
        self.out.write_all(&text)?;
        self.out.write_all(blob)?;
        self.out.flush()
    }
    fn begin(&mut self, total: u64) {
        (self.total, self.done, self.last) = (total, 0, Instant::now());
    }
    /// n바이트를 더 했다. 그만두라고 했으면 오류
    fn step(&mut self, n: u64, name: &str) -> Result<()> {
        self.done += n;
        if self.stop.load(Ordering::Relaxed) {
            return Err(Fail::new(Why::Stopped, "stop"));
        }
        if self.last.elapsed() > Duration::from_millis(100) {
            self.last = Instant::now();
            let v = json!({ "at": self.done, "total": self.total, "name": name });
            self.answer(&v, &[]).map_err(|_| Fail::new(Why::Stopped, "gone"))?;
        }
        Ok(())
    }
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "lowercase")]
enum Ask {
    /// parts: 첫 조각부터 차례대로
    Open { parts: Vec<String>, password: Option<String>, #[serde(default)] charset: String },
    Read { i: usize, password: Option<String>, most: u64 },
    Extract(extract::Extract),
    Check { want: Vec<usize>, password: Option<String> },
    /// 풀 자리에 이미 있는 것과 남은 크기
    Look { dest: String, paths: Vec<String> },
    Pack(pack::Pack),
    Edit(pack::Edit),
    Hash { paths: Vec<String> },
}

struct Opened {
    parts: Vec<String>,
    charset: String,
    arc: Archive,
}

fn open(parts: Vec<String>, password: Option<&str>, charset: String) -> Result<Opened> {
    let mut all = Vec::new();
    for p in &parts {
        all.push(Source::file(std::fs::File::open(p).map_err(disk::fail)?)?);
    }
    let name = parts[0].rsplit(['/', '\\']).next().unwrap_or("").to_string();
    let arc = Archive::open(all, &name, password, Limits::app(Charset::from_name(&charset)))?;
    Ok(Opened { parts, charset, arc })
}

fn listing(o: &Opened) -> Value {
    let a = &o.arc;
    let format = match a.wrap {
        Some(w) if a.format != w => format!("{}.{}", a.format.name(), w.name()),
        _ => a.format.name().into(),
    };
    let entries: Vec<Value> = a.entries.iter().map(|e| json!({ "name": e.name, "size": e.size, "packed": e.packed, "dir": e.dir, "link": e.link, "locked": e.encrypted, "time": e.time })).collect();
    let bytes: u64 = o.parts.iter().filter_map(|p| std::fs::metadata(p).ok()).map(|m| m.len()).sum();
    json!({ "format": format, "cut": a.cut, "solid": a.solid, "bytes": bytes, "comment": openduru_archive::decode_name(&a.comment()), "entries": entries })
}

fn run(ask: Ask, now: &mut Option<Opened>, talk: &mut Talk) -> Result<(Value, Vec<u8>)> {
    let none = || Fail::new(Why::Damaged, "not open");
    let plain = |v: Value| Ok((v, Vec::new()));
    match ask {
        Ask::Open { parts, password, charset } => {
            *now = None;
            if parts.is_empty() {
                return Err(none());
            }
            plain(listing(now.insert(open(parts, password.as_deref(), charset)?)))
        }
        Ask::Read { i, password, most } => {
            let a = &mut now.as_mut().ok_or_else(none)?.arc;
            let e = a.entries.get(i).ok_or_else(none)?;
            if e.size > most.min(1 << 30) {
                return Err(Fail::new(Why::TooBig, "read"));
            }
            talk.begin(e.size);
            let mut to = extract::Keep { out: Vec::new(), most: most.min(1 << 30), talk, r: None };
            a.each_into(&[i], password.as_deref(), &mut to)?;
            let (r, out) = (to.r, to.out);
            r.ok_or_else(none)??;
            Ok((json!({}), out))
        }
        Ask::Extract(x) => plain(extract::extract(now.as_mut().ok_or_else(none)?, x, talk)?),
        Ask::Check { want, password } => plain(extract::check(&mut now.as_mut().ok_or_else(none)?.arc, &want, password.as_deref(), talk)?),
        Ask::Look { dest, paths } => plain(json!({ "same": paths.iter().filter(|p| disk::inside(&dest, p).is_ok_and(|p| disk::there(&p))).count(), "free": disk::free(&dest) })),
        Ask::Pack(x) => plain(pack::pack(x, talk)?),
        Ask::Edit(x) => {
            let o = now.take().ok_or_else(none)?;
            // 고친 뒤에는(고치지 못했어도) 파일을 다시 연다
            let (parts, charset, pw) = (o.parts.clone(), o.charset.clone(), x.password.clone());
            let r = pack::edit(o, x, talk);
            let list = listing(now.insert(open(parts, pw.as_deref(), charset)?));
            r.map(|failed| (json!({ "failed": failed, "now": list }), Vec::new()))
        }
        Ask::Hash { paths } => plain(hash::hash(&paths, talk)?),
    }
}

/// 물음을 받아 하나씩 한다. 앱이 끊으면 끝난다
pub fn serve(mut input: impl Read + Send + 'static, out: &mut dyn Write) -> std::io::Result<()> {
    let stop = Arc::new(AtomicBool::new(false));
    let asks: Receiver<Vec<u8>> = {
        let (tx, rx) = channel();
        let stop = stop.clone();
        std::thread::spawn(move || loop {
            let mut n = [0u8; 4];
            if input.read_exact(&mut n).is_err() {
                stop.store(true, Ordering::Relaxed); // 앱이 꺼졌다
                break;
            }
            let mut b = vec![0; u32::from_le_bytes(n) as usize];
            if input.read_exact(&mut b).is_err() {
                break;
            }
            if b == br#"{"op":"stop"}"# {
                stop.store(true, Ordering::Relaxed);
            } else if tx.send(b).is_err() {
                break;
            }
        });
        rx
    };
    let mut now = None;
    let mut talk = Talk { out, stop: stop.clone(), last: Instant::now(), total: 0, done: 0 };
    while let Ok(b) = asks.recv() {
        let r = serde_json::from_slice::<Ask>(&b).map_err(|e| Fail::new(Why::Damaged, e.to_string())).and_then(|ask| run(ask, &mut now, &mut talk));
        // 멈추라는 말은 하던 일에만 닿는다. 일을 마친 뒤에 온 것은 다음 일을 막지 않는다
        stop.store(false, Ordering::Relaxed);
        match r {
            Ok((v, blob)) => talk.answer(&json!({ "ok": v }), &blob)?,
            Err(f) => talk.answer(&json!({ "error": { "code": f.why.code(), "message": f.detail } }), &[])?,
        }
    }
    Ok(())
}

/// `openduru.exe --archive`로 떴으면 일꾼으로 산다
pub fn child_main() -> Option<i32> {
    if std::env::args_os().nth(1)? != "--archive" {
        return None;
    }
    let mut out = std::io::BufWriter::with_capacity(1 << 20, std::io::stdout());
    Some(serve(std::io::stdin(), &mut out).is_err() as i32)
}
