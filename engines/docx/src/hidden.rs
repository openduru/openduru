//! 숨긴 문단 표시(OPENDURU PATCH 0070).
//!
//! 문단 표시에 숨김(`w:vanish`)을 준 빈 문단은 워드가 자리를 두지 않는다. 표와 표 사이에 많이 쓰인다.
//! 뒤에 문단이나 표가 이어질 때만 뺀다(칸과 본문의 마지막 문단은 있어야 한다). 책갈피는 남긴다.

/// 자리를 차지하지 않는 문단을 본문 XML에서 뺀다. 바뀐 것이 없으면 None.
pub fn remove(xml: &str) -> Option<String> {
    if !xml.contains("<w:vanish") {
        return None;
    }
    let mut out = String::with_capacity(xml.len());
    let mut rest = xml;
    let mut changed = false;
    while let Some(start) = rest.find("<w:p ").into_iter().chain(rest.find("<w:p>")).min() {
        let Some(end) = rest[start..].find("</w:p>").map(|i| start + i + 6) else { break };
        let paragraph = &rest[start..end];
        let follows = rest[end..].trim_start();
        let kept = (follows.starts_with("<w:p ") || follows.starts_with("<w:p>") || follows.starts_with("<w:tbl>"))
            .then(|| hidden(paragraph))
            .flatten();
        out.push_str(&rest[..start]);
        match kept {
            Some(bookmarks) => {
                out.push_str(&bookmarks);
                changed = true;
                rest = &rest[end..];
            }
            // 글 상자 안에도 문단이 있으므로 여는 태그만 지난다.
            None => {
                let tag = start + rest[start..].find('>')? + 1;
                out.push_str(&rest[start..tag]);
                rest = &rest[tag..];
            }
        }
    }
    out.push_str(rest);
    changed.then_some(out)
}

/// 숨긴 빈 문단이면 남길 책갈피.
fn hidden(paragraph: &str) -> Option<String> {
    let open = paragraph.find('>')? + 1;
    let body = &paragraph[open..paragraph.len() - "</w:p>".len()];
    let properties = body.strip_prefix("<w:pPr>")?;
    let end = properties.find("</w:pPr>")?;
    let (properties, mut content) = (&properties[..end], &properties[end + "</w:pPr>".len()..]);
    let mark = &properties[properties.find("<w:rPr>")?..];
    let vanish = &mark[mark.find("<w:vanish")?..];
    let vanish = &vanish[..vanish.find('>')?];
    if properties.contains("<w:sectPr")
        || matches!(crate::fx::attr(vanish, "w:val"), Some("0" | "false" | "off"))
        || vanish.trim_end_matches('/') != "<w:vanish" && crate::fx::attr(vanish, "w:val").is_none()
    {
        return None;
    }
    let mut bookmarks = String::new();
    while !content.trim_start().is_empty() {
        content = content.trim_start();
        let end = content.find("/>")? + 2;
        let tag = &content[..end];
        if tag[1..].contains('<') {
            return None;
        }
        if tag.starts_with("<w:bookmark") {
            bookmarks.push_str(tag);
        } else if !tag.starts_with("<w:proofErr") {
            return None;
        }
        content = &content[end..];
    }
    Some(bookmarks)
}

#[cfg(test)]
mod tests {
    use super::remove;

    #[test]
    fn hidden_empty_paragraphs_leave_only_their_bookmarks() {
        let mark = "<w:pPr><w:rPr><w:vanish/></w:rPr></w:pPr>";
        let next = "<w:p><w:r><w:t>x</w:t></w:r></w:p>";
        assert_eq!(remove(&format!("<w:p>{mark}</w:p>{next}")).unwrap(), next);
        assert_eq!(remove(&format!("<w:p a=\"1\">{mark}<w:bookmarkStart w:id=\"1\"/></w:p><w:tbl>")).unwrap(), "<w:bookmarkStart w:id=\"1\"/><w:tbl>");
        // 글이 있거나, 숨김을 껐거나, 뒤에 이어지는 것이 없으면 그대로.
        assert!(remove(&format!("<w:p>{mark}<w:r><w:t>y</w:t></w:r></w:p>{next}")).is_none());
        assert!(remove(&format!("<w:p>{}</w:p>{next}", mark.replace("vanish/", "vanish w:val=\"0\"/"))).is_none());
        assert!(remove(&format!("<w:p>{mark}</w:p></w:tc>")).is_none());
    }
}
