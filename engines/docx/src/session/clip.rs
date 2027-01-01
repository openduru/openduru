//! 서식째 복사·붙이기의 짐 꾸리기: 글 XML과 함께 그림, 스타일, 번호 모양, 각주를 싣고 다른 문서로 옮긴다.
//!
//! 꾸러미: [JSON 길이 u32][JSON][부분들의 내용]. 앱은 이것을 그대로 들고 있다가 붙일 문서에 넘긴다.
use super::*;
use crate::edit::clip::{self, Piece};
use crate::edit::tree::{escape_attr, with_attr};

const FAIL: &str = "붙이지 못했어요.";
const NOTES: [(&str, &str, &str); 2] = [("w:footnoteReference", "footnotes", "w:footnote"), ("w:endnoteReference", "endnotes", "w:endnote")];
/// 그림 하나로 보기에는 너무 큰 짐(바이트)
const HEAVY: usize = 200 << 20;
/// 머리말에 한 번에 붙일 수 있는 문단 수
const MANY: usize = 40;

impl Session {
    pub(super) fn copy(&self, a: Pos, b: Pos) -> Res<(Value, Vec<u8>)> {
        let (a, b) = (a.min(b), a.max(b));
        if a == b { return Err("먼저 글을 고르세요.".into()) }
        let ((k, n1), (k2, n2)) = (self.part_of(a.0)?, self.part_of(b.0)?);
        if k != k2 { return Err("본문과 머리말을 함께 고를 수는 없어요.".into()) }
        let xml = self.pack.text(k).ok_or(FAIL)?;
        let piece = clip::take(xml, (n1, a.1), (n2, b.1))?;
        let t = Tree::parse(xml).ok_or(FAIL)?;
        // 이름 공간: 맨 위에 적힌 것 먼저, 없으면 고른 곳을 감싼 요소에 적힌 것
        let mut spaces = serde_json::Map::new();
        for i in 0..t.nodes.len() {
            if i > 0 && !t.open(i).contains("xmlns:") { continue }
            for (n, r) in clip::attrs(t.open(i)) { if let Some(p) = n.strip_prefix("xmlns:") { spaces.entry(p).or_insert_with(|| json!(&t.open(i)[r])); } }
        }

        // 번호·스타일·각주 부분이 저마다 적어 둔 이름 공간도 함께 준다
        for name in ["numbering", "styles", "footnotes", "endnotes"] {
            let Some(t) = Tree::parse(self.pack.text_of(&format!("word/{name}.xml"))).filter(|t| !t.nodes.is_empty()) else { continue };
            for (n, r) in clip::attrs(t.open(0)) { if let Some(p) = n.strip_prefix("xmlns:") { spaces.entry(p).or_insert_with(|| json!(&t.open(0)[r])); } }
        }

        // 각주: 번호표 → 내용
        let mut notes = vec![];
        for (tag, base, one) in NOTES {
            let Some(from) = self.pack.find(&format!("word/{base}.xml")) else { continue };
            let Some(nt) = self.pack.text(from).and_then(Tree::parse) else { continue };
            clip::scan(&piece.xml, &mut |el, at, v| if el == tag && at == "w:id" {
                let hit = nt.named(one).find(|i| nt.attr(*i, "w:id").as_deref() == Some(v));
                if let Some(i) = hit { notes.push((tag, v.to_string(), nt.inner(i).to_string(), from)) }
            });
        }
        let mut parts: Vec<Value> = vec![];
        let mut data: Vec<u8> = vec![];
        let mut seen: HashMap<String, usize> = HashMap::new();
        let rels = self.rels_of(k, &piece.xml, &mut parts, &mut data, &mut seen);
        let notes: Vec<Value> = notes.into_iter().map(|(tag, id, xml, from)| {
            let rels = self.rels_of(from, &xml, &mut parts, &mut data, &mut seen);
            json!({ "tag": tag, "id": id, "xml": xml, "rels": rels })
        }).collect();

        // 스타일과 그 바탕 스타일, 번호 모양
        let every: String = std::iter::once(piece.xml.as_str()).chain(notes.iter().filter_map(|n| n["xml"].as_str())).collect();
        let (mut styles, mut nums) = (vec![], vec![]);
        if let Some(st) = Tree::parse(self.pack.text_of("word/styles.xml")) {
            let mut want: Vec<String> = vec![];
            clip::scan(&every, &mut |el, at, v| if matches!(el, "w:pStyle" | "w:rStyle" | "w:tblStyle") && at == "w:val" { want.push(v.into()) });
            let all: HashMap<String, usize> = st.named("w:style").filter_map(|i| Some((escape_attr(&st.attr(i, "w:styleId")?), i))).collect();
            let mut at = 0;
            while at < want.len() {
                let id = want[at].clone();
                at += 1;
                let Some(i) = all.get(&id).copied().filter(|_| !styles.iter().any(|s: &Value| s["id"] == id.as_str())) else { continue };
                for tag in ["w:basedOn", "w:link"] { if let Some(v) = st.child(i, tag).and_then(|k| st.attr(k, "w:val")) { want.push(escape_attr(&v)) } }
                styles.push(json!({ "id": id, "name": st.child(i, "w:name").and_then(|k| st.attr(k, "w:val")), "xml": st.outer(i) }));
            }
        }
        if let Some(nt) = Tree::parse(self.pack.text_of("word/numbering.xml")) {
            let mut want = BTreeSet::new();
            let mut see = |el: &str, at: &str, v: &str| if el == "w:numId" && at == "w:val" && v != "0" { want.insert(v.to_string()); };
            clip::scan(&every, &mut see);
            for s in &styles { clip::scan(s["xml"].as_str().unwrap_or(""), &mut see) }
            for id in want {
                let Some(i) = nt.named("w:num").find(|i| nt.attr(*i, "w:numId").as_deref() == Some(id.as_str())) else { continue };
                let abs = nt.child(i, "w:abstractNumId").and_then(|k| nt.attr(k, "w:val"));
                let Some(a) = nt.named("w:abstractNum").find(|a| nt.attr(*a, "w:abstractNumId") == abs) else { continue };
                nums.push(json!({ "id": id, "num": nt.outer(i), "abs": nt.outer(a) }));
            }
        }
        if data.len() > HEAVY { return Err("그림이 너무 커서 한 번에 복사할 수 없어요. 나누어 복사해 주세요.".into()) }
        let head = json!({ "od": 1, "from": self.token, "inline": piece.inline, "xml": piece.xml, "ns": spaces, "rels": rels, "parts": parts, "notes": notes, "styles": styles, "nums": nums }).to_string().into_bytes();
        let mut bin = (head.len() as u32).to_le_bytes().to_vec();
        bin.extend(head);
        bin.extend(data);
        Ok((json!({ "text": self.text(a, b)?, "inline": piece.inline }), bin))
    }

