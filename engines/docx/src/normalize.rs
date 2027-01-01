//! 오픈두루 DOCX 읽기 앞 손질(OPENDURU PATCH 0004).
//!
//! 워드는 `<w:sz w:val="22"></w:sz>`처럼 여는 태그와 닫는 태그 사이가 비어 있는 요소를
//! `<w:sz w:val="22"/>`와 똑같이 읽는다(XML에서 둘은 같은 뜻이다). rdocx는 글자 속성 같은 곳에서
//! 빈 요소(`/>`)만 알아듣고 여닫는 꼴은 버려서, 이런 꼴로 쓰는 프로그램이 만든 문서의 글자 크기·굵기 등이
//! 사라진다. 그래서 rdocx에 넘기기 전에 패키지 안 XML 부분의 "사이가 완전히 빈" 요소를 빈 요소로 바꾼다.
//! 사이에 공백이라도 있으면(`<w:t> </w:t>`) 내용이 있는 것이므로 건드리지 않는다.
use std::io::{Cursor, Read, Write};

/// `<a ...></a>` → `<a .../>`. 바뀐 것이 없으면 None.
pub fn collapse_empty_elements(xml: &[u8]) -> Option<Vec<u8>> {
    let mut out = Vec::with_capacity(xml.len());
    let mut changed = false;
    let mut i = 0;
    while i < xml.len() {
        if xml[i] != b'<' {
            out.push(xml[i]);
            i += 1;
            continue;
        }
        // 여는 태그만 본다: </ <? <! 는 그대로.
        let next = xml.get(i + 1).copied().unwrap_or(b'>');
        if matches!(next, b'/' | b'?' | b'!') {
            // 주석·CDATA는 끝까지 그대로 옮긴다.
            let end = if xml[i..].starts_with(b"<!--") {
                find(xml, i + 4, b"-->").map(|e| e + 3)
            } else if xml[i..].starts_with(b"<![CDATA[") {
                find(xml, i + 9, b"]]>").map(|e| e + 3)
            } else {
                find_tag_end(xml, i).map(|e| e + 1)
            };
            let end = end.unwrap_or(xml.len());
            out.extend_from_slice(&xml[i..end]);
            i = end;
            continue;
        }
        let Some(gt) = find_tag_end(xml, i) else {
            out.extend_from_slice(&xml[i..]);
            break;
        };
        let tag = &xml[i..=gt];
        let name_end = tag[1..]
            .iter()
            .position(|b| b.is_ascii_whitespace() || *b == b'>' || *b == b'/')
            .map_or(tag.len(), |p| p + 1);
        let name = &tag[1..name_end];
        let self_closing = gt > i && xml[gt - 1] == b'/';
        if !self_closing && !name.is_empty() {
            // 바로 뒤가 </name> 인가?
            let close_len = name.len() + 3;
            let after = gt + 1;
            if xml.len() >= after + close_len
                && xml[after] == b'<'
                && xml[after + 1] == b'/'
                && &xml[after + 2..after + 2 + name.len()] == name
                && xml[after + 2 + name.len()] == b'>'
            {
                out.extend_from_slice(&xml[i..gt]);
                out.extend_from_slice(b"/>");
                i = after + close_len;
                changed = true;
                continue;
            }
        }
        out.extend_from_slice(tag);
        i = gt + 1;
    }
    changed.then_some(out)
}

fn find(xml: &[u8], from: usize, pat: &[u8]) -> Option<usize> {
    xml.get(from..)?
        .windows(pat.len())
        .position(|w| w == pat)
        .map(|p| p + from)
}

