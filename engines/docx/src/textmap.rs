//! 그린 글자 ↔ 원본 문단·글자 자리. 편집할 때 누른 곳이 원본 XML의 어디인지 찾는 바탕이다.
//!
//! 읽기 전에 원본의 `<w:p>`마다 차례 번호(`odp`)를 적는다. normalize.rs가 문단을 옮기거나 고쳐 적어도 번호는 따라가고,
//! 쪽 배치 결과의 글 조각은 그 번호와 문단 안 글자 자리를 가리킨다.
use crate::Fonts;
use oxml_layout::PositionedElement;
use std::io::{Cursor, Read, Write};

/// 글 조각 하나. 문단 번호가 없으면 원본에 없는 글자(번호·필드 값 등)다.
pub struct Piece {
    pub page: usize,
    pub x: f64,
    pub y: f64,
    pub size: f64,
    pub text: String,
    /// (배치 결과의 문단, 글자 처음, 글자 끝)
    pub source: Option<(u32, u32, u32)>,
    pub field: bool,
    pub note: bool,
}
/// 배치 결과의 문단 하나
pub struct Node {
    pub mark: Option<u32>,
    pub story: String,
    pub text: String,
}
pub struct TextMap {
    /// 원본 문단 번호 → (부분 이름, 그 부분에서 몇 번째 `<w:p>`인가)
    pub paragraphs: Vec<(String, u32)>,
    pub nodes: Vec<Node>,
    pub pieces: Vec<Piece>,
}

/// 글이 든 부분인가(본문·머리말·꼬리말·각주·미주)
pub(crate) fn is_story(name: &str) -> bool {
    let name = name.to_ascii_lowercase();
    name.strip_prefix("word/").and_then(|n| n.strip_suffix(".xml")).is_some_and(|n| {
        ["document", "header", "footer", "footnotes", "endnotes"].iter().any(|k| {
            n.strip_prefix(k).is_some_and(|rest| rest.bytes().all(|b| b.is_ascii_digit()))
        })
    })
}

/// `<w:p>`마다 번호를 적는다. 주석과 CDATA 안은 건드리지 않는다.
pub(crate) fn stamp(xml: &str, next: &mut u32) -> String {
    let mut out = String::with_capacity(xml.len() + xml.len() / 16);
    let mut rest = xml;
    while let Some(at) = rest.find('<') {
        out.push_str(&rest[..at]);
        rest = &rest[at..];
        let skip = [("<!--", "-->"), ("<![CDATA[", "]]>")].iter()
            .find(|(open, _)| rest.starts_with(open))
            .map(|(_, close)| rest.find(close).map_or(rest.len(), |e| e + close.len()));
        if let Some(end) = skip {
            out.push_str(&rest[..end]);
            rest = &rest[end..];
        } else if rest.strip_prefix("<w:p").is_some_and(|r| r.starts_with(['>', '/', ' ', '\t', '\r', '\n'])) {
            out.push_str(&format!("<w:p odp=\"{next}\""));
            *next += 1;
            rest = &rest[4..];
        } else {
            out.push('<');
            rest = &rest[1..];
        }
    }
    out.push_str(rest);
    out
}

fn stamp_package(bytes: &[u8]) -> Option<(Vec<u8>, Vec<(String, u32)>)> {
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).ok()?;
    let mut writer = zip::ZipWriter::new(Cursor::new(Vec::new()));
    let mut paragraphs = vec![];
    for k in 0..archive.len() {
        let mut file = archive.by_index(k).ok()?;
        let name = file.name().ok()?.to_string();
        if file.is_dir() { continue }
        let mut data = vec![];
        file.read_to_end(&mut data).ok()?;
        if is_story(&name) {
            if let Ok(xml) = std::str::from_utf8(&data) {
                let first = paragraphs.len() as u32;
                let mut next = first;
                let fixed = stamp(xml, &mut next);
                paragraphs.extend((0..next - first).map(|i| (name.clone(), i)));
                data = fixed.into_bytes();
            }
        }
        writer.start_file(name, zip::write::SimpleFileOptions::default()).ok()?;
        writer.write_all(&data).ok()?;
    }
    Some((writer.finish().ok()?.into_inner(), paragraphs))
}

