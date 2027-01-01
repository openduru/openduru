//! 파일 하나만 누르는 형식(GZ·BZ2·XZ·ZST). 안에 TAR이 들었으면 그 목록을 보여 준다.
use crate::fail::{Fail, Result, Why};
use crate::sniff::Format;
use crate::source::Source;
use std::io::{Read, Write};

/// 쓰는 만큼 세다가 한도를 넘으면 멈춘다. 압축 파일에 적힌 크기와 상관없이 실제로 나온 바이트를 센다
pub struct Bounded {
    pub out: Vec<u8>,
    pub most: u64,
}

impl Bounded {
    pub fn new(most: u64) -> Self {
        Bounded { out: Vec::new(), most }
    }
}

pub fn too_big() -> std::io::Error {
    std::io::Error::other(Fail::new(Why::TooBig, "output"))
}

impl Write for Bounded {
    fn write(&mut self, b: &[u8]) -> std::io::Result<usize> {
        if self.out.len() as u64 + b.len() as u64 > self.most {
            return Err(too_big());
        }
        // 메모리가 모자라면 죽지 않고 오류로 알린다
        self.out.try_reserve(b.len()).map_err(|_| too_big())?;
        self.out.extend_from_slice(b);
        Ok(b.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

/// 끝까지 읽어 담는다. most를 넘으면 오류
pub fn drain(r: &mut dyn Read, most: u64) -> Result<Vec<u8>> {
    let mut to = Bounded::new(most);
    std::io::copy(r, &mut to)?;
    Ok(to.out)
}

pub fn reader(src: &Source, how: Format) -> Result<Box<dyn Read>> {
    let src = src.clone().rewound();
    Ok(match how {
        Format::Gz => Box::new(flate2::read::MultiGzDecoder::new(src)),
        Format::Bz2 => Box::new(bzip2::read::MultiBzDecoder::new(src)),
        Format::Xz => Box::new(lzma_rust2::XzReader::new(src, true)),
        Format::Zst => Box::new(ruzstd::decoding::StreamingDecoder::new(src).map_err(|e| Fail::new(Why::Damaged, e.to_string()))?),
        _ => return Err(Fail::new(Why::Unknown, how.name())),
    })
}

pub fn unpack(src: &Source, how: Format, most: u64) -> Result<Vec<u8>> {
    drain(&mut *reader(src, how)?, most)
}

/// 이름 없는 임시 파일에 푼다. 닫으면 저절로 없어진다. 큰 TAR.GZ를 메모리에 올리지 않으려고 앱에서만 쓴다
#[cfg(not(target_arch = "wasm32"))]
pub fn unpack_to_disk(src: &Source, how: Format, most: u64, dir: &std::path::Path) -> Result<Source> {
    use std::sync::atomic::{AtomicU32, Ordering};
    static N: AtomicU32 = AtomicU32::new(0);
    let at = dir.join(format!("openduru-{}-{}.tmp", std::process::id(), N.fetch_add(1, Ordering::Relaxed)));
    let mut o = std::fs::OpenOptions::new();
    o.read(true).write(true).create_new(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        o.custom_flags(0x0400_0000 | 0x100); // 닫으면 지움, 되도록 메모리에
    }
    let mut f = o.open(&at)?;
    #[cfg(unix)]
    std::fs::remove_file(&at)?;
    let mut r = reader(src, how)?.take(most.saturating_add(1));
    let mut buf = vec![0u8; 1 << 18];
    let mut n = 0u64;
    loop {
        let k = r.read(&mut buf)?;
        if k == 0 {
            break;
        }
        n += k as u64;
        if n > most {
            return Err(Fail::new(Why::TooBig, "output"));
        }
        f.write_all(&buf[..k])?;
    }
    Ok(Source::file(f)?)
}

/// 풀린 파일의 이름: '자료.csv.gz' → '자료.csv'. GZ에는 원래 이름이 적힌 것도 있지만 파일 이름을 바꿔 두었을 수 있어 쓰지 않는다
pub fn inner_name(name: &str) -> String {
    let low = name.to_lowercase();
    for (from, to) in [(".tgz", ".tar"), (".tbz2", ".tar"), (".tbz", ".tar"), (".txz", ".tar"), (".tzst", ".tar"), (".gz", ""), (".bz2", ""), (".xz", ""), (".zst", "")] {
        if low.ends_with(from) && name.is_char_boundary(name.len() - from.len()) && name.len() > from.len() {
            return format!("{}{to}", &name[..name.len() - from.len()]);
        }
    }
    format!("{name}.풀림")
}
