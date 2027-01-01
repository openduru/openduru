//! 레지스트리에 무엇을 적을지. 형식 목록은 화면과 같은 src/formats.json을 읽는다.
use serde::{Deserialize, Serialize};
use std::sync::OnceLock;

/// 앱 이름(docs/BRAND.md). openduru_pdfconvert::app_name()과 같다. 두 말을 모두 시험하려고 말을 받는다: 한국어 윈도우에서는 두루두루, 다른 말에서는 OpenDuru
pub fn app(ko: bool) -> &'static str {
    if ko { "두루두루" } else { "OpenDuru" }
}
/// 기본 앱 목록에 적는 이름은 말과 상관없이 하나로 둔다(지울 때 찾기 쉽게)
pub const REGISTERED: &str = "OpenDuru";
const CLASSES: &str = r"Software\Classes";
/// 오른쪽 단추 메뉴에 적는 이름의 앞머리. 지울 때 이 앞머리로 찾는다
pub const VERB: &str = "OpenDuru.";

#[derive(Deserialize)]
pub struct Formats {
    groups: Vec<Group>,
}
#[derive(Deserialize)]
struct Group {
    id: String,
    title: String,
    prog: String,
    exts: Vec<Ext>,
}
#[derive(Deserialize)]
struct Ext {
    ext: String,
    /// 같은 그림을 쓰는 확장자(jpeg는 jpg 그림)
    art: Option<String>,
    prog: Option<String>,
    name: String,
    #[serde(default = "yes")]
    link: bool,
}
fn yes() -> bool {
    true
}
pub fn formats() -> &'static Formats {
    static F: OnceLock<Formats> = OnceLock::new();
    F.get_or_init(|| serde_json::from_str(include_str!("../../../src/formats.json")).expect("formats.json"))
}
/// 두루두루가 여는 확장자 모두
pub fn all_exts() -> impl Iterator<Item = &'static str> {
    formats().groups.iter().flat_map(|g| g.exts.iter().map(|e| e.ext.as_str()))
}
pub fn archive_exts() -> impl Iterator<Item = &'static str> {
    formats().groups.iter().filter(|g| g.id == "archive").flat_map(|g| g.exts.iter().map(|e| e.ext.as_str()))
}
/// 확장자마다 등록 이름(ProgID)을 따로 둔다. 탐색기의 그림은 등록 이름에 하나씩이라, 7Z에 ZIP 그림이 나오지 않게 하려면 나눠야 한다
fn prog_of(g: &Group, e: &Ext) -> String {
    e.prog.clone().unwrap_or_else(|| format!("{}.{}", g.prog, e.ext))
}
/// 등록 이름(ProgID) → 지울 때 쓴다. HWP·HWPX·PDF는 설치 프로그램이 만들고 지운다
pub fn prog_ids() -> impl Iterator<Item = String> {
    formats().groups.iter().flat_map(|g| std::iter::once(g.prog.clone()).chain(g.exts.iter().filter(|e| e.prog.is_none()).map(move |e| prog_of(g, e))))
}

/// 화면의 설정에서 온다. 파일이 없거나 모르는 값이면 처음 값
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
#[serde(default)]
pub struct Config {
    /// 탐색기에 연결할 확장자. 없으면 형식 목록의 처음 값
    pub exts: Option<Vec<String>>,
    /// 압축 기능을 쓰는가. 끄면 메뉴도 없다
    pub archive: bool,
    /// 오른쪽 단추 메뉴를 쓰는가
    pub menu: bool,
    /// 메뉴를 '두루두루' 하나로 묶는가
    pub group: bool,
    /// 보일 항목(ITEMS의 이름)
    pub items: Vec<String>,
    /// 압축 파일을 두 번 누르면 알아서 푸는가(아니면 연다)
    pub unpack: bool,
}
impl Default for Config {
    fn default() -> Self {
        Config { exts: None, archive: true, menu: true, group: false, items: ITEMS.iter().filter(|i| i.base).map(|i| i.id.into()).collect(), unpack: false }
    }
}