/// OPENDURU PATCH 0093: `w:smartTag`와 `w:customXml`은 뜻만 붙이는 껍데기라 워드는 안의 글을 그냥 보인다.
/// 엔진은 표나 겹친 껍데기 안의 글을 잃으므로 껍데기와 그 속성을 미리 벗긴다. 바뀐 것이 없으면 None.
fn unwrap_tags(xml: &str) -> Option<String> {
    let mut out = String::with_capacity(xml.len());
    let (mut from, mut at) = (0, 0);
    while let Some(k) = xml[at..].find('<').map(|k| at + k) {
        let end = find_tag_end(xml.as_bytes(), k)? + 1;
        let tag = &xml[k..end];
        let name = tag[1..].trim_start_matches('/').split([' ', '\t', '\r', '\n', '/', '>']).next().unwrap_or("");
        at = match name {
            "w:smartTag" | "w:customXml" => end,
            "w:smartTagPr" | "w:customXmlPr" if tag.ends_with("/>") => end,
            "w:smartTagPr" | "w:customXmlPr" => {
                let close = format!("</{name}>");
                end + xml[end..].find(&close)? + close.len()
            }
            _ => {
                at = end;
                continue;
            }
        };
        out.push_str(&xml[from..k]);
        from = at;
    }
    if from == 0 {
        return None;
    }
    out.push_str(&xml[from..]);
    Some(out)
}

/// OPENDURU PATCH 0099: 도형에 딸린 '숨긴 채움·선·효과'(a14:hiddenFill 등)는 껐던 모양을 적어 둔 것이라
/// 그리지 않는다. 엔진이 진짜 채움으로 읽지 않게 뺀다.
fn drop_hidden_properties(xml: &str) -> Option<String> {
    let mut out = String::new();
    let (mut from, mut at) = (0, 0);
    while let Some(k) = xml[at..].find("<a14:hidden").map(|k| at + k) {
        at = k + 1;
        let Some(start) = xml[from..k].rfind("<a:ext ").map(|s| from + s) else { continue };
        let Some(end) = xml[k..].find("</a:ext>").map(|e| k + e + "</a:ext>".len()) else { break };
        out.push_str(&xml[from..start]);
        from = end;
        at = end;
    }
    if from == 0 {
        return None;
    }
    out.push_str(&xml[from..]);
    Some(out)
}

/// OPENDURU PATCH 0113: 한 `w:rFonts`에 글꼴 이름과 테마 글꼴이 함께 있으면 테마가 이긴다(ECMA-376 17.3.2.26).
/// 엔진은 물려받은 값과 섞은 뒤 이름을 먼저 보므로, 같은 태그 안의 이름을 미리 뺀다. 바뀐 것이 없으면 None.
fn theme_fonts_win(xml: &str) -> Option<String> {
    let mut out = String::with_capacity(xml.len());
    let (mut i, mut changed) = (0, false);
    while let Some(k) = xml[i..].find("<w:rFonts ") {
        let s = i + k;
        let e = find_tag_end(xml.as_bytes(), s)?;
        out.push_str(&xml[i..s]);
        let mut tag = xml[s..e].to_string();
        for name in ["ascii", "hAnsi", "eastAsia"] {
            if !tag.contains(&format!(" w:{name}Theme=\"")) { continue; }
            let key = format!(" w:{name}=\"");
            if let Some(from) = tag.find(&key) {
                if let Some(len) = tag[from + key.len()..].find('"') {
                    tag.replace_range(from..from + key.len() + len + 1, "");
                    changed = true;
                }
            }
        }
        out.push_str(&tag);
        i = e;
    }
    out.push_str(&xml[i..]);
    changed.then_some(out)
}

