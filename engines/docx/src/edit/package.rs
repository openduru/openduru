//! DOCX 꾸러미(zip)의 부분들. 바꾼 부분만 새로 쓰고 나머지는 압축된 채로 그대로 옮겨 저장한다.
use super::tree::{attr, Tree};
use std::io::{Cursor, Read, Write};
use std::sync::Arc;

#[derive(Clone)]
pub struct Part {
    pub name: String,
    pub data: Arc<Vec<u8>>,
    pub method: zip::CompressionMethod,
    /// 원본 꾸러미의 몇 번째 항목인가. 새로 넣은 것은 None
    pub from: Option<usize>,
    pub changed: bool,
}

pub struct Package {
    original: Vec<u8>,
    pub parts: Vec<Part>,
}

/// 바뀐 곳 하나: 부분, 자리, 옛 글, 새 글
#[derive(Clone)]
pub struct Change {
    pub part: usize,
    at: usize,
    old: String,
    new: String,
}

impl Package {
    pub fn read(bytes: Vec<u8>) -> Option<Self> {
        let mut archive = zip::ZipArchive::new(Cursor::new(&bytes)).ok()?;
        let mut parts = vec![];
        for k in 0..archive.len() {
            let mut f = archive.by_index(k).ok()?;
            if f.is_dir() { continue }
            let mut data = vec![];
            f.read_to_end(&mut data).ok()?;
            parts.push(Part { name: f.name().ok()?.to_string(), data: Arc::new(data), method: f.compression(), from: Some(k), changed: false });
        }
        drop(archive);
        Some(Self { original: bytes, parts })
    }

    pub fn find(&self, name: &str) -> Option<usize> {
        self.parts.iter().position(|p| p.name.eq_ignore_ascii_case(name))
    }
    pub fn text(&self, part: usize) -> Option<&str> {
        std::str::from_utf8(&self.parts.get(part)?.data).ok()
    }
    pub fn text_of(&self, name: &str) -> &str {
        self.find(name).and_then(|k| self.text(k)).unwrap_or("")
    }

    /// 부분의 글을 바꾸고, 되돌릴 수 있게 바뀐 곳만 적어 돌려준다
    pub fn set(&mut self, part: usize, new: String) -> Option<Change> {
        let old = self.text(part)?;
        if old == new { return None }
        let (a, b) = (old.as_bytes(), new.as_bytes());
        let mut head = a.iter().zip(b).take_while(|(x, y)| x == y).count();
        while !old.is_char_boundary(head) || !new.is_char_boundary(head) { head -= 1 }
        let mut tail = a[head..].iter().rev().zip(b[head..].iter().rev()).take_while(|(x, y)| x == y).count();
        while !old.is_char_boundary(a.len() - tail) || !new.is_char_boundary(b.len() - tail) { tail -= 1 }
        let change = Change { part, at: head, old: old[head..a.len() - tail].into(), new: new[head..b.len() - tail].into() };
        self.parts[part].data = Arc::new(new.into_bytes());
        self.parts[part].changed = true;
        Some(change)
    }

    pub fn add(&mut self, name: &str, data: Vec<u8>) -> usize {
        self.parts.push(Part { name: name.into(), data: Arc::new(data), method: zip::CompressionMethod::Deflated, from: None, changed: true });
        self.parts.len() - 1
    }

    /// 적어 둔 대로 다시 하거나(`forward`) 되돌린다
    pub fn replay(&mut self, c: &Change, forward: bool) {
        let (from, to) = if forward { (&c.old, &c.new) } else { (&c.new, &c.old) };
        let data = Arc::make_mut(&mut self.parts[c.part].data);
        debug_assert_eq!(&data[c.at..c.at + from.len()], from.as_bytes());
        data.splice(c.at..c.at + from.len(), to.bytes());
    }

    /// 부분 옆의 연결 목록 이름: word/document.xml → word/_rels/document.xml.rels
    pub fn rels_name(name: &str) -> String {
        let (dir, file) = name.rsplit_once('/').unwrap_or(("", name));
        format!("{dir}/_rels/{file}.rels")
    }

