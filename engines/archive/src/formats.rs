//! 형식마다 다른 엔진을 한 모양으로 다룬다: 열기 → 목록 → 고른 것 꺼내기.
use crate::cab::Cab;
use crate::fail::{Fail, Result, Why};
use crate::names::{self, Charset};
use crate::outer::{self, too_big};
use crate::sniff::{sniff, Format};
use crate::source::Source;
use std::cell::RefCell;
use std::io::{Read, Write};
use std::rc::Rc;

/// 압축 폭탄 막기. 적힌 크기가 아니라 실제로 풀린 바이트로 센다
#[derive(Debug, Clone, Copy)]
pub struct Limits {
    /// 파일 하나
    pub one: u64,
    /// 한 번에 꺼내는 것 모두
    pub all: u64,
    /// 목록에 든 것의 수
    pub entries: usize,
    /// 풀 때 엔진이 쓰는 메모리(사전 크기)
    pub memory: u64,
    /// 차례가 얽혀 메모리에 들고 있어야 하는 것(이어 누른 EGG, CAB)의 크기
    pub hold: u64,
    /// GZ 따위로 한 번 더 누른 것을 메모리 대신 임시 파일에 푼다(앱)
    pub to_disk: bool,
    /// 유니코드 표시가 없는 이름을 읽는 글자표
    pub charset: Charset,
}

impl Limits {
    /// 디스크에서 바로 읽고 디스크에 바로 쓰는 앱. 파일 크기는 남은 자리로 따로 살핀다
    pub fn app(charset: Charset) -> Self {
        Limits { one: 1 << 42, all: 1 << 43, entries: 500_000, memory: 2 << 30, hold: 2 << 30, to_disk: true, charset }
    }
}

impl Default for Limits {
    fn default() -> Self {
        Limits { one: 1 << 30, all: 8 << 30, entries: 100_000, memory: 512 << 20, hold: 1 << 30, to_disk: false, charset: Charset::Auto }
    }
}

#[derive(Debug, Clone, Default)]
pub struct Entry {
    pub name: String,
    pub size: u64,
    pub packed: u64,
    pub dir: bool,
    /// 다른 파일을 가리키는 것. 폴더 밖을 가리킬 수 있어 만들지 않는다
    pub link: bool,
    pub encrypted: bool,
    /// '2026-03-02T09:00:00'(만든 PC의 시각) 또는 끝에 Z가 붙은 세계시
    pub time: String,
}

/// 풀린 것을 받는 곳. 파일 하나마다 open → write… → done
pub trait Sink {
    /// i번째를 쓰기 시작한다. 같은 번호로 다시 부르면 처음부터 다시 쓴다(암호를 바꿔 풀어 볼 때)
    fn open(&mut self, i: usize) -> Result<()>;
    fn write(&mut self, b: &[u8]) -> std::io::Result<()>;
    /// 끝났다. false를 돌려주면 그만둔다
    fn done(&mut self, i: usize, r: Result<()>) -> bool;
}

enum Inner {
    Zip(Box<zip::ZipArchive<Source>>),
    Seven(Box<sevenz_rust2::Archive>),
    Rar(Box<rar_reader::Archive<Source>>),
    Egg(Box<unegg::EggArchive<Source>>),
    Alz(Box<unalz::AlzArchive>),
    Cab(Cab),
    Lzh,
    Tar,
    /// 파일 하나를 누른 것(GZ 따위). 이미 풀어 src에 두었다
    One,
}

pub struct Archive {
    pub format: Format,
    /// GZ·XZ 따위로 한 번 더 누른 TAR이면 그 바깥 형식
    pub wrap: Option<Format>,
    pub entries: Vec<Entry>,
    /// 앞에서부터 이어 풀어야 하는 것(하나를 꺼내려면 그 앞도 푼다)
    pub solid: bool,
    /// 끝이 잘려 있어 목록이 다 나오지 않았을 수 있다
    pub cut: bool,
    src: Source,
    inner: Inner,
    limits: Limits,
}

type Each<'a> = &'a mut dyn FnMut(usize, Result<Vec<u8>>) -> bool;

fn local(y: i32, mo: u32, d: u32, h: u32, mi: u32, s: u32) -> String {
    if y < 1980 || !(1..=12).contains(&mo) || !(1..=31).contains(&d) || h > 23 || mi > 59 {
        return String::new();
    }
    format!("{y:04}-{mo:02}-{d:02}T{h:02}:{mi:02}:{:02}", s.min(59))
}

