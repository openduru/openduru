//! 웹에서 붙여 온 글의 묶음 여백(OPENDURU PATCH 0107).
//!
//! 웹 글을 붙이면 문단(`w:pPr/w:divId`)과 표 행(`w:trPr/w:divId`)이 webSettings.xml의 묶음(`w:div`)을 가리키고,
//! 워드는 그 묶음의 위아래 여백(marTop·marBottom)을 쪽 배치에 쓴다. 문단은 제 간격과 묶음 여백 중 큰 쪽을 쓰고,
//! 표에는 제 간격이 없으므로 앞뒤 문단의 간격에 더한다.
use std::collections::HashMap;

/// 글자 사이의 자리(시작, 끝)
type Span = (usize, usize);

fn attr<'a>(tag: &'a str, name: &str) -> Option<&'a str> {
    let from = tag.find(&format!(" {name}=\""))? + name.len() + 3;
    tag[from..].split('"').next()
}
/// 묶음 번호 → (위, 아래) 여백. 단위는 1/20pt. 여백이 있는 것만.
#[derive(Default)]
pub struct WebDivs {
    margins: HashMap<String, (i32, i32)>,
    styles: HashMap<String, Style>,
    default_style: String,
    defaults: Spacing,
}
#[derive(Default)]
struct Style {
    based_on: Option<String>,
    spacing: Spacing,
}
#[derive(Clone, Copy, Default)]
struct Spacing {
    before: Option<i32>,
    after: Option<i32>,
    auto_before: Option<bool>,
    auto_after: Option<bool>,
}
impl Spacing {
    fn read(xml: &str) -> Self {
        let Some(tag) = tag_of(xml, "w:spacing") else { return Self::default() };
        let num = |n: &str| attr(tag, n).and_then(|v| v.parse().ok());
        let on = |n: &str| attr(tag, n).map(|v| !matches!(v, "0" | "false" | "off"));
        Self { before: num("w:before"), after: num("w:after"), auto_before: on("w:beforeAutospacing"), auto_after: on("w:afterAutospacing") }
    }
    fn over(self, base: Self) -> Self {
        Self {
            before: self.before.or(base.before),
            after: self.after.or(base.after),
            auto_before: self.auto_before.or(base.auto_before),
            auto_after: self.auto_after.or(base.auto_after),
        }
    }
    /// 워드의 자동 간격은 14pt
    fn top(self) -> i32 { if self.auto_before == Some(true) { 280 } else { self.before.unwrap_or(0) } }
    fn bottom(self) -> i32 { if self.auto_after == Some(true) { 280 } else { self.after.unwrap_or(0) } }
}
/// `<이름 …>` 태그 하나(여는 태그만)
fn tag_of<'a>(xml: &'a str, name: &str) -> Option<&'a str> {
    let open = format!("<{name}");
    let at = xml.match_indices(&open).map(|m| m.0).find(|k| matches!(xml.as_bytes().get(k + open.len()), Some(b' ' | b'/' | b'>')))?;
    Some(&xml[at..at + xml[at..].find('>')? + 1])
}
/// 문단 속성(글자 속성은 뺀 것)
fn paragraph_props(p: &str) -> &str {
    let head = &p[..p.find('>').map_or(p.len(), |k| k + 1)];
    let rest = &p[head.len()..];
    if head.ends_with("/>") || !rest.starts_with("<w:pPr>") { return "" }
    let props = &rest[7..rest.find("</w:pPr>").unwrap_or(7)];
    props.split("<w:rPr>").next().unwrap_or("")
}

impl WebDivs {
    pub fn read(web: &str, styles: &str) -> Self {
        let mut out = Self::default();
        for part in web.split("<w:div ").skip(1) {
            let Some(id) = attr(&format!(" {part}"), "w:id").map(str::to_owned) else { continue };
            let margin = |n: &str| tag_of(part, n).and_then(|t| attr(t, "w:val")).and_then(|v| v.parse::<i32>().ok()).unwrap_or(0).clamp(0, 31680);
            let m = (margin("w:marTop"), margin("w:marBottom"));
            if m != (0, 0) { out.margins.insert(id, m); }
        }
        if out.margins.is_empty() { return out }
        if let Some(d) = styles.split("<w:pPrDefault>").nth(1) {
            out.defaults = Spacing::read(d.split("</w:pPrDefault>").next().unwrap_or(""));
        }
        for part in styles.split("<w:style ").skip(1) {
            let body = part.split("</w:style>").next().unwrap_or("");
            let head = format!(" {}", body.split('>').next().unwrap_or(""));
            if attr(&head, "w:type") != Some("paragraph") { continue }
            let Some(id) = attr(&head, "w:styleId") else { continue };
            if matches!(attr(&head, "w:default"), Some("1" | "true" | "on")) { out.default_style = id.to_owned() }
            out.styles.insert(id.to_owned(), Style { based_on: tag_of(body, "w:basedOn").and_then(|t| attr(t, "w:val")).map(str::to_owned), spacing: Spacing::read(body) });
        }
        out
    }

