//! CAB 읽기. 쓰던 라이브러리는 깨진 파일에서 죽고 한글 이름을 뭉개서, 마이크로소프트가 공개한 형식 설명대로 직접 읽는다.
use crate::fail::{Fail, Result, Why};
use crate::source::Source;

#[derive(Clone)]
pub struct File {
    pub raw_name: Vec<u8>,
    pub size: u64,
    pub at: u64,
    pub folder: usize,
    pub date: u32,
    pub time: u32,
    /// 이름이 UTF-8이라는 표시
    pub utf8: bool,
}

#[derive(Clone)]
struct Folder {
    first: u64,
    blocks: u16,
    how: u16,
}

pub struct Cab {
    pub files: Vec<File>,
    folders: Vec<Folder>,
    /// 토막마다 끼워 둔 빈자리
    reserve: u8,
}

fn bad(what: &str) -> Fail {
    Fail::new(Why::Damaged, format!("cab {what}"))
}

struct Cursor<'a>(&'a Source, u64);
impl Cursor<'_> {
    fn take(&mut self, n: usize) -> Result<Vec<u8>> {
        let b = self.0.at(self.1, n);
        if b.len() < n {
            return Err(bad("cut"));
        }
        self.1 += n as u64;
        Ok(b)
    }
    fn u16(&mut self) -> Result<u16> {
        Ok(u16::from_le_bytes(self.take(2)?.try_into().unwrap()))
    }
    fn u32(&mut self) -> Result<u32> {
        Ok(u32::from_le_bytes(self.take(4)?.try_into().unwrap()))
    }
    fn text(&mut self) -> Result<Vec<u8>> {
        let b = self.0.at(self.1, 257);
        let n = b.iter().position(|&x| x == 0).ok_or_else(|| bad("name"))?;
        self.1 += n as u64 + 1;
        Ok(b[..n].to_vec())
    }
}

impl Cab {
    pub fn open(src: &Source) -> Result<Cab> {
        let mut c = Cursor(src, 16);
        let files_at = c.u32()? as u64;
        c.1 = 26;
        let (folder_count, file_count, flags) = (c.u16()?, c.u16()?, c.u16()?);
        c.1 = 36;
        let (mut folder_extra, mut reserve) = (0, 0);
        if flags & 4 != 0 {
            let head_extra = c.u16()?;
            let b = c.take(2)?;
            (folder_extra, reserve) = (b[0], b[1]);
            c.1 += head_extra as u64;
        }
        // 앞뒤로 이어지는 CAB의 이름
        for bit in [1, 2] {
            if flags & bit != 0 {
                c.text()?;
                c.text()?;
            }
        }
        let mut folders = Vec::new();
        for _ in 0..folder_count {
            folders.push(Folder { first: c.u32()? as u64, blocks: c.u16()?, how: c.u16()? });
            c.1 += folder_extra as u64;
        }
        c.1 = files_at;
        let mut files = Vec::new();
        for _ in 0..file_count {
            let (size, at, folder) = (c.u32()? as u64, c.u32()? as u64, c.u16()? as usize);
            let (date, time, attr) = (c.u16()? as u32, c.u16()? as u32, c.u16()?);
            files.push(File { raw_name: c.text()?, size, at, folder, date, time, utf8: attr & 0x80 != 0 });
        }
        Ok(Cab { files, folders, reserve })
    }

    /// 한 묶음(folder)을 앞에서부터 풀어 준다. to가 false면 그만둔다. to(풀린 토막의 시작 자리, 토막)
    pub fn unpack(&self, src: &Source, folder: usize, to: &mut dyn FnMut(u64, &[u8]) -> bool) -> Result<()> {
        // 0xFFFD부터는 다른 CAB에 이어진 파일이라는 표시
        let f = self.folders.get(folder).ok_or_else(|| Fail::new(Why::Volumes, "cab"))?;
        let mut lzx = match f.how & 15 {
            0 | 1 => None,
            3 => {
                use lzxd::WindowSize as W;
                let w = [W::KB32, W::KB64, W::KB128, W::KB256, W::KB512, W::MB1, W::MB2];
                Some(lzxd::Lzxd::new(*w.get((f.how as usize >> 8 & 31).wrapping_sub(15)).ok_or_else(|| bad("window"))?))
            }
            _ => return Err(Fail::new(Why::Unsupported, "cab quantum")),
        };
        let (mut c, mut at, mut prev) = (Cursor(src, f.first), 0u64, Vec::new());
        for _ in 0..f.blocks {
            c.1 += 4;
            let (packed, size) = (c.u16()? as usize, c.u16()? as usize);
            c.1 += self.reserve as u64;
            let b = c.take(packed)?;
            // 토막 하나는 32KB까지다. 크기가 0이면 다음 CAB에 이어진다
            if size == 0 {
                return Err(Fail::new(Why::Volumes, "cab"));
            }
            if size > 32768 {
                return Err(bad("block"));
            }
            let out = match (&mut lzx, f.how & 15) {
                (Some(x), _) => x.decompress_next(&b, size).map_err(|e| bad(&e.to_string()))?.to_vec(),
                (None, 1) => {
                    let body = b.strip_prefix(b"CK").ok_or_else(|| bad("mszip"))?;
                    let mut z = flate2::Decompress::new(false);
                    if !prev.is_empty() {
                        z.set_dictionary(&prev).map_err(|e| bad(&e.to_string()))?;
                    }
                    let mut o = vec![0; size];
                    z.decompress(body, &mut o, flate2::FlushDecompress::Finish).map_err(|e| bad(&e.to_string()))?;
                    if z.total_out() != size as u64 {
                        return Err(bad("size"));
                    }
                    o
                }
                _ => b,
            };
            if out.len() != size {
                return Err(bad("size"));
            }
            if !to(at, &out) {
                return Ok(());
            }
            at += size as u64;
            prev = out;
        }
        Ok(())
    }
}
