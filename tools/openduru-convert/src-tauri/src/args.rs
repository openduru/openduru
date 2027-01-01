//! 명령줄 인자. hwpconv(오픈두루)·hwp2pdf-plus CLI와 같은 모양에 옵션 몇 개를 더했다.

use std::path::PathBuf;

pub const USAGE: &str = "오픈두루 변환기 — 한글 없이 HWP·HWPX를 PDF로 (오픈두루 rhwp 엔진)

사용법:
  openduru-convert [옵션] <파일|폴더> ...
  openduru-convert check            WebView2·엔진 점검
  openduru-convert --version        버전(엔진 버전 포함)

옵션:
  --out <폴더>              PDF를 이 폴더에 모아 저장 (기본: 원본 옆)
  --skip-existing           같은 이름의 PDF가 있으면 건너뜀 (기본: 다시 만듦)
  --quality text|image      text = 글자 PDF(기본, 글자 선택·검색 됨), image = 이미지 PDF
  --dpi 150|200|300         이미지 PDF 해상도 (기본 200)
  --merge <파일.pdf>        모두 PDF 하나로 합쳐 저장 (파일마다 책갈피)
  --no-bookmarks            합칠 때 책갈피 넣지 않음
  --duplex                  합칠 때 양면 인쇄용 빈 쪽 넣기(파일마다 홀수 쪽에서 시작)
  --distribution skip|allow 배포용 문서(작성자가 인쇄 제한): skip 건너뜀(기본), allow 만듦
  --fonts subst|system      PC에 없는 한컴 글꼴: subst 무료 대체 글꼴(기본, 줄바꿈을 정품에 맞춤), system 운영체제 대체 글꼴
  --json                    결과를 JSON 한 줄씩(JSON Lines, UTF-8)으로 출력
  --timeout <초>            파일 하나에 허용하는 최대 시간 (기본 300)
  --list <파일>             변환할 경로 목록 파일(UTF-8, 한 줄에 하나). 파일이 많을 때(명령줄 길이 제한)
  --show-window             (문제 찾기용) 변환 창을 보이게