#[derive(PartialEq, Clone, Copy)]
enum On {
    Archive,
    /// 압축 파일이 아닌 파일과 폴더
    Other,
    /// 폴더를 뺀 모든 파일
    File,
    /// 영상과 소리
    Media,
    Doc,
    /// PDF로 바꿀 수 있는 문서
    ToPdf,
}
impl On {
    /// 압축 기능을 끄면 함께 사라지는 것
    fn packs(self) -> bool {
        matches!(self, On::Archive | On::Other | On::File)
    }
}
struct Item {
    id: &'static str,
    title: [&'static str; 2],
    on: On,
    base: bool,
}
/// 메뉴에 나오는 차례. id는 src/archive/job.js가 받는 일의 이름이다
const ITEMS: [Item; 14] = [
    Item { id: "here", title: ["여기에 풀기", "Extract here"], on: On::Archive, base: true },
    Item { id: "folder", title: ["파일 이름 폴더에 풀기", "Extract to a folder named after the file"], on: On::Archive, base: true },
    Item { id: "smart", title: ["필요할 때만 새 폴더에 풀기", "Extract (choose folder automatically)"], on: On::Archive, base: false },
    Item { id: "unpack", title: ["두루두루로 풀기…", "Extract with OpenDuru…"], on: On::Archive, base: true },
    Item { id: "test", title: ["압축 파일 검사", "Test archive"], on: On::Archive, base: false },
    Item { id: "zip", title: ["ZIP으로 압축하기", "Compress to ZIP"], on: On::Other, base: true },
    Item { id: "each", title: ["하나씩 따로 압축하기", "Compress each one separately"], on: On::Other, base: false },
    Item { id: "pack", title: ["두루두루로 압축하기…", "Compress with OpenDuru…"], on: On::Other, base: true },
    Item { id: "open", title: ["두루두루로 열기", "Open with OpenDuru"], on: On::Archive, base: false },
    Item { id: "hash", title: ["체크섬 보기", "Show checksums"], on: On::File, base: true },
    Item { id: "play", title: ["두루두루로 재생", "Play with OpenDuru"], on: On::Media, base: true },
    Item { id: "add", title: ["재생 목록에 추가", "Add to playlist"], on: On::Media, base: true },
    Item { id: "view", title: ["두루두루로 열기", "Open with OpenDuru"], on: On::Doc, base: true },
    Item { id: "pdf", title: ["PDF로 변환", "Convert to PDF"], on: On::ToPdf, base: true },
];
/// 앱이 맡는 일. 작은 창을 띄우지 않고 켜 둔 앱에 넘긴다 → 앱을 부를 때 앞에 적는 것
pub fn app_job(id: &str) -> Option<&'static str> {
    match id {
        "play" | "view" => Some(""),
        "add" => Some("--add"),
        "pdf" => Some("--convert"),
        _ => None,
    }
}
/// 묶음에서 탐색기에 연결한 확장자
fn linked<'a>(c: &'a Config, groups: &'a [&str]) -> impl Iterator<Item = &'static str> + 'a {
    let on = |e: &Ext| c.exts.as_ref().map_or(e.link, |l| l.iter().any(|x| *x == e.ext));
    formats().groups.iter().filter(|g| groups.contains(&g.id.as_str())).flat_map(|g| g.exts.iter()).filter(move |e| on(e)).map(|e| e.ext.as_str())
}
const MEDIA: [&str; 2] = ["video", "sound"];
const DOCS: [&str; 6] = ["hangul", "pdf", "word", "slides", "sheet", "text"];
const TO_PDF: [&str; 3] = ["hwp", "hwpx", "odt"];
pub fn is_job(id: &str) -> bool {
    ITEMS.iter().any(|i| i.id == id && i.id != "open")
}

/// 적을 값 하나. name이 비면 그 자리의 기본값
#[derive(Debug, Clone, PartialEq)]
pub struct Put {
    pub key: String,
    pub name: &'static str,
    pub value: String,
}

