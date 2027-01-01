//! 오픈두루 워드(DOCX) 엔진. rdocx로 DOCX를 읽고 쪽을 배치해 PDF로 내보낸다.
//! 글꼴은 (1) 문서에 넣은 글꼴 (2) `installed` 폴더에 깔린 글꼴 (3) 짝 표(font-map.json, 오픈두루 대체 글꼴 짝 표)
//! (4) 글꼴 폴더의 글꼴 (5) rdocx에 든 무료 글꼴 순서로 쓴다. 윈도우 앱은 (2)에 윈도우 글꼴 폴더를 준다.
//! (2)를 비우면 PC마다 결과가 같다(비교 시험의 기준).
//!
//! 명령줄은 main.rs(odocx), 앱은 src-tauri/src/docx.rs가 부른다.
#[cfg(windows)]
#[global_allocator]
static ALLOC: mimalloc::MiMalloc = mimalloc::MiMalloc;

mod textmap;
pub use textmap::{text_map, TextMap};
pub mod edit;
pub mod session;
mod crop; // OPENDURU PATCH 0036
mod eqfield; // OPENDURU PATCH 0098
mod fx;
mod geometry;
mod gif;
mod glyphs;
mod hidden; // OPENDURU PATCH 0070
mod installed;
mod mathfix; // OPENDURU PATCH 0069
mod normalize;
mod smallcaps; // OPENDURU PATCH 0097
mod tblprex;
mod vml;
mod vmlshape;
mod webdiv; // OPENDURU PATCH 0107

use std::collections::{BTreeMap, BTreeSet};
use std::path::PathBuf;

/// 엔진에 든 짝 표(engines/docx/font-map.json)와 워드 글자 폭 표(word-widths.json)
pub const FONT_MAP: &str = include_str!("../font-map.json");
pub const WORD_WIDTHS: &str = include_str!("../word-widths.json");

/// 글꼴 폴더와 짝 표(JSON 글). 표가 빈 글이면 그 표 없이 그린다.
#[derive(Default)]
pub struct Fonts {
    pub dirs: Vec<PathBuf>,
    /// 이 PC에 글꼴이 깔린 폴더. 문서가 부르는 글꼴이 여기 있으면 대체 글꼴 대신 쓴다.
    pub installed: Vec<PathBuf>,
    pub map: String,
    pub subst: String,
    pub widths: String,
    /// 폴더가 없는 곳(안드로이드와 웹의 wasm, engines/word-web)에서 대체 글꼴을 이름으로 받아 오는 길.
    /// 있으면 `dirs` 대신 쓰고, 받아 오는 데 시간이 드니 문서가 부르는 짝만 읽는다.
    pub fetch: Option<fn(&str) -> Option<Vec<u8>>>,
}

impl Fonts {
    /// 대체 글꼴 파일
    fn file(&self, name: &str) -> Option<Vec<u8>> {
        match self.fetch {
            Some(get) => get(name),
            None => find_file(&self.dirs, name).and_then(|p| std::fs::read(p).ok()),
        }
    }
}

pub struct Rendered {
    pub pdf: Vec<u8>,
    pub pages: usize,
    pub fonts_used: Vec<String>,
    pub font_files_not_found: Vec<String>,
    pub diagnostics: Vec<String>,
}

fn load_map(t: &str) -> BTreeMap<String, String> {
    let mut m = BTreeMap::new();
    {
        if let Ok(serde_json::Value::Object(o)) = serde_json::from_str::<serde_json::Value>(t) {
            for (k, v) in o {
                if k.starts_with('_') && !k.starts_with("_한글") { continue; }
                if let Some(s) = v.as_str() { m.insert(k, s.to_string()); }
            }
        }
    }
    m
}

/// font-map.json의 "_줄높이" 표: 문서 글꼴 이름 → 워드가 그 원래 글꼴로 잡는 줄 높이(em, 동아시아 글꼴은
/// 워드가 여기에 30%를 더 얹는다). 워드 PDF 출력만 재서 얻은 값(클린룸).
fn load_line_table(t: &str) -> BTreeMap<String, f64> {
    let mut m = BTreeMap::new();
    {
        if let Ok(serde_json::Value::Object(o)) = serde_json::from_str::<serde_json::Value>(t) {
            if let Some(serde_json::Value::Object(lines)) = o.get("_줄높이") {
                for (k, v) in lines {
                    if let Some(x) = v.as_f64() { m.insert(k.clone(), x); }
                }
            }
        }
    }
    m
}

/// font-map.json의 "_자간두배": {"이름": [...], "앞부분": [...]}.
fn load_double_spacing_fonts(t: &str) -> (Vec<String>, Vec<String>) {
    let mut names = vec![];
    let mut prefixes = vec![];
    {
        if let Ok(serde_json::Value::Object(o)) = serde_json::from_str::<serde_json::Value>(t) {
            if let Some(v) = o.get("_자간두배") {
                let list = |k: &str| -> Vec<String> {
                    v.get(k).and_then(|a| a.as_array()).map(|a| a.iter().filter_map(|x| x.as_str().map(str::to_string)).collect()).unwrap_or_default()
                };
                names = list("이름");
                prefixes = list("앞부분");
            }
        }
    }
    (names, prefixes)
}

/// font-map.json의 "_평균폭" 표: 문서 글꼴 이름 → [보통 평균 폭 em, 굵게 평균 폭 em 또는 null(가짜 굵게)].
/// 워드 출력 PDF에서 장평 글자의 가로 비율 floor(N·w/100)/N을 거꾸로 풀어 잰 값(클린룸).
fn load_average_widths(t: &str) -> std::collections::HashMap<String, (f64, Option<f64>)> {
    let mut m = std::collections::HashMap::new();
    {
        if let Ok(serde_json::Value::Object(o)) = serde_json::from_str::<serde_json::Value>(t) {
            if let Some(serde_json::Value::Object(rows)) = o.get("_평균폭") {
                for (k, v) in rows {
                    if let Some(a) = v.as_array() {
                        if let Some(regular) = a.first().and_then(|x| x.as_f64()) {
                            m.insert(k.clone(), (regular, a.get(1).and_then(|x| x.as_f64())));
                        }
                    }
                }
            }
        }
    }
    m
}

