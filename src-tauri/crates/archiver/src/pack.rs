//! 새로 압축하기와 ZIP 고치기.
use crate::{disk, Opened, Result, Talk};
use openduru_archive::{Fail, Kind, Level, Options, Packer, When, Why};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::io::{BufWriter, Read, Seek, Write};
use std::path::{Path, PathBuf};

#[derive(Deserialize)]
struct Item {
    /// 압축 파일 속 자리. '/'로 나눈다
    name: String,
    path: String,
    size: u64,
    dir: bool,
    /// [년, 월, 일, 시, 분, 초, 1970년부터 센 초]. 이 PC의 시각은 화면이 안다
    when: [f64; 7],
}
#[derive(Deserialize)]
pub struct Pack {
    out: String,
    kind: String,
    level: String,
    password: Option<String>,
    #[serde(default, rename = "oldLock")]
    old_lock: bool,
    /// 나눠 담을 크기. 0이면 하나로
    #[serde(default)]
    split: u64,
    items: Vec<Item>,
}

fn when(w: &[f64; 7]) -> When {
    When { y: w[0] as u16, mo: w[1] as u8, d: w[2] as u8, h: w[3] as u8, mi: w[4] as u8, s: w[5] as u8, unix: w[6] }
}
fn threads() -> u32 {
    std::thread::available_parallelism().map_or(1, |n| n.get().min(8)) as u32
}