    fn spacing(&self, props: &str) -> Spacing {
        let mut out = Spacing::read(props);
        let mut id = tag_of(props, "w:pStyle").and_then(|t| attr(t, "w:val")).unwrap_or(&self.default_style);
        for _ in 0..20 {
            let Some(style) = self.styles.get(id) else { break };
            out = out.over(style.spacing);
            let Some(next) = &style.based_on else { break };
            id = next;
        }
        out.over(self.defaults)
    }

    /// 묶음 여백을 문단 간격으로 옮긴 글. 옮길 것이 없으면 None.
    pub fn apply(&self, xml: &str) -> Option<String> {
        if self.margins.is_empty() || !xml.contains("<w:divId ") { return None }
        let mut edits: Vec<(Span, String)> = vec![];
        for row in blocks(xml) {
            let div = |b: &Block| -> Option<&str> {
                let whole = &xml[b.span.0..b.span.1];
                let props = if b.table {
                    whole.find("<w:trPr>").filter(|k| whole.find("<w:tc>").is_none_or(|c| *k < c)).map(|k| &whole[k..k + whole[k..].find("</w:trPr>").unwrap_or(0)]).unwrap_or("")
                } else {
                    paragraph_props(whole)
                };
                tag_of(props, "w:divId").and_then(|t| attr(t, "w:val"))
            };
            let ids: Vec<Option<&str>> = row.iter().map(div).collect();
            let margin = |k: usize| ids[k].and_then(|id| self.margins.get(id)).copied().unwrap_or((0, 0));
            for (k, b) in row.iter().enumerate().filter(|(_, b)| !b.table) {
                let (first, last) = (k == 0 || ids[k - 1] != ids[k], k + 1 == row.len() || ids[k + 1] != ids[k]);
                let p = &xml[b.span.0..b.span.1];
                let has = self.spacing(paragraph_props(p));
                let mut top = has.top().max(if first { margin(k).0 } else { 0 });
                let mut bottom = has.bottom().max(if last { margin(k).1 } else { 0 });
                if k > 0 && row[k - 1].table { top += margin(k - 1).1 }
                if k + 1 < row.len() && row[k + 1].table { bottom += margin(k + 1).0 }
                let (up, down) = ((top != has.top()).then_some(top), (bottom != has.bottom()).then_some(bottom));
                if up.is_some() || down.is_some() { edits.push((b.span, with_spacing(p, up, down))) }
            }
        }
        if edits.is_empty() { return None }
        edits.sort_by_key(|e| e.0);
        let (mut out, mut at) = (String::with_capacity(xml.len() + 256), 0);
        for ((from, to), new) in edits {
            if from < at { continue } // 고친 문단 안의 글상자
            out.push_str(&xml[at..from]);
            out.push_str(&new);
            at = to;
        }
        out.push_str(&xml[at..]);
        Some(out)
    }
}

fn with_spacing(p: &str, top: Option<i32>, bottom: Option<i32>) -> String {
    let props = paragraph_props(p);
    let old = tag_of(props, "w:spacing");
    let mut tag = old.map_or("<w:spacing".to_owned(), |t| t.trim_end_matches('>').trim_end_matches('/').to_owned());
    for (side, value) in [("before", top), ("after", bottom)] {
        let Some(value) = value else { continue };
        for name in [format!("w:{side}"), format!("w:{side}Autospacing"), format!("w:{side}Lines")] {
            if let Some(v) = attr(&tag, &name) { tag = tag.replacen(&format!(" {name}=\"{v}\""), "", 1) }
        }
        tag.push_str(&format!(" w:{side}=\"{value}\" w:{side}Autospacing=\"0\" w:{side}Lines=\"0\""));
    }
    tag.push_str("/>");
    match old {
        Some(old) => p.replacen(old, &tag, 1),
        // 차례: spacing은 divId보다 앞, 이미 있는 것들 뒤. 속성이 없는 문단은 표 뒤에 온 것뿐이다
        None if !props.is_empty() => {
            let next = ["<w:ind", "<w:contextualSpacing", "<w:mirrorIndents", "<w:suppressOverlap", "<w:jc", "<w:textDirection", "<w:textAlignment", "<w:textboxTightWrap", "<w:outlineLvl", "<w:divId", "<w:cnfStyle"];
            let at = next.iter().filter_map(|n| props.find(n)).min().unwrap_or(props.len());
            let whole = p.find("<w:pPr>").unwrap_or(0) + 7 + at;
            format!("{}{tag}{}", &p[..whole], &p[whole..])
        }
        None => {
            let end = p.find('>').unwrap_or(0);
            let head = p[..end].trim_end_matches('/');
            if p[..end].ends_with('/') { return format!("{head}><w:pPr>{tag}</w:pPr></w:p>") }
            match p[end + 1..].strip_prefix("<w:pPr>") {
                Some(rest) => format!("{head}><w:pPr>{tag}{rest}"),
                None => format!("{head}><w:pPr>{tag}</w:pPr>{}", &p[end + 1..]),
            }
        }
    }
}