/// 대체 글꼴의 세로 값(hhea·OS/2)을 원래 글꼴의 줄 높이(em)에 맞게 고친 사본. 위아래 비율은 대체 글꼴 것을 따른다.
/// (OPENDURU PATCH 0005: 글자 모양은 그대로 두고 줄 높이만 원래 글꼴처럼)
fn with_line_height(bytes: &[u8], em: f64) -> Option<Vec<u8>> {
    let rd16 = |b: &[u8], o: usize| -> Option<u16> { Some(u16::from_be_bytes([*b.get(o)?, *b.get(o + 1)?])) };
    let num = rd16(bytes, 4)? as usize;
    let mut tables = BTreeMap::new();
    for i in 0..num {
        let r = 12 + 16 * i;
        let tag = bytes.get(r..r + 4)?.to_vec();
        let off = u32::from_be_bytes(bytes.get(r + 8..r + 12)?.try_into().ok()?) as usize;
        tables.insert(tag, off);
    }
    let head = *tables.get(&b"head".to_vec())?;
    let hhea = *tables.get(&b"hhea".to_vec())?;
    let os2 = *tables.get(&b"OS/2".to_vec())?;
    let upem = rd16(bytes, head + 18)? as f64;
    let asc = rd16(bytes, hhea + 4)? as i16 as f64;
    let desc = -(rd16(bytes, hhea + 6)? as i16 as f64);
    if asc <= 0.0 || desc < 0.0 || em <= 0.0 { return None; }
    let total = (em * upem).round();
    let new_asc = (total * asc / (asc + desc)).round();
    let new_desc = total - new_asc;
    if new_asc > i16::MAX as f64 || new_desc > i16::MAX as f64 { return None; }
    let mut b = bytes.to_vec();
    let mut put = |o: usize, v: i16| { b[o..o + 2].copy_from_slice(&v.to_be_bytes()); };
    put(hhea + 4, new_asc as i16);
    put(hhea + 6, -(new_desc as i16));
    put(hhea + 8, 0);
    put(os2 + 68, new_asc as i16);
    put(os2 + 70, -(new_desc as i16));
    put(os2 + 72, 0);
    put(os2 + 74, new_asc as i16); // usWinAscent
    put(os2 + 76, new_desc as i16); // usWinDescent
    Some(b)
}

/// 워드 글자 폭 표(docx/word-widths.json, tools/word-widths.py로 워드 PDF에서 잼): 글꼴 → (한글 음절 폭, 글자별 폭).
struct WidthTable { hangul: Option<f64>, cjk: Option<f64>, chars: BTreeMap<char, f64> }

fn load_widths(t: &str) -> BTreeMap<String, WidthTable> {
    let mut m = BTreeMap::new();
    let Ok(serde_json::Value::Object(o)) = serde_json::from_str::<serde_json::Value>(t) else { return m };
    for (font, v) in o {
        let hangul = v.get("hangul").and_then(|x| x.as_f64());
        // OPENDURU PATCH 0029: 가나·한자·전각 글자 모두 같은 폭인 글꼴(유고딕 등)은 "cjk" 하나로.
        let cjk = v.get("cjk").and_then(|x| x.as_f64());
        let mut chars = BTreeMap::new();
        if let Some(serde_json::Value::Object(w)) = v.get("w") {
            for (k, x) in w {
                let mut it = k.chars();
                if let (Some(c), None, Some(x)) = (it.next(), it.next(), x.as_f64()) { chars.insert(c, x); }
            }
        }
        m.insert(font, WidthTable { hangul, cjk, chars });
    }
    m
}

/// font-map.json의 "_폭" 표: 문서 글꼴 이름 → word-widths.json의 글꼴 키.
fn load_width_keys(t: &str) -> BTreeMap<String, String> {
    let mut m = BTreeMap::new();
    {
        if let Ok(serde_json::Value::Object(o)) = serde_json::from_str::<serde_json::Value>(t) {
            if let Some(serde_json::Value::Object(keys)) = o.get("_폭") {
                for (k, v) in keys { if let Some(s) = v.as_str() { m.insert(k.clone(), s.to_string()); } }
            }
        }
    }
    m
}

/// 대체 글꼴의 글자 전진 폭(hmtx)을 워드가 원래 글꼴로 잰 폭으로 바꾼 사본(OPENDURU PATCH 0007).
/// 윤곽선은 그대로 두므로 글자 모양은 같고 글자 사이만 원래 글꼴처럼 된다. 표에 없는 글자는 그대로.
fn with_widths(bytes: &[u8], table: &WidthTable) -> Option<Vec<u8>> {
    let face = ttf_parser::Face::parse(bytes, 0).ok()?;
    let upem = face.units_per_em() as f64;
    let raw = face.raw_face();
    let num = u16::from_be_bytes([bytes[4], bytes[5]]) as usize;
    let mut hhea = None; let mut hmtx = None;
    for i in 0..num {
        let r = 12 + 16 * i;
        let tag = bytes.get(r..r + 4)?;
        let off = u32::from_be_bytes(bytes.get(r + 8..r + 12)?.try_into().ok()?) as usize;
        if tag == b"hhea" { hhea = Some(off) } else if tag == b"hmtx" { hmtx = Some(off) }
    }
    let _ = raw;
    let (hhea, hmtx) = (hhea?, hmtx?);
    let n_hm = u16::from_be_bytes([*bytes.get(hhea + 34)?, *bytes.get(hhea + 35)?]) as usize;
    let mut set: BTreeMap<u16, u16> = BTreeMap::new();
    if let Some(h) = table.hangul {
        for cp in 0xAC00u32..=0xD7A3 {
            if let Some(g) = char::from_u32(cp).and_then(|c| face.glyph_index(c)) { set.insert(g.0, (h * upem).round() as u16); }
        }
    }
    if let Some(w) = table.cjk {
        for range in [0x3000u32..=0x30FF, 0x3400..=0x4DBF, 0x4E00..=0x9FFF, 0xF900..=0xFAFF, 0xFF01..=0xFF60] {
            for cp in range {
                if let Some(g) = char::from_u32(cp).and_then(|c| face.glyph_index(c)) { set.insert(g.0, (w * upem).round() as u16); }
            }
        }
    }
    for (c, w) in &table.chars {
        if let Some(g) = face.glyph_index(*c) { set.insert(g.0, (w * upem).round() as u16); }
    }
    let mut b = bytes.to_vec();
    let mut n = 0;
    for (g, adv) in set {
        let g = g as usize;
        if g < n_hm { b[hmtx + 4 * g..hmtx + 4 * g + 2].copy_from_slice(&adv.to_be_bytes()); n += 1; }
    }
    (n > 0).then_some(b)
}

