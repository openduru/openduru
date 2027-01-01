//! 압축 파일의 바이트. 여러 조각으로 나뉜 파일(.001, .a00)을 하나처럼 읽는다.
//! 웹에서는 원본을 자바스크립트 쪽에 두고 필요한 만큼만 가져와, 큰 파일이 메모리를 두 번 차지하지 않는다.
use std::io::{self, Read, Seek, SeekFrom};
use std::rc::Rc;

#[derive(Clone)]
enum Bytes {
    Own(Rc<Vec<u8>>),
    #[cfg(target_arch = "wasm32")]
    Js(js_sys::Uint8Array),
    /// 디스크의 파일. 큰 압축 파일을 메모리에 올리지 않는다(앱)
    #[cfg(not(target_arch = "wasm32"))]
    File(Rc<std::cell::RefCell<std::fs::File>>, u64),
}

impl Bytes {
    fn len(&self) -> u64 {
        match self {
            Bytes::Own(v) => v.len() as u64,
            #[cfg(target_arch = "wasm32")]
            Bytes::Js(a) => a.length() as u64,
            #[cfg(not(target_arch = "wasm32"))]
            Bytes::File(_, n) => *n,
        }
    }
    fn copy(&self, at: u64, buf: &mut [u8]) -> io::Result<()> {
        match self {
            Bytes::Own(v) => buf.copy_from_slice(&v[at as usize..at as usize + buf.len()]),
            #[cfg(target_arch = "wasm32")]
            Bytes::Js(a) => a.subarray(at as u32, at as u32 + buf.len() as u32).copy_to(buf),
            #[cfg(not(target_arch = "wasm32"))]
            Bytes::File(f, _) => {
                let mut f = f.borrow_mut();
                f.seek(SeekFrom::Start(at))?;
                f.read_exact(buf)?;
            }
        }
        Ok(())
    }
}

#[derive(Clone)]
struct Part {
    bytes: Bytes,
    from: u64,
    to: u64,
}

const CHUNK: usize = if cfg!(target_arch = "wasm32") { 64 * 1024 } else { 256 * 1024 };

#[derive(Clone)]
pub struct Source {
    parts: Vec<Part>,
    len: u64,
    pos: u64,
    /// 방금 가져온 토막. 한 바이트씩 읽는 곳이 많다
    held: Vec<u8>,
    held_at: u64,
}

impl Source {
    fn of(bytes: Bytes) -> Self {
        let to = bytes.len();
        Source { parts: vec![Part { bytes, from: 0, to }], len: to, pos: 0, held: Vec::new(), held_at: 0 }
    }
    pub fn new(bytes: Vec<u8>) -> Self {
        Self::of(Bytes::Own(Rc::new(bytes)))
    }
    #[cfg(not(target_arch = "wasm32"))]
    pub fn file(f: std::fs::File) -> io::Result<Self> {
        let n = f.metadata()?.len();
        Ok(Self::of(Bytes::File(Rc::new(std::cell::RefCell::new(f)), n)))
    }
    #[cfg(target_arch = "wasm32")]
    pub fn js(a: js_sys::Uint8Array) -> Self {
        Self::of(Bytes::Js(a))
    }
    pub fn len(&self) -> u64 {
        self.len
    }
    pub fn is_empty(&self) -> bool {
        self.len == 0
    }
    /// 앞에서 skip, 뒤에서 cut 바이트를 뺀 것. 나뉜 파일의 조각마다 붙은 머리와 꼬리를 뗀다
    pub fn trim(mut self, skip: u64, cut: u64) -> Self {
        if let [p] = &mut self.parts[..] {
            p.from = (p.from + skip).min(p.to);
            p.to = p.to.saturating_sub(cut).max(p.from);
            self.len = p.to - p.from;
        }
        self.rewound()
    }
    pub fn join(all: Vec<Source>) -> Self {
        let parts: Vec<Part> = all.into_iter().flat_map(|s| s.parts).filter(|p| p.to > p.from).collect();
        let len = parts.iter().map(|p| p.to - p.from).sum();
        Source { parts, len, pos: 0, held: Vec::new(), held_at: 0 }
    }
    pub fn rewound(mut self) -> Self {
        self.pos = 0;
        self.held.clear();
        self
    }
    /// 앞머리 n바이트(모자라면 있는 만큼)
    pub fn head(&self, n: usize) -> Vec<u8> {
        self.at(0, n)
    }
    pub fn at(&self, pos: u64, n: usize) -> Vec<u8> {
        let mut s = self.clone().rewound();
        s.pos = pos;
        let mut out = Vec::new();
        let _ = s.take(n as u64).read_to_end(&mut out);
        out
    }
    fn fetch(&mut self) -> io::Result<()> {
        self.held.clear();
        let (mut start, mut pos) = (0u64, self.pos);
        self.held_at = pos;
        for p in &self.parts {
            let n = p.to - p.from;
            if pos < start + n && self.held.len() < CHUNK {
                let at = pos - start;
                let take = ((n - at) as usize).min(CHUNK - self.held.len());
                let old = self.held.len();
                self.held.resize(old + take, 0);
                p.bytes.copy(p.from + at, &mut self.held[old..])?;
                pos += take as u64;
            }
            start += n;
        }
        Ok(())
    }
}

impl Read for Source {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        if self.pos >= self.len || buf.is_empty() {
            return Ok(0);
        }
        let inside = |s: &Self| s.pos >= s.held_at && s.pos < s.held_at + s.held.len() as u64;
        if !inside(self) {
            self.fetch()?;
        }
        let at = (self.pos - self.held_at) as usize;
        let n = buf.len().min(self.held.len() - at);
        buf[..n].copy_from_slice(&self.held[at..at + n]);
        self.pos += n as u64;
        Ok(n)
    }
}

impl Seek for Source {
    fn seek(&mut self, to: SeekFrom) -> io::Result<u64> {
        let at = match to {
            SeekFrom::Start(n) => Some(n),
            SeekFrom::Current(n) => self.pos.checked_add_signed(n),
            SeekFrom::End(n) => self.len.checked_add_signed(n),
        };
        self.pos = at.ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "seek"))?;
        Ok(self.pos)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn joined_parts_read_as_one() {
        let all: Vec<u8> = (0..200_000u32).map(|x| (x % 251) as u8).collect();
        let cut = |a: usize, b: usize| Source::new([b"HH", &all[a..b], b"TTT"].concat()).trim(2, 3);
        let mut s = Source::join(vec![cut(0, 70_001), cut(70_001, 70_001), cut(70_001, 150_000), cut(150_000, 200_000)]);
        let mut got = Vec::new();
        s.read_to_end(&mut got).unwrap();
        assert!(got == all);
        for at in [0u64, 69_990, 70_001, 149_999, 199_990] {
            s.seek(SeekFrom::Start(at)).unwrap();
            let mut b = [0u8; 10];
            let n = s.read(&mut b).unwrap();
            assert_eq!(&b[..n], &all[at as usize..at as usize + n]);
        }
        assert_eq!(s.seek(SeekFrom::End(5)).unwrap(), 200_005);
        assert_eq!(s.read(&mut [0; 4]).unwrap(), 0);
    }
}
