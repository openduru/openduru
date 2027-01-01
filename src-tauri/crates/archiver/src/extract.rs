//! 풀기와 검사하기.
use crate::disk;
use crate::{Opened, Result, Talk};
use openduru_archive::{Archive, Fail, Sink, Why};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{Duration, UNIX_EPOCH};

#[derive(Deserialize)]
pub struct Extract {
    dest: String,
    /// [번호, dest 안의 자리, 고친 때(1970년부터 1000분의 1초, 모르면 0)]
    files: Vec<(usize, String, f64)>,
    dirs: Vec<String>,
    /// 같은 이름이 있으면: number(번호 붙이기) · skip(건너뛰기) · over(덮어쓰기)
    same: String,
    password: Option<String>,
    /// 인터넷에서 받은 표시를 옮긴다
    zone: bool,
}

struct ToDisk<'a, 'b> {
    base: PathBuf,
    plan: HashMap<usize, (PathBuf, f64)>,
    names: HashMap<usize, String>,
    over: bool,
    zone: Option<Vec<u8>>,
    /// 지금 쓰는 파일: (번호, 여기에 쓰고, 여기로 옮긴다, 파일)
    now: Option<(usize, PathBuf, PathBuf, File)>,
    done: usize,
    failed: Vec<Value>,
    talk: &'a mut Talk<'b>,
    stopped: Option<Fail>,
}

impl ToDisk<'_, '_> {
    fn drop_partial(&mut self) {
        if let Some((_, at, _, f)) = self.now.take() {
            drop(f);
            let _ = std::fs::remove_file(at);
        }
    }
}
impl Sink for ToDisk<'_, '_> {
    fn open(&mut self, i: usize) -> Result<()> {
        self.drop_partial();
        let (to, _) = &self.plan[&i];
        let to = to.clone();
        if let Some(d) = to.parent() {
            disk::make(&self.base, d)?;
        }
        // 덮어쓸 때는 옆에 다 쓴 뒤 바꿔 끼운다. 풀다 멈춰도 있던 파일이 남는다
        let at = if self.over && disk::there(&to) { disk::numbered(&to.with_extension("openduru-tmp")) } else { to.clone() };
        let f = std::fs::OpenOptions::new().write(true).create_new(true).open(&at).map_err(disk::fail)?;
        self.now = Some((i, at, to, f));
        Ok(())
    }
    fn write(&mut self, b: &[u8]) -> std::io::Result<()> {
        let (i, _, _, f) = self.now.as_mut().unwrap();
        f.write_all(b).map_err(|e| std::io::Error::other(disk::fail(e)))?;
        self.talk.step(b.len() as u64, &self.names[i]).map_err(std::io::Error::other)
    }
    fn done(&mut self, i: usize, r: Result<()>) -> bool {
        let r = r.and_then(|_| {
            let Some((_, at, to, f)) = self.now.take() else { return Ok(()) };
            let ms = self.plan[&i].1;
            if ms > 0.0 {
                let _ = f.set_modified(UNIX_EPOCH + Duration::from_millis(ms as u64));
            }
            drop(f);
            if at != to {
                disk::put(&at, &to).inspect_err(|_| {
                    let _ = std::fs::remove_file(&at);
                })?;
            }
            if let Some(z) = &self.zone {
                disk::mark_zone(&to, z);
            }
            Ok(())
        });
        match r {
            Ok(()) => self.done += 1,
            Err(f) => {
                self.drop_partial();
                // 디스크가 찼으면 나머지도 쓸 수 없다
                if f.why == Why::Stopped || (f.why == Why::Disk && f.detail == "full") || (f.why == Why::TooBig && f.detail == "total") {
                    self.stopped = Some(f);
                    return false;
                }
                self.failed.push(json!([i, f.why.code(), f.detail]));
            }
        }
        true
    }
}