    /// 글이 부르는 연결들. 가리키는 부분도 함께 담는다
    fn rels_of(&self, owner: usize, xml: &str, parts: &mut Vec<Value>, data: &mut Vec<u8>, seen: &mut HashMap<String, usize>) -> Vec<Value> {
        let mut ids = BTreeSet::new();
        clip::scan(xml, &mut |_, at, v| if at.starts_with("r:") { ids.insert(v.to_string()); });
        let list = self.rel_list(owner);
        ids.into_iter().filter_map(|id| list.iter().find(|r| r.0 == id).and_then(|r| self.carry_rel(owner, r, parts, data, seen))).collect()
    }
    fn rel_list(&self, owner: usize) -> Vec<(String, String, String, bool)> {
        let text = self.pack.text_of(&Package::rels_name(&self.pack.parts[owner].name));
        let Some(t) = Tree::parse(text) else { return vec![] };
        (0..t.nodes.len()).filter_map(|i| Some((t.attr(i, "Id")?, t.attr(i, "Type")?, t.attr(i, "Target")?, t.attr(i, "TargetMode").as_deref() == Some("External")))).collect()
    }
    fn carry_rel(&self, owner: usize, r: &(String, String, String, bool), parts: &mut Vec<Value>, data: &mut Vec<u8>, seen: &mut HashMap<String, usize>) -> Option<Value> {
        let (id, kind, target, external) = r;
        if *external { return Some(json!({ "id": id, "type": kind, "target": target })) }
        let name = Package::resolve(&self.pack.parts[owner].name, target);
        let k = self.pack.find(&name)?;
        if let Some(i) = seen.get(&name) { return Some(json!({ "id": id, "type": kind, "part": i })) }
        let i = parts.len();
        seen.insert(name.clone(), i);
        let body = self.pack.parts[k].data.clone();
        parts.push(Value::Null);
        let at = data.len();
        data.extend(body.iter());
        let rels: Vec<Value> = self.rel_list(k).iter().filter_map(|r| self.carry_rel(k, r, parts, data, seen)).collect();
        parts[i] = json!({ "name": name, "kind": self.pack.kind_of(&name), "at": at, "len": body.len(), "rels": rels });
        Some(json!({ "id": id, "type": kind, "part": i }))
    }