/// OPENDURU PATCH 0119: 글꼴 표의 요소 차례가 표준과 다른 문서가 있다. 엔진은 차례가 다르면 문서를 열지 않으므로 바로잡는다.
fn order_font_facts(xml: &str) -> Option<String> {
    const ORDER: [&str; 11] = [
        "altName", "panose1", "charset", "family", "notTrueType", "pitch", "sig", "embedRegular", "embedBold", "embedItalic", "embedBoldItalic",
    ];
    let mut out = String::with_capacity(xml.len());
    let (mut i, mut changed) = (0, false);
    while let Some(k) = xml[i..].find("<w:font ") {
        let s = i + k;
        let open = find_tag_end(xml.as_bytes(), s)? + 1;
        out.push_str(&xml[i..open]);
        i = open;
        if xml[..open].ends_with("/>") { continue; }
        let e = open + xml[open..].find("</w:font>")?;
        let (mut facts, mut at) = (Vec::new(), open);
        while at < e {
            let Some(next) = xml[at..e].find('<').map(|k| at + k) else { break };
            let end = find_tag_end(xml.as_bytes(), next)? + 1;
            let fact = &xml[next..end];
            let name = fact.strip_prefix("<w:").and_then(|f| f.split([' ', '/', '>']).next());
            // 모르는 요소나 안이 든 요소가 있으면 손대지 않는다.
            match name.and_then(|n| ORDER.iter().position(|o| *o == n)) {
                Some(rank) if fact.ends_with("/>") => facts.push((rank, fact)),
                _ => { facts.clear(); break; }
            }
            at = end;
        }
        if !facts.is_empty() && !facts.is_sorted_by_key(|f| f.0) {
            facts.sort_by_key(|f| f.0);
            facts.iter().for_each(|f| out.push_str(f.1));
            changed = true;
        } else {
            out.push_str(&xml[open..e]);
        }
        i = e;
    }
    out.push_str(&xml[i..]);
    changed.then_some(out)
}

/// OPENDURU PATCH 0116: 옛 방식 번호(`w:legacy`)는 간격과 들여쓰기가 모두 0이면 탭 없이 글이 바로 붙는다.
fn legacy_numbers_touch_text(xml: &str) -> Option<String> {
    let mut out = String::with_capacity(xml.len());
    let (mut i, mut changed) = (0, false);
    while let Some(k) = xml[i..].find("<w:lvl ") {
        let s = i + k;
        let Some(e) = xml[s..].find("</w:lvl>").map(|e| s + e) else { break };
        let level = &xml[s..e];
        let legacy = level.find("<w:legacy ").map(|k| &level[k..k + level[k..].find('>').unwrap_or(0)]);
        let on = |t: &str| !["\"0\"", "\"false\"", "\"off\""].iter().any(|v| t.contains(&format!("w:legacy={v}")));
        let zero = |t: &str, name: &str| !t.contains(name) || t.contains(&format!("{name}=\"0\""));
        let text = level.find("<w:lvlText");
        out.push_str(&xml[i..s]);
        match (legacy, text) {
            (Some(t), Some(at)) if on(t) && zero(t, "w:legacySpace") && zero(t, "w:legacyIndent") && !level.contains("<w:suff ") => {
                out.push_str(&level[..at]);
                out.push_str("<w:suff w:val=\"nothing\"/>");
                out.push_str(&level[at..]);
                changed = true;
            }
            _ => out.push_str(level),
        }
        i = e;
    }
    out.push_str(&xml[i..]);
    changed.then_some(out)
}

/// 태그 끝 '>' 위치(따옴표 안의 '>'는 건너뜀).
fn find_tag_end(xml: &[u8], start: usize) -> Option<usize> {
    let mut quote: Option<u8> = None;
    for (k, &b) in xml.iter().enumerate().skip(start + 1) {
        match quote {
            Some(q) if b == q => quote = None,
            Some(_) => {}
            None if b == b'"' || b == b'\'' => quote = Some(b),
            None if b == b'>' => return Some(k),
            None => {}
        }
    }
    None
}