struct Out(Vec<Put>);
impl Out {
    fn put(&mut self, key: &str, name: &'static str, value: impl Into<String>) {
        self.0.push(Put { key: key.into(), name, value: value.into() });
    }
}

/// tauri.conf.json의 identifier. 설치 프로그램이 바로 가기에 적는 이름과 같다
const APP_ID: &str = "com.openduru.app";

/// fresh: 윈도우 11의 새 메뉴 꾸러미가 켜져 있다. 그러면 옛 메뉴는 적지 않는다(두 번 나오지 않게)
pub fn plan(c: &Config, exe: &str, ko: bool, fresh: bool) -> Vec<Put> {
    let mut o = Out(Vec::new());
    let open = format!("\"{exe}\" \"%1\"");
    let caps = r"Software\OpenDuru\Capabilities";
    for g in &formats().groups {
        let on = |e: &&Ext| match &c.exts {
            Some(list) => list.iter().any(|x| *x == e.ext),
            None => e.link,
        };
        let exts: Vec<&Ext> = g.exts.iter().filter(on).filter(|_| g.id != "archive" || c.archive).collect();
        // 0.6.0-5까지는 묶음마다 이름이 하나였다. 그 이름을 기본 앱으로 골라 둔 분의 파일이 계속 열리게 함께 적는다
        let old = exts.iter().any(|e| e.prog.is_none()).then(|| (g.prog.clone(), g.title.as_str(), format!("{exe},0")));
        let each = exts.iter().filter(|e| e.prog.is_none()).map(|e| (prog_of(g, e), e.name.as_str(), format!("\"{}\",0", icon_file(exe, e.art.as_deref().unwrap_or(&e.ext)))));
        for (prog, title, art) in old.into_iter().chain(each) {
            let key = format!(r"{CLASSES}\{prog}");
            o.put(&key, "", title);
            o.put(&key, "AppUserModelID", APP_ID); // 이것이 있어야 작업 표시줄의 최근 문서에 나온다(recent.rs)
            o.put(&format!(r"{key}\DefaultIcon"), "", art);
            let cmd = if g.id == "archive" && c.unpack { format!("\"{exe}\" --shell-job smart \"%1\"") } else { open.clone() };
            o.put(&format!(r"{key}\shell\open"), "", if ko { "두루두루로 열기" } else { "Open with OpenDuru" });
            o.put(&format!(r"{key}\shell\open\command"), "", cmd);
        }
        for e in exts {
            let prog = &prog_of(g, e);
            o.put(&format!(r"{CLASSES}\.{}\OpenWithProgids", e.ext), leak(prog), "");
            o.put(&format!(r"{caps}\FileAssociations"), leak(&format!(".{}", e.ext)), prog);
        }
    }
    o.put(caps, "ApplicationName", app(ko));
    o.put(caps, "ApplicationDescription", if ko { "오픈소스 파일 오프너" } else { "Open-source File Opener" });
    o.put(caps, "ApplicationIcon", format!("{exe},0"));
    o.put(r"Software\RegisteredApplications", REGISTERED, caps);
    if c.menu {
        modern(&mut o, c, exe, ko);
        if !fresh {
            menus(&mut o, c, exe, ko);
        }
    }
    o.0
}

