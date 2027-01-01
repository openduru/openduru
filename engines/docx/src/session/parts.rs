//! 본문 밖의 부분을 함께 고치는 일: 편집 용지, 머리말·꼬리말, 각주·미주, 쪽 번호, 그림의 자리
use super::*;
use crate::edit::{clip, object, page};

const W: &str = "xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"";
const HEAD: &str = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n";
const TYPE: &str = "application/vnd.openxmlformats-officedocument.wordprocessingml";
const FAIL: &str = "이 문서에는 넣지 못했어요.";

impl Session {
    /// 본문 부분의 차례(부분, 글 부분)
    pub(super) fn body(&self) -> Res<(usize, usize)> {
        let i = self.stories.iter().position(|k| self.pack.parts[*k].name.to_ascii_lowercase().starts_with("word/document")).ok_or(FAIL)?;
        Ok((self.stories[i], i))
    }

    /// 연결 이름표가 가리키는 글 부분
    fn linked(&self, part: usize, rid: &str) -> Option<usize> {
        let name = self.pack.target(part, rid)?;
        self.stories.iter().position(|k| self.pack.parts[*k].name.eq_ignore_ascii_case(&name))
    }

    /// 이 자리가 든 구역의 차례. 머리말 안이면 그 머리말을 쓰는 첫 구역
    fn section(&self, p: Pos) -> Res<(usize, usize)> {
        let (main, i) = self.body()?;
        let s = Story::read(self.pack.text(main).ok_or(FAIL)?)?;
        if (p.0 / STEP) as usize == i {
            let n = (p.0 % STEP) as usize;
            return Ok((page::section_of(&s, n), n));
        }
        let t = &s.tree;
        let me = (p.0 / STEP) as usize;
        let at = page::sections(t).iter().position(|k| t.nodes[*k].children.iter().filter_map(|c| t.attr(*c, "r:id")).any(|r| self.linked(main, &r) == Some(me)));
        let k = at.unwrap_or(0);
        // 그 구역의 문단 하나
        let sect = page::sections(t).get(k).copied().unwrap_or(0);
        Ok((k, s.paras.iter().rposition(|q| *q < sect).unwrap_or(0)))
    }

    pub(super) fn page_look(&self, p: Pos) -> Res<Value> {
        let (_, n) = self.section(p)?;
        let (main, _) = self.body()?;
        let s = Story::read(self.pack.text(main).ok_or(FAIL)?)?;
        let mut out = page::look(&s, n);
        let i = out["index"].as_u64().unwrap_or(0) as usize;
        for (k, tag) in [("hasHeader", "w:headerReference"), ("hasFooter", "w:footerReference")] { out[k] = json!(page::reference(&s.tree, i, tag, "default").is_some()) }
        Ok(out)
    }

    pub(super) fn page_set(&mut self, p: Pos, c: &Value, out: &mut Vec<Change>) -> Res<()> {
        let (_, n) = self.section(p)?;
        let (main, i) = self.body()?;
        let scope = c["scope"].as_str().unwrap_or("all");
        if scope == "here" && (p.0 / STEP) as usize != i { return Err("새 구역은 본문에 커서를 두고 만들어 주세요.".into()) }
        let new = page::set(self.pack.text(main).ok_or(FAIL)?, n, scope, &c["props"])?;
        // 문단이 늘면(표 앞에서 나눌 때) 커서도 따라간다
        self.set(main, new, out);
        Ok(())
    }