/// 풀었을 때 너무 커지는 묶음(압축 폭탄)을 열기 전에 막는다. 적힌 크기는 속일 수 있어 실제로 풀어 세되 메모리에 담지 않는다.
pub const MAX_UNPACKED: u64 = 1 << 30;
const MAX_PARTS: usize = 20_000;
pub fn check_unpacked(package: &[u8]) -> Result<(), String> {
    use std::io::Read;
    let big = || "압축을 풀면 너무 커지는 파일이라 열지 않았어요.".to_string();
    // 묶음이 아닌 것은 여는 쪽이 알아서 알린다
    let Ok(mut zip) = zip::ZipArchive::new(std::io::Cursor::new(package)) else { return Ok(()) };
    if zip.len() > MAX_PARTS { return Err(big()) }
    let mut left = MAX_UNPACKED;
    for i in 0..zip.len() {
        let Ok(f) = zip.by_index(i) else { continue };
        let n = std::io::copy(&mut f.take(left + 1), &mut std::io::sink()).unwrap_or(0);
        if n > left { return Err(big()) }
        left -= n;
    }
    Ok(())
}

#[cfg(test)]
mod size_tests {
    #[test]
    fn a_zip_bomb_is_refused() {
        use std::io::Write;
        let make = |mb: usize| {
            let mut z = zip::ZipWriter::new(std::io::Cursor::new(vec![]));
            z.start_file("word/document.xml", zip::write::SimpleFileOptions::default()).unwrap();
            let block = vec![b' '; 1 << 20];
            for _ in 0..mb { z.write_all(&block).unwrap() }
            z.finish().unwrap().into_inner()
        };
        assert!(super::check_unpacked(&make(3)).is_ok());
        assert!(super::check_unpacked(&make(1025)).is_err());
        assert!(super::check_unpacked(b"not a zip").is_ok());
    }
}

/// 문서의 기본 동아시아 글꼴 이름: styles.xml docDefaults의 w:eastAsia, 또는 w:eastAsiaTheme가 가리키는
/// 테마 글꼴(동아시아 테마면 한글(Hang) 글꼴, 라틴 테마면 라틴 글꼴).
fn korean_default_font(package: &[u8]) -> Option<String> {
    use std::io::Read;
    let mut zip = zip::ZipArchive::new(std::io::Cursor::new(package)).ok()?;
    let mut read = |name: &str| -> Option<String> {
        let mut f = zip.by_name(name).ok()?;
        let mut s = String::new();
        f.read_to_string(&mut s).ok()?;
        Some(s)
    };
    let styles = read("word/styles.xml")?;
    let theme = read("word/theme/theme1.xml");
    let defaults = between(&styles, "<w:rPrDefault", "</w:rPrDefault>")?;
    let rfonts = between(defaults, "<w:rFonts", ">")?;
    if let Some(name) = attr(rfonts, "w:eastAsia") { return Some(name); }
    let which = attr(rfonts, "w:eastAsiaTheme")?;
    theme_font(&theme?, &which, &theme_east_asian_language(package).unwrap_or_default())
}

/// 테마 글꼴 이름표(minorEastAsia, majorHAnsi 등) → 글꼴 이름. `language`는 테마의 동아시아 말.
fn theme_font(theme: &str, which: &str, language: &str) -> Option<String> {
    let block = if which.starts_with("major") { between(theme, "<a:majorFont>", "</a:majorFont>")? } else { between(theme, "<a:minorFont>", "</a:minorFont>")? };
    if which.ends_with("EastAsia") {
        if let Some(ea) = between(block, "<a:ea", ">").and_then(|t| attr(t, "typeface")).filter(|s| !s.is_empty()) {
            return Some(ea);
        }
        let lang = language.to_ascii_lowercase();
        let script = if lang.starts_with("ja") { "Jpan" } else if lang.starts_with("zh-tw") || lang.starts_with("zh-hk") || lang.starts_with("zh-mo") { "Hant" } else if lang.starts_with("zh") { "Hans" } else { "Hang" };
        let i = block.find(&format!("script=\"{script}\""))?;
        let tag_start = block[..i].rfind('<')?;
        let tag = &block[tag_start..block[i..].find('>').map(|e| i + e)?];
        attr(tag, "typeface").filter(|s| !s.is_empty())
    } else {
        attr(between(block, "<a:latin", ">")?, "typeface").filter(|s| !s.is_empty())
    }
}

/// 문서 글이 부를 수 있는 글꼴 이름: 본문·스타일·머리말 등의 글꼴 속성과, 테마의 라틴·동아시아 글꼴.
/// fontTable.xml(쓰지 않는 글꼴도 적힘)과 테마의 다른 나라 글꼴 목록은 뺀다.
fn font_names(package: &[u8]) -> BTreeSet<String> {
    use std::io::Read;
    let mut names = BTreeSet::new();
    let Ok(mut zip) = zip::ZipArchive::new(std::io::Cursor::new(package)) else { return names };
    for i in 0..zip.len() {
        let Ok(mut f) = zip.by_index(i) else { continue };
        let Ok(part) = f.name().map(|n| n.to_string()) else { continue };
        if !part.starts_with("word/") || !part.ends_with(".xml") || part.ends_with("fontTable.xml") { continue; }
        let mut s = String::new();
        if f.read_to_string(&mut s).is_err() { continue; }
        for key in [" w:ascii=\"", " w:hAnsi=\"", " w:eastAsia=\"", " w:cs=\"", " w:font=\"", " typeface=\""] {
            for (at, _) in s.match_indices(key) {
                if key == " typeface=\"" && s[..at].ends_with('"') { continue; } // <a:font script="Jpan" typeface=…>
                let Some(value) = s[at + key.len()..].split('"').next() else { continue };
                if !value.is_empty() && !value.starts_with('+') { names.insert(value.replace("&amp;", "&")); }
            }
        }
    }
    names.extend(korean_default_font(package));
    names
}

