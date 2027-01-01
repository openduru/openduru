//! 이 PC에 깔린 글꼴 가운데 문서가 이름으로 부르는 것만 골라 읽는다(윈도우 앱에서 대체 글꼴보다 먼저 쓴다).
//!
//! 글꼴 파일은 그 자리에서 읽기만 하고 복사·저장하지 않는다. 윈도우 글꼴의 사용권은 그 윈도우에 딸린 것이라
//! 앱에 넣거나 다른 운영체제로 옮기지 않는다. PDF에 넣는 것을 금지한 글꼴(OS/2 fsType)은 쓰지 않는다.
use std::collections::{BTreeMap, BTreeSet};
use std::path::PathBuf;

/// 폴더들에 깔린 글꼴 목록.
pub struct Installed {
    db: fontdb::Database,
}

impl Installed {
    pub fn scan(dirs: &[PathBuf]) -> Self {
        let mut db = fontdb::Database::new();
        for d in dirs {
            db.load_fonts_dir(d);
        }
        Self { db }
    }

    /// 이름(대소문자 안 가림)마다 그 가족의 글꼴들(보통·굵게·기울임). 깔려 있지 않은 이름은 빠진다.
    ///
    /// 워드의 글꼴 이름은 이름표 1번(가족 하나에 보통·굵게·기울임 넷까지)이다. fontdb는 이름표 16번(큰 묶음)만
    /// 담으므로 그것으로 찾으면 `Arial Narrow`는 없는 글꼴이 되고 `Arial`에 좁은 글꼴이 섞인다.
    pub fn load(&self, names: &BTreeSet<String>) -> BTreeMap<String, Vec<Vec<u8>>> {
        let mut found: BTreeMap<String, Vec<Vec<u8>>> = BTreeMap::new();
        for face in self.db.faces() {
            let families = self.db.with_face_data(face.id, word_families).unwrap_or_default();
            for name in names {
                if !families.contains(&name.to_lowercase()) {
                    continue;
                }
                let bytes = self.db.with_face_data(face.id, |data, index| {
                    let parsed = ttf_parser::Face::parse(data, index).ok()?;
                    if parsed.permissions() == Some(ttf_parser::Permissions::Restricted) || !parsed.is_subsetting_allowed() {
                        return None;
                    }
                    single_face(data, index)
                });
                if let Some(bytes) = bytes.flatten() {
                    found.entry(name.clone()).or_default().push(bytes);
                }
            }
        }
        found
    }

    /// `chars` 가운데 그릴 수 있는 것이 남아 있는 글꼴만 `order` 차례로 읽는다. 앞 글꼴이 그리는 글자는 뺀다.
    pub fn load_covering(&self, order: &[&str], mut chars: BTreeSet<char>) -> Vec<(String, Vec<Vec<u8>>)> {
        let mut out = vec![];
        for name in order {
            if chars.is_empty() {
                break;
            }
            let Some(faces) = self.load(&BTreeSet::from([name.to_string()])).remove(*name) else { continue };
            let before = chars.len();
            for bytes in &faces {
                if let Ok(face) = ttf_parser::Face::parse(bytes, 0) {
                    chars.retain(|c| !oxml_layout::openduru_has_glyph(&face, *c));
                }
            }
            if chars.len() < before {
                out.push((name.to_string(), faces));
            }
        }
        out
    }
}

/// 이름표 1번(가족 이름)의 모든 언어판, 소문자로.
fn word_families(data: &[u8], index: u32) -> Vec<String> {
    let Ok(face) = ttf_parser::Face::parse(data, index) else { return vec![] };
    let names = face.names();
    (0..names.len())
        .filter_map(|i| names.get(i))
        .filter(|n| n.name_id == ttf_parser::name_id::FAMILY && n.is_unicode())
        .filter_map(|n| n.to_string())
        .map(|n| n.to_lowercase())
        .collect()
}

/// 글꼴 모음(TTC)에서 한 글꼴만 담은 바이트. 모음이 아니면 그대로.
/// 모음째 등록하면 '굴림'이라는 이름이 굴림체·돋움까지 가리키게 된다.
fn single_face(data: &[u8], index: u32) -> Option<Vec<u8>> {
    if !data.starts_with(b"ttcf") {
        return Some(data.to_vec());
    }
    let be32 = |o: usize| -> Option<usize> { Some(u32::from_be_bytes(data.get(o..o + 4)?.try_into().ok()?) as usize) };
    let base = be32(12 + 4 * index as usize)?;
    let count = u16::from_be_bytes(data.get(base + 4..base + 6)?.try_into().ok()?) as usize;
    let head = 12 + 16 * count;
    let mut out = data.get(base..base + head)?.to_vec();
    for i in 0..count {
        let record = base + 12 + 16 * i;
        let (offset, len) = (be32(record + 8)?, be32(record + 12)?);
        let at = out.len() as u32;
        out[12 + 16 * i + 8..12 + 16 * i + 12].copy_from_slice(&at.to_be_bytes());
        out.extend_from_slice(data.get(offset..offset + len)?);
        out.resize(out.len().next_multiple_of(4), 0);
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn takes_one_face_out_of_a_collection() {
        // 표가 하나씩 든 글꼴 둘을 묶은 모음
        let mut ttc = b"ttcf\0\x01\0\0\0\0\0\x02".to_vec();
        for offset in [20u32, 48] {
            ttc.extend(offset.to_be_bytes());
        }
        for (offset, len) in [(76u32, 3u32), (80, 4)] {
            ttc.extend([0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0]);
            ttc.extend(b"test\0\0\0\0");
            ttc.extend(offset.to_be_bytes());
            ttc.extend(len.to_be_bytes());
        }
        ttc.extend(b"one\0two!");
        let two = single_face(&ttc, 1).unwrap();
        assert_eq!(&two[..4], &[0, 1, 0, 0]);
        assert_eq!(u32::from_be_bytes(two[20..24].try_into().unwrap()), 28);
        assert_eq!(&two[28..], b"two!");
        assert_eq!(single_face(&ttc, 0).unwrap()[28..], *b"one\0");
        assert_eq!(single_face(&ttc, 2), None);
    }
}