    /// 연결 이름표가 가리키는 부분의 이름
    pub fn target(&self, part: usize, rid: &str) -> Option<String> {
        let owner = &self.parts[part].name;
        let t = Tree::parse(self.text_of(&Self::rels_name(owner)))?;
        let k = (0..t.nodes.len()).find(|i| t.attr(*i, "Id").as_deref() == Some(rid))?;
        if t.attr(k, "TargetMode").as_deref() == Some("External") { return None }
        Some(Self::resolve(owner, &t.attr(k, "Target")?))
    }
    /// 부분 `owner`에서 본 상대 경로 → 온 이름
    pub fn resolve(owner: &str, target: &str) -> String {
        if let Some(t) = target.strip_prefix('/') { return t.into() }
        let mut dir: Vec<&str> = owner.split('/').collect();
        dir.pop();
        for p in target.split('/') { match p { ".." => { dir.pop(); } "." => {} p => dir.push(p) } }
        dir.join("/")
    }

    /// 연결을 하나 더한다 → 연결 이름표
    pub fn relate(&mut self, part: usize, kind: &str, target: &str, changes: &mut Vec<Change>) -> Option<String> {
        self.link(part, &format!("http://schemas.openxmlformats.org/officeDocument/2006/relationships/{kind}"), target, false, changes)
    }
    pub fn link(&mut self, part: usize, kind: &str, target: &str, external: bool, changes: &mut Vec<Change>) -> Option<String> {
        let name = Self::rels_name(&self.parts[part].name);
        let k = self.find(&name).unwrap_or_else(|| self.add(&name, b"<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"></Relationships>".to_vec()));
        let xml = self.text(k)?.to_string();
        let t = Tree::parse(&xml)?;
        let id = (1..).map(|n| format!("rId{n}")).find(|id| !(0..t.nodes.len()).any(|i| t.attr(i, "Id").as_ref() == Some(id)))?;
        let rel = format!("<Relationship Id=\"{id}\" Type=\"{kind}\" Target=\"{}\"{}/>", super::tree::escape_attr(target), if external { " TargetMode=\"External\"" } else { "" });
        changes.extend(self.set(k, put_inside(&xml, &rel)?));
        Some(id)
    }

    /// 부분의 파일 종류: ("part"·"ext", 종류)
    pub fn kind_of(&self, name: &str) -> Option<(&'static str, String)> {
        let t = Tree::parse(self.text_of("[Content_Types].xml"))?;
        let find = |tag: &str, key: &str, value: &str| (0..t.nodes.len()).find(|i| t.name(*i) == tag && t.attr(*i, key).is_some_and(|v| v.eq_ignore_ascii_case(value))).and_then(|i| t.attr(i, "ContentType"));
        find("Override", "PartName", &format!("/{name}")).map(|k| ("part", k)).or_else(|| find("Default", "Extension", name.rsplit('.').next()?).map(|k| ("ext", k)))
    }

    /// 파일 종류를 적는다. `part`면 그 부분만, 아니면 확장자로.
    pub fn declare(&mut self, name: &str, kind: &str, part: bool, changes: &mut Vec<Change>) -> Option<()> {
        let k = self.find("[Content_Types].xml")?;
        let xml = self.text(k)?.to_string();
        let t = Tree::parse(&xml)?;
        let (tag, key, value) = if part { ("Override", "PartName", format!("/{name}")) } else { ("Default", "Extension", name.to_string()) };
        if t.named(tag).any(|i| attr(t.open(i), key).is_some_and(|v| v.eq_ignore_ascii_case(&value))) { return Some(()) }
        let new = format!("<{tag} {key}=\"{value}\" ContentType=\"{kind}\"/>");
        // 확장자는 부분보다 앞에 적는다
        let new = if part { put_inside(&xml, &new)? } else { let at = t.nodes.first()?.open_end; format!("{}{new}{}", &xml[..at], &xml[at..]) };
        changes.extend(self.set(k, new));
        Some(())
    }

    /// 부분마다 저장할 것인가. 원본에 있던 것은 늘, 새로 넣은 것은 남는 부분이 이을 때만(되돌린 그림·머리말은 뺀다)
    pub fn kept(&self) -> Vec<bool> {
        let mut keep: Vec<bool> = self.parts.iter().map(|p| p.from.is_some()).collect();
        loop {
            let links: Vec<String> = self.parts.iter().zip(&keep).filter(|(p, k)| **k && p.name.ends_with(".rels")).map(|(p, _)| String::from_utf8_lossy(&p.data).into_owned()).collect();
            let now: Vec<bool> = self.parts.iter().zip(&keep).map(|(p, k)| *k || match p.name.strip_suffix(".rels").and_then(|n| n.split_once("_rels/")) {
                // 연결 목록은 그 주인과 함께
                Some((dir, file)) => self.find(&format!("{dir}{file}")).is_some_and(|o| keep[o]),
                None => { let file = format!("{}\"", p.name.rsplit('/').next().unwrap_or("")); links.iter().any(|l| l.contains(&format!("/{file}")) || l.contains(&format!("\"{file}"))) }
            }).collect();
            if now == keep { return keep }
            keep = now;
        }
    }

    pub fn save(&self) -> Result<Vec<u8>, String> {
        if self.parts.iter().all(|p| !p.changed) { return Ok(self.original.clone()) }
        let err = |e: zip::result::ZipError| format!("저장할 파일을 만들지 못했어요: {e}");
        let mut archive = zip::ZipArchive::new(Cursor::new(&self.original)).map_err(err)?;
        let mut w = zip::ZipWriter::new(Cursor::new(Vec::with_capacity(self.original.len() + 4096)));
        let kept = self.kept();
        for (p, _) in self.parts.iter().zip(kept).filter(|p| p.1) {
            match p.from {
                Some(k) if !p.changed => w.raw_copy_file(archive.by_index_raw(k).map_err(err)?).map_err(err)?,
                _ => {
                    w.start_file(p.name.clone(), zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated)).map_err(err)?;
                    w.write_all(&p.data).map_err(|e| e.to_string())?;
                }
            }
        }
        Ok(w.finish().map_err(err)?.into_inner())
    }
}

/// 가장 바깥 요소의 끝에 넣는다
pub fn put_inside(xml: &str, new: &str) -> Option<String> {
    let t = Tree::parse(xml)?;
    let root = t.nodes.first()?;
    if t.is_empty_tag(0) {
        let open = t.open(0).trim_end_matches("/>").trim_end();
        return Some(format!("{}{open}>{new}</{}>{}", &xml[..root.start], t.name(0), &xml[root.end..]));
    }
    Some(format!("{}{new}{}", &xml[..root.close], &xml[root.close..]))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn zipped(parts: &[(&str, &str)]) -> Vec<u8> {
        let mut w = zip::ZipWriter::new(Cursor::new(vec![]));
        for (n, t) in parts {
            w.start_file(*n, zip::write::SimpleFileOptions::default()).unwrap();
            w.write_all(t.as_bytes()).unwrap();
        }
        w.finish().unwrap().into_inner()
    }

    #[test]
    fn saves_untouched_documents_byte_for_byte_and_undoes() {
        let bytes = zipped(&[("[Content_Types].xml", "<Types/>"), ("word/document.xml", "<w:document>가나다</w:document>"), ("a.bin", "x")]);
        let mut p = Package::read(bytes.clone()).unwrap();
        assert_eq!(p.save().unwrap(), bytes);
        let c = p.set(1, "<w:document>가각다</w:document>".into()).unwrap();
        assert_eq!((c.old.as_str(), c.new.as_str()), ("나", "각"));
        p.replay(&c, false);
        assert_eq!(p.text(1).unwrap(), "<w:document>가나다</w:document>");
        p.replay(&c, true);
        let q = Package::read(p.save().unwrap()).unwrap();
        assert_eq!(q.text(1).unwrap(), "<w:document>가각다</w:document>");
        assert_eq!(q.parts.iter().map(|p| p.name.as_str()).collect::<Vec<_>>(), ["[Content_Types].xml", "word/document.xml", "a.bin"]);
    }

    #[test]
    fn relates_new_parts_and_drops_unused_pictures() {
        let mut p = Package::read(zipped(&[("[Content_Types].xml", "<Types/>"), ("word/document.xml", "<d/>")])).unwrap();
        let mut c = vec![];
        p.add("word/media/a.png", vec![1]);
        assert_eq!(p.relate(1, "image", "media/a.png", &mut c).unwrap(), "rId1");
        assert_eq!(p.relate(1, "image", "media/b.png", &mut c).unwrap(), "rId2");
        p.declare("png", "image/png", false, &mut c).unwrap();
        p.declare("PNG", "image/png", false, &mut c).unwrap();
        assert_eq!(p.text(0).unwrap().matches("<Default").count(), 1);
        assert!(Package::read(p.save().unwrap()).unwrap().find("word/media/a.png").is_some());
        for c in c.iter().rev() { p.replay(c, false) }
        assert!(Package::read(p.save().unwrap()).unwrap().find("word/media/a.png").is_none());
    }
}
