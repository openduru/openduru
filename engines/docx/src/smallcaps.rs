//! OPENDURU PATCH 0097: 작은 대문자(w:smallCaps)가 걸린 글을 크기가 바뀌는 자리마다 나눈다. 워드는 소문자와
//! 빈칸만 작게 찍고 대문자·숫자·문장 부호는 제 크기로 찍는다. 엔진은 run 하나를 한 크기로 찍는다.

use std::collections::HashMap;

/// 작은 대문자가 걸린 스타일들.
#[derive(Default)]
pub struct SmallCapsStyles {
    styles: HashMap<String, bool>,
    default_paragraph: bool,
}

fn attribute<'a>(tag: &'a str, name: &str) -> Option<&'a str> {
    let at = tag.find(&format!("{name}=\""))? + name.len() + 2;
    tag[at..].split('"').next()
}

/// `xml` 안의 첫 `<w:smallCaps>`가 켰는지 껐는지.
fn small_caps(xml: &str) -> Option<bool> {
    let xml = xml.split("<w:rPrChange").next()?;
    let tag = xml[xml.find("<w:smallCaps")?..].split('>').next()?;
    Some(!matches!(attribute(tag, "w:val"), Some("0" | "false" | "off")))
}

impl SmallCapsStyles {
    pub fn read(xml: &str) -> Self {
        let mut own = HashMap::new();
        let mut default = None;
        for part in xml.split("<w:style ").skip(1) {
            let body = part.split("</w:style>").next().unwrap_or("");
            let head = body.split('>').next().unwrap_or("");
            let Some(id) = attribute(head, "w:styleId") else { continue };
            let based = body
                .find("<w:basedOn")
                .and_then(|at| attribute(body[at..].split('>').next()?, "w:val"));
            own.insert(id, (small_caps(body), based));
            if attribute(head, "w:type") == Some("paragraph") && matches!(attribute(head, "w:default"), Some("1" | "true")) {
                default = Some(id);
            }
        }
        let effective = |id: &str| {
            let mut next = Some(id);
            for _ in 0..32 {
                match next.and_then(|id| own.get(id)) {
                    Some((Some(on), _)) => return *on,
                    Some((None, based)) => next = *based,
                    None => return false,
                }
            }
            false
        };
        Self {
            styles: own.keys().map(|id| ((*id).to_string(), effective(id))).collect(),
            default_paragraph: default.is_some_and(effective),
        }
    }

    fn has(&self, id: &str) -> bool {
        self.styles.get(id).copied().unwrap_or(false)
    }
}

/// 이어지는 작은 글자와 큰 글자를 나눈다.
fn pieces(text: &str) -> Vec<&str> {
    let mut out = Vec::new();
    let (mut from, mut last) = (0, None);
    let mut at = 0;
    while at < text.len() {
        // `&amp;` 같은 것은 한 글자다.
        let rest = &text[at..];
        let c = rest.chars().next().unwrap_or(' ');
        let length = if c == '&' { rest.find(';').map_or(1, |k| k + 1) } else { c.len_utf8() };
        let small = c.is_lowercase() || c == ' ';
        if last.is_some_and(|last| last != small) {
            out.push(&text[from..at]);
            from = at;
        }
        last = Some(small);
        at += length;
    }
    out.push(&text[from..]);
    out
}

