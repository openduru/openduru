//! 원본 XML의 자리표. 글은 그대로 두고 요소마다 어디서 시작해 어디서 끝나는지만 적어, 고칠 곳만 잘라 바꿀 수 있게 한다.
use std::ops::Range;

pub type Id = usize;

#[derive(Debug, Clone)]
pub struct Node {
    /// 이름의 자리
    name: (usize, usize),
    /// `<`부터 여는 태그의 `>` 뒤까지
    pub start: usize,
    pub open_end: usize,
    /// 닫는 태그의 `<`. `<a/>`면 `open_end`와 같다.
    pub close: usize,
    pub end: usize,
    pub parent: Option<Id>,
    pub children: Vec<Id>,
}

pub struct Tree<'a> {
    pub xml: &'a str,
    pub nodes: Vec<Node>,
}

impl<'a> Tree<'a> {
    /// 태그가 맞지 않으면 None(고치지 않는다)
    pub fn parse(xml: &'a str) -> Option<Self> {
        let b = xml.as_bytes();
        let mut nodes: Vec<Node> = Vec::with_capacity(xml.len() / 40);
        let mut stack: Vec<Id> = vec![];
        let mut at = 0;
        while let Some(start) = b[at..].iter().position(|c| *c == b'<').map(|k| at + k) {
            let rest = &xml[start..];
            if let Some((open, close)) = [("<!--", "-->"), ("<![CDATA[", "]]>"), ("<?", "?>"), ("<!", ">")].iter().find(|(o, _)| rest.starts_with(o)) {
                at = start + open.len() + rest[open.len()..].find(close)? + close.len();
                continue;
            }
            let mut quote = 0u8;
            let gt = start + 1 + b[start + 1..].iter().position(|c| {
                if quote != 0 {
                    if *c == quote { quote = 0 }
                    false
                } else {
                    if *c == b'"' || *c == b'\'' { quote = *c }
                    *c == b'>'
                }
            })?;
            at = gt + 1;
            if b[start + 1] == b'/' {
                let id = stack.pop()?;
                let name = xml[start + 2..gt].trim_end();
                if &xml[nodes[id].name.0..nodes[id].name.1] != name { return None }
                nodes[id].close = start;
                nodes[id].end = at;
                continue;
            }
            let name_end = start + 1 + b[start + 1..gt].iter().position(|c| c.is_ascii_whitespace() || *c == b'/').unwrap_or(gt - start - 1);
            let id = nodes.len();
            let parent = stack.last().copied();
            nodes.push(Node { name: (start + 1, name_end), start, open_end: at, close: at, end: at, parent, children: vec![] });
            if let Some(p) = parent { nodes[p].children.push(id) }
            if b[gt - 1] != b'/' { stack.push(id) }
        }
        stack.is_empty().then_some(Self { xml, nodes })
    }

    pub fn name(&self, id: Id) -> &'a str {
        &self.xml[self.nodes[id].name.0..self.nodes[id].name.1]
    }
    pub fn open(&self, id: Id) -> &'a str {
        &self.xml[self.nodes[id].start..self.nodes[id].open_end]
    }
    pub fn outer(&self, id: Id) -> &'a str {
        &self.xml[self.nodes[id].start..self.nodes[id].end]
    }
    pub fn inner(&self, id: Id) -> &'a str {
        &self.xml[self.nodes[id].open_end..self.nodes[id].close]
    }
    pub fn range(&self, id: Id) -> Range<usize> {
        self.nodes[id].start..self.nodes[id].end
    }
    pub fn is_empty_tag(&self, id: Id) -> bool {
        self.nodes[id].open_end == self.nodes[id].end
    }
    pub fn attr(&self, id: Id, name: &str) -> Option<String> {
        attr(self.open(id), name)
    }
    pub fn child(&self, id: Id, name: &str) -> Option<Id> {
        self.nodes[id].children.iter().copied().find(|c| self.name(*c) == name)
    }
    /// 부모를 거슬러 올라가며 이름이 맞는 첫 요소
    pub fn up(&self, id: Id, name: &str) -> Option<Id> {
        let mut at = self.nodes[id].parent;
        while let Some(k) = at {
            if self.name(k) == name { return Some(k) }
            at = self.nodes[k].parent;
        }
        None
    }
    pub fn named(&self, name: &'a str) -> impl Iterator<Item = Id> + '_ {
        (0..self.nodes.len()).filter(move |i| self.name(*i) == name)
    }
}