/// OPENDURU PATCH 0041: styles.xml이 없으면 워드 기본값(맑은 고딕 11pt)을 담은 스타일 부분을 넣는다.
fn add_default_styles(parts: &mut Vec<(String, Option<Vec<u8>>, zip::CompressionMethod)>) -> bool {
    if parts.iter().any(|(n, _, _)| n.eq_ignore_ascii_case("word/styles.xml")) {
        return false;
    }
    let Some(doc_rels) = parts.iter().position(|(n, _, _)| n.eq_ignore_ascii_case("word/_rels/document.xml.rels")) else {
        return false;
    };
    let Some(types) = parts.iter().position(|(n, _, _)| n.eq_ignore_ascii_case("[Content_Types].xml")) else {
        return false;
    };
    let styles_type = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles";
    let rels = String::from_utf8_lossy(parts[doc_rels].1.as_deref().unwrap_or_default()).to_string();
    if rels.contains(styles_type) || !rels.contains("</Relationships>") {
        return false;
    }
    let ct = String::from_utf8_lossy(parts[types].1.as_deref().unwrap_or_default()).to_string();
    if !ct.contains("</Types>") {
        return false;
    }
    let rels = rels.replace(
        "</Relationships>",
        &format!("<Relationship Id=\"rIdOpenDuruStyles\" Type=\"{styles_type}\" Target=\"styles.xml\"/></Relationships>"),
    );
    let ct = ct.replace(
        "</Types>",
        "<Override PartName=\"/word/styles.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml\"/></Types>",
    );
    parts[doc_rels].1 = Some(rels.into_bytes());
    parts[types].1 = Some(ct.into_bytes());
    let styles = concat!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>",
        "<w:styles xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\">",
        "<w:docDefaults><w:rPrDefault><w:rPr>",
        "<w:rFonts w:ascii=\"맑은 고딕\" w:hAnsi=\"맑은 고딕\" w:cs=\"맑은 고딕\"/>",
        "<w:sz w:val=\"22\"/><w:szCs w:val=\"22\"/>",
        "</w:rPr></w:rPrDefault><w:pPrDefault><w:pPr/></w:pPrDefault></w:docDefaults>",
        "</w:styles>"
    );
    parts.push(("word/styles.xml".to_string(), Some(styles.as_bytes().to_vec()), zip::CompressionMethod::Deflated));
    true
}

pub type Part = (String, Option<Vec<u8>>, zip::CompressionMethod);

/// 부분 하나를 손질할 때 함께 보는 다른 부분의 값
pub struct Normalizer {
    theme: crate::fx::ThemeInfo,
    theme_fonts: bool,
    small_caps: crate::smallcaps::SmallCapsStyles,
    web: crate::webdiv::WebDivs,
}

impl Normalizer {
    /// OPENDURU PATCH 0033·0097: 도형 스타일 색을 풀 테마, 작은 대문자를 쓰는 스타일.
    pub fn new(theme: &str, styles: &str, web: &str) -> Self {
        Self { theme_fonts: theme.contains("<a:minorFont"), theme: crate::fx::ThemeInfo::parse(theme).with_styles(styles), small_caps: crate::smallcaps::SmallCapsStyles::read(styles), web: crate::webdiv::WebDivs::read(web, styles) }
    }