    /// 되돌려서 아무도 쓰지 않게 된, 우리가 만든 부분을 다시 쓴다
    fn fresh_part(&mut self, base: &str, xml: String, kind: &str, out: &mut Vec<Change>) -> Res<(usize, usize)> {
        let kept = self.pack.kept();
        let old = (0..self.pack.parts.len()).find(|k| !kept[*k] && self.pack.parts[*k].from.is_none() && self.pack.parts[*k].name.strip_prefix(&format!("word/{base}")).is_some_and(|r| r.trim_end_matches(".xml").bytes().all(|b| b.is_ascii_digit())));
        let k = match old {
            Some(k) => { self.set(k, xml, out); k }
            None => {
                let name = if matches!(base, "footnotes" | "endnotes") { format!("word/{base}.xml") } else {
                    (1..).map(|n| format!("word/{base}{n}.xml")).find(|n| self.pack.find(n).is_none()).unwrap()
                };
                self.pack.add(&name, xml.into_bytes())
            }
        };
        let name = self.pack.parts[k].name.clone();
        self.pack.declare(&name, &format!("{TYPE}.{kind}+xml"), true, out).ok_or(FAIL)?;
        let i = self.stories.iter().position(|s| *s == k).unwrap_or_else(|| { self.stories.push(k); self.stories.len() - 1 });
        Ok((k, i))
    }

    /// 머리말(꼬리말)로 간다. 없으면 만든다 → 그 첫 자리
    pub(super) fn header(&mut self, p: Pos, footer: bool, out: &mut Vec<Change>) -> Res<Pos> {
        let (kind, tag, root) = if footer { ("footer", "w:footerReference", "w:ftr") } else { ("header", "w:headerReference", "w:hdr") };
        let (main, _) = self.body()?;
        let (i, _) = self.section(p)?;
        let xml = page::ensure(self.pack.text(main).ok_or(FAIL)?)?;
        let had = Tree::parse(&xml).and_then(|t| page::reference(&t, i, tag, "default")).and_then(|r| self.linked(main, &r));
        if let Some(k) = had { return Ok((k as u32 * STEP, 0)) }
        let name = self.styles.named(kind);
        let style = name.map_or(String::new(), |s| format!("<w:pStyle w:val=\"{s}\"/>"));
        let (k, story) = self.fresh_part(kind, format!("{HEAD}<{root} {W}><w:p><w:pPr>{style}</w:pPr></w:p></{root}>").replace("<w:pPr></w:pPr>", ""), kind, out)?;
        let file = self.pack.parts[k].name.rsplit('/').next().unwrap_or("").to_string();
        let rid = self.pack.relate(main, kind, &file, out).ok_or(FAIL)?;
        self.set(main, page::attach(&xml, tag, &rid)?, out);
        Ok((story as u32 * STEP, 0))
    }
    pub(super) fn header_remove(&mut self, footer: bool, out: &mut Vec<Change>) -> Res<Pos> {
        let (main, i) = self.body()?;
        let old = self.pack.text(main).ok_or(FAIL)?;
        let new = page::detach(old, if footer { "w:footerReference" } else { "w:headerReference" })?;
        if new == old { return Err(if footer { "지울 꼬리말이 없어요." } else { "지울 머리말이 없어요." }.into()) }
        self.set(main, new, out);
        Ok((i as u32 * STEP, 0))
    }