/// 새 메뉴 부품(crates/shellmenu)이 읽는 것. 꾸러미를 나중에 켜도 바로 보이게 늘 적어 둔다
pub const MODERN: &str = r"Software\OpenDuru\Menu";
fn modern(o: &mut Out, c: &Config, exe: &str, ko: bool) {
    let (packs, docs) = ([On::Other, On::File], linked(c, &DOCS).collect::<Vec<_>>());
    let pick = |own: &[On], packs: &[On]| {
        let on = |l: &[On], pack: bool| ITEMS.iter().filter(|i| l.contains(&i.on) && (c.archive || !i.on.packs()) && i.on.packs() == pack && c.items.iter().any(|x| x == i.id)).map(|i| format!("{}={}", i.id, i.title[!ko as usize])).collect::<Vec<_>>();
        [on(own, false), on(own, true), on(packs, true)].concat().join("|")
    };
    let (pdf, doc): (Vec<&str>, Vec<&str>) = docs.iter().partition(|e| TO_PDF.contains(e));
    o.put(MODERN, "exe", exe);
    o.put(MODERN, "name", app(ko));
    o.put(MODERN, "e.archive", archive_exts().collect::<Vec<_>>().join(" "));
    o.put(MODERN, "e.media", linked(c, &MEDIA).collect::<Vec<_>>().join(" "));
    o.put(MODERN, "e.pdf", pdf.join(" "));
    o.put(MODERN, "e.doc", doc.join(" "));
    o.put(MODERN, "m.archive", pick(&[On::Archive, On::File], &[]));
    o.put(MODERN, "m.media", pick(&[On::Media], &packs));
    o.put(MODERN, "m.pdf", pick(&[On::Doc, On::ToPdf], &packs));
    o.put(MODERN, "m.doc", pick(&[On::Doc], &packs));
    o.put(MODERN, "m.file", pick(&[], &packs));
    o.put(MODERN, "m.folder", pick(&[], &[On::Other]));
}

fn menus(o: &mut Out, c: &Config, exe: &str, ko: bool) {
    let zips: Vec<&str> = archive_exts().filter(|e| *e != "gz" && *e != "001").chain(["gz", "001"]).collect();
    // 압축 파일에는 '압축하기'를 보이지 않는다. 모든 파일의 메뉴에서 압축 파일을 뺀다
    let others = zips.iter().map(|e| format!("System.FileExtension:<>\".{e}\"")).collect::<Vec<_>>().join(" AND ");
    let by = |exts: Vec<&str>| exts.iter().map(|e| format!(r"SystemFileAssociations\.{e}")).collect::<Vec<_>>();
    // 하나로 묶으면 확장자에 적은 것이 모든 파일의 것을 가리므로, 압축하기도 함께 넣는다
    let (media, doc, pdf): (&[On], &[On], &[On]) = if c.group {
        (&[On::Media, On::Other, On::File], &[On::Doc, On::Other, On::File], &[On::Doc, On::ToPdf, On::Other, On::File])
    } else {
        (&[On::Media], &[On::Doc], &[On::Doc, On::ToPdf])
    };
    let sets: [(&str, Vec<String>, &[On], Option<&str>); 6] = [
        ("media", by(linked(c, &MEDIA).collect()), media, None),
        ("doc", by(linked(c, &DOCS).filter(|e| !TO_PDF.contains(e)).collect()), doc, None),
        ("pdf", by(linked(c, &DOCS).filter(|e| TO_PDF.contains(e)).collect()), pdf, None),
        ("archive", zips.iter().map(|e| format!(r"SystemFileAssociations\.{e}")).collect(), &[On::Archive, On::File], None),
        ("file", vec!["*".into()], &[On::Other, On::File], Some(&others)),
        ("folder", vec!["Directory".into()], &[On::Other], None),
    ];
    for (set, places, kinds, only) in sets {
        let items: Vec<(usize, &Item)> = ITEMS.iter().enumerate().filter(|(_, i)| kinds.contains(&i.on) && (c.archive || !i.on.packs()) && c.items.iter().any(|x| x == i.id)).collect();
        if items.is_empty() {
            continue;
        }
        let mut items = items;
        if c.group && matches!(set, "media" | "doc" | "pdf") {
            items.sort_by_key(|(_, i)| i.on.packs()); // 그 파일의 일이 먼저
        }
        // 탐색기는 이름 차례로 보이므로 앞에 번호를 붙인다
        let verb = |o: &mut Out, at: &str, n: usize, i: &Item, icon: bool| {
            let n = char::from_digit(n as u32, 36).unwrap_or('z');
            let key = format!(r"{at}\shell\{VERB}{n}{}", i.id);
            o.put(&key, "MUIVerb", i.title[!ko as usize]);
            if icon {
                o.put(&key, "Icon", format!("{exe},0"));
            }
            o.put(&key, "MultiSelectModel", "Player");
            if let Some(only) = only.filter(|_| icon) {
                o.put(&key, "AppliesTo", only);
            }
            let job = if i.id == "open" { String::new() } else { format!("--shell-job {} ", i.id) };
            o.put(&format!(r"{key}\command"), "", format!("\"{exe}\" {job}\"%1\""));
        };
        if c.group {
            let own = format!("{VERB}menu.{set}");
            for p in &places {
                let key = format!(r"{CLASSES}\{p}\shell\{VERB}menu");
                o.put(&key, "MUIVerb", app(ko));
                o.put(&key, "Icon", format!("{exe},0"));
                o.put(&key, "MultiSelectModel", "Player");
                if let Some(only) = only {
                    o.put(&key, "AppliesTo", only);
                }
                o.put(&key, "ExtendedSubCommandsKey", &own);
            }
            for (n, (_, i)) in items.iter().enumerate() {
                verb(o, &format!(r"{CLASSES}\{own}"), n, i, false);
            }
        } else {
            for p in &places {
                for (n, i) in &items {
                    verb(o, &format!(r"{CLASSES}\{p}"), *n, i, true);
                }
            }
        }
    }
}