struct Block {
    span: Span,
    table: bool,
}
/// 한 곳(본문·칸)에 나란히 놓인 문단과 표의 묶음들
fn blocks(xml: &str) -> Vec<Vec<Block>> {
    let (mut done, mut open): (Vec<Vec<Block>>, Vec<Vec<Block>>) = (vec![], vec![vec![]]);
    let mut starts: Vec<usize> = vec![];
    let mut at = 0;
    while let Some(k) = xml[at..].find('<').map(|k| k + at) {
        let Some(end) = xml[k..].find('>').map(|e| k + e + 1) else { break };
        let tag = &xml[k..end];
        let name = tag[1..].split([' ', '>', '/']).next().unwrap_or("");
        match (name, tag.starts_with("</")) {
            ("w:p", false) if tag.ends_with("/>") => open.last_mut().unwrap().push(Block { span: (k, end), table: false }),
            ("w:p" | "w:tbl", false) => starts.push(k),
            ("w:tc" | "w:txbxContent", false) if !tag.ends_with("/>") => open.push(vec![]),
            ("", true) => match &tag[2..tag.len() - 1] {
                n @ ("w:p" | "w:tbl") => {
                    let Some(from) = starts.pop() else { return vec![] };
                    open.last_mut().unwrap().push(Block { span: (from, end), table: n == "w:tbl" });
                }
                "w:tc" | "w:txbxContent" if open.len() > 1 => done.extend(open.pop()),
                _ => {}
            },
            _ => {}
        }
        at = end;
    }
    done.append(&mut open);
    done
}

#[cfg(test)]
mod tests {
    use super::WebDivs;
    fn divs() -> WebDivs {
        WebDivs::read(
            "<w:divs><w:div w:id=\"1\"><w:marTop w:val=\"450\"/><w:marBottom w:val=\"0\"/></w:div><w:div w:id=\"2\"><w:marTop w:val=\"75\"/><w:marBottom w:val=\"135\"/></w:div></w:divs>",
            "<w:style w:type=\"paragraph\" w:styleId=\"3\"><w:pPr><w:spacing w:before=\"100\" w:beforeAutospacing=\"1\" w:after=\"100\" w:afterAutospacing=\"1\"/></w:pPr></w:style>",
        )
    }
    #[test]
    fn the_larger_of_own_spacing_and_web_margin_is_used() {
        let p = |x: &str| format!("<w:p><w:pPr><w:pStyle w:val=\"3\"/>{x}<w:divId w:val=\"1\"/></w:pPr></w:p>");
        let out = divs().apply(&format!("{}{}", p(""), p(""))).unwrap();
        // 같은 묶음의 두 번째 문단에는 더하지 않는다
        assert_eq!(out, format!("{}{}", p("<w:spacing w:before=\"450\" w:beforeAutospacing=\"0\" w:beforeLines=\"0\"/>"), p("")));
        assert!(divs().apply(&p("<w:spacing w:before=\"500\" w:beforeAutospacing=\"0\"/>")).is_none());
    }
    #[test]
    fn table_margins_go_to_the_paragraphs_around_it() {
        let table = "<w:tbl><w:tr><w:trPr><w:divId w:val=\"2\"/></w:trPr><w:tc><w:p/></w:tc></w:tr></w:tbl>";
        let out = divs().apply(&format!("<w:p/>{table}<w:p><w:r/></w:p>")).unwrap();
        assert_eq!(out, format!("<w:p><w:pPr><w:spacing w:after=\"75\" w:afterAutospacing=\"0\" w:afterLines=\"0\"/></w:pPr></w:p>{table}<w:p><w:pPr><w:spacing w:before=\"135\" w:beforeAutospacing=\"0\" w:beforeLines=\"0\"/></w:pPr><w:r/></w:p>"));
        assert!(divs().apply("<w:p><w:r/></w:p>").is_none());
    }
}