    /// 각주(미주) 하나를 더한다 → (번호표, 글 부분, 새 각주의 첫 문단)
    pub(super) fn note_add(&mut self, end: bool, inner: Option<&str>, out: &mut Vec<Change>) -> Res<(String, usize)> {
        let (base, root, one, mark) = if end { ("endnotes", "w:endnotes", "w:endnote", "w:endnoteRef") } else { ("footnotes", "w:footnotes", "w:footnote", "w:footnoteRef") };
        let (main, _) = self.body()?;
        let name = format!("word/{base}.xml");
        let kept = self.pack.kept();
        let k = match self.stories.iter().copied().find(|k| kept[*k] && self.pack.parts[*k].name.eq_ignore_ascii_case(&name)) {
            Some(k) => k,
            None => {
                let line = |id: i32, kind: &str, tag: &str| format!("<{one} w:type=\"{kind}\" w:id=\"{id}\"><w:p><w:pPr><w:spacing w:after=\"0\" w:line=\"240\" w:lineRule=\"auto\"/></w:pPr><w:r><w:{tag}/></w:r></w:p></{one}>");
                let xml = format!("{HEAD}<{root} {W}>{}{}</{root}>", line(-1, "separator", "separator"), line(0, "continuationSeparator", "continuationSeparator"));
                let (k, _) = self.fresh_part(base, xml, base, out)?;
                self.pack.relate(main, base, &format!("{base}.xml"), out).ok_or(FAIL)?;
                k
            }
        };
        let xml = self.pack.text(k).ok_or(FAIL)?.to_string();
        let t = Tree::parse(&xml).ok_or(FAIL)?;
        let id = (t.named(one).filter_map(|n| t.attr(n, "w:id")?.parse::<i64>().ok()).max().unwrap_or(0).max(0) + 1).to_string();
        let body = inner.map_or_else(|| {
            let kind = if end { "endnote" } else { "footnote" };
            let para = self.styles.named(&format!("{kind} text")).map_or("<w:pPr><w:snapToGrid w:val=\"0\"/><w:spacing w:after=\"0\" w:line=\"240\" w:lineRule=\"auto\"/></w:pPr>".into(), |s| format!("<w:pPr><w:pStyle w:val=\"{s}\"/></w:pPr>"));
            let small = if self.styles.named(&format!("{kind} text")).is_some() { "" } else { "<w:rPr><w:sz w:val=\"18\"/><w:szCs w:val=\"18\"/></w:rPr>" };
            format!("<w:p>{para}<w:r>{}<{mark}/></w:r><w:r>{small}<w:t xml:space=\"preserve\"> </w:t></w:r></w:p>", self.note_look(end))
        }, String::from);
        let new = crate::edit::package::put_inside(&xml, &format!("<{one} w:id=\"{id}\">{body}</{one}>")).ok_or(FAIL)?;
        self.set(k, new, out);
        Ok((id, k))
    }
    /// 각주 번호의 글자 모양
    pub(super) fn note_look(&self, end: bool) -> String {
        self.styles.named(if end { "endnote reference" } else { "footnote reference" }).map_or("<w:rPr><w:vertAlign w:val=\"superscript\"/></w:rPr>".into(), |s| format!("<w:rPr><w:rStyle w:val=\"{s}\"/></w:rPr>"))
    }
    pub(super) fn note(&mut self, p: Pos, end: bool, out: &mut Vec<Change>) -> Res<Pos> {
        let (main, i) = self.body()?;
        let n = (p.0 % STEP) as usize;
        let inside = Story::read(self.pack.text(main).ok_or(FAIL)?)?;
        if (p.0 / STEP) as usize != i || inside.paras.get(n).is_none_or(|k| inside.tree.up(*k, "w:txbxContent").is_some()) { return Err("각주는 본문에 커서를 두고 넣어 주세요.".into()) }
        let (id, k) = self.note_add(end, None, out)?;
        let tag = if end { "w:endnoteReference" } else { "w:footnoteReference" };
        let run = format!("<w:r>{}<{tag} w:id=\"{id}\"/></w:r>", self.note_look(end));
        let new = ops::insert_runs(self.pack.text(main).ok_or(FAIL)?, n, p.1, &run)?;
        self.set(main, new, out);
        let s = Story::read(self.pack.text(k).ok_or(FAIL)?)?;
        let story = self.stories.iter().position(|x| *x == k).ok_or(FAIL)?;
        let last = s.paras.len() - 1;
        Ok((story as u32 * STEP + last as u32, s.para(last)?.units.len()))
    }