/// 1970년부터 센 초 → 세계시 글
fn utc(secs: i64) -> String {
    let (days, rest) = (secs.div_euclid(86400), secs.rem_euclid(86400));
    // 날짜 셈: 400년이 146097일
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let (d, m) = (doy - (153 * mp + 2) / 5 + 1, if mp < 10 { mp + 3 } else { mp - 9 });
    let y = yoe + era * 400 + i64::from(m <= 2);
    match local(y.clamp(0, 9999) as i32, m as u32, d as u32, (rest / 3600) as u32, (rest / 60 % 60) as u32, (rest % 60) as u32) {
        s if s.is_empty() => s,
        s => s + "Z",
    }
}
fn from_filetime(t: u64) -> String {
    utc((t / 10_000_000) as i64 - 11_644_473_600)
}
fn from_dos(date: u32, time: u32) -> String {
    local(1980 + (date >> 9) as i32, date >> 5 & 15, date & 31, time >> 11, time >> 5 & 63, (time & 31) * 2)
}

/// 나뉜 파일을 한 줄로 잇는다. parts는 첫 조각부터 차례대로
fn join(parts: Vec<Source>, format: Option<Format>) -> Result<Source> {
    if parts.len() == 1 && format != Some(Format::Egg) {
        return Ok(parts.into_iter().next().unwrap());
    }
    Ok(match format {
        // 둘째 조각부터 머리 8바이트, 마지막이 아닌 조각에는 꼬리 16바이트가 붙는다
        Some(Format::Alz) => {
            let last = parts.len() - 1;
            Source::join(parts.into_iter().enumerate().map(|(i, p)| p.trim(if i == 0 { 0 } else { 8 }, if i == last { 0 } else { 16 })).collect())
        }
        Some(Format::Egg) => egg_volumes(parts)?,
        // .001 .002처럼 그냥 자른 것
        _ => Source::join(parts),
    })
}

struct EggHead {
    id: u32,
    prev: u32,
    next: u32,
    body: u64,
}

fn egg_head(s: &Source) -> Option<EggHead> {
    let h = s.head(4096);
    let u32_at = |p: usize| h.get(p..p + 4).map(|b| u32::from_le_bytes(b.try_into().unwrap()));
    if !h.starts_with(b"EGGA") {
        return None;
    }
    let (id, mut p, mut prev, mut next) = (u32_at(6)?, 14usize, 0, 0);
    loop {
        let sig = u32_at(p)?;
        p += 4;
        if sig == 0x08E2_8222 {
            return Some(EggHead { id, prev, next, body: p as u64 });
        }
        let wide = h.get(p)? & 1 != 0;
        let size = if wide { u32_at(p + 1)? as usize } else { u16::from_le_bytes(h.get(p + 1..p + 3)?.try_into().ok()?) as usize };
        p += if wide { 5 } else { 3 };
        if sig == 0x24F5_A262 {
            (prev, next) = (u32_at(p)?, u32_at(p + 4)?);
        }
        p = p.checked_add(size)?;
    }
}

/// EGG 조각은 이름이 아니라 머리에 적힌 번호로 이어진다
fn egg_volumes(parts: Vec<Source>) -> Result<Source> {
    let mut all: Vec<(EggHead, Source)> = parts.into_iter().filter_map(|p| egg_head(&p).map(|h| (h, p))).collect();
    let lost = || Fail::new(Why::Volumes, "egg");
    let first = all.iter().position(|(h, _)| h.prev == 0).ok_or_else(lost)?;
    let (mut h, s) = all.swap_remove(first);
    let mut out = vec![s];
    while h.next != 0 {
        let at = all.iter().position(|(x, _)| x.id == h.next).ok_or_else(lost)?;
        let (n, s) = all.swap_remove(at);
        out.push(s.trim(n.body, 0));
        h = n;
    }
    Ok(Source::join(out))
}