/// 읽는 만큼 센다. 그만두라고 하면 오류로 빠져나온다
struct Counted<'a, 'b, R>(R, &'a mut Talk<'b>, &'a str);
impl<R: Read> Read for Counted<'_, '_, R> {
    fn read(&mut self, b: &mut [u8]) -> std::io::Result<usize> {
        let n = self.0.read(b).map_err(|e| std::io::Error::other(disk::fail(e)))?;
        self.1.step(n as u64, self.2).map_err(std::io::Error::other)?;
        Ok(n)
    }
}

/// 파일을 담는다. 다른 프로그램이 잡고 있어 열지 못한 것은 빼고 알린다. out과 같은 파일은 담지 않는다
fn add<W: Write + Seek>(p: &mut Packer<W>, items: &[Item], own: &Path, talk: &mut Talk) -> Result<Vec<Value>> {
    let mut failed = Vec::new();
    for x in items {
        if x.dir {
            p.add(&format!("{}/", x.name.trim_end_matches('/')), None, when(&x.when))?;
            continue;
        }
        if Path::new(&x.path) == own {
            continue;
        }
        let f = File::open(&x.path).and_then(|f| f.metadata().map(|m| (m.len(), f)));
        match f {
            Ok((size, f)) => p.add(&x.name, Some((&mut Counted(std::io::BufReader::with_capacity(1 << 18, f), talk, &x.name), size)), when(&x.when))?,
            Err(e) => failed.push(json!([x.name, disk::fail(e).detail])),
        }
    }
    Ok(failed)
}

/// 다 쓰지 못하면 지운다
struct Temp(PathBuf);
impl Drop for Temp {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}
/// 앱에도 알린다. 7Z는 오래 답하지 않을 때가 있어 앱이 일꾼을 끝내면 앱이 대신 지운다
fn temp(out: &Path, talk: &mut Talk) -> (Temp, Result<BufWriter<File>>) {
    let at = disk::numbered(&add_ext(out, ".openduru-tmp"));
    let _ = talk.answer(&json!({ "temp": at.to_string_lossy() }), &[]);
    let f = std::fs::OpenOptions::new().read(true).write(true).create_new(true).open(&at).map_err(disk::fail);
    (Temp(at), f.map(|f| BufWriter::with_capacity(1 << 18, f)))
}

pub fn pack(x: Pack, talk: &mut Talk) -> Result<Value> {
    let out = PathBuf::from(&x.out);
    if !out.is_absolute() || disk::guarded(&out) {
        return Err(Fail::new(Why::Disk, "guarded"));
    }
    let kind = Kind::from_name(&x.kind).ok_or_else(|| Fail::new(Why::Unsupported, "kind"))?;
    talk.begin(x.items.iter().map(|i| i.size).sum());
    let (tmp, file) = temp(&out, talk);
    let mut p = Packer::new(file?, Options { kind, level: Level::from_name(&x.level), password: x.password, old_lock: x.old_lock, threads: threads() })?;
    let failed = add(&mut p, &x.items, &out, talk)?;
    p.finish()?.into_inner().map_err(|e| disk::fail(e.into_error()))?;
    let size = std::fs::metadata(&tmp.0).map_err(disk::fail)?.len();
    let parts = if x.split > 0 && size > x.split { cut(&tmp.0, &out, x.split, talk)? } else {
        disk::put(&tmp.0, &out)?;
        vec![x.out]
    };
    Ok(json!({ "size": size, "parts": parts, "failed": failed }))
}

/// '묶음.zip' → '묶음.zip.001', '묶음.zip.002' …
/// 조각을 모두 다른 이름으로 다 쓴 뒤에 바꿔 끼운다. 바꾸다 실패하면 있던 조각을 되돌린다
fn cut(from: &Path, out: &Path, each: u64, talk: &mut Talk) -> Result<Vec<String>> {
    let mut f = File::open(from).map_err(disk::fail)?;
    let left = f.metadata().map_err(disk::fail)?.len();
    if left.div_ceil(each) > 999 {
        return Err(Fail::new(Why::Unsupported, "too many parts"));
    }
    let part = |n: u64| add_ext(out, &format!(".{n:03}"));
    let count = left.div_ceil(each);
    if (1..=count).any(|n| part(n).is_dir()) {
        return Err(disk::fail(std::io::ErrorKind::AlreadyExists.into()));
    }
    let mut fresh: Vec<Temp> = Vec::new();
    talk.begin(left);
    for n in 1..=count {
        let (at, o) = temp(&part(n), talk);
        fresh.push(at);
        let mut o = o?;
        let name = part(n).file_name().unwrap_or_default().to_string_lossy().into_owned();
        std::io::copy(&mut Counted((&mut f).take(each), talk, &name), &mut o).map_err(|e| match e.get_ref().and_then(|x| x.downcast_ref::<Fail>()) {
            Some(f) => f.clone(),
            None => disk::fail(e),
        })?;
        o.into_inner().map_err(|e| disk::fail(e.into_error()))?;
    }
    // 예전 묶음이 더 길었으면 남는 조각도 치운다. 두면 새 묶음의 뒤에 이어진 조각으로 읽힌다
    let last = (count + 1..=999).take_while(|n| part(*n).is_file()).last().unwrap_or(count);
    let (mut kept, mut put) = (Vec::new(), Vec::new());
    let mut swap = || -> std::io::Result<()> {
        for n in 1..=last {
            let at = part(n);
            if disk::there(&at) {
                let to = disk::numbered(&add_ext(&at, ".openduru-old"));
                std::fs::rename(&at, &to)?;
                kept.push((at.clone(), to));
            }
            if let Some(t) = fresh.get(n as usize - 1) {
                std::fs::rename(&t.0, &at)?;
                put.push(at);
            }
        }
        Ok(())
    };
    if let Err(e) = swap() {
        for at in put {
            let _ = std::fs::remove_file(at);
        }
        for (at, to) in kept {
            let _ = std::fs::rename(to, at);
        }
        return Err(disk::fail(e));
    }
    for (_, to) in kept {
        let _ = std::fs::remove_file(to);
    }
    Ok(put.iter().map(|p| p.to_string_lossy().into_owned()).collect())
}
fn add_ext(p: &Path, more: &str) -> PathBuf {
    let mut s = p.as_os_str().to_os_string();
    s.push(more);
    s.into()
}

#[derive(Deserialize)]
pub struct Edit {
    /// 지울 것
    #[serde(default)]
    drop: Vec<usize>,
    /// [번호, 새 자리]
    #[serde(default)]
    rename: Vec<(usize, String)>,
    #[serde(default)]
    items: Vec<Item>,
    #[serde(default)]
    level: String,
    /// 이 파일을 열 때와 더할 것에 쓰는 암호
    pub password: Option<String>,
}

/// ZIP 고치기. 있던 것은 풀지 않고 그대로 옮기므로 빠르고 암호가 걸렸어도 된다. 새 파일에 다 쓴 뒤 바꿔 끼운다
pub fn edit(mut o: Opened, x: Edit, talk: &mut Talk) -> Result<Vec<Value>> {
    if o.parts.len() != 1 || o.arc.cut {
        return Err(Fail::new(Why::Unsupported, "edit"));
    }
    // 잠근 묶음에 잠기지 않은 파일이 섞이지 않게 한다. 암호가 맞는지는 가장 작은 것을 풀어 본다
    if x.items.iter().any(|i| !i.dir) {
        if let Some(i) = (0..o.arc.entries.len()).filter(|&i| o.arc.entries[i].encrypted).min_by_key(|&i| o.arc.entries[i].size) {
            let Some(pw) = x.password.as_deref().filter(|p| !p.is_empty()) else { return Err(Fail::new(Why::Password, "edit")) };
            let r = crate::extract::check(&mut o.arc, &[i], Some(pw), talk)?;
            if r["failed"][0][1] == Why::WrongPassword.code() {
                return Err(Fail::new(Why::WrongPassword, "edit"));
            }
        }
    }
    let out = PathBuf::from(&o.parts[0]);
    let (gone, names): (HashSet<usize>, HashMap<usize, String>) = (x.drop.into_iter().collect(), x.rename.into_iter().collect());
    let added: HashSet<&str> = x.items.iter().map(|i| i.name.as_str()).collect();
    talk.begin(o.arc.entries.iter().map(|e| e.packed).sum::<u64>() + x.items.iter().map(|i| i.size).sum::<u64>());
    let (tmp, file) = temp(&out, talk);
    let mut p = Packer::new(file?, Options { kind: Kind::Zip, level: Level::from_name(&x.level), password: x.password, ..Options::default() })?;
    p.comment(&o.arc.comment())?;
    let mut old = Vec::new();
    for i in 0..o.arc.entries.len() {
        let e = &o.arc.entries[i];
        let (name, n) = (names.get(&i).cloned().unwrap_or_else(|| e.name.clone()), e.packed);
        if gone.contains(&i) {
            continue;
        }
        // 같은 이름을 더하면 앞의 것을 바꾼다
        if added.contains(name.as_str()) {
            old.push((i, name));
            continue;
        }
        o.arc.copy_into(i, &name, &mut p)?;
        talk.step(n, &name)?;
    }
    let failed = add(&mut p, &x.items, &out, talk)?;
    // 새 파일을 읽지 못해 바꾸지 못한 것은 있던 것을 남긴다. 자기 자신은 담지 않으므로 그것도 그렇다
    let not_put = |name: &str| failed.iter().any(|f| f[0] == name) || x.items.iter().any(|it| it.name == name && Path::new(&it.path) == out);
    for (i, name) in old.iter().filter(|(_, name)| not_put(name)) {
        o.arc.copy_into(*i, name, &mut p)?;
    }
    p.finish()?.into_inner().map_err(|e| disk::fail(e.into_error()))?;
    drop(o); // 윈도우는 열려 있는 파일을 바꿔 끼우지 못한다
    let zone = disk::zone_of(&out.to_string_lossy());
    disk::put(&tmp.0, &out)?;
    if let Some(z) = zone {
        disk::mark_zone(&out, &z);
    }
    Ok(failed)
}