    pub(super) fn paste(&mut self, p: Pos, extra: &[u8], out: &mut Vec<Change>) -> Res<Pos> {
        let len = extra.get(..4).map(|b| u32::from_le_bytes(b.try_into().unwrap()) as usize).ok_or(FAIL)?;
        let head: Value = serde_json::from_slice(extra.get(4..4 + len).ok_or(FAIL)?).map_err(|_| FAIL)?;
        let data = &extra[4 + len..];
        let same = head["from"] == self.token.as_str();
        let (k, n) = self.part_of(p.0)?;
        let (main, _) = self.body()?;
        let list = |k: &str| head[k].as_array().cloned().unwrap_or_default();
        // 머리말이 쪽보다 길어지면 쪽마다 본문이 한 줄씩만 남아 문서가 수백 쪽이 된다
        let name = &self.pack.parts[k].name;
        let long = head["xml"].as_str().is_some_and(|x| x.matches("<w:p>").count() + x.matches("<w:p ").count() > MANY);
        if long && (name.contains("header") || name.contains("footer")) { return Err("머리말·꼬리말에는 이렇게 긴 내용을 붙일 수 없어요. 나누어 붙여 주세요.".into()) }

        // 번호 모양과 스타일은 다른 문서에서 온 것만 옮긴다
        let (mut nums, mut styles): (HashMap<String, String>, HashMap<String, String>) = Default::default();
        if !same {
            nums = self.take_nums(&list("nums"), &head["ns"], out)?;
            styles = self.take_styles(&list("styles"), &head["ns"], &nums, out)?;
        }
        let mut made: HashMap<usize, String> = HashMap::new();
        let look = |xml: &str, rels: &HashMap<String, String>, notes: &HashMap<(String, String), String>, first: i64| {
            let next = std::cell::Cell::new(first);
            clip::remap(xml, &|el, at, v| match at {
                _ if at.starts_with("r:") => rels.get(v).cloned(),
                "w:val" => match el { "w:pStyle" | "w:rStyle" | "w:tblStyle" => styles.get(v).cloned(), "w:numId" => nums.get(v).cloned(), _ => None },
                "w:id" => notes.get(&(el.to_string(), v.to_string())).cloned(),
                "id" if el == "wp:docPr" => { next.set(next.get() + 1); Some(next.get().to_string()) }
                _ => None,
            })
        };
        let mut xml = head["xml"].as_str().ok_or(FAIL)?.to_string();

        // 각주는 본문에만 넣을 수 있다
        let mut notes: HashMap<(String, String), String> = HashMap::new();
        for note in list("notes") {
            let (Some(tag), Some(id), Some(inner)) = (note["tag"].as_str(), note["id"].as_str(), note["xml"].as_str()) else { continue };
            if k != main { continue }
            // 잘라 낸 각주는 제 내용이 아직 남아 있다
            let mut used = false;
            clip::scan(self.pack.text(main).unwrap_or(""), &mut |el, at, v| used |= el == tag && at == "w:id" && v == id);
            if same && !used { continue }
            let end = tag == "w:endnoteReference";
            let (new, part) = self.note_add(end, Some("<w:p/>"), out)?;
            let rels = self.take_rels(part, &note["rels"], &list("parts"), data, same, &mut made, out)?;
            let inner = { let x = look(&clip::settle(inner).0, &rels, &HashMap::new(), self.last_drawing()); self.spaced(part, &x, &head["ns"], out) };
            let xml = self.pack.text(part).ok_or(FAIL)?;
            let (one, had) = (if end { "w:endnote" } else { "w:footnote" }, format!(" w:id=\"{new}\"><w:p/>"));
            let xml = xml.replacen(&format!("<{one}{had}"), &format!("<{one} w:id=\"{new}\">{inner}"), 1);
            self.set(part, xml, out);
            notes.insert((tag.to_string(), id.to_string()), new);
        }
        if k != main { for (tag, ..) in NOTES { xml = without(&xml, tag) } }
        // 글 상자와 각주 안에는 떠 있는 것이나 다른 글 상자를 둘 수 없다. 겹치면 워드가 그 문서를 열다 멈춘다
        if self.narrow(k, n)? {
            let (new, lost) = clip::settle(&xml);
            if lost && !new.contains("<w:t") && !new.contains("<w:drawing") && !new.contains("<w:pict") { return Err("글 상자나 각주 안에는 도형과 글 상자를 붙일 수 없어요.".into()) }
            if lost { self.word.set(Some("글 상자나 각주 안에는 넣을 수 없는 도형과 글 상자를 빼고 붙였어요.")) }
            xml = new;
        }

        let rels = self.take_rels(k, &head["rels"], &list("parts"), data, same, &mut made, out)?;
        let xml = look(&xml, &rels, &notes, self.last_drawing());
        let xml = self.spaced(k, &xml, &head["ns"], out);
        let piece = Piece { xml, inline: head["inline"] == true };
        let (new, at) = clip::put(self.pack.text(k).ok_or(FAIL)?, n, p.1, &piece)?;
        self.set(k, new, out);
        if !styles.is_empty() { self.read_styles() }
        Ok((p.0 - n as u32 + at.0 as u32, at.1))
    }