/// 설치 프로그램이 둔 파일 그림. 이름에 버전이 든다(src-tauri/nsis/hooks.nsh)
fn icon_file(exe: &str, kind: &str) -> String {
    let dir = exe.rfind(['\\', '/']).map_or("", |i| &exe[..=i]);
    format!("{dir}openduru-{kind}-{}.ico", env!("CARGO_PKG_VERSION"))
}
/// 값의 이름은 몇십 개뿐이고 한 번 적고 끝난다
fn leak(s: &str) -> &'static str {
    Box::leak(s.to_string().into_boxed_str())
}

/// 하나로 묶은 메뉴의 이름
pub const SETS: [&str; 6] = ["media", "doc", "pdf", "archive", "file", "folder"];
/// 메뉴를 적을 수 있는 자리 모두(지울 때 본다)
pub fn menu_places() -> Vec<String> {
    all_exts().map(|e| format!(r"{CLASSES}\SystemFileAssociations\.{e}\shell")).chain([format!(r"{CLASSES}\*\shell"), format!(r"{CLASSES}\Directory\shell")]).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    const EXE: &str = r"C:\Users\a b\AppData\Local\OpenDuru\openduru.exe";
    fn find<'a>(p: &'a [Put], key: &str, name: &str) -> Option<&'a str> {
        p.iter().find(|x| x.key == format!(r"Software\Classes\{key}") && x.name == name).map(|x| x.value.as_str())
    }

    #[test]
    fn links_without_taking_over() {
        let p = plan(&Config::default(), EXE, true, false);
        assert_eq!(find(&p, r".egg\OpenWithProgids", "OpenDuru.archive.egg"), Some(""));
        assert!(find(&p, r"OpenDuru.archive.7z\DefaultIcon", "").unwrap().contains("openduru-7z-") && find(&p, r"OpenDuru.photo.jpeg\DefaultIcon", "").unwrap().contains("openduru-jpg-"), "확장자마다 제 그림");
        assert_eq!(find(&p, r".hwp\OpenWithProgids", "HWP"), Some(""));
        assert_eq!(find(&p, r"OpenDuru.archive\shell\open\command", ""), Some(format!("\"{EXE}\" \"%1\"").as_str()));
        assert!(find(&p, r".txt\OpenWithProgids", "OpenDuru.text.txt").is_none(), "처음에는 연결하지 않는 형식");
        // 확장자의 기본값이나 사용자가 고른 기본 앱(UserChoice)은 건드리지 않는다
        for x in &p {
            let l = x.key.to_lowercase();
            assert!(!l.contains("userchoice") && !(x.name.is_empty() && l.starts_with(r"software\classes\.") && l.matches('\\').count() == 2), "{}", x.key);
        }
        let q = plan(&Config { exts: Some(vec!["zip".into()]), unpack: true, ..Config::default() }, EXE, true, false);
        assert!(find(&q, r".egg\OpenWithProgids", "OpenDuru.archive.egg").is_none() && find(&q, r".docx\OpenWithProgids", "OpenDuru.docx.docx").is_none());
        assert_eq!(find(&q, r"OpenDuru.archive\shell\open\command", ""), Some(format!("\"{EXE}\" --shell-job smart \"%1\"").as_str()));
    }

    #[test]
    fn menus_for_files_folders_and_archives() {
        let p = plan(&Config::default(), EXE, true, false);
        assert_eq!(find(&p, r"SystemFileAssociations\.7z\shell\OpenDuru.0here", "MUIVerb"), Some("여기에 풀기"));
        assert_eq!(find(&p, r"SystemFileAssociations\.7z\shell\OpenDuru.0here\command", ""), Some(format!("\"{EXE}\" --shell-job here \"%1\"").as_str()));
        assert_eq!(find(&p, r"Directory\shell\OpenDuru.5zip", "MUIVerb"), Some("ZIP으로 압축하기"));
        assert!(find(&p, r"*\shell\OpenDuru.5zip", "AppliesTo").unwrap().contains(r#"System.FileExtension:<>".zip""#));
        assert!(find(&p, r"SystemFileAssociations\.7z\shell\OpenDuru.2smart", "MUIVerb").is_none(), "고르지 않은 것");
        assert!(find(&p, r"Directory\shell\OpenDuru.9hash", "MUIVerb").is_none(), "폴더에는 체크섬이 없다");
        let g = plan(&Config { group: true, ..Config::default() }, EXE, true, false);
        assert_eq!(find(&g, r"SystemFileAssociations\.zip\shell\OpenDuru.menu", "ExtendedSubCommandsKey"), Some("OpenDuru.menu.archive"));
        assert_eq!(find(&g, r"OpenDuru.menu.archive\shell\OpenDuru.0here", "MUIVerb"), Some("여기에 풀기"));
        for c in [Config { menu: false, ..Config::default() }, Config { archive: false, items: vec!["zip".into(), "here".into(), "hash".into()], ..Config::default() }, Config { items: vec![], ..Config::default() }] {
            assert!(!plan(&c, EXE, true, false).iter().any(|x| x.key.contains(r"\shell\OpenDuru.")));
        }
        assert!(!plan(&Config { archive: false, ..Config::default() }, EXE, true, false).iter().any(|x| x.key.contains(".zip")));
    }

    #[test]
    fn menus_for_media_and_documents() {
        let p = plan(&Config::default(), EXE, true, false);
        assert_eq!(find(&p, r"SystemFileAssociations\.mp4\shell\OpenDuru.aplay\command", ""), Some(format!("\"{EXE}\" --shell-job play \"%1\"").as_str()));
        assert_eq!(find(&p, r"SystemFileAssociations\.wma\shell\OpenDuru.badd", "MUIVerb"), Some("재생 목록에 추가"));
        assert_eq!(find(&p, r"SystemFileAssociations\.hwpx\shell\OpenDuru.dpdf", "MUIVerb"), Some("PDF로 변환"));
        assert!(find(&p, r"SystemFileAssociations\.docx\shell\OpenDuru.cview", "MUIVerb").is_some() && find(&p, r"SystemFileAssociations\.docx\shell\OpenDuru.dpdf", "MUIVerb").is_none());
        assert!(find(&p, r"SystemFileAssociations\.txt\shell\OpenDuru.cview", "MUIVerb").is_none(), "연결하지 않은 형식");
        let q = plan(&Config { archive: false, ..Config::default() }, EXE, true, false);
        assert!(find(&q, r"SystemFileAssociations\.mp4\shell\OpenDuru.aplay", "MUIVerb").is_some(), "압축을 꺼도 재생 메뉴는 남는다");
        let g = plan(&Config { group: true, ..Config::default() }, EXE, true, false);
        assert_eq!(find(&g, r"OpenDuru.menu.media\shell\OpenDuru.0play", "MUIVerb"), Some("두루두루로 재생"));
        assert!(g.iter().any(|x| x.key.contains(r"OpenDuru.menu.media\shell") && x.value == "ZIP으로 압축하기"), "묶어도 압축하기가 사라지지 않는다");
        assert!(g.iter().filter_map(|x| x.key.split("OpenDuru.menu.").nth(1)).all(|k| SETS.contains(&k.split('\\').next().unwrap())));
    }

    #[test]
    fn the_new_menu_replaces_the_old_one() {
        let p = plan(&Config::default(), EXE, true, true);
        let v = |n: &str| p.iter().find(|x| x.key == MODERN && x.name == n).map(|x| x.value.clone()).unwrap();
        assert!(!p.iter().any(|x| x.key.contains(r"\shell\OpenDuru.")), "옛 메뉴는 적지 않는다");
        assert!(find(&p, r".hwpx\OpenWithProgids", "HWPX").is_some(), "연결은 그대로다");
        assert_eq!(v("m.archive"), "here=여기에 풀기|folder=파일 이름 폴더에 풀기|unpack=두루두루로 풀기…|hash=체크섬 보기");
        assert_eq!(v("m.pdf"), "view=두루두루로 열기|pdf=PDF로 변환|zip=ZIP으로 압축하기|pack=두루두루로 압축하기…|hash=체크섬 보기");
        assert!(v("m.media").starts_with("play=두루두루로 재생|add=") && v("m.folder") == "zip=ZIP으로 압축하기|pack=두루두루로 압축하기…");
        assert!(v("e.pdf") == "hwp hwpx odt" && v("e.doc").contains("docx") && v("e.media").contains("wma"));
        assert!(!plan(&Config { menu: false, ..Config::default() }, EXE, true, true).iter().any(|x| x.key == MODERN), "메뉴를 끄면 새 메뉴도 비운다");
        assert!(ITEMS.iter().all(|i| i.title.iter().all(|t| !t.contains(['|', '=']))));
    }

    #[test]
    fn everything_written_can_be_found_again() {
        for c in [Config::default(), Config { group: true, exts: Some(all_exts().map(String::from).collect()), items: ITEMS.iter().map(|i| i.id.into()).collect(), ..Config::default() }] {
            for x in plan(&c, EXE, true, false) {
                let k = &x.key;
                let ours = menu_places().iter().any(|m| k.starts_with(&format!(r"{m}\{VERB}")))
                    || prog_ids().any(|p| k.starts_with(&format!(r"{CLASSES}\{p}")))
                    || k.starts_with(&format!(r"{CLASSES}\{VERB}menu."))
                    || k == MODERN
                    || k.starts_with(r"Software\OpenDuru\Capabilities")
                    || k == r"Software\RegisteredApplications"
                    || k.ends_with(r"\OpenWithProgids");
                assert!(ours, "{k}");
            }
        }
    }

    #[test]
    fn recent_documents_know_the_app() {
        assert!(include_str!("../../tauri.conf.json").contains(&format!("\"identifier\": \"{APP_ID}\"")));
        assert_eq!(find(&plan(&Config::default(), EXE, true, false), r"OpenDuru.archive.egg", "AppUserModelID"), Some(APP_ID));
    }

    #[test]
    fn speaks_the_language_of_windows() {
        let p = plan(&Config::default(), EXE, false, false);
        assert!(p.iter().filter(|x| x.name == "MUIVerb" || x.name.starts_with("Application")).all(|x| x.value.is_ascii() || x.value.contains('…')), "한국어가 남았다");
    }

    #[test]
    fn old_or_odd_settings_still_read() {
        assert_eq!(serde_json::from_str::<Config>("{}").unwrap(), Config::default());
        assert!(serde_json::from_str::<Config>(r#"{"menu":false,"나중":1}"#).unwrap().items.len() > 3);
    }
}