impl Archive {
    /// parts: 압축 파일의 바이트(나뉜 파일이면 차례대로). name: 파일 이름(GZ처럼 이름이 안 든 형식에 쓴다)
    pub fn open(parts: Vec<Source>, name: &str, password: Option<&str>, limits: Limits) -> Result<Archive> {
        let first = parts.first().ok_or_else(|| Fail::new(Why::Unknown, "empty"))?;
        let format = sniff(first).ok_or_else(|| Fail::new(Why::Unknown, "signature"))?;
        if format == Format::Rar {
            return Self::rar(parts, limits);
        }
        let src = join(parts, Some(format))?.rewound();
        let mut a = Archive { format, wrap: None, entries: Vec::new(), solid: false, cut: false, src: src.clone(), inner: Inner::Tar, limits };
        match format {
            Format::Zip => a.zip()?,
            Format::SevenZ => a.seven(password)?,
            Format::Egg => a.egg()?,
            Format::Alz => a.alz()?,
            Format::Cab => a.cab()?,
            Format::Lzh => a.lzh()?,
            Format::Tar => a.tar()?,
            Format::Gz | Format::Bz2 | Format::Xz | Format::Zst => {
                #[cfg(not(target_arch = "wasm32"))]
                let inside = if limits.to_disk { outer::unpack_to_disk(&src, format, limits.one, &std::env::temp_dir())? } else { Source::new(outer::unpack(&src, format, limits.one)?) };
                #[cfg(target_arch = "wasm32")]
                let inside = Source::new(outer::unpack(&src, format, limits.one)?);
                a.wrap = Some(format);
                a.solid = true;
                if sniff(&inside) == Some(Format::Tar) {
                    a.format = Format::Tar;
                    a.src = inside;
                    a.tar()?;
                } else {
                    a.entries = vec![Entry { name: outer::inner_name(name), size: inside.len(), packed: src.len(), ..Entry::default() }];
                    a.src = inside;
                    a.inner = Inner::One;
                }
            }
            Format::Rar => unreachable!(),
        }
        if a.entries.len() > limits.entries {
            return Err(Fail::new(Why::TooBig, "entries"));
        }
        // 폴더 사이는 늘 '/'로 준다. 윈도우에서 만든 것은 '\\'로 적은 것이 많다
        for e in a.entries.iter_mut().filter(|e| e.name.contains('\\')) {
            e.name = e.name.replace('\\', "/");
        }
        Ok(a)
    }

    fn zip(&mut self) -> Result<()> {
        let z = zip::ZipArchive::new(self.src.clone())?;
        if z.len() > self.limits.entries {
            return Err(Fail::new(Why::TooBig, "entries"));
        }
        let list = z.metadata();
        for i in 0..z.len() {
            let f = list.entry(i)?;
            // 유니코드 표시가 있으면 라이브러리가 UTF-8로 읽어 준다. 없으면 CP437로 읽어 둘이 달라지므로 우리가 다시 읽는다
            let marked = matches!((f.name(), std::str::from_utf8(f.name_raw())), (Ok(a), Ok(b)) if a == b);
            self.entries.push(Entry {
                name: if marked { f.name()?.into_owned() } else { self.limits.charset.decode(f.name_raw()) },
                size: f.size(),
                packed: f.compressed_size(),
                dir: f.is_dir(),
                link: f.is_symlink(),
                encrypted: f.encrypted(),
                time: f.last_modified().map(|t| local(t.year() as i32, t.month() as u32, t.day() as u32, t.hour() as u32, t.minute() as u32, t.second() as u32)).unwrap_or_default(),
            });
        }
        self.inner = Inner::Zip(Box::new(z));
        Ok(())
    }

    fn seven(&mut self, password: Option<&str>) -> Result<()> {
        let pw = password.map(sevenz_rust2::Password::from).unwrap_or_default();
        let read = |pw| sevenz_rust2::Archive::read_with_memory_limit(&mut self.src.clone(), pw, (self.limits.memory / 1024) as usize).map_err(Fail::from);
        let z = match read(&pw) {
            // 이름까지 잠근 것은 암호가 틀리면 깨진 목록으로 읽힌다. 암호 없이 열어 보아 암호를 묻는 파일이면 암호가 틀린 것이다
            Err(f) if f.why == Why::Damaged && password.is_some() && read(&Default::default()).is_err_and(|e| e.why == Why::Password) => return Err(Fail::new(Why::WrongPassword, f.detail)),
            r => r?,
        };
        for (i, f) in z.files.iter().enumerate().filter(|(_, f)| !f.is_anti_item) {
            // 유닉스에서 만든 7z는 위쪽 16비트에 파일 종류를 적는다
            let link = f.has_windows_attributes && (f.windows_attributes & 0x400 != 0 || (f.windows_attributes & 0x8000 != 0 && f.windows_attributes >> 28 == 0xa));
            self.entries.push(Entry {
                name: f.name.clone(),
                size: f.size,
                packed: f.compressed_size,
                dir: f.is_directory,
                link,
                encrypted: z.is_file_encrypted(i),
                time: if f.has_last_modified_date { from_filetime(f.last_modified_date.into()) } else { String::new() },
            });
        }
        self.solid = z.is_solid;
        self.inner = Inner::Seven(Box::new(z));
        Ok(())
    }