    /// 손질한 내용. 손질할 것이 없으면 None.
    pub fn part(&self, name: &str, data: &[u8], outliner: &crate::vmlshape::Outliner) -> Option<Vec<u8>> {
        let mut data = data.to_vec();
        let mut any = false;
        let lower = name.to_ascii_lowercase();
        if lower.ends_with(".xml") || lower.ends_with(".rels") {
            if let Some(fixed) = collapse_empty_elements(&data) {
                data = fixed;
                any = true;
            }
            if self.theme_fonts && lower.starts_with("word/") {
                if let Some(fixed) = std::str::from_utf8(&data).ok().and_then(theme_fonts_win) {
                    data = fixed.into_bytes();
                    any = true;
                }
            }
            if lower == "word/fonttable.xml" {
                if let Some(fixed) = std::str::from_utf8(&data).ok().and_then(order_font_facts) {
                    data = fixed.into_bytes();
                    any = true;
                }
            }
            if lower == "word/numbering.xml" {
                if let Some(fixed) = std::str::from_utf8(&data).ok().and_then(legacy_numbers_touch_text) {
                    data = fixed.into_bytes();
                    any = true;
                }
            }
            // OPENDURU PATCH 0030: 묶음 도형의 0인 자식 좌표 범위는 배율 1로.
            let story = lower == "word/document.xml"
                || (lower.starts_with("word/header") || lower.starts_with("word/footer"))
                    && lower.ends_with(".xml");
            if story {
                if let Some(fixed) =
                    std::str::from_utf8(&data).ok().and_then(crate::fx::fix_zero_child_extent)
                {
                    data = fixed.into_bytes();
                    any = true;
                }
                // OPENDURU PATCH 0093: 스마트 태그·사용자 XML은 껍데기만 벗긴다.
                if let Some(fixed) = std::str::from_utf8(&data).ok().and_then(unwrap_tags) {
                    data = fixed.into_bytes();
                    any = true;
                }
                // OPENDURU PATCH 0099: 숨긴 채움·선.
                if let Some(fixed) = std::str::from_utf8(&data).ok().and_then(drop_hidden_properties) {
                    data = fixed.into_bytes();
                    any = true;
                }
                // OPENDURU PATCH 0098: 원 문자 필드.
                if let Some(fixed) = std::str::from_utf8(&data).ok().and_then(crate::eqfield::rewrite) {
                    data = fixed.into_bytes();
                    any = true;
                }
                // OPENDURU PATCH 0097: 작은 대문자는 크기가 바뀌는 자리마다 나눈다.
                if let Some(fixed) =
                    std::str::from_utf8(&data).ok().and_then(|x| crate::smallcaps::split(x, &self.small_caps))
                {
                    data = fixed.into_bytes();
                    any = true;
                }
                // OPENDURU PATCH 0107: 웹에서 붙여 온 글의 묶음 여백.
                if let Some(fixed) = std::str::from_utf8(&data).ok().and_then(|x| self.web.apply(x)) {
                    data = fixed.into_bytes();
                    any = true;
                }
                // OPENDURU PATCH 0070: 자리를 차지하지 않는 숨긴 문단.
                if let Some(fixed) = std::str::from_utf8(&data).ok().and_then(crate::hidden::remove) {
                    data = fixed.into_bytes();
                    any = true;
                }
                // OPENDURU PATCH 0069: 엔진이 모르는 수식 꼴을 아는 꼴로.
                if let Some(fixed) = std::str::from_utf8(&data).ok().and_then(crate::mathfix::rewrite) {
                    data = fixed.into_bytes();
                    any = true;
                }
                // OPENDURU PATCH 0033: 도형 스타일의 채움·선을 도형 속성에.
                if let Some(fixed) = std::str::from_utf8(&data)
                    .ok()
                    .and_then(|x| crate::fx::apply_shape_styles(x, &self.theme))
                {
                    data = fixed.into_bytes();
                    any = true;
                }
                // OPENDURU PATCH 0031: 떠 있는 묶음 도형을 낱개 도형으로.
                if let Some(fixed) =
                    std::str::from_utf8(&data).ok().and_then(crate::fx::explode_groups)
                {
                    data = fixed.into_bytes();
                    any = true;
                }
            }
            // OPENDURU PATCH 0018: 본문의 옛 VML 그림을 DrawingML 그림으로.
            // OPENDURU PATCH 0021: 표 행 속성 예외(tblPrEx)의 테두리·칸 여백을 칸 속성으로.
            if lower.starts_with("word/")
                && (lower.contains("document") || lower.contains("header") || lower.contains("footer"))
            {
                if let Some(fixed) =
                    std::str::from_utf8(&data).ok().and_then(crate::tblprex::apply_row_exceptions)
                {
                    data = fixed.into_bytes();
                    any = true;
                }
            }
            // OPENDURU PATCH 0061·0062: 도형·글 상자·묶음·워드아트도.
            if lower == "word/document.xml" {
                if let Some(fixed) =
                    std::str::from_utf8(&data).ok().and_then(|x| crate::vmlshape::convert(x, outliner))
                {
                    data = fixed.into_bytes();
                    any = true;
                }
            }
        } else if data.starts_with(b"\x89PNG") {
            // OPENDURU PATCH 0020: 8비트가 아닌 PNG는 rdocx의 PDF 출력이 못 그리므로 8비트로.
            if let Some(png) = crate::gif::png_to_8bit(&data) {
                data = png;
                any = true;
            }
        } else if let Some(rgb) = crate::crop::gray_jpeg_to_rgb(&data) {
            // OPENDURU PATCH 0063: 색 성분이 하나인 흑백 JPEG를 rdocx의 PDF 출력은 RGB로 적어 그림이 깨진다.
            data = rgb;
            any = true;
        } else if data.starts_with(b"GIF8") {
            // OPENDURU PATCH 0013: GIF는 rdocx의 PDF 출력이 못 그리므로 PNG로.
            if let Some(png) = crate::gif::gif_to_png(&data) {
                data = png;
                any = true;
            }
        }
        any.then_some(data)
    }
}

