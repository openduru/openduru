//! 압축 파일 속 이름 읽기. 옛 윈도우 프로그램은 이름을 CP949로 적고 아무 표시도 하지 않는다.
use encoding_rs::{BIG5, EUC_KR, GB18030, SHIFT_JIS, UTF_8};

fn is_korean(c: char) -> bool {
    matches!(c, '\u{ac00}'..='\u{d7a3}' | '\u{3131}'..='\u{318e}')
}

/// 이름이 깨져 보일 때 쓰는 사람이 고르는 글자표. 유니코드라고 적힌 이름에는 쓰지 않는다
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Charset {
    #[default]
    Auto,
    Korean,
    Japanese,
    ChineseSimple,
    ChineseOld,
    Utf8,
}
impl Charset {
    pub fn from_name(s: &str) -> Self {
        match s {
            "ko" => Charset::Korean,
            "ja" => Charset::Japanese,
            "zh" => Charset::ChineseSimple,
            "tw" => Charset::ChineseOld,
            "utf8" => Charset::Utf8,
            _ => Charset::Auto,
        }
    }
    pub fn decode(self, raw: &[u8]) -> String {
        let by = match self {
            Charset::Auto => return decode(raw),
            Charset::Korean => EUC_KR,
            Charset::Japanese => SHIFT_JIS,
            Charset::ChineseSimple => GB18030,
            Charset::ChineseOld => BIG5,
            Charset::Utf8 => UTF_8,
        };
        by.decode_without_bom_handling(raw).0.into_owned()
    }
}

/// 글자표를 모르는 이름을 읽는다: UTF-8 → CP949(EUC-KR 넓힌 것) → 일본어 → 모르는 글자는 �
///
/// CP949로 적은 짧은 이름이 우연히 올바른 UTF-8일 수 있다. 이때는 라틴·그리스 글자처럼 두 바이트짜리만
/// 나오므로, 같은 바이트가 모두 한글로 읽히면 한글로 본다.
pub fn decode(raw: &[u8]) -> String {
    let korean = || EUC_KR.decode_without_bom_handling_and_without_replacement(raw);
    if let Ok(s) = std::str::from_utf8(raw) {
        let odd: Vec<char> = s.chars().filter(|c| !c.is_ascii()).collect();
        if !odd.is_empty() && odd.iter().all(|&c| c < '\u{800}') {
            if let Some(k) = korean() {
                if k.chars().filter(|c| !c.is_ascii()).all(is_korean) {
                    return k.into_owned();
                }
            }
        }
        return s.to_string();
    }
    if let Some(k) = korean() {
        return k.into_owned();
    }
    if let Some(j) = SHIFT_JIS.decode_without_bom_handling_and_without_replacement(raw) {
        return j.into_owned();
    }
    EUC_KR.decode_without_bom_handling(raw).0.into_owned()
}

/// 암호를 바이트로. 요즘 프로그램은 UTF-8, 옛 한국어 윈도우 프로그램은 CP949로 만든다
pub fn passwords(pw: &str) -> Vec<Vec<u8>> {
    let mut all = vec![pw.as_bytes().to_vec()];
    let (k, _, lost) = EUC_KR.encode(pw);
    if !lost && k.as_ref() != pw.as_bytes() {
        all.push(k.into_owned());
    }
    all
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_old_windows_names() {
        let old = |s: &str| EUC_KR.encode(s).0.into_owned();
        for s in ["과제 묶음/1반 김하늘.hwp", "붙임1. 계획(안).hwpx", "뷁.txt", "똠방각하.pdf", "report.docx"] {
            assert_eq!(decode(&old(s)), s);
            assert_eq!(decode(s.as_bytes()), s, "UTF-8도 그대로");
        }
    }

    #[test]
    fn short_name_that_looks_like_utf8() {
        // CP949의 C2 A1 = '징'이면서, UTF-8로는 '¡'
        assert_eq!(decode(&[0xc2, 0xa1, b'.', b't']), "징.t");
        assert_eq!(decode("Ω.t".as_bytes()), "Ω.t", "한글로 읽히지 않으면 UTF-8");
    }

    #[test]
    fn chosen_charset_wins() {
        let ja = SHIFT_JIS.encode("報告書.txt").0.into_owned();
        assert_eq!(Charset::from_name("ja").decode(&ja), "報告書.txt");
        assert_eq!(Charset::from_name("몰라").decode("가.txt".as_bytes()), "가.txt");
    }

    #[test]
    fn never_fails() {
        assert_eq!(decode(&[0xff, 0xff, b'a']).chars().last(), Some('a'));
    }
}