    fn rar(parts: Vec<Source>, limits: Limits) -> Result<Archive> {
        let mut most = rar_reader::Limits::default();
        most.max_memory = limits.memory;
        most.max_entry_size = limits.one;
        most.max_total_size = limits.all;
        most.max_entries = limits.entries as u32;
        let src = parts[0].clone();
        let rest = parts[1..].to_vec();
        let r = rar_reader::Archive::with_volumes(parts[0].clone().rewound(), |n| Ok(rest.get(n as usize - 1).cloned()), most)?;
        let entries = r.entries().iter().map(|e| Entry {
            name: if e.name_encoding == rar_reader::NameEncoding::CodePage { limits.charset.decode(&e.raw_name).replace('\\', "/") } else { e.name.clone() },
            size: e.size,
            packed: e.packed_size,
            dir: e.is_dir(),
            link: e.is_link(),
            encrypted: e.encrypted,
            time: e.modified.as_ref().map(|t| if t.utc { utc(t.unix_seconds()) } else { local(t.year, t.month as u32, t.day as u32, t.hour as u32, t.minute as u32, t.second as u32) }).unwrap_or_default(),
        }).collect();
        Ok(Archive { format: Format::Rar, wrap: None, entries, solid: r.is_solid(), cut: false, src, inner: Inner::Rar(Box::new(r)), limits })
    }

    fn egg(&mut self) -> Result<()> {
        let e = unegg::EggArchive::open(self.src.clone())?;
        self.entries = e.entries().iter().map(|f| Entry {
            name: f.file_name.clone(),
            size: f.uncompressed_size,
            packed: f.compressed_size(),
            dir: f.is_directory(),
            encrypted: f.is_encrypted(),
            time: f.file_time.map(from_filetime).unwrap_or_default(),
            ..Entry::default()
        }).collect();
        self.solid = e.is_solid();
        self.inner = Inner::Egg(Box::new(e));
        Ok(())
    }

    fn alz(&mut self) -> Result<()> {
        let a = unalz::AlzArchive::from_reader(self.src.clone())?;
        self.entries = a.entries().iter().map(|f| Entry {
            name: f.file_name.clone(),
            size: f.uncompressed_size,
            packed: f.compressed_size,
            dir: f.is_directory(),
            encrypted: f.is_encrypted(),
            time: from_dos(f.file_time_date >> 16, f.file_time_date & 0xffff),
            ..Entry::default()
        }).collect();
        self.cut = a.is_truncated();
        self.inner = Inner::Alz(Box::new(a));
        Ok(())
    }

    fn cab(&mut self) -> Result<()> {
        let c = Cab::open(&self.src)?;
        self.entries = c.files.iter().map(|f| Entry {
            name: if f.utf8 { String::from_utf8_lossy(&f.raw_name).into_owned() } else { self.limits.charset.decode(&f.raw_name) },
            size: f.size,
            time: from_dos(f.date, f.time),
            ..Entry::default()
        }).collect();
        self.solid = true;
        self.inner = Inner::Cab(c);
        Ok(())
    }

    fn lzh(&mut self) -> Result<()> {
        let mut r = delharc::LhaDecodeReader::new(self.src.clone()).map_err(lha)?;
        loop {
            let h = r.header();
            let (name, dir) = lzh_name(h, self.limits.charset);
            self.entries.push(Entry {
                dir: dir || h.is_directory(),
                name,
                size: h.original_size,
                packed: h.compressed_size,
                time: if h.level < 2 { from_dos(h.last_modified >> 16, h.last_modified & 0xffff) } else { utc(h.last_modified as i64) },
                ..Entry::default()
            });
            if self.entries.len() > self.limits.entries {
                return Err(Fail::new(Why::TooBig, "entries"));
            }
            match r.seek_next_file() {
                Ok(true) => {}
                Ok(false) => break,
                // 뒤가 잘렸어도 앞에 든 것은 꺼낼 수 있다
                Err(_) => {
                    self.cut = true;
                    break;
                }
            }
        }
        self.inner = Inner::Lzh;
        Ok(())
    }

