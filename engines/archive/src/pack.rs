//! 묶기: ZIP·7Z·TAR·TAR.GZ. 내용은 조금씩 읽어 눌러 바로 내보내므로 큰 파일도 메모리에 올리지 않는다.
use crate::fail::{Fail, Result, Why};
use crate::source::Source;
use std::io::{Cursor, Read, Seek, Write};
use zip::unstable::write::FileOptionsExt;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Kind {
    #[default]
    Zip,
    SevenZ,
    Tar,
    TarGz,
}
impl Kind {
    pub fn from_name(s: &str) -> Option<Self> {
        Some(match s {
            "zip" => Kind::Zip,
            "7z" => Kind::SevenZ,
            "tar" => Kind::Tar,
            "tgz" => Kind::TarGz,
            _ => return None,
        })
    }
}

/// 얼마나 세게 누를지
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Level {
    Store,
    Fast,
    #[default]
    Normal,
    Best,
}
impl Level {
    pub fn from_name(s: &str) -> Self {
        match s {
            "store" => Level::Store,
            "fast" => Level::Fast,
            "best" => Level::Best,
            _ => Level::Normal,
        }
    }
    fn number(self) -> u32 {
        match self {
            Level::Store => 0,
            Level::Fast => 1,
            Level::Normal => 6,
            Level::Best => 9,
        }
    }
}

#[derive(Debug, Clone, Default)]
pub struct Options {
    pub kind: Kind,
    pub level: Level,
    pub password: Option<String>,
    /// 예전 방식 암호(ZipCrypto). 약하지만 윈도우 탐색기가 풀 수 있는 것은 이것뿐이다
    pub old_lock: bool,
    /// 큰 파일을 여러 갈래로 나눠 누를 수(7Z). 웹에서는 늘 하나다
    pub threads: u32,
}

/// 파일을 고친 때(이 PC의 시각)와 세계시로 센 초
#[derive(Debug, Clone, Copy, Default)]
pub struct When {
    pub y: u16,
    pub mo: u8,
    pub d: u8,
    pub h: u8,
    pub mi: u8,
    pub s: u8,
    pub unix: f64,
}

enum To<W: Write + Seek> {
    Zip(Box<zip::ZipWriter<W>>),
    Seven(Box<sevenz_rust2::ArchiveWriter<W>>),
    Tar(Box<tar::Builder<W>>),
    TarGz(Box<tar::Builder<flate2::write::GzEncoder<W>>>),
}

pub struct Packer<W: Write + Seek = Cursor<Vec<u8>>> {
    to: To<W>,
    how: Options,
    /// 7Z 암호. 열쇠를 만드는 데 0.1초쯤 걸리므로 한 번 만든 것을 모든 파일에 쓴다(파일마다 다른 시작 값은 라이브러리가 넣는다)
    lock: Option<sevenz_rust2::encoder_options::AesEncoderOptions>,
}

/// 이미 눌린 형식은 다시 눌러도 줄지 않는다. 그대로 담아 시간을 아낀다
fn packed_already(name: &str) -> bool {
    let ext = name.rsplit('.').next().unwrap_or("").to_lowercase();
    ["jpg", "jpeg", "png", "gif", "webp", "heic", "avif", "mp3", "m4a", "aac", "ogg", "mp4", "m4v", "mov", "mkv", "avi", "webm", "wmv", "zip", "7z", "rar", "egg", "alz", "gz", "tgz", "bz2", "xz", "zst", "docx", "xlsx", "pptx", "hwpx", "epub"].contains(&ext.as_str())
}

impl<W: Write + Seek> Packer<W> {
    pub fn new(out: W, how: Options) -> Result<Self> {
        let to = match how.kind {
            Kind::Zip => To::Zip(Box::new(zip::ZipWriter::new(out))),
            Kind::SevenZ => {
                let mut w = sevenz_rust2::ArchiveWriter::new(out)?;
                w.set_encrypt_header(how.password.is_some());
                To::Seven(Box::new(w))
            }
            Kind::Tar => To::Tar(Box::new(tar::Builder::new(out))),
            Kind::TarGz => To::TarGz(Box::new(tar::Builder::new(flate2::write::GzEncoder::new(out, flate2::Compression::new(how.level.number()))))),
        };
        if how.password.is_some() && matches!(how.kind, Kind::Tar | Kind::TarGz) {
            return Err(Fail::new(Why::Unsupported, "tar password"));
        }
        let lock = how.password.as_ref().filter(|_| how.kind == Kind::SevenZ).map(|p| sevenz_rust2::encoder_options::AesEncoderOptions::new(p.as_str().into()));
        Ok(Packer { to, how, lock })
    }