    /// 붙일 부분이 모르는 이름 공간을 그 부분의 맨 위에 적는다. 붙인 조각에만 적으면 나중에 그 속의 글을 옮길 때 이름표가 떨어진다
    fn spaced(&mut self, part: usize, xml: &str, spaces: &Value, out: &mut Vec<Change>) -> String {
        let Some(t) = self.pack.text(part).and_then(Tree::parse) else { return xml.into() };
        let used = |p: &str| xml.contains(&format!("<{p}:")) || xml.contains(&format!(" {p}:"));
        let (mut clash, mut add) = (vec![], vec![]);
        for (p, u) in spaces.as_object().into_iter().flatten().filter_map(|(p, u)| Some((p.as_str(), u.as_str()?))).filter(|(p, _)| used(p)) {
            match t.attr(0, &format!("xmlns:{p}")) {
                None => add.push((p, u)),
                Some(o) if o != u => clash.push((p.to_string(), u.to_string())),
                _ => {}
            }
        }
        if !add.is_empty() {
            let mut open = t.open(0).to_string();
            for (p, u) in &add { open = with_attr(&open, &format!("xmlns:{p}"), Some(u)) }
            // 옛 프로그램이 모르는 것은 건너뛰어도 된다고 적는다
            let extra: Vec<&str> = add.iter().map(|x| x.0).filter(|p| ["w14", "w15", "w16", "wp14"].iter().any(|k| p.starts_with(k))).collect();
            if !extra.is_empty() {
                if t.attr(0, "xmlns:mc").is_none() { open = with_attr(&open, "xmlns:mc", Some("http://schemas.openxmlformats.org/markup-compatibility/2006")) }
                let mut list = t.attr(0, "mc:Ignorable").unwrap_or_default();
                for p in extra { if !list.split_whitespace().any(|x| x == p) { list = format!("{list} {p}").trim().to_string() } }
                open = with_attr(&open, "mc:Ignorable", Some(&list));
            }
            let text = self.pack.text(part).unwrap_or("");
            let new = ops::apply(text, 0..text.len(), vec![(t.nodes[0].start..t.nodes[0].open_end, open)]);
            self.set(part, new, out);
        }
        clip::declare(xml, &clash)
    }

