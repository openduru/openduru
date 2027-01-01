//! 앞머리로 무슨 압축 파일인지 알아보기. 확장자는 믿지 않는다.
use crate::source::Source;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Format {
    Zip,
    SevenZ,
    Rar,
    Egg,
    Alz,
    Cab,
    Lzh,
    Tar,
    Gz,
    Bz2,
    Xz,
    Zst,
}

impl Format {
    pub fn name(self) -> &'static str {
        match self {
            Format::Zip => "ZIP",
            Format::SevenZ => "7Z",
            Format::Rar => "RAR",
            Format::Egg => "EGG",
            Format::Alz => "ALZ",
            Format::Cab => "CAB",
            Format::Lzh => "LZH",
            Format::Tar => "TAR",
            Format::Gz => "GZ",
            Format::Bz2 => "BZ2",
            Format::Xz => "XZ",
            Format::Zst => "ZST",
        }
    }
}

pub fn sniff(src: &Source) -> Option<Format> {
    let h = src.head(512);
    let is = |m: &[u8]| h.starts_with(m);
    let found = match () {
        _ if is(b"PK\x03\x04") || is(b"PK\x05\x06") || is(b"PK\x07\x08PK\x03\x04") => Format::Zip,
        _ if is(b"7z\xbc\xaf\x27\x1c") => Format::SevenZ,
        _ if is(b"Rar!\x1a\x07") => Format::Rar,
        _ if is(b"EGGA") => Format::Egg,
        _ if is(b"ALZ\x01") => Format::Alz,
        _ if is(b"MSCF\0\0\0\0") => Format::Cab,
        _ if is(b"\x1f\x8b\x08") => Format::Gz,
        _ if is(b"BZh") && h.get(3).is_some_and(|c| (b'1'..=b'9').contains(c)) => Format::Bz2,
        _ if is(b"\xfd7zXZ\0") => Format::Xz,
        _ if is(b"\x28\xb5\x2f\xfd") => Format::Zst,
        _ if h.len() > 21 && h[2] == b'-' && h[3] == b'l' && matches!(h[4], b'h' | b'z') && h[6] == b'-' => Format::Lzh,
        _ if is_tar(&h) => Format::Tar,
        _ => return None,
    };
    Some(found)
}

/// TAR은 앞머리 표시가 없는 옛것도 있어 머리의 합이 맞는지 본다
fn is_tar(h: &[u8]) -> bool {
    if h.len() < 512 || h[0] == 0 {
        return false;
    }
    let field: String = h[148..156].iter().map(|&b| b as char).filter(|c| c.is_digit(8)).collect();
    let sum: u32 = h.iter().enumerate().map(|(i, &b)| if (148..156).contains(&i) { 32 } else { b as u32 }).sum();
    u32::from_str_radix(&field, 8).is_ok_and(|n| n == sum)
}