/// 여러 부분에 걸친 손질. 바뀐 것이 있으면 true.
pub fn finish(parts: &mut Vec<Part>) -> bool {
    let mut any = false;
    // OPENDURU PATCH 0036: 잘린 그림(a:srcRect)은 잘라 낸 그림 파일로.
    if crate::crop::crop_pictures(parts) {
        any = true;
    }
    // OPENDURU PATCH 0041: 스타일 부분(styles.xml)이 없는 문서는 워드(한국어판)가 기본 글자를
    // 맑은 고딕 11pt로 둔다(편지 학습지 21개: 빈 문단 한 줄 19.06pt = 맑은 고딕 11pt, 빈칸도 맑은 고딕 11pt로 찍힘).
    if add_default_styles(parts) {
        any = true;
    }
    any
}

/// DOCX 패키지(zip)의 XML 부분을 손질한 새 패키지. 손질할 것이 없거나 zip이 아니면 None.
pub fn normalize_package(bytes: &[u8], outliner: &crate::vmlshape::Outliner) -> Option<Vec<u8>> {
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).ok()?;
    let mut text = |name: &str| {
        let mut t = String::new();
        if let Ok(mut f) = archive.by_name(name) {
            let _ = f.read_to_string(&mut t);
        }
        t
    };
    let normalizer = Normalizer::new(&text("word/theme/theme1.xml"), &text("word/styles.xml"), &text("word/webSettings.xml"));
    let mut parts = Vec::with_capacity(archive.len());
    let mut any = false;
    for k in 0..archive.len() {
        let mut file = archive.by_index(k).ok()?;
        let name = file.name().ok()?.to_string();
        if file.is_dir() {
            parts.push((name, None, file.compression()));
            continue;
        }
        let mut data = Vec::new();
        file.read_to_end(&mut data).ok()?;
        if let Some(fixed) = normalizer.part(&name, &data, outliner) {
            data = fixed;
            any = true;
        }
        parts.push((name, Some(data), file.compression()));
    }
    if !finish(&mut parts) && !any {
        return None;
    }
    let mut out = Cursor::new(Vec::new());
    {
        let mut writer = zip::ZipWriter::new(&mut out);
        for (name, data, method) in parts {
            let options = zip::write::SimpleFileOptions::default().compression_method(
                if method == zip::CompressionMethod::Stored { method } else { zip::CompressionMethod::Deflated },
            );
            match data {
                None => writer.add_directory(name, options).ok()?,
                Some(d) => {
                    writer.start_file(name, options).ok()?;
                    writer.write_all(&d).ok()?;
                }
            }
        }
        writer.finish().ok()?;
    }
    Some(out.into_inner())
}