    fn take_rels(&mut self, owner: usize, rels: &Value, parts: &[Value], data: &[u8], same: bool, made: &mut HashMap<usize, String>, out: &mut Vec<Change>) -> Res<HashMap<String, String>> {
        let mut map = HashMap::new();
        for r in rels.as_array().into_iter().flatten() {
            let (Some(id), Some(kind)) = (r["id"].as_str(), r["type"].as_str()) else { continue };
            let new = if let Some(target) = r["target"].as_str() { self.pack.link(owner, kind, target, true, out) } else {
                let Some(i) = r["part"].as_u64() else { continue };
                let name = self.take_part(i as usize, parts, data, same, made, out)?;
                self.pack.link(owner, kind, &format!("/{name}"), false, out)
            };
            map.insert(id.to_string(), new.ok_or(FAIL)?);
        }
        Ok(map)
    }
    /// 꾸러미의 부분 하나를 문서에 넣는다 → 이름
    fn take_part(&mut self, i: usize, parts: &[Value], data: &[u8], same: bool, made: &mut HashMap<usize, String>, out: &mut Vec<Change>) -> Res<String> {
        if let Some(name) = made.get(&i) { return Ok(name.clone()) }
        let p = parts.get(i).ok_or(FAIL)?;
        let (name, at, len) = (p["name"].as_str().ok_or(FAIL)?, p["at"].as_u64().unwrap_or(0) as usize, p["len"].as_u64().unwrap_or(0) as usize);
        let body = data.get(at..at + len).ok_or(FAIL)?;
        // 이 문서에 똑같은 것이 있으면 함께 쓴다
        if let Some(k) = self.pack.find(name).filter(|_| same) {
            if *self.pack.parts[k].data == body { made.insert(i, name.into()); return Ok(name.into()) }
        }
        let (stem, ext) = name.rsplit_once('.').unwrap_or((name, "bin"));
        let stem = stem.trim_end_matches(|c: char| c.is_ascii_digit());
        // 다른 데서 온 이름은 폴더를 벗어나지 못하게 한다
        if name.contains("..") || name.contains(['\\', ':', '"', '<', '&']) || !name.starts_with("word/") { return Err(FAIL.into()) }
        let new = (1..).map(|n| format!("{stem}{n}.{ext}")).find(|n| self.pack.find(n).is_none()).unwrap();
        made.insert(i, new.clone());
        let k = self.pack.add(&new, body.to_vec());
        if let Some(kind) = p["kind"][1].as_str() {
            let part = p["kind"][0] == "part";
            self.pack.declare(if part { &new } else { ext }, &escape_attr(kind), part, out).ok_or(FAIL)?;
        }
        let mut lines = String::new();
        for r in p["rels"].as_array().into_iter().flatten() {
            let (target, mode) = match r["target"].as_str() { Some(t) => (t.to_string(), " TargetMode=\"External\""), None => (format!("/{}", self.take_part(r["part"].as_u64().ok_or(FAIL)? as usize, parts, data, same, made, out)?), "") };
            lines.push_str(&format!("<Relationship Id=\"{}\" Type=\"{}\" Target=\"{}\"{mode}/>", escape_attr(r["id"].as_str().unwrap_or("")), escape_attr(r["type"].as_str().unwrap_or("")), escape_attr(&target)));
        }
        if !lines.is_empty() {
            let rels = Package::rels_name(&self.pack.parts[k].name);
            self.pack.add(&rels, format!("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">{lines}</Relationships>").into_bytes());
        }
        Ok(new)
    }

    fn take_nums(&mut self, list: &[Value], ns: &Value, out: &mut Vec<Change>) -> Res<HashMap<String, String>> {
        let mut map = HashMap::new();
        if list.is_empty() { return Ok(map) }
        let k = self.numbering_part(out)?;
        for x in list {
            let (Some(id), Some(num), Some(abs)) = (x["id"].as_str(), x["num"].as_str(), x["abs"].as_str()) else { continue };
            let (num, abs) = (self.spaced(k, num, ns, out), self.spaced(k, abs, ns, out));
            let xml = self.pack.text(k).ok_or(FAIL)?.to_string();
            let t = Tree::parse(&xml).ok_or(FAIL)?;
            let ids = |tag: &str, a: &str| (0..t.nodes.len()).filter(|i| t.name(*i) == tag).filter_map(|i| t.attr(i, a)?.parse::<i64>().ok()).max().unwrap_or(0) + 1;
            let (new, base) = (ids("w:num", "w:numId").to_string(), ids("w:abstractNum", "w:abstractNumId").to_string());
            let sets = |el: &str, at: &str, _: &str| match (el, at) { ("w:num", "w:numId") => Some(new.clone()), ("w:abstractNum", "w:abstractNumId") | ("w:abstractNumId", "w:val") => Some(base.clone()), _ => None };
            // 그림 글머리표와 이어진 스타일은 이 문서에 없다
            let plain = |x: &str| ["w:lvlPicBulletId", "w:pStyle", "w:numStyleLink", "w:styleLink"].iter().fold(x.to_string(), |x, tag| without(&x, tag));
            let (num, abs) = (clip::remap(&plain(&num), &sets), clip::remap(&plain(&abs), &sets));
            let first = t.named("w:num").next().map_or(t.nodes[0].close, |i| t.nodes[i].start);
            let end = t.named("w:numIdMacAtCleanup").next().map_or(t.nodes[0].close, |i| t.nodes[i].start);
            let xml = ops::apply(&xml, 0..xml.len(), if first == end { vec![(end..end, format!("{abs}{num}"))] } else { vec![(first..first, abs), (end..end, num)] });
            self.set(k, xml, out);
            map.insert(id.to_string(), new.clone());
        }
        Ok(map)
    }

    /// 이름이 같은 스타일이 있으면 붙일 문서의 것을 쓰고, 없으면 더한다
    fn take_styles(&mut self, list: &[Value], ns: &Value, nums: &HashMap<String, String>, out: &mut Vec<Change>) -> Res<HashMap<String, String>> {
        let mut map: HashMap<String, String> = HashMap::new();
        let Some(k) = self.pack.find("word/styles.xml") else { return Ok(map) };
        let xml = self.pack.text(k).ok_or(FAIL)?.to_string();
        let t = Tree::parse(&xml).ok_or(FAIL)?;
        let old: Vec<(String, String)> = t.named("w:style").filter_map(|i| Some((escape_attr(&t.attr(i, "w:styleId")?), t.child(i, "w:name").and_then(|n| t.attr(n, "w:val")).unwrap_or_default().to_lowercase()))).collect();
        let mut add = vec![];
        for s in list {
            let (Some(id), Some(x)) = (s["id"].as_str(), s["xml"].as_str()) else { continue };
            let name = s["name"].as_str().unwrap_or("").to_lowercase();
            if let Some(o) = old.iter().find(|o| o.1 == name) { map.insert(id.into(), o.0.clone()); continue }
            let taken = |n: &str| old.iter().any(|o| o.0 == n) || map.values().any(|v| v == n);
            let new = if taken(id) { (1..).map(|i| format!("{id}od{i}")).find(|n| !taken(n)).unwrap() } else { id.to_string() };
            map.insert(id.into(), new);
            add.push(x);
        }
        if add.is_empty() { return Ok(map) }
        let new: String = add.into_iter().map(|x| clip::remap(&without(&without(x, "w:next"), "w:rsid"), &|el, at, v| match (el, at) {
            ("w:style", "w:styleId") | ("w:basedOn" | "w:link", "w:val") => map.get(v).cloned(),
            ("w:style", "w:default") => Some("0".into()),
            ("w:numId", "w:val") => nums.get(v).cloned(),
            _ => None,
        })).collect();
        let new = self.spaced(k, &new, ns, out);
        let xml = crate::edit::package::put_inside(self.pack.text(k).ok_or(FAIL)?, &new).ok_or(FAIL)?;
        self.set(k, xml, out);
        Ok(map)
    }
}

/// 이름이 `tag`인 요소를 모두 뺀다
fn without(xml: &str, tag: &str) -> String {
    if !xml.contains(tag) { return xml.into() }
    let whole = format!("<x>{xml}</x>");
    let Some(t) = Tree::parse(&whole) else { return xml.into() };
    let edits = t.named(tag).map(|i| (t.range(i), String::new())).collect();
    ops::apply(&whole, 3..whole.len() - 4, edits)
}