종료 코드: 0 전부 성공, 2 실패 있음, 1 대상 파일 없음, 3 시작 실패(WebView2·엔진), 4 인자 오류";

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Quality {
    Text,
    Image,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Args {
    pub check: bool,
    pub help: bool,
    pub version: bool,
    pub out_dir: Option<PathBuf>,
    pub skip_existing: bool,
    pub quality: Quality,
    pub dpi: u32,
    pub merge: Option<PathBuf>,
    pub bookmarks: bool,
    pub duplex: bool,
    pub allow_distribution: bool,
    pub subst_fonts: bool,
    pub json: bool,
    pub timeout_secs: u64,
    pub show_window: bool,
    pub inputs: Vec<PathBuf>,
}

impl Default for Args {
    fn default() -> Self {
        Args {
            check: false,
            help: false,
            version: false,
            out_dir: None,
            skip_existing: false,
            quality: Quality::Text,
            dpi: 200,
            merge: None,
            bookmarks: true,
            duplex: false,
            allow_distribution: false,
            subst_fonts: true,
            json: false,
            timeout_secs: 300,
            show_window: false,
            inputs: vec![],
        }
    }
}

pub fn parse(args: &[String]) -> Result<Args, String> {
    let mut a = Args::default();
    let mut it = args.iter();
    let value = |it: &mut std::slice::Iter<String>, opt: &str| it.next().cloned().ok_or(format!("{opt} 뒤에 값이 필요합니다"));
    while let Some(s) = it.next() {
        match s.as_str() {
            "check" if a.inputs.is_empty() => a.check = true,
            "-h" | "--help" | "/?" => a.help = true,
            "-V" | "--version" => a.version = true,
            "--out" | "-o" => a.out_dir = Some(PathBuf::from(value(&mut it, s)?)),
            "--skip-existing" => a.skip_existing = true,
            "--overwrite" => a.skip_existing = false,
            "--quality" => {
                a.quality = match value(&mut it, s)?.to_lowercase().as_str() {
                    "text" | "vector" => Quality::Text,
                    "image" | "raster" => Quality::Image,
                    x => return Err(format!("--quality는 text 또는 image입니다: {x}")),
                }
            }
            "--dpi" => {
                let v = value(&mut it, s)?;
                a.dpi = v.parse().ok().filter(|d| (72..=600).contains(d)).ok_or(format!("--dpi는 72~600 사이 숫자입니다: {v}"))?;
            }
            "--merge" => a.merge = Some(PathBuf::from(value(&mut it, s)?)),
            "--no-bookmarks" => a.bookmarks = false,
            "--duplex" => a.duplex = true,
            "--distribution" => {
                a.allow_distribution = match value(&mut it, s)?.to_lowercase().as_str() {
                    "allow" => true,
                    "skip" => false,
                    x => return Err(format!("--distribution은 skip 또는 allow입니다: {x}")),
                }
            }
            "--fonts" => {
                a.subst_fonts = match value(&mut it, s)?.to_lowercase().as_str() {
                    "subst" => true,
                    "system" => false,
                    x => return Err(format!("--fonts는 subst 또는 system입니다: {x}")),
                }
            }
            "--json" => a.json = true,
            "--timeout" => {
                let v = value(&mut it, s)?;
                a.timeout_secs = v.parse().ok().filter(|t| *t >= 10).ok_or(format!("--timeout은 10 이상 숫자(초)입니다: {v}"))?;
            }
            "--show-window" => a.show_window = true,
            "--list" => {
                let f = value(&mut it, s)?;
                let text = std::fs::read_to_string(&f).map_err(|e| format!("--list 파일을 읽지 못했습니다: {f} ({e})"))?;
                a.inputs.extend(text.trim_start_matches('\u{feff}').lines().map(str::trim).filter(|l| !l.is_empty()).map(PathBuf::from));
            }
            x if x.starts_with("--") => return Err(format!("모르는 옵션: {x}")),
            x => a.inputs.push(PathBuf::from(x)),
        }
    }
    if let Some(m) = &a.merge {
        if !m.extension().map(|e| e.eq_ignore_ascii_case("pdf")).unwrap_or(false) {
            return Err(format!("--merge 파일 이름은 .pdf로 끝나야 합니다: {}", m.display()));
        }
    }
    Ok(a)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn s(v: &[&str]) -> Vec<String> {
        v.iter().map(|x| x.to_string()).collect()
    }

    #[test]
    fn defaults_and_options() {
        let a = parse(&s(&["a.hwp"])).unwrap();
        assert_eq!(a.quality, Quality::Text);
        assert_eq!(a.dpi, 200);
        assert!(!a.skip_existing && a.bookmarks && !a.allow_distribution && !a.json && a.subst_fonts);
        assert!(!parse(&["--fonts".into(), "system".into(), "a.hwp".into()]).unwrap().subst_fonts);
        let a = parse(&s(&[
            "--out", "D:/PDF", "--skip-existing", "--quality", "image", "--dpi", "300", "--merge", "모음.pdf", "--no-bookmarks",
            "--duplex", "--distribution", "allow", "--json", "--timeout", "60", "폴더", "b.hwpx",
        ]))
        .unwrap();
        assert_eq!(a.out_dir, Some(PathBuf::from("D:/PDF")));
        assert_eq!(a.quality, Quality::Image);
        assert_eq!(a.dpi, 300);
        assert_eq!(a.merge, Some(PathBuf::from("모음.pdf")));
        assert!(a.skip_existing && !a.bookmarks && a.duplex && a.allow_distribution && a.json);
        assert_eq!(a.timeout_secs, 60);
        assert_eq!(a.inputs.len(), 2);
    }

    #[test]
    fn list_file() {
        let f = std::env::temp_dir().join(format!("odc-list-{}.txt", std::process::id()));
        std::fs::write(&f, "\u{feff}C:/가.hwp\r\n\r\n  D:/나 폴더  \n").unwrap();
        let a = parse(&s(&["--list", f.to_str().unwrap(), "다.hwpx"])).unwrap();
        assert_eq!(a.inputs, vec![PathBuf::from("C:/가.hwp"), PathBuf::from("D:/나 폴더"), PathBuf::from("다.hwpx")]);
        std::fs::remove_file(f).ok();
        assert!(parse(&s(&["--list", "/없는/목록.txt"])).is_err());
    }

    #[test]
    fn check_only_first() {
        assert!(parse(&s(&["check"])).unwrap().check);
        assert!(!parse(&s(&["a.hwp", "check"])).unwrap().check);
    }

    #[test]
    fn errors() {
        for bad in [&["--bad"][..], &["--out"], &["--quality", "jpg"], &["--dpi", "5"], &["--merge", "a.txt"], &["--distribution", "x"], &["--fonts", "x"], &["--timeout", "1"]] {
            assert!(parse(&s(bad)).is_err(), "{bad:?}");
        }
    }
}