pub fn attr(tag: &str, name: &str) -> Option<String> {
    let mut rest = tag;
    while let Some(k) = rest.find(name) {
        let before = rest[..k].chars().next_back();
        let after = rest[k + name.len()..].trim_start();
        if before.is_some_and(char::is_whitespace) && after.starts_with('=') {
            let v = after[1..].trim_start();
            let q = v.chars().next()?;
            let end = v[1..].find(q)? + 1;
            return Some(unescape(&v[1..end]));
        }
        rest = &rest[k + name.len()..];
    }
    None
}

/// 여는 태그에 속성을 넣거나 바꾼다. `None`이면 뺀다.
pub fn with_attr(tag: &str, name: &str, value: Option<&str>) -> String {
    let mut out = tag.to_string();
    if attr(tag, name).is_some() {
        let mut from = 0;
        while let Some(k) = out[from..].find(name).map(|k| from + k) {
            let ok = out[..k].ends_with(char::is_whitespace);
            let rest = out[k + name.len()..].trim_start();
            if ok && rest.starts_with('=') {
                let v = rest[1..].trim_start();
                let q = v.chars().next().unwrap_or('"');
                let end = out.len() - v.len() + 1 + v[1..].find(q).unwrap_or(0) + 1;
                let start = out[..k].trim_end().len();
                out.replace_range(start..end, "");
                break;
            }
            from = k + name.len();
        }
    }
    if let Some(v) = value {
        let at = out.trim_end_matches('>').trim_end_matches('/').trim_end().len();
        out.insert_str(at, &format!(" {name}=\"{}\"", escape_attr(v)));
    }
    out
}

pub fn escape(text: &str) -> String {
    text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
}
pub fn escape_attr(text: &str) -> String {
    escape(text).replace('"', "&quot;")
}
/// `&` 뒤의 글자 이름 하나를 푼다 → (글자, 바이트 수)
pub fn entity(s: &str) -> Option<(char, usize)> {
    let end = s.find(';')?;
    let c = match &s[1..end] {
        "amp" => '&',
        "lt" => '<',
        "gt" => '>',
        "quot" => '"',
        "apos" => '\'',
        n => {
            let n = n.strip_prefix('#')?;
            char::from_u32(n.strip_prefix(['x', 'X']).map_or_else(|| n.parse().ok(), |h| u32::from_str_radix(h, 16).ok())?)?
        }
    };
    Some((c, end + 1))
}
pub fn unescape(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut at = 0;
    while at < s.len() {
        let c = s[at..].chars().next().unwrap();
        match (c == '&').then(|| entity(&s[at..])).flatten() {
            Some((c, n)) => { out.push(c); at += n }
            None => { out.push(c); at += c.len_utf8() }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_every_element_and_its_range() {
        let x = "<?xml version='1.0'?><w:p a='>'><!-- <x> --><w:r><w:t>a&amp;b</w:t><w:tab/></w:r></w:p>";
        let t = Tree::parse(x).unwrap();
        assert_eq!((0..t.nodes.len()).map(|i| t.name(i)).collect::<Vec<_>>(), ["w:p", "w:r", "w:t", "w:tab"]);
        assert_eq!(t.inner(2), "a&amp;b");
        assert_eq!(t.outer(3), "<w:tab/>");
        assert_eq!(t.outer(0), &x[21..]);
        assert!(Tree::parse("<a><b></a></b>").is_none());
    }

    #[test]
    fn changes_one_attribute() {
        assert_eq!(attr("<w:p w14:paraId=\"1\" x='a&amp;b'>", "x").as_deref(), Some("a&b"));
        assert_eq!(with_attr("<w:p w14:paraId=\"1\" x='2'>", "w14:paraId", None), "<w:p x='2'>");
        assert_eq!(with_attr("<w:t/>", "xml:space", Some("preserve")), "<w:t xml:space=\"preserve\"/>");
        assert_eq!(with_attr("<w:sz w:val=\"2\"/>", "w:val", Some("4")), "<w:sz w:val=\"4\"/>");
    }
}