enum Alternate {
    /// 글꼴 표의 `w:altName`
    Name(String),
    /// 글꼴이 문서 안에 들어 있다
    Embedded,
}

/// 문서 글꼴 표(fontTable.xml)에 적힌 다른 이름. 글꼴이 문서에 들어 있으면 그렇다고 알린다.
fn alternate_names(package: &[u8]) -> BTreeMap<String, Alternate> {
    use std::io::Read;
    let mut s = String::new();
    if let Ok(mut zip) = zip::ZipArchive::new(std::io::Cursor::new(package)) {
        if let Ok(mut f) = zip.by_name("word/fontTable.xml") { let _ = f.read_to_string(&mut s); }
    }
    let value = |t: &str, key: &str| -> Option<String> {
        let at = t.find(key)? + key.len();
        t[at..].split('"').next().filter(|v| !v.is_empty()).map(|v| v.replace("&amp;", "&"))
    };
    s.split("<w:font ").skip(1).filter_map(|t| {
        let t = t.split("</w:font>").next()?;
        let name = value(t, "w:name=\"")?;
        if t.contains("<w:embed") { return Some((name, Alternate::Embedded)); }
        // 여러 개면 쉼표로 이어 적는다
        let other = value(&t[t.find("<w:altName ")?..], "w:val=\"")?;
        let other = other.split(',').next()?.trim().to_string();
        // 한국어 윈도우의 워드는 일본어·중국어로 적은 다른 이름(`ＭＳ 明朝`)을 알아보지 못하고 문자 집합으로 대신한다.
        // 영문(`MS Gothic`)과 한글 이름은 알아본다(OPENDURU PATCH 0111).
        if !other.chars().all(|c| c.is_ascii() || ('가'..='힣').contains(&c)) { return None; }
        Some((name, Alternate::Name(other)))
    }).collect()
}

/// 폭이 같게 만든 무료 복제 글꼴의 원본 이름.
fn clone_original(name: &str) -> Option<&'static str> {
    Some(match name {
        "Carlito" => "Calibri",
        "Caladea" => "Cambria",
        "Liberation Sans" | "Arimo" | "Helvetica" => "Arial",
        "Liberation Serif" | "Tinos" => "Times New Roman",
        "Liberation Mono" | "Cousine" => "Courier New",
        _ => return None,
    })
}

/// 깔려 있지 않은 글꼴 이름을 워드가 대신 그리는 글꼴(OPENDURU PATCH 0049). 문서 글꼴 표에 적힌 문자 집합(w:charset)과
/// 계열(w:family)만으로 정해진다. 이름만 다르고 값이 여러 가지인 글꼴 366개를 넣은 시험 문서를 워드로 PDF로 만들어 확인했다.
fn word_substitutes(package: &[u8], names: &BTreeSet<String>) -> BTreeMap<String, &'static str> {
    use std::io::Read;
    let mut s = String::new();
    if let Ok(mut zip) = zip::ZipArchive::new(std::io::Cursor::new(package)) {
        if let Ok(mut f) = zip.by_name("word/fontTable.xml") { let _ = f.read_to_string(&mut s); }
    }
    let table: BTreeMap<String, (String, String)> = s.split("<w:font ").skip(1).filter_map(|t| {
        let t = t.split("</w:font>").next()?;
        let value = |tag: &str| between(t, tag, ">").and_then(|x| attr(x, "w:val")).unwrap_or_default();
        Some((attr(&format!(" {t}"), "w:name")?.replace("&amp;", "&"), (value("<w:charset"), value("<w:family"))))
    }).collect();
    names.iter().filter_map(|name| {
        if let Some(known) = known_substitute(name) { return Some((name.clone(), known)); }
        let hangul = name.chars().any(|c| ('가'..='힣').contains(&c));
        let (charset, family) = match table.get(name) {
            Some((c, f)) => (u8::from_str_radix(c, 16).unwrap_or(0), f.as_str()),
            None => (if hangul { 0x81 } else { 0 }, "roman"),
        };
        Some((name.clone(), match (charset, family == "roman") {
            (2, _) => return None, // 기호 글꼴은 글자 번호가 달라 바꾸면 다른 그림이 된다
            (0x80, _) => "Yu Gothic",
            (0x81, true) => "바탕",
            (0x81, false) => "맑은 고딕",
            (0x86, true) => "SimSun",
            (0x86, false) => "Microsoft YaHei",
            (0x88, true) => "PMingLiU",
            (0x88, false) => "Microsoft JhengHei",
            (_, true) => "Cambria",
            (_, false) => "Calibri",
        }))
    }).collect()
}

/// 워드가 글꼴 표를 보지 않고 이름으로 대신할 글꼴을 아는 것(이름만 적은 문서로 워드 PDF에서 잼, OPENDURU PATCH 0049).
fn known_substitute(name: &str) -> Option<&'static str> {
    Some(match name.to_ascii_lowercase().as_str() {
        "arial unicode ms" | "helvetica" | "helvetica neue" | "liberation sans" | "geneva" | "albany" => "Arial",
        "myriad pro" | "lucida grande" | "droid sans" | "droid sans fallback" => "Segoe UI",
        "times" | "thorndale" | "liberation serif" => "Times New Roman",
        "courier" => "Courier New",
        "dejavu sans" => "Verdana",
        "futura" => "Century Gothic",
        _ => return None,
    })
}