#[cfg(test)]
mod tests {
    use super::collapse_empty_elements as c;
    #[test]
    fn font_facts_follow_the_schema_order() {
        let f = super::order_font_facts;
        assert_eq!(
            f(r#"<w:fonts><w:font w:name="A"><w:family w:val="auto"/><w:altName w:val="B"/><w:charset w:val="00"/></w:font></w:fonts>"#).unwrap(),
            r#"<w:fonts><w:font w:name="A"><w:altName w:val="B"/><w:charset w:val="00"/><w:family w:val="auto"/></w:font></w:fonts>"#
        );
        assert!(f(r#"<w:font w:name="A"><w:charset w:val="00"/><w:family w:val="auto"/></w:font>"#).is_none());
        assert!(f(r#"<w:font w:name="A"><w:family w:val="auto"/><x:other/><w:charset w:val="00"/></w:font>"#).is_none());
    }

    #[test]
    fn a_legacy_number_without_room_touches_its_text() {
        let level = |legacy: &str, suff: &str| format!(r#"<w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/>{suff}<w:lvlText w:val="*"/>{legacy}</w:lvl>"#);
        let f = super::legacy_numbers_touch_text;
        let zero = r#"<w:legacy w:legacy="1" w:legacySpace="0" w:legacyIndent="0"/>"#;
        assert_eq!(f(&level(zero, "")).unwrap(), level(zero, r#"<w:suff w:val="nothing"/>"#));
        assert!(f(&level(r#"<w:legacy w:legacy="1" w:legacySpace="0" w:legacyIndent="360"/>"#, "")).is_none());
        assert!(f(&level(zero, r#"<w:suff w:val="space"/>"#)).is_none());
        assert!(f(&level("", "")).is_none());
    }

    #[test]
    fn a_theme_font_beats_the_name_beside_it() {
        let f = super::theme_fonts_win;
        assert_eq!(
            f(r#"<w:rFonts w:ascii="굴림" w:eastAsia="굴림" w:asciiTheme="minorHAnsi"/><w:rFonts w:ascii="바탕"/>"#).unwrap(),
            r#"<w:rFonts w:eastAsia="굴림" w:asciiTheme="minorHAnsi"/><w:rFonts w:ascii="바탕"/>"#
        );
        assert!(f(r#"<w:rFonts w:ascii="바탕"/>"#).is_none());
    }
    #[test]
    fn keeps_text_inside_smart_tags() {
        let u = super::unwrap_tags;
        assert_eq!(
            u("<w:p><w:smartTag w:element='a'><w:smartTagPr><w:attr/></w:smartTagPr><w:smartTag><w:r/></w:smartTag></w:smartTag></w:p>").unwrap(),
            "<w:p><w:r/></w:p>"
        );
        assert!(u("<w:p><w:r/></w:p>").is_none());
    }
    #[test]
    fn hidden_shape_properties_are_not_painted() {
        assert_eq!(
            super::drop_hidden_properties("<wps:spPr><a:noFill/><a:extLst><a:ext uri=\"x\"><a14:hiddenLine w=\"1\"><a:solidFill/></a14:hiddenLine></a:ext></a:extLst></wps:spPr>").unwrap(),
            "<wps:spPr><a:noFill/><a:extLst></a:extLst></wps:spPr>"
        );
        assert!(super::drop_hidden_properties("<a:noFill/>").is_none());
    }
    #[test]
    fn collapses_only_truly_empty() {
        assert_eq!(c(b"<w:sz w:val=\"22\"></w:sz>").unwrap(), b"<w:sz w:val=\"22\"/>".to_vec());
        assert!(c(b"<w:t> </w:t>").is_none());
        assert!(c(b"<w:t xml:space=\"preserve\"></w:t >").is_none());
        assert_eq!(c(b"<a x='>'></a><b/>").unwrap(), b"<a x='>'/><b/>".to_vec());
        assert!(c(b"<!-- <a></a> --><x>1</x>").is_none());
        assert_eq!(c(b"<w:p><w:r></w:r></w:p>").unwrap(), b"<w:p><w:r/></w:p>".to_vec());
    }
}
