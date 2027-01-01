//! 파일 머리를 보고 진짜 한글 문서인지, 배포용·암호 문서인지 알아낸다(엔진에 넘기기 전에).
//! 정책브리핑 시험에서 .hwpx 이름의 웹페이지(HTML)가 섞여 있었다. 이런 파일은 엔진에 넘기지 않고 이유를 알린다.

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Sniff {
    /// "hwp" | "hwpx" | "hwp3" | "unknown"
    pub kind: &'static str,
    pub distributed: bool,
    pub encrypted: bool,
    /// 엔진에 넘기지 않을 이유
    pub problem: Option<Problem>,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct Problem {
    pub reason: &'static str,
    pub message: String,
}

const OLE: [u8; 8] = [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1];
const SIG: &[u8] = b"HWP Document File";

fn find(hay: &[u8], needle: &[u8]) -> Option<usize> {
    hay.windows(needle.len()).position(|w| w == needle)
}

pub fn sniff(bytes: &[u8]) -> Sniff {
    let mut s = Sniff { kind: "unknown", distributed: false, encrypted: false, problem: None };
    if bytes.len() < 8 {
        s.problem = Some(Problem { reason: "not_hwp", message: "파일이 비었거나 너무 작습니다".into() });
        return s;
    }
    if bytes[..8] == OLE {
        s.kind = "hwp";
        // FileHeader 스트림: "HWP Document File"(32바이트 칸) + 버전 4바이트 + 속성 4바이트
        // 속성 비트 0 = 압축, 비트 1 = 암호, 비트 2 = 배포용 (HWP 5.0 공개 문서, rhwp src/parser/header.rs와 같음)
        match find(bytes, SIG) {
            Some(i) if i + 40 <= bytes.len() => {
                let at = i + 36;
                let prop = u32::from_le_bytes([bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]]);
                s.encrypted = prop & 0x2 != 0;
                s.distributed = prop & 0x4 != 0;
                if s.encrypted {
                    s.problem = Some(Problem { reason: "password", message: "암호가 걸린 문서라 열 수 없습니다".into() });
                }
            }
            _ => s.problem = Some(Problem { reason: "not_hwp", message: "HWP 문서가 아닙니다(다른 프로그램의 OLE 파일일 수 있음)".into() }),
        }
        return s;
    }
    if bytes.starts_with(b"PK\x03\x04") {
        s.kind = "hwpx";
        let head = &bytes[..bytes.len().min(200)];
        // HWPX(OWPML) 첫 항목은 mimetype = application/hwp+zip. 없으면 엔진에 맡기되 다른 zip(docx 등)은 거른다.
        if find(head, b"mimetype").is_some() && find(head, b"application/hwp+zip").is_none() {
            s.problem = Some(Problem { reason: "not_hwp", message: "HWPX가 아닌 zip 파일입니다(다른 오피스 문서일 수 있음)".into() });
        }
        return s;
    }
    if bytes.starts_with(SIG) {
        s.kind = "hwp3";
        return s;
    }
    let head = String::from_utf8_lossy(&bytes[..bytes.len().min(512)]).to_lowercase();
    let message = if head.contains("<html") || head.contains("<!doctype") {
        "HWP·HWPX가 아니라 웹페이지(HTML)입니다. 내려받기가 실패했을 수 있습니다"
    } else if bytes.starts_with(b"%PDF") {
        "이미 PDF 파일입니다(확장자만 hwp/hwpx)"
    } else {
        "HWP·HWPX 형식이 아닙니다"
    };
    s.problem = Some(Problem { reason: "not_hwp", message: message.into() });
    s
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hwp_with(prop: u32) -> Vec<u8> {
        let mut v = OLE.to_vec();
        v.resize(512, 0);
        let mut hdr = SIG.to_vec();
        hdr.resize(32, 0);
        hdr.extend_from_slice(&[0, 0, 5, 5]);
        hdr.extend_from_slice(&prop.to_le_bytes());
        v.extend(hdr);
        v.resize(1024, 0);
        v
    }

    #[test]
    fn hwp_flags() {
        let s = sniff(&hwp_with(0x1));
        assert_eq!(s.kind, "hwp");
        assert!(!s.distributed && s.problem.is_none());
        let s = sniff(&hwp_with(0x5));
        assert!(s.distributed && s.problem.is_none());
        let s = sniff(&hwp_with(0x0003));
        assert!(s.encrypted && !s.distributed);
        assert_eq!(s.problem.unwrap().reason, "password");
    }

    #[test]
    fn fakes() {
        assert_eq!(sniff(b"<!DOCTYPE html><html>...").problem.unwrap().reason, "not_hwp");
        assert!(sniff(b"<!DOCTYPE html><html>...").problem.unwrap().message.contains("웹페이지"));
        assert!(sniff(b"%PDF-1.7 ....").problem.unwrap().message.contains("PDF"));
        assert!(sniff(b"").problem.is_some());
        let mut docx = b"PK\x03\x04".to_vec();
        docx.extend_from_slice(&[0; 26]);
        docx.extend_from_slice(b"mimetypeapplication/vnd.oasis.opendocument.text");
        assert!(sniff(&docx).problem.is_some());
        let mut hwpx = b"PK\x03\x04".to_vec();
        hwpx.extend_from_slice(&[0; 26]);
        hwpx.extend_from_slice(b"mimetypeapplication/hwp+zip");
        let s = sniff(&hwpx);
        assert_eq!(s.kind, "hwpx");
        assert!(s.problem.is_none());
    }
}