pub fn split(xml: &str, styles: &SmallCapsStyles) -> Option<String> {
    if !xml.contains("<w:smallCaps") && !styles.default_paragraph && !styles.styles.values().any(|on| *on) {
        return None;
    }
    let mut out = String::with_capacity(xml.len());
    let mut from = 0;
    let mut at = 0;
    let mut paragraphs: Vec<bool> = Vec::new();
    // (여는 태그, 글자 속성, 작은 대문자)
    let mut runs: Vec<(&str, &str, bool)> = Vec::new();
    while let Some(k) = xml[at..].find('<').map(|k| at + k) {
        let end = k + xml[k..].find('>')? + 1;
        let tag = &xml[k..end];
        at = end;
        let name = tag[1..].split([' ', '\t', '\r', '\n', '/', '>']).next().unwrap_or("");
        match name {
            "w:p" if !tag.ends_with("/>") => paragraphs.push(styles.default_paragraph),
            "w:pStyle" => {
                if let (Some(last), Some(id)) = (paragraphs.last_mut(), attribute(tag, "w:val")) {
                    *last = styles.has(id);
                }
            }
            "w:r" if !tag.ends_with("/>") => {
                runs.push((tag, "", paragraphs.last().copied().unwrap_or(false)));
            }
            "w:rPr" if !tag.ends_with("/>") => {
                let mut close = end + xml[end..].find("</w:rPr>")? + "</w:rPr>".len();
                if xml[k..close].contains("<w:rPrChange") {
                    let change = k + xml[k..].find("</w:rPrChange>")?;
                    close = change + xml[change..].find("</w:rPr>")? + "</w:rPr>".len();
                }
                let properties = &xml[k..close];
                // 문단 기호의 속성(pPr 안)은 run 밖에 있다.
                if let Some(run) = runs.last_mut().filter(|run| run.1.is_empty()) {
                    run.1 = properties;
                    let style = properties
                        .find("<w:rStyle")
                        .and_then(|at| attribute(properties[at..].split('>').next()?, "w:val"));
                    run.2 = small_caps(properties).unwrap_or(run.2 || style.is_some_and(|id| styles.has(id)));
                }
                at = close;
            }
            "w:t" if !tag.ends_with("/>") => {
                let close = end + xml[end..].find("</w:t>")?;
                at = close + "</w:t>".len();
                let Some((open, properties, true)) = runs.last().copied() else { continue };
                let pieces = pieces(&xml[end..close]);
                if pieces.len() < 2 {
                    continue;
                }
                out.push_str(&xml[from..k]);
                for (index, piece) in pieces.iter().enumerate() {
                    if index > 0 {
                        out.push_str("</w:r>");
                        out.push_str(open);
                        out.push_str(properties);
                    }
                    out.push_str("<w:t xml:space=\"preserve\">");
                    out.push_str(piece);
                    out.push_str("</w:t>");
                }
                from = at;
            }
            "" => match tag {
                "</w:p>" => {
                    paragraphs.pop();
                }
                "</w:r>" => {
                    runs.pop();
                }
                _ => {}
            },
            _ => {}
        }
    }
    if from == 0 {
        return None;
    }
    out.push_str(&xml[from..]);
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_where_the_size_changes() {
        let styles = SmallCapsStyles::read(
            "<w:style w:type=\"paragraph\" w:styleId=\"A\"><w:rPr><w:smallCaps/></w:rPr></w:style>\
             <w:style w:type=\"paragraph\" w:styleId=\"B\"><w:basedOn w:val=\"A\"/></w:style>",
        );
        assert!(styles.has("B"));
        let run = |t: &str| format!("<w:r><w:rPr><w:b/></w:rPr><w:t xml:space=\"preserve\">{t}</w:t></w:r>");
        assert_eq!(
            split("<w:p><w:pPr><w:pStyle w:val=\"B\"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>Ab c&amp;1</w:t></w:r></w:p>", &styles).unwrap(),
            format!("<w:p><w:pPr><w:pStyle w:val=\"B\"/></w:pPr>{}{}{}</w:p>", run("A"), run("b c"), run("&amp;1"))
        );
        assert!(split("<w:p><w:r><w:t>Ab</w:t></w:r></w:p>", &styles).is_none());
        assert!(split("<w:p><w:r><w:rPr><w:smallCaps w:val=\"0\"/></w:rPr><w:t>Ab</w:t></w:r></w:p>", &styles).is_none());
    }
}