    fn tar(&mut self) -> Result<()> {
        let charset = self.limits.charset;
        let mut t = tar::Archive::new(self.src.clone());
        for f in t.entries_with_seek()? {
            let Ok(f) = f else {
                self.cut = true;
                break;
            };
            let kind = f.header().entry_type();
            self.entries.push(Entry {
                name: charset.decode(&f.path_bytes()),
                size: f.size(),
                packed: f.size(),
                dir: kind.is_dir(),
                link: !kind.is_dir() && !kind.is_file() && !kind.is_contiguous() && !kind.is_gnu_sparse(),
                time: f.header().mtime().map(|t| utc(t.min(1 << 40) as i64)).unwrap_or_default(),
                ..Entry::default()
            });
            if self.entries.len() > self.limits.entries {
                return Err(Fail::new(Why::TooBig, "entries"));
            }
        }
        if self.entries.is_empty() && self.cut {
            return Err(Fail::new(Why::Damaged, "tar"));
        }
        self.inner = Inner::Tar;
        Ok(())
    }

    /// 하나를 꺼낸다
    pub fn read(&mut self, at: usize, password: Option<&str>) -> Result<Vec<u8>> {
        let mut got = Err(Fail::new(Why::Damaged, "missing"));
        self.each(&[at], password, &mut |_, r| {
            got = r;
            false
        })?;
        got
    }

    /// ZIP에 든 것 하나를 풀지 않고 다른 ZIP으로 옮긴다(고치기: 지우기·이름 바꾸기·더하기)
    pub fn copy_into<W: Write + std::io::Seek>(&mut self, i: usize, name: &str, to: &mut crate::Packer<W>) -> Result<()> {
        match &mut self.inner {
            Inner::Zip(z) => to.copy(z, i, name),
            _ => Err(Fail::new(Why::Unsupported, "edit")),
        }
    }
    /// ZIP에 적힌 설명 글
    pub fn comment(&self) -> Vec<u8> {
        match &self.inner {
            Inner::Zip(z) => z.comment().to_vec(),
            _ => Vec::new(),
        }
    }

    /// 고른 것을 차례로 꺼내 메모리에 담아 준다. 하나가 깨졌어도 나머지는 이어 간다. to가 false를 돌려주면 그만둔다
    pub fn each(&mut self, want: &[usize], password: Option<&str>, to: Each) -> Result<()> {
        struct Hold<'a>(Vec<u8>, Each<'a>);
        impl Sink for Hold<'_> {
            fn open(&mut self, _: usize) -> Result<()> {
                self.0.clear();
                Ok(())
            }
            fn write(&mut self, b: &[u8]) -> std::io::Result<()> {
                // 메모리가 모자라면 죽지 않고 오류로 알린다
                self.0.try_reserve(b.len()).map_err(|_| too_big())?;
                self.0.extend_from_slice(b);
                Ok(())
            }
            fn done(&mut self, i: usize, r: Result<()>) -> bool {
                let b = std::mem::take(&mut self.0);
                (self.1)(i, r.map(|_| b))
            }
        }
        self.each_into(want, password, &mut Hold(Vec::new(), to))
    }

    /// 고른 것을 차례로 to에 흘려보낸다. 파일 하나를 통째로 들고 있지 않는다
    pub fn each_into(&mut self, want: &[usize], password: Option<&str>, to: &mut dyn Sink) -> Result<()> {
        let mut pick: Vec<usize> = want.iter().copied().filter(|&i| self.entries.get(i).is_some_and(|e| !e.dir && !e.link)).collect();
        pick.sort_unstable();
        pick.dedup();
        let limits = self.limits;
        let mut to = Out { to, one: limits.one, all: limits.all, left: 0, spent: 0 };
        let src = self.src.clone().rewound();
        match &mut self.inner {
            Inner::Zip(z) => {
                for i in pick {
                    let r = zip_one(z, i, &self.entries[i], password, limits.one, &mut to);
                    if !to.done(i, r) {
                        break;
                    }
                }
            }
            Inner::Seven(z) => {
                if password.is_none() && pick.iter().any(|&i| self.entries[i].encrypted) {
                    return Err(Fail::new(Why::Password, "7z"));
                }
                let pw = password.map(sevenz_rust2::Password::from).unwrap_or_default();
                seven_each((**z).clone(), src, pw, &pick, &self.entries, limits, &mut to)?;
            }
            Inner::Rar(r) => {
                for i in pick {
                    if !to.one(i, |w| Ok(r.extract(i, w).map(|_| ())?)) {
                        break;
                    }
                }
            }
            Inner::Egg(e) => {
                if e.is_solid() {
                    egg_solid(e, &pick, password, limits, &mut to)?;
                } else {
                    for i in pick {
                        if !to.one(i, |w| Ok(e.extract_to(i, w, password).map(|_| ())?)) {
                            break;
                        }
                    }
                }
            }
            Inner::Alz(a) => {
                for i in pick {
                    if !to.one(i, |w| Ok(a.extract_to(i, w, password).map(|_| ())?)) {
                        break;
                    }
                }
            }
            Inner::Cab(c) => cab_each(c, &src, &pick, limits, &mut to),
            Inner::Lzh => {
                let mut r = delharc::LhaDecodeReader::new(src).map_err(lha)?;
                let mut now = 0;
                for i in pick {
                    while now < i {
                        if !r.seek_next_file().map_err(lha)? {
                            return Err(Fail::new(Why::Damaged, "lzh"));
                        }
                        now += 1;
                    }
                    let go = to.one(i, |w| {
                        if !r.is_decoder_supported() {
                            return Err(Fail::new(Why::Unsupported, "lzh method"));
                        }
                        std::io::copy(&mut r, w)?;
                        r.crc_check().map(|_| ()).map_err(|e| Fail::new(Why::Damaged, e.to_string()))
                    });
                    if !go {
                        break;
                    }
                }
            }
            Inner::Tar => {
                let mut t = tar::Archive::new(src);
                let mut left = pick.into_iter().peekable();
                for (i, f) in t.entries_with_seek()?.enumerate() {
                    if left.peek().is_none() {
                        break;
                    }
                    if left.peek() != Some(&i) {
                        f?;
                        continue;
                    }
                    left.next();
                    let mut cut = false;
                    let go = to.one(i, |w| {
                        let mut f = f.map_err(Fail::from).inspect_err(|_| cut = true)?;
                        let size = f.size();
                        let n = std::io::copy(&mut f, w).map_err(Fail::from).inspect_err(|_| cut = true)?;
                        if n != size {
                            cut = true;
                            return Err(Fail::new(Why::Damaged, "tar cut"));
                        }
                        Ok(())
                    });
                    if !go || cut {
                        break;
                    }
                }
            }
            Inner::One => {
                if !pick.is_empty() {
                    let mut src = src;
                    to.one(0, |w| Ok(std::io::copy(&mut src, w).map(|_| ())?));
                }
            }
        }
        Ok(())
    }
}