/// 본문 XML에 나오는 글자 가운데 대체 글꼴을 찾아야 할 수 있는 것(라틴·한글 음절·전용 영역은 뺀다).
fn document_chars(package: &[u8]) -> BTreeSet<char> {
    use std::io::Read;
    let mut chars = BTreeSet::new();
    let Ok(mut zip) = zip::ZipArchive::new(std::io::Cursor::new(package)) else { return chars };
    for i in 0..zip.len() {
        let Ok(mut f) = zip.by_index(i) else { continue };
        let Ok(part) = f.name().map(|n| n.to_string()) else { continue };
        if !part.starts_with("word/") || !part.ends_with(".xml") || part.contains("theme") || part.ends_with("fontTable.xml") { continue; }
        let mut s = String::new();
        if f.read_to_string(&mut s).is_err() { continue; }
        // OPENDURU PATCH 0092: 번호 글자는 본문에 없고 배치할 때 생긴다.
        let numbers: BTreeSet<&str> = s.split("<w:numFmt w:val=\"").skip(1).filter_map(|x| x.split('"').next()).collect();
        let numbers: String = numbers.into_iter().map(rdocx_layout::openduru_number_characters).collect();
        chars.extend(s.chars().chain(numbers.chars()).filter(|c| {
            let c = *c as u32;
            c >= 0x250 && !(0xac00..=0xd7a3).contains(&c) && !(0xe000..=0xf8ff).contains(&c)
        }));
    }
    chars
}

/// settings.xml의 w:themeFontLang/@w:eastAsia.
fn theme_east_asian_language(package: &[u8]) -> Option<String> {
    use std::io::Read;
    let mut zip = zip::ZipArchive::new(std::io::Cursor::new(package)).ok()?;
    let mut f = zip.by_name("word/settings.xml").ok()?;
    let mut s = String::new();
    f.read_to_string(&mut s).ok()?;
    attr(between(&s, "<w:themeFontLang", ">")?, "w:eastAsia")
}

/// settings.xml의 호환 모드(없으면 워드처럼 12).
fn compatibility_mode(package: &[u8]) -> u32 {
    use std::io::Read;
    let read = || {
        let mut zip = zip::ZipArchive::new(std::io::Cursor::new(package)).ok()?;
        let mut s = String::new();
        zip.by_name("word/settings.xml").ok()?.read_to_string(&mut s).ok()?;
        let i = s.find("w:name=\"compatibilityMode\"")?;
        let start = s[..i].rfind('<')?;
        attr(&s[start..start + s[start..].find('>')?], "w:val")?.parse().ok()
    };
    read().unwrap_or(12)
}

/// 넘치는 줄의 전각 부호를 줄이라는 설정(`w:characterSpacingControl`, 없으면 줄이지 않는다).
fn compresses_punctuation(package: &[u8]) -> bool {
    use std::io::Read;
    let Ok(mut zip) = zip::ZipArchive::new(std::io::Cursor::new(package)) else { return false };
    let Ok(mut f) = zip.by_name("word/settings.xml") else { return false };
    let mut s = String::new();
    f.read_to_string(&mut s).is_ok()
        && between(&s, "<w:characterSpacingControl", ">")
            .and_then(|tag| attr(tag, "w:val"))
            .is_some_and(|value| value.starts_with("compressPunctuation"))
}

/// settings.xml의 켜고 끄는 설정 하나(`<w:이름/>`, `w:val="0"`이면 꺼짐).
fn setting_on(package: &[u8], name: &str) -> bool {
    use std::io::Read;
    let Ok(mut zip) = zip::ZipArchive::new(std::io::Cursor::new(package)) else { return false };
    let Ok(mut f) = zip.by_name("word/settings.xml") else { return false };
    let mut s = String::new();
    if f.read_to_string(&mut s).is_err() {
        return false;
    }
    let Some(i) = s.find(&format!("<w:{name}")) else { return false };
    let tag = &s[i..i + s[i..].find('>').unwrap_or(0)];
    !matches!(attr(tag, "w:val").as_deref(), Some("0" | "false" | "off"))
}

fn between<'a>(s: &'a str, start: &str, end: &str) -> Option<&'a str> {
    let i = s.find(start)? + start.len();
    let j = s[i..].find(end)? + i;
    Some(&s[i..j])
}

fn attr(tag: &str, name: &str) -> Option<String> {
    let key = format!(" {name}=\"");
    let i = tag.find(&key)? + key.len();
    let j = tag[i..].find('"')? + i;
    Some(tag[i..j].to_string())
}

/// "OpenDuru Gothic 09" → "OpenDuruGothic09-Regular.ttf"
fn subst_family_to_file(fam: &str) -> String {
    format!("{}-Regular.ttf", fam.replace(' ', ""))
}

fn find_file(dirs: &[PathBuf], name: &str) -> Option<PathBuf> {
    dirs.iter().map(|d| d.join(name)).find(|p| p.is_file())
}

/// 짝 표가 쓰는 대체 글꼴 파일 이름(있는 굵은 짝 포함).
pub fn font_files(map: &str, subst: &str) -> BTreeSet<String> {
    let mut files: BTreeSet<String> = load_map(map).into_values().collect();
    files.extend(load_map(subst).values().map(|fam| subst_family_to_file(fam)));
    // 굵은 파일이 따로 있는 글꼴은 둘뿐이다(public/fonts/subst)
    for f in ["OpenDuruGothic09", "OpenDuruMyeongjo08"] {
        if files.contains(&format!("{f}-Regular.ttf")) { files.insert(format!("{f}-Bold.ttf")); }
    }
    files
}

/// DOCX 바이트를 워드처럼 배치해 PDF로 만든다.
///
/// 문서마다 달라지는 설정 일부를 엔진이 프로세스 전역에 두므로, 한 프로세스에서 동시에 두 문서를 그리지 않는다
/// (앱은 문서마다 프로세스를 따로 띄운다).
/// 워드아트 글자의 윤곽(OPENDURU PATCH 0062). 깔린 글꼴, 없으면 짝 표의 대체 글꼴, 그래도 없으면 맑은 고딕·Arial.
fn word_art(installed: &installed::Installed, fonts: &Fonts, name: &str, bold: bool, italic: bool, text: &str) -> Option<Vec<vmlshape::Seg>> {
    let mut pairs = load_map(&fonts.map);
    for (k, fam) in load_map(&fonts.subst) { pairs.entry(k).or_insert(subst_family_to_file(&fam)); }
    let from_pairs = |n: &str| pairs.get(n).and_then(|f| fonts.file(f));
    for n in [name, "맑은 고딕", "Arial", "바탕"] {
        let mut faces = installed.load(&BTreeSet::from([n.to_string()])).remove(n).unwrap_or_default();
        faces.extend(from_pairs(n));
        let mut parsed: Vec<_> = faces.iter().filter_map(|b| ttf_parser::Face::parse(b, 0).ok()).collect();
        parsed.sort_by_key(|f| (f.is_bold() != bold) as u8 + (f.is_italic() != italic) as u8);
        if let Some(segs) = parsed.iter().find_map(|f| vmlshape::text_outline(f, text)) { return Some(segs); }
    }
    None
}

