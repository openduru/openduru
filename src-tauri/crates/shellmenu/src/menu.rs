//! 고른 파일에 무엇을 보일지. 파일은 열어 보지 않고 이름만 본다.
//! 항목과 확장자는 앱이 레지스트리에 적어 둔 것을 쓴다(src-tauri/src/shell/plan.rs의 modern).

#[derive(Default, Debug, Clone, PartialEq)]
pub struct Menu {
    pub exe: String,
    pub name: String,
    /// 묶음 → 확장자
    exts: Vec<(&'static str, Vec<String>)>,
    /// 묶음 → (일, 보일 글)
    items: Vec<(&'static str, Vec<(String, String)>)>,
}
/// plan.rs의 SETS와 같다
pub const SETS: [&str; 6] = ["media", "doc", "pdf", "archive", "file", "folder"];

impl Menu {
    /// read: 레지스트리 값 이름 → 글
    pub fn load(read: impl Fn(&str) -> Option<String>) -> Option<Menu> {
        let exe = read("exe").filter(|e| !e.is_empty())?;
        let exts = SETS.map(|s| (s, read(&format!("e.{s}")).unwrap_or_default().split(' ').filter(|x| !x.is_empty()).map(String::from).collect()));
        let items = SETS.map(|s| (s, read(&format!("m.{s}")).unwrap_or_default().split('|').filter_map(|l| l.split_once('=')).map(|(a, b)| (a.into(), b.into())).collect()));
        Some(Menu { exe, name: read("name").unwrap_or_else(|| "OpenDuru".into()), exts: exts.into(), items: items.into() })
    }
    fn has(&self, set: &str, ext: &str) -> bool {
        self.exts.iter().any(|(s, l)| *s == set && l.iter().any(|x| x == ext))
    }
    /// picked: (이름, 폴더인가)
    pub fn of(&self, picked: &[(String, bool)]) -> &[(String, String)] {
        let all = |sets: &[&str]| picked.iter().all(|(n, _)| ext(n).is_some_and(|e| sets.iter().any(|s| self.has(s, &e))));
        let set = match picked {
            [] => return &[],
            _ if picked.iter().any(|p| p.1) => "folder",
            _ if all(&["archive"]) => "archive",
            _ if all(&["media"]) => "media",
            _ if all(&["pdf"]) => "pdf",
            _ if all(&["pdf", "doc"]) => "doc",
            _ => "file",
        };
        self.items.iter().find(|i| i.0 == set).map_or(&[], |i| &i.1)
    }
}
fn ext(name: &str) -> Option<String> {
    let name = name.rsplit(['\\', '/']).next()?;
    name.rsplit_once('.').map(|(_, e)| e.to_lowercase())
}

/// 앱을 부를 명령줄. 길면 나눈다(앱이 다시 모은다: shell/gather.rs)
pub fn lines(exe: &str, id: &str, paths: &[String]) -> Vec<String> {
    let head = if id == "open" { format!("\"{exe}\"") } else { format!("\"{exe}\" --shell-job {id}") };
    let (mut out, mut now) = (Vec::new(), head.clone());
    for p in paths.iter().filter(|p| !p.contains('"')) {
        // 끝의 역슬래시는 따옴표를 지운다(드라이브의 맨 위)
        let p = if p.ends_with('\\') { format!("{p}\\") } else { p.clone() };
        if now.encode_utf16().count() + p.encode_utf16().count() > 30_000 {
            out.push(std::mem::replace(&mut now, head.clone()));
        }
        now += &format!(" \"{p}\"");
    }
    if now != head {
        out.push(now);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    fn menu() -> Menu {
        Menu::load(|k| {
            Some(match k {
                "exe" => r"C:\a b\openduru.exe",
                "name" => "두루두루",
                "e.archive" => "zip 7z",
                "e.media" => "mp4 mp3",
                "e.pdf" => "hwp hwpx",
                "e.doc" => "docx",
                "m.archive" => "here=여기에 풀기|hash=체크섬 보기",
                "m.media" => "play=두루두루로 재생|add=재생 목록에 추가",
                "m.pdf" => "view=두루두루로 열기|pdf=PDF로 변환",
                "m.doc" => "view=두루두루로 열기",
                "m.file" => "zip=ZIP으로 압축하기",
                "m.folder" => "pack=두루두루로 압축하기…",
                _ => return None,
            }
            .into())
        })
        .unwrap()
    }
    #[test]
    fn picks_by_name_only() {
        let m = menu();
        let first = |l: &[(&str, bool)]| m.of(&l.iter().map(|(n, d)| (n.to_string(), *d)).collect::<Vec<_>>()).iter().map(|i| i.0.clone()).collect::<Vec<_>>().join();
        assert_eq!(first(&[(r"C:\가.ZIP", false)]), "here,hash".replace(',', ""));
        assert_eq!(first(&[("a.mp4", false), ("b.mp3", false)]), "playadd");
        assert_eq!(first(&[("a.hwp", false)]), "viewpdf");
        assert_eq!(first(&[("a.hwp", false), ("b.docx", false)]), "view", "PDF로 못 바꾸는 것이 섞이면 열기만");
        assert_eq!(first(&[("a.mp4", false), ("b.zip", false)]), "zip");
        assert_eq!(first(&[("없음", false)]), "zip");
        assert_eq!(first(&[("폴더.zip", true)]), "pack");
        assert_eq!(first(&[]), "");
    }
    trait Join {
        fn join(self) -> String;
    }
    impl Join for Vec<String> {
        fn join(self) -> String {
            self.concat()
        }
    }
    #[test]
    fn nothing_without_the_app() {
        assert!(Menu::load(|_| None).is_none());
    }
    #[test]
    fn writes_command_lines() {
        assert_eq!(lines("d.exe", "zip", &[r"C:\가 나\".into(), "b".into()]), [r#""d.exe" --shell-job zip "C:\가 나\\" "b""#]);
        assert_eq!(lines("d.exe", "open", &["a".into()]), [r#""d.exe" "a""#]);
        let many: Vec<String> = (0..900).map(|i| format!("{i:0100}")).collect();
        let l = lines("d.exe", "zip", &many);
        assert!(l.len() == 4 && l.iter().all(|x| x.len() < 32_000 && x.starts_with("\"d.exe\" --shell-job zip \"")) && l.iter().map(|x| x.matches(" \"").count()).sum::<usize>() == 900);
    }
}