pub fn extract(o: &mut Opened, x: Extract, talk: &mut Talk) -> Result<Value> {
    let a = &mut o.arc;
    if disk::guarded(Path::new(&x.dest)) {
        return Err(Fail::new(Why::Disk, "guarded"));
    }
    let base = PathBuf::from(&x.dest);
    std::fs::create_dir_all(&base).map_err(disk::fail)?;
    // 고른 폴더가 다른 이름으로 이어진 것이면 참 자리로도 본다
    let real = base.canonicalize().unwrap_or_else(|_| base.clone());
    let inside = |rel: &str| disk::inside(&x.dest, rel).and_then(|p| if disk::guarded(&real.join(rel)) { Err(Fail::new(Why::Disk, "guarded")) } else { Ok(p) });
    if disk::guarded(&real) {
        return Err(Fail::new(Why::Disk, "guarded"));
    }
    for d in &x.dirs {
        match disk::make(&base, &inside(d)?) {
            Err(f) if f.detail == "link" => {} // 그 안의 파일마다 알린다
            r => r?,
        }
    }
    // 번호를 붙일 때 디스크에 있는 이름만이 아니라 이번에 풀 다른 파일의 이름도 피한다. 윈도우는 대소문자를 가리지 않는다
    let low = |p: &Path| p.to_string_lossy().to_lowercase();
    let mut used: HashSet<String> = x.files.iter().map(|(_, rel, _)| low(&base.join(rel))).collect();
    let (mut links, mut failed) = (HashMap::new(), Vec::new());
    let (mut plan, mut names, mut skipped, mut renamed, mut total) = (HashMap::new(), HashMap::new(), 0, 0, 0);
    for (i, rel, ms) in x.files {
        let Some(e) = a.entries.get(i) else { continue };
        let mut to = inside(&rel)?;
        let dir = to.parent().unwrap_or(&base).to_path_buf();
        if *links.entry(dir).or_insert_with_key(|d| disk::linked(&base, d)) {
            failed.push(json!([i, "disk", "link"]));
            continue;
        }
        if disk::there(&to) {
            match x.same.as_str() {
                "skip" => {
                    skipped += 1;
                    continue;
                }
                // 같은 이름의 폴더가 있으면 덮어쓸 수 없다
                "over" if to.is_file() || to.is_symlink() => {}
                _ => {
                    renamed += 1;
                    to = disk::next_name(&to, |p| used.contains(&low(p)));
                    used.insert(low(&to));
                }
            }
        }
        total += e.size;
        plan.insert(i, (to, ms));
        names.insert(i, rel);
    }
    talk.begin(total);
    let want: Vec<usize> = plan.keys().copied().collect();
    let mut to = ToDisk { base, plan, names, over: x.same == "over", zone: x.zone.then(|| disk::zone_of(&o.parts[0])).flatten(), now: None, done: 0, failed, talk, stopped: None };
    let r = a.each_into(&want, x.password.as_deref(), &mut to);
    to.drop_partial();
    if let Some(f) = to.stopped.take() {
        return Err(Fail::new(f.why, format!("{}|{}", f.detail, to.done)));
    }
    r?;
    Ok(json!({ "done": to.done, "failed": to.failed, "skipped": skipped, "renamed": renamed }))
}

/// 끝까지 풀어 보기만 한다
struct Nowhere<'a, 'b>(usize, Vec<Value>, &'a mut Talk<'b>, Option<Fail>, HashMap<usize, String>, usize);
impl Sink for Nowhere<'_, '_> {
    fn open(&mut self, i: usize) -> Result<()> {
        self.5 = i;
        Ok(())
    }
    fn write(&mut self, b: &[u8]) -> std::io::Result<()> {
        self.2.step(b.len() as u64, self.4.get(&self.5).map_or("", |s| s)).map_err(std::io::Error::other)
    }
    fn done(&mut self, i: usize, r: Result<()>) -> bool {
        match r {
            Ok(()) => self.0 += 1,
            Err(f) if f.why == Why::Stopped => {
                self.3 = Some(f);
                return false;
            }
            Err(f) => self.1.push(json!([i, f.why.code(), f.detail])),
        }
        true
    }
}
pub fn check(a: &mut Archive, want: &[usize], password: Option<&str>, talk: &mut Talk) -> Result<Value> {
    let names: HashMap<usize, String> = want.iter().filter_map(|&i| Some((i, a.entries.get(i)?.name.clone()))).collect();
    talk.begin(want.iter().filter_map(|&i| a.entries.get(i)).map(|e| e.size).sum());
    let mut to = Nowhere(0, vec![], talk, None, names, 0);
    a.each_into(want, password, &mut to)?;
    match to.3 {
        Some(f) => Err(f),
        None => Ok(json!({ "done": to.0, "failed": to.1 })),
    }
}

/// 하나를 메모리에(안의 문서를 바로 열 때)
pub struct Keep<'a, 'b> {
    pub out: Vec<u8>,
    pub most: u64,
    pub talk: &'a mut Talk<'b>,
    pub r: Option<Result<()>>,
}
impl Sink for Keep<'_, '_> {
    fn open(&mut self, _: usize) -> Result<()> {
        self.out.clear();
        Ok(())
    }
    fn write(&mut self, b: &[u8]) -> std::io::Result<()> {
        if self.out.len() as u64 + b.len() as u64 > self.most || self.out.try_reserve(b.len()).is_err() {
            return Err(std::io::Error::other(Fail::new(Why::TooBig, "read")));
        }
        self.out.extend_from_slice(b);
        self.talk.step(b.len() as u64, "").map_err(std::io::Error::other)
    }
    fn done(&mut self, _: usize, r: Result<()>) -> bool {
        self.r = Some(r);
        false
    }
}