pub fn render(bytes: &[u8], fonts: &Fonts) -> Result<Rendered, String> {
    let (layout, used, missing_files) = lay_out(bytes, fonts)?;
    let pdf = oxml_pdf::render_to_pdf_checked(&layout.layout).map_err(|e| format!("PDF 만들기 실패: {e}"))?;
    Ok(Rendered {
        pdf,
        pages: layout.layout.pages.len(),
        fonts_used: used,
        font_files_not_found: missing_files,
        diagnostics: layout.layout.diagnostics.iter().map(|d| d.message.clone()).collect(),
    })
}

/// 쪽 배치 → (배치, 쓴 글꼴, 없는 글꼴 파일)
fn lay_out(bytes: &[u8], fonts: &Fonts) -> Result<(rdocx_layout::WordLayoutResult, Vec<String>, Vec<String>), String> {
    check_unpacked(bytes)?;
    // 워드처럼 <a></a>를 <a/>로 읽게 손질(normalize.rs)
    let installed_fonts = installed::Installed::scan(&fonts.installed);
    let bytes = normalize::normalize_package(bytes, &|name, bold, italic, text| {
        word_art(&installed_fonts, fonts, name, bold, italic, text)
    }).unwrap_or_else(|| bytes.to_vec());
    apply_settings(&bytes, fonts);
    let doc = rdocx::Document::from_bytes(&bytes).map_err(|e| format!("DOCX를 열지 못함: {e}"))?;
    let set = FontSet::load(&bytes, fonts, &installed_fonts);
    let layout = doc.layout_with_fonts_and_bundled_fallback(&set.refs()).map_err(|e| format!("쪽 배치 실패: {e}"))?;
    Ok((layout, set.used, set.missing))
}

/// 문서마다 달라 엔진이 프로세스 전역에 두는 설정
fn apply_settings(bytes: &[u8], fonts: &Fonts) {
    // 테마 동아시아 글꼴을 고를 언어(settings.xml w:themeFontLang/@w:eastAsia, OPENDURU PATCH 0009)
    rdocx_oxml::theme::set_theme_east_asian_language(theme_east_asian_language(bytes).as_deref());
    // 호환 설정(OPENDURU PATCH 0014·0052)
    oxml_layout::FontManager::set_balance_single_byte_double_byte_width(
        setting_on(bytes, "balanceSingleByteDoubleByteWidth"),
    );
    // 호환 모드 15(워드 2013) 아래의 일본어·중국어 줄은 양끝 맞춤을 달리 나눈다(OPENDURU PATCH 0057)
    oxml_layout::east_asian::openduru_set_legacy_justification(compatibility_mode(bytes) < 15);
    // 붙은 전각 부호를 반 칸으로 줄이지 않는 문서(OPENDURU PATCH 0060)
    oxml_layout::east_asian::openduru_set_no_punctuation_kerning(setting_on(bytes, "noPunctuationKerning"));
    // 줄 바꿈(Shift+Enter)으로 끝난 줄을 양끝으로 벌리지 않는 문서(OPENDURU PATCH 0073)
    oxml_layout::east_asian::openduru_set_no_shift_return_expansion(setting_on(bytes, "doNotExpandShiftReturn"));
    // 넘치는 줄의 부호를 줄이는 문서(OPENDURU PATCH 0068)
    oxml_layout::east_asian::openduru_set_compress_punctuation(compresses_punctuation(bytes));
    oxml_layout::FontManager::openduru_set_table_line_grid(setting_on(bytes, "adjustLineHeightInTable"));
    // 워드가 장평(w:w)을 줄 때 쓰는 글꼴 평균 폭(font-map.json "_평균폭", OPENDURU PATCH 0024)
    oxml_layout::FontManager::openduru_set_average_widths(load_average_widths(&fonts.map));
    // 자간을 두 번 주는 옛 한글 글꼴(font-map.json "_자간두배", OPENDURU PATCH 0027)
    let (names, prefixes) = load_double_spacing_fonts(&fonts.map);
    oxml_layout::FontManager::openduru_set_double_spacing_fonts(names, prefixes);
}

/// 문서에 쓸 글꼴 묶음
struct FontSet {
    owned: Vec<(String, Vec<u8>)>,
    used: Vec<String>,
    missing: Vec<String>,
}

impl FontSet {
    fn refs(&self) -> Vec<(&str, &[u8])> {
        self.owned.iter().map(|(n, b)| (n.as_str(), b.as_slice())).collect()
    }