    /// name은 '/'로 나눈 자리. data가 없으면 폴더. data는 (내용, 크기)
    pub fn add(&mut self, name: &str, data: Option<(&mut dyn Read, u64)>, when: When) -> Result<()> {
        let level = if self.how.level != Level::Best && packed_already(name) { Level::Store } else { self.how.level };
        match &mut self.to {
            To::Zip(z) => {
                let time = zip::DateTime::from_date_and_time(when.y, when.mo, when.d, when.h, when.mi, when.s).unwrap_or_default();
                let o = zip::write::SimpleFileOptions::default().last_modified_time(time);
                let Some((data, size)) = data else {
                    z.add_directory(name, o.compression_method(zip::CompressionMethod::Stored))?;
                    return Ok(());
                };
                let mut o = o.large_file(size >= 0xf000_0000);
                o = if level == Level::Store { o.compression_method(zip::CompressionMethod::Stored) } else { o.compression_method(zip::CompressionMethod::Deflated).compression_level(Some(level.number() as i64)) };
                if let Some(p) = &self.how.password {
                    o = if self.how.old_lock { o.with_deprecated_encryption(p.as_bytes())? } else { o.with_aes_encryption(zip::AesMode::Aes256, p) };
                }
                z.start_file(name, o)?;
                std::io::copy(data, z)?;
            }
            To::Seven(z) => {
                let mut e = if data.is_some() { sevenz_rust2::ArchiveEntry::new_file(name) } else { sevenz_rust2::ArchiveEntry::new_directory(name) };
                if when.unix > 0.0 {
                    e.has_last_modified_date = true;
                    e.last_modified_date = sevenz_rust2::NtTime::new((when.unix as u64 + 11_644_473_600) * 10_000_000);
                }
                z.set_content_methods(seven_methods(&self.how, &self.lock, level, data.as_ref().map_or(0, |d| d.1)));
                z.push_archive_entry(e, data.map(|d| d.0))?;
            }
            To::Tar(t) => tar_add(t, name, data, when)?,
            To::TarGz(t) => tar_add(t, name, data, when)?,
        }
        Ok(())
    }

    /// 다른 ZIP에 든 것을 풀지 않고 그대로 옮긴다(이름은 바꿀 수 있다). 암호가 걸렸어도 그대로다
    pub fn copy(&mut self, from: &mut zip::ZipArchive<Source>, i: usize, name: &str) -> Result<()> {
        let To::Zip(z) = &mut self.to else { return Err(Fail::new(Why::Unsupported, "copy")) };
        z.raw_copy_file_rename(from.by_index_raw(i)?, name)?;
        Ok(())
    }

    /// ZIP에 적어 두는 설명 글
    pub fn comment(&mut self, raw: &[u8]) -> Result<()> {
        if let To::Zip(z) = &mut self.to {
            z.set_raw_comment(raw.into())?;
        }
        Ok(())
    }

    pub fn finish(self) -> Result<W> {
        Ok(match self.to {
            To::Zip(z) => z.finish()?,
            To::Seven(z) => z.finish()?,
            To::Tar(t) => t.into_inner()?,
            To::TarGz(t) => t.into_inner()?.finish()?,
        })
    }
}

fn seven_methods(how: &Options, lock: &Option<sevenz_rust2::encoder_options::AesEncoderOptions>, level: Level, size: u64) -> Vec<sevenz_rust2::EncoderConfiguration> {
    use sevenz_rust2::encoder_options::Lzma2Options;
    let press = match level {
        Level::Store => sevenz_rust2::EncoderConfiguration::new(sevenz_rust2::EncoderMethod::COPY),
        // 큰 파일만 여러 갈래로. 작은 것은 갈래를 만드는 값이 더 든다
        _ if how.threads > 1 && size > 16 << 20 => Lzma2Options::from_level_mt(seven_level(level), how.threads, 16 << 20).into(),
        _ => Lzma2Options::from_level(seven_level(level)).into(),
    };
    match lock {
        Some(l) => vec![l.clone().into(), press],
        None => vec![press],
    }
}
fn seven_level(l: Level) -> u32 {
    match l {
        Level::Fast => 2,
        Level::Best => 9,
        _ => 5,
    }
}

fn tar_add<W: Write>(t: &mut tar::Builder<W>, name: &str, data: Option<(&mut dyn Read, u64)>, when: When) -> Result<()> {
    let mut h = tar::Header::new_gnu();
    h.set_mtime(when.unix.max(0.0) as u64);
    match data {
        None => {
            h.set_entry_type(tar::EntryType::Directory);
            h.set_mode(0o755);
            h.set_size(0);
            t.append_data(&mut h, name, std::io::empty())?;
        }
        Some((data, size)) => {
            h.set_mode(0o644);
            h.set_size(size);
            // 묶는 동안 파일이 바뀌면 뒤가 모두 어긋난다. 적은 크기만큼만 담고 모자라면 알린다
            let mut n = 0;
            t.append_data(&mut h, name, Count(data.take(size), &mut n))?;
            if n != size {
                return Err(Fail::new(Why::Damaged, "changed while packing"));
            }
        }
    }
    Ok(())
}
struct Count<'a, R>(R, &'a mut u64);
impl<R: Read> Read for Count<'_, R> {
    fn read(&mut self, b: &mut [u8]) -> std::io::Result<usize> {
        let n = self.0.read(b)?;
        *self.1 += n as u64;
        Ok(n)
    }
}