/// 자식 좌표를 쪽 좌표로 옮기며 글 조각을 모은다
fn collect(elements: &[PositionedElement], page: usize, out: &mut Vec<Piece>) {
    for element in elements {
        let run = match element {
            PositionedElement::Text(run) => run.clone(),
            PositionedElement::MultilingualText(run) => run.legacy_projection(),
            PositionedElement::Group(group) => { collect(&group.children, page, out); continue }
            PositionedElement::MarkedContent { children, .. } => { collect(children, page, out); continue }
            _ => continue,
        };
        out.push(Piece {
            page, x: run.origin.x, y: run.origin.y, size: run.font_size, text: run.text,
            source: run.source.map(|s| (s.node.get(), s.char_start, s.char_end)),
            field: run.field_kind.is_some() || run.field_source.is_some(),
            note: run.note.is_some() || run.note_reference_source.is_some(),
        });
    }
}

pub fn text_map(bytes: &[u8], fonts: &Fonts) -> Result<TextMap, String> {
    let (stamped, paragraphs) = stamp_package(bytes).ok_or("DOCX 꾸러미를 읽지 못함")?;
    let (layout, _, _) = crate::lay_out(&stamped, fonts)?;
    let nodes = (1..)
        .map_while(oxml_layout::SourceNodeId::new)
        .map_while(|id| layout.source_node(id).map(|path| Node {
            mark: layout.openduru_paragraph(id).and_then(|p| p.0),
            story: format!("{:?}", path.story).split([' ', '{']).next().unwrap_or("").to_string(),
            text: layout.openduru_paragraph(id).map_or(String::new(), |p| p.1.to_string()),
        }))
        .collect();
    let mut pieces = vec![];
    for (page, frame) in layout.layout.pages.iter().enumerate() { collect(&frame.elements, page, &mut pieces); }
    Ok(TextMap { paragraphs, nodes, pieces })
}

impl TextMap {
    pub fn to_json(&self) -> serde_json::Value {
        serde_json::json!({
            "paragraphs": self.paragraphs,
            "nodes": self.nodes.iter().map(|n| serde_json::json!([n.mark, n.story, n.text])).collect::<Vec<_>>(),
            "pieces": self.pieces.iter().map(|p| serde_json::json!([p.page, p.x, p.y, p.size, p.text, p.source, p.field, p.note])).collect::<Vec<_>>(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn numbers_only_paragraph_starts() {
        let mut n = 5;
        assert_eq!(
            stamp("<w:p><w:pPr/><!-- <w:p> --></w:p><w:p w:x=\"1\"/><w:pict/><w:p/>", &mut n),
            "<w:p odp=\"5\"><w:pPr/><!-- <w:p> --></w:p><w:p odp=\"6\" w:x=\"1\"/><w:pict/><w:p odp=\"7\"/>"
        );
        assert_eq!(n, 8);
    }

    #[test]
    fn drawn_text_points_back_to_its_paragraph() {
        let mut doc = rdocx::Document::new();
        for t in ["abc def", "", "xyz"] { doc.add_paragraph(t); }
        let bytes = doc.to_bytes().unwrap();
        let map = text_map(&bytes, &Fonts::default()).unwrap();
        let found: Vec<_> = map.pieces.iter().map(|p| {
            let (node, start, end) = p.source.unwrap();
            let node = &map.nodes[node as usize - 1];
            assert_eq!(node.text.chars().skip(start as usize).take((end - start) as usize).collect::<String>(), p.text);
            (node.mark.unwrap(), start)
        }).collect();
        assert_eq!(found.first(), Some(&(0, 0)));
        assert_eq!(found.last(), Some(&(2, 0)));
    }
}