    /// 저절로 채워지는 글: page(쪽 번호) pages(전체 쪽 수)
    pub(super) fn field(&mut self, p: Pos, kind: &str, out: &mut Vec<Change>) -> Res<Pos> {
        let (k, n) = self.part_of(p.0)?;
        let code = match kind { "page" => "PAGE", "pages" => "NUMPAGES", _ => return Err(FAIL.into()) };
        let (s, _) = self.story(p.0)?;
        let rpr = s.rpr_at(&s.para(n)?, p.1);
        let run = |x: &str| format!("<w:r>{rpr}{x}</w:r>");
        let runs = [run("<w:fldChar w:fldCharType=\"begin\"/>"), run(&format!("<w:instrText xml:space=\"preserve\"> {code} </w:instrText>")), run("<w:fldChar w:fldCharType=\"separate\"/>"), run("<w:t>1</w:t>"), run("<w:fldChar w:fldCharType=\"end\"/>")].concat();
        let new = ops::insert_runs(self.pack.text(k).ok_or(FAIL)?, n, p.1, &runs)?;
        self.set(k, new, out);
        Ok((p.0, p.1 + 1))
    }

    /// 그림 번호 가운데 가장 큰 것
    pub(super) fn last_drawing(&self) -> i64 {
        self.stories.iter().filter_map(|k| self.pack.text(*k)).flat_map(|x| x.split("<wp:docPr ").skip(1)).filter_map(|x| attr(&format!("<a {}", x.split('>').next()?), "id")?.parse::<i64>().ok()).max().unwrap_or(0)
    }

    /// 떠 있는 그림이나 글 상자를 둘 수 없는 곳(글 상자, 각주)인가
    pub(super) fn narrow(&self, part: usize, n: usize) -> Res<bool> {
        if self.pack.parts[part].name.contains("notes") { return Ok(true) }
        let s = Story::read(self.pack.text(part).ok_or(FAIL)?)?;
        Ok(s.paras.get(n).is_some_and(|k| s.tree.up(*k, "w:txbxContent").is_some()))
    }

    /// 고른 그림을 옮기거나 두는 방법을 바꾼다
    pub(super) fn picture_place(&mut self, p: Pos, c: &Value, out: &mut Vec<Change>) -> Res<Pos> {
        let (k, n) = self.part_of(p.0)?;
        let why = "그림을 먼저 골라 주세요.";
        let num = |k: &str| c[k].as_f64();
        if let Some(to) = pos(&c["to"]) {
            let (k2, n2) = self.part_of(to.0)?;
            if k != k2 { return Err("그림은 같은 본문 안에서만 옮길 수 있어요.".into()) }
            let (new, at) = clip::carry(self.pack.text(k).ok_or(FAIL)?, (n, p.1), (n2, to.1), self.narrow(k2, n2)?)?;
            self.set(k, new, out);
            return Ok((p.0 - n as u32 + at.0 as u32, at.1));
        }
        let xml = self.pack.text(k).ok_or(FAIL)?.to_string();
        let s = Story::read(&xml)?;
        let para = s.para(n)?;
        let u = para.units.get(p.1).filter(|u| u.kind == Kind::Object && u.atom.is_none()).ok_or(why)?;
        let old = &xml[u.range.clone()];
        let new = match c["wrap"].as_str() {
            Some(kind) => {
                if kind != "inline" && self.narrow(k, n)? { return Err("글 상자와 각주 안의 그림은 글자처럼만 놓을 수 있어요.".into()) }
                let order = xml.split("relativeHeight=\"").skip(1).filter_map(|x| x.split('"').next()?.parse::<i64>().ok()).max().unwrap_or(0) + 1;
                object::rewrap(old, kind, num("x").unwrap_or(0.0), num("y").unwrap_or(0.0), order.min(u32::MAX as i64 / 2))
            }
            None => object::place(old, num("dx").zip(num("dy")), (num("x").unwrap_or(0.0), num("y").unwrap_or(0.0))),
        }.ok_or("이 그림은 아직 옮길 수 없어요.")?;
        let new = ops::apply(&xml, 0..xml.len(), vec![(u.range.clone(), new)]);
        self.set(k, new, out);
        Ok(p)
    }
}