    fn load(bytes: &[u8], fonts: &Fonts, installed_fonts: &installed::Installed) -> Self {
        let dirs = &fonts.dirs;
        // 글꼴 짝: 문서 글꼴 이름 → 파일
        let mut pairs = load_map(&fonts.map);
        for (k, fam) in load_map(&fonts.subst) { pairs.entry(k).or_insert(subst_family_to_file(&fam)); }
        let line_table = load_line_table(&fonts.map);
        let width_keys = load_width_keys(&fonts.map);
        let widths = load_widths(&fonts.widths);
        let mut owned: Vec<(String, Vec<u8>)> = vec![];
        let mut used: Vec<String> = vec![];
        let mut missing_files = vec![];
        // 한글이 없는 글꼴로 쓴 한글을 워드가 그리는 글꼴: 문서 기본 동아시아 글꼴(테마의 한글 글꼴 포함)이
        // 아는 한글 글꼴이면 그 글꼴, 아니면 바탕(OPENDURU PATCH 0006).
        let wanted: BTreeSet<String> = if fonts.installed.is_empty() && fonts.fetch.is_none() { BTreeSet::new() } else {
            // 문서에 이름이 없어도 워드가 기본·대체로 쓰는 글꼴을 더한다. Symbol은 엔진이 기호를 유니코드로 바꿔 그리므로
            // (글꼴 자체의 기호 코드로는 찾지 못함) 깔린 것을 쓰지 않는다.
            font_names(bytes).into_iter().filter(|n| n != "Symbol").chain(["바탕", "맑은 고딕", "Times New Roman"].map(String::from)).collect()
        };
        let mut installed = installed_fonts.load(&wanted);
        // 깔려 있지 않은 이름은 워드처럼 대신 쓸 글꼴로(OPENDURU PATCH 0048): 문서 글꼴 표에 적힌 다른 이름(w:altName),
        // 없으면 폭이 같은 복제 글꼴의 원본. 워드가 원래 글꼴로 그린 줄 높이를 아는 이름(휴먼명조 등)은 짝 표에 맡긴다.
        let mut stand_ins = vec![];
        if !fonts.installed.is_empty() {
            let alternates = alternate_names(bytes);
            let substitutes = word_substitutes(bytes, &wanted);
            // 줄 높이를 아는 짝은 Yu Gothic이 깔려 있지 않을 때를 위한 것이라, 일본 글꼴은 표에 있어도 대신한다(OPENDURU PATCH 0111).
            let known = |n: &str| line_table.contains_key(n) && substitutes.get(n) != Some(&"Yu Gothic");
            for name in wanted.iter().filter(|n| !installed.contains_key(*n) && !known(n)) {
                let named = match alternates.get(name) {
                    Some(Alternate::Embedded) => continue,
                    Some(Alternate::Name(n)) => Some(n.as_str()),
                    None => clone_original(name),
                };
                for other in named.into_iter().chain(substitutes.get(name).copied()) {
                    if let Some(faces) = installed_fonts.load(&BTreeSet::from([other.to_string()])).remove(other) {
                        stand_ins.push((name.clone(), other.to_string(), faces));
                        break;
                    }
                }
            }
        }
        for (name, other, faces) in stand_ins {
            used.push(format!("{name}={other} → 깔린 글꼴"));
            installed.insert(name, faces);
        }
        let korean_default = korean_default_font(bytes)
            .filter(|c| line_table.contains_key(c) && pairs.contains_key(c))
            
            .unwrap_or_else(|| "바탕".to_string());
        // 깔린 글꼴은 손대지 않고 그대로 쓴다. 한글 대체 자리(_한글)도 그 글꼴이 깔려 있으면 그것으로.
        if let Some(faces) = installed.get(&korean_default) {
            used.push(format!("OpenDuru Korean Fallback={korean_default} → 깔린 글꼴"));
            owned.extend(faces.iter().map(|b| ("OpenDuru Korean Fallback".to_string(), b.clone())));
            pairs.retain(|name, _| !name.starts_with("_한글"));
        }
        // 깔린 글꼴을 쓸 때 짝 표는 문서가 부르는데 깔려 있지 않은 이름에만 쓴다(부르지 않은 짝이 대체로 뽑히지 않게).
        let use_installed = !installed.is_empty();
        // 엔진이 모르는 라틴 이름에 쓰는 Carlito는 Calibri의 복제 글꼴이다. 원본이 깔려 있으면 원본을 쓴다.
        if use_installed {
            for faces in installed_fonts.load(&BTreeSet::from(["Calibri".to_string()])).into_values() {
                owned.extend(faces.into_iter().map(|b| ("OpenDuru Latin Fallback".to_string(), b)));
            }
        }
        pairs.retain(|name, _| !installed.contains_key(name) && (!use_installed || name.starts_with("_한글") || wanted.contains(name)));
        for (name, faces) in installed {
            used.push(format!("{name} → 깔린 글꼴"));
            owned.extend(faces.into_iter().map(|b| (name.clone(), b)));
        }
        if fonts.fetch.is_some() { pairs.retain(|name, _| name.starts_with("_한글") || wanted.contains(name)); }
        for (name, file) in &pairs {
            let (fam, look, file) = if name.starts_with("_한글") {
                let file = pairs.get(&korean_default).unwrap_or(file);
                ("OpenDuru Korean Fallback".to_string(), korean_default.clone(), file)
            } else {
                (name.clone(), name.clone(), file)
            };
            match fonts.file(file) {
                Some(b) => {
                    {
                        // 원래 글꼴의 줄 높이·글자 폭에 맞춘 사본. 굵은 짝(-Bold 파일)이 있고 워드 굵은 폭 표가 있으면 함께 등록.
                        let key = width_keys.get(&look);
                        let mut variants = vec![(b, key.and_then(|k| widths.get(k)), "")];
                        let bold = file.replace("-Regular.", "-Bold.");
                        if let Some(t) = key.and_then(|k| widths.get(&format!("{k}Bold"))).filter(|_| bold != *file) {
                            if let Some(b) = fonts.file(&bold) { variants.push((b, Some(t), " 굵게")); }
                        }
                        for (b, table, tag) in variants {
                            let mut notes = vec![];
                            let b = match line_table.get(&look).and_then(|em| with_line_height(&b, *em)) {
                                Some(fixed) => { notes.push(format!("줄 높이 {} em", line_table[&look])); fixed }
                                None => b,
                            };
                            // 원래 글꼴의 폭을 아는 한글 글꼴이면 빠진 빈칸·줄표·글머리 점을 채운다(glyphs.rs)
                            let b = table.and_then(|t| glyphs::with_missing_glyphs(&b, |c| t.chars.get(&c).copied())).unwrap_or(b);
                            let b = match table.and_then(|t| with_widths(&b, t)) {
                                Some(fixed) => { notes.push(format!("폭 {}{}", key.map(|s| s.as_str()).unwrap_or(""), tag.trim())); fixed }
                                None => b,
                            };
                            let shown = if look != fam { format!("{fam}={look}") } else { fam.clone() };
                            used.push(if notes.is_empty() { format!("{shown} → {file}{tag}") } else { format!("{shown} → {file}{tag} ({})", notes.join(", ")) });
                            owned.push((fam.clone(), b));
                        }
                    }
                }
                None => missing_files.push(file.clone()),
            }
        }
        // 문서 글꼴에도 한글 대체 글꼴에도 없는 글자를 워드가 찾는 차례(워드 출력 PDF에서 확인, OPENDURU PATCH 0048):
        // 한자는 새굴림, 거기에도 없는 장음·반각 기호는 MS 명조, 중국 간체는 YaHei, 그 밖의 기호는 Segoe UI Symbol.
        // 글자가 실제로 나올 때만 읽는다.
        if use_installed {
            let mut rest = document_chars(bytes);
            for (_, b) in owned.iter().filter(|(n, _)| n == "OpenDuru Korean Fallback") {
                if let Ok(face) = ttf_parser::Face::parse(b, 0) { rest.retain(|c| !oxml_layout::openduru_has_glyph(&face, *c)); }
            }
            let order = ["새굴림", "MS Mincho", "Microsoft YaHei", "Segoe UI Symbol"];
            for (i, (name, faces)) in installed_fonts.load_covering(&order, rest).into_iter().enumerate() {
                used.push(format!("OpenDuru Fallback {}={name} → 깔린 글꼴", i + 1));
                owned.extend(faces.into_iter().map(|b| (format!("OpenDuru Fallback {}", i + 1), b)));
            }
        }
        // 한글 대체 글꼴을 맨 앞에: 엔진은 한글이 없는 글꼴의 한글을 먼저 등록된, 한글을 다 가진 글꼴로 그린다.
        if let Some(k) = owned.iter().position(|(n, _)| n == "OpenDuru Korean Fallback") {
            let fallback = owned.remove(k);
            owned.insert(0, fallback);
        }
        // --fonts 폴더의 다른 글꼴도 파일 이름(확장자 뺀 것)으로 등록: 사용자가 가진 글꼴을 넣는 자리
        for d in dirs.iter().filter(|_| !use_installed) {
            if let Ok(rd) = std::fs::read_dir(d) {
                for e in rd.flatten() {
                    let p = e.path();
                    let ext = p.extension().and_then(|s| s.to_str()).unwrap_or("").to_ascii_lowercase();
                    if ext == "ttf" || ext == "otf" {
                        if let (Some(stem), Ok(b)) = (p.file_stem().and_then(|s| s.to_str()), std::fs::read(&p)) {
                            owned.push((stem.to_string(), b));
                        }
                    }
                }
            }
        }
        Self { owned, used, missing: missing_files }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn package(parts: &[(&str, &str)]) -> Vec<u8> {
        let mut zip = zip::ZipWriter::new(std::io::Cursor::new(vec![]));
        for (name, text) in parts {
            zip.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
            zip.write_all(text.as_bytes()).unwrap();
        }
        zip.finish().unwrap().into_inner()
    }

    #[test]
    fn reads_other_names_from_the_font_table() {
        let bytes = package(&[("word/fontTable.xml", r#"<w:fonts>
            <w:font w:name="한양신명조"><w:altName w:val="바탕"/><w:charset w:val="81"/></w:font>
            <w:font w:name="A &amp; B"><w:altName w:val="Arial, Helvetica"/></w:font>
            <w:font w:name="넣은 글꼴"><w:altName w:val="바탕"/><w:embedRegular r:id="rId1"/></w:font>
            <w:font w:name="굴림"><w:charset w:val="81"/></w:font></w:fonts>"#)]);
        let names = alternate_names(&bytes);
        assert_eq!(names.len(), 3);
        assert!(matches!(&names["한양신명조"], Alternate::Name(n) if n == "바탕"));
        assert!(matches!(&names["A & B"], Alternate::Name(n) if n == "Arial"));
        assert!(matches!(names["넣은 글꼴"], Alternate::Embedded));
    }

    #[test]
    fn gathers_only_characters_that_may_need_another_font() {
        let bytes = package(&[
            ("word/document.xml", "<w:t>한글 abc 当─\u{e001}</w:t>"),
            ("word/theme/theme1.xml", "<a:font typeface=\"游ゴシック\"/>"),
        ]);
        assert_eq!(document_chars(&bytes), BTreeSet::from(['当', '─']));
    }

    #[test]
    fn stands_in_for_missing_fonts_like_word() {
        let entry = |name: &str, charset: &str, family: &str| {
            format!("<w:font w:name=\"{name}\"><w:charset w:val=\"{charset}\"/><w:family w:val=\"{family}\"/></w:font>")
        };
        let table = [("a", "80", "auto"), ("b", "81", "roman"), ("c", "81", "swiss"), ("d", "86", "roman"),
            ("e", "88", "auto"), ("f", "00", "roman"), ("g", "00", "swiss"), ("h", "02", "auto"), ("Myriad Pro", "00", "swiss")]
            .map(|(n, c, f)| entry(n, c, f)).concat();
        let bytes = package(&[("word/fontTable.xml", &format!("<w:fonts>{table}</w:fonts>"))]);
        let names = ["a", "b", "c", "d", "e", "f", "g", "h", "Myriad Pro", "없는한글", "Unknown"];
        let found = word_substitutes(&bytes, &names.iter().map(|n| n.to_string()).collect());
        let expected = [Some("Yu Gothic"), Some("바탕"), Some("맑은 고딕"), Some("SimSun"), Some("Microsoft JhengHei"),
            Some("Cambria"), Some("Calibri"), None, Some("Segoe UI"), Some("바탕"), Some("Cambria")];
        for (name, expected) in names.iter().zip(expected) {
            assert_eq!(found.get(*name).copied(), expected, "{name}");
        }
    }

    #[test]
    fn reads_the_compatibility_mode() {
        let mode = |settings: &str| compatibility_mode(&package(&[("word/settings.xml", settings)]));
        assert_eq!(mode(r#"<w:compat><w:compatSetting w:name="compatibilityMode" w:uri="u" w:val="15"/></w:compat>"#), 15);
        assert_eq!(mode(r#"<w:compat><w:compatSetting w:val="14" w:name="compatibilityMode"/></w:compat>"#), 14);
        assert_eq!(mode("<w:settings/>"), 12);
        assert_eq!(compatibility_mode(&package(&[])), 12);
    }
}