/// 받는 곳 앞에서 한도를 센다. 압축 파일에 적힌 크기가 아니라 실제로 나온 바이트로 센다
struct Out<'a> {
    to: &'a mut dyn Sink,
    one: u64,
    all: u64,
    left: u64,
    spent: u64,
}
impl Out<'_> {
    fn open(&mut self, i: usize) -> Result<()> {
        self.left = self.one;
        self.to.open(i)
    }
    fn done(&mut self, i: usize, r: Result<()>) -> bool {
        // 모두 더한 크기가 넘으면 거기서 멈춘다
        let over = self.spent > self.all;
        self.to.done(i, if over { Err(Fail::new(Why::TooBig, "total")) } else { r }) && !over
    }
    fn one(&mut self, i: usize, f: impl FnOnce(&mut Self) -> Result<()>) -> bool {
        let r = self.open(i).and_then(|_| f(self));
        self.done(i, r)
    }
    /// 이미 메모리에 있는 것
    fn whole(&mut self, i: usize, r: Result<Vec<u8>>) -> bool {
        match r {
            Ok(b) => self.one(i, |w| Ok(w.write_all(&b)?)),
            Err(f) => self.done(i, Err(f)),
        }
    }
}
impl Write for Out<'_> {
    fn write(&mut self, b: &[u8]) -> std::io::Result<usize> {
        let n = b.len() as u64;
        self.spent += n;
        if n > self.left || self.spent > self.all {
            return Err(too_big());
        }
        self.left -= n;
        self.to.write(b)?;
        Ok(b.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

fn zip_one(z: &mut zip::ZipArchive<Source>, i: usize, e: &Entry, password: Option<&str>, most: u64, to: &mut Out) -> Result<()> {
    let mut pull = |f: &mut dyn Read| -> Result<()> {
        to.open(i)?;
        // 적힌 크기보다 많이 나오면 거짓으로 적은 것이다
        let n = std::io::copy(&mut f.take(e.size), to)?;
        // 끝까지 읽어야 검사 값을 견준다
        let mut one = [0u8; 1];
        if n != e.size || f.read(&mut one)? != 0 {
            return Err(Fail::new(Why::Damaged, "zip size"));
        }
        Ok(())
    };
    if e.size > most {
        return Err(Fail::new(Why::TooBig, "entry"));
    }
    if !e.encrypted {
        return pull(&mut z.by_index(i)?);
    }
    let pw = password.ok_or_else(|| Fail::new(Why::Password, "zip"))?;
    let mut last = Fail::new(Why::WrongPassword, "zip");
    for key in names::passwords(pw) {
        match z.by_index_decrypt(i, &key).map_err(Fail::from).and_then(|mut f| pull(&mut f)) {
            Ok(()) => return Ok(()),
            Err(f) if matches!(f.why, Why::Unsupported | Why::TooBig | Why::Stopped | Why::Disk) => return Err(f),
            // 예전 방식의 암호는 틀려도 256번에 한 번은 맞은 것처럼 보여, 풀다가 깨진 것으로 나온다
            Err(f) => last = Fail::new(Why::WrongPassword, f.detail),
        }
    }
    Err(last)
}

fn seven_each(z: sevenz_rust2::Archive, src: Source, pw: sevenz_rust2::Password, pick: &[usize], entries: &[Entry], limits: Limits, to: &mut Out) -> Result<()> {
    // 지우라는 표시(anti item)는 목록에서 뺐으므로 원래 자리로 바꾼다
    let real: Vec<usize> = z.files.iter().enumerate().filter(|(_, f)| !f.is_anti_item).map(|(i, _)| i).collect();
    let ours = |at: usize| real.binary_search(&at).ok();
    let mut blocks: Vec<(usize, Vec<usize>)> = Vec::new();
    for &i in pick {
        match z.stream_map.file_block_index[real[i]] {
            None => {
                if !to.whole(i, Ok(Vec::new())) {
                    return Ok(());
                }
            }
            Some(b) => match blocks.iter_mut().find(|(x, _)| *x == b) {
                Some((_, v)) => v.push(i),
                None => blocks.push((b, vec![i])),
            },
        }
    }
    let mut src = src;
    let mut stop = false;
    for (b, want) in blocks {
        if stop {
            break;
        }
        let first = z.stream_map.block_first_file_index[b];
        let mut done = 0;
        let mut at = first;
        let dec = sevenz_rust2::BlockDecoder::new_with_memory_limit(1, (limits.memory / 1024) as usize, b, &z, &pw, &mut src);
        let r = dec.for_each_entries(&mut |f: &sevenz_rust2::ArchiveEntry, r: &mut dyn Read| {
            // 내용이 없는 것은 이 자리에 나오지 않을 수 있어 이름으로 맞춘다
            while at < z.files.len() && !std::ptr::eq(&z.files[at], f) {
                at += 1;
            }
            let i = ours(at);
            at += 1;
            if i.is_none() || !want.contains(&i.unwrap()) {
                // 앞에서부터 이어 푸는 형식이라 읽어 넘긴다(크기는 적힌 만큼으로 묶여 있다)
                std::io::copy(r, &mut std::io::sink())?;
                return Ok(done < want.len());
            }
            let i = i.unwrap();
            if entries[i].size > limits.one {
                done += 1;
                stop = !to.done(i, Err(Fail::new(Why::TooBig, "entry")));
                return Ok(!stop && done < want.len());
            }
            to.open(i).map_err(|f| sevenz_rust2::Error::from(std::io::Error::other(f)))?;
            std::io::copy(r, to)?;
            done += 1;
            stop = !to.done(i, Ok(()));
            Ok(!stop && done < want.len())
        });
        if let Err(e) = r {
            let mut f = Fail::from(e);
            if f.why == Why::Damaged && entries[want[0]].encrypted {
                f.why = Why::WrongPassword;
            }
            for &i in &want[done.min(want.len())..] {
                if !to.done(i, Err(f.clone())) {
                    return Ok(());
                }
            }
        }
    }
    Ok(())
}

/// 이어 누른 EGG: 한 번 훑으며 고른 것만 담는다
fn egg_solid(e: &mut unegg::EggArchive<Source>, pick: &[usize], password: Option<&str>, limits: Limits, to: &mut Out) -> Result<()> {
    struct Slot(Rc<RefCell<Vec<(usize, Vec<u8>)>>>, usize, u64);
    impl Write for Slot {
        fn write(&mut self, b: &[u8]) -> std::io::Result<usize> {
            let mut all = self.0.borrow_mut();
            let v = &mut all.iter_mut().find(|(i, _)| *i == self.1).ok_or_else(too_big)?.1;
            if v.len() as u64 + b.len() as u64 > self.2 || v.try_reserve(b.len()).is_err() {
                return Err(too_big());
            }
            v.extend_from_slice(b);
            Ok(b.len())
        }
        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }
    let ids: Vec<(u32, String)> = e.entries().iter().map(|f| (f.file_id, f.file_name.clone())).collect();
    let sum: u64 = pick.iter().map(|&i| e.entries()[i].uncompressed_size).fold(0, u64::saturating_add);
    if sum > limits.hold {
        return Err(Fail::new(Why::TooBig, "egg solid"));
    }
    let got = Rc::new(RefCell::new(Vec::new()));
    let mut at = 0;
    let r = e.extract_with(password, |f| {
        while at < ids.len() && (ids[at].0 != f.file_id || ids[at].1 != f.file_name) {
            at += 1;
        }
        let i = at;
        at += 1;
        if pick.binary_search(&i).is_err() {
            return Ok(None);
        }
        got.borrow_mut().push((i, Vec::new()));
        Ok(Some(Box::new(Slot(got.clone(), i, limits.hold)) as Box<dyn Write>))
    });
    if let Err(e) = r {
        return Err(e.into());
    }
    for (i, b) in got.take() {
        if !to.whole(i, Ok(b)) {
            break;
        }
    }
    Ok(())
}

/// 묶음마다 한 번씩만 훑으며 고른 파일의 자리를 잘라 낸다
fn cab_each(c: &Cab, src: &Source, pick: &[usize], limits: Limits, to: &mut Out) {
    let mut folders: Vec<usize> = pick.iter().map(|&i| c.files[i].folder).collect();
    folders.sort_unstable();
    folders.dedup();
    for folder in folders {
        let mut left: Vec<(usize, Vec<u8>)> = Vec::new();
        for &i in pick.iter().filter(|&&i| c.files[i].folder == folder) {
            let f = &c.files[i];
            let early = if f.size > limits.hold.min(limits.one) { Some(Err(Fail::new(Why::TooBig, "entry"))) } else if f.size == 0 { Some(Ok(Vec::new())) } else { None };
            match early {
                Some(r) => {
                    if !to.whole(i, r) {
                        return;
                    }
                }
                None => left.push((i, Vec::new())),
            }
        }
        let mut stop = false;
        let r = c.unpack(src, folder, &mut |at, b| {
            let end = at + b.len() as u64;
            left.retain_mut(|(i, got)| {
                let f = &c.files[*i];
                let (from, till) = (f.at.max(at), (f.at + f.size).min(end));
                if from < till && !stop {
                    got.extend_from_slice(&b[(from - at) as usize..(till - at) as usize]);
                }
                if stop || got.len() as u64 != f.size {
                    return true;
                }
                stop = !to.whole(*i, Ok(std::mem::take(got)));
                false
            });
            !stop && !left.is_empty()
        });
        if stop {
            return;
        }
        let why = r.err().unwrap_or_else(|| Fail::new(Why::Damaged, "cab range"));
        for (i, _) in left {
            if !to.done(i, Err(why.clone())) {
                return;
            }
        }
    }
}

fn lha<E: std::fmt::Display>(e: E) -> Fail {
    Fail::new(Why::Damaged, e.to_string())
}

/// LZH는 폴더와 이름을 따로 적기도 하고, 폴더 사이를 0xFF로 적기도 한다
fn lzh_name(h: &delharc::LhaHeader, charset: Charset) -> (String, bool) {
    let (mut dir, mut file) = (Vec::new(), h.filename.to_vec());
    for x in h.iter_extra() {
        match x {
            [1, rest @ ..] => file = rest.to_vec(),
            [2, rest @ ..] => dir = rest.to_vec(),
            _ => {}
        }
    }
    let tidy = |raw: &[u8]| raw.split(|&b| b == 0xff).map(|b| charset.decode(b)).collect::<Vec<_>>().join("/").replace('\\', "/");
    let (dir, file) = (tidy(&dir), tidy(&file));
    let only_dir = file.is_empty() || file.ends_with('/');
    let name = if dir.is_empty() { file } else { format!("{}/{}", dir.trim_end_matches('/'), file) };
    (name, only_dir)
}


#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn times() {
        assert_eq!(utc(0), "", "1980년 앞은 모르는 것으로");
        assert_eq!(utc(1_709_164_800), "2024-02-29T00:00:00Z");
        assert_eq!(utc(1_798_383_154), "2026-12-27T14:52:34Z");
        assert_eq!(from_dos((46 << 9) | (3 << 5) | 2, (9 << 11) | (30 << 5) | 5), "2026-03-02T09:30:10");
        assert_eq!(from_dos(0, 0), "");
    }
}
