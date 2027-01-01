//! 문단 스타일 만들기와 고치기(styles.xml)
use super::*;
use crate::edit::ops::{with_props, PPR, RPR};
use crate::edit::package::put_inside;
use crate::edit::tree::{escape_attr, Id};

const FAIL: &str = "이 문서에서는 스타일을 고칠 수 없습니다.";

/// 스타일의 `tag`(w:pPr·w:rPr)를 바꾸는 고침. 차례는 표준을 따른다: 이름과 표시 설정, 문단, 글자, 표
fn put(t: &Tree, style: Id, tag: &str, new: String) -> Option<ops::Edit> {
    if let Some(k) = t.child(style, tag) { return Some((t.range(k), new)) }
    if new.is_empty() { return None }
    let later: &[&str] = if tag == "w:pPr" { &["w:rPr", "w:tblPr", "w:trPr", "w:tcPr", "w:tblStylePr"] } else { &["w:tblPr", "w:trPr", "w:tcPr", "w:tblStylePr"] };
    let at = t.nodes[style].children.iter().find(|c| later.contains(&t.name(**c))).map(|c| t.nodes[*c].start);
    let at = at.or_else(|| t.nodes[style].children.last().map(|c| t.nodes[*c].end))?;
    Some((at..at, new))
}
fn find(t: &Tree, id: &str) -> Option<Id> { t.named("w:style").find(|k| t.attr(*k, "w:styleId").as_deref() == Some(id)) }
/// 문단에만 뜻이 있는 것(스타일 이름, 구역, 변경 기록)은 스타일에 옮기지 않는다
fn plain(outer: &str, tag: &str) -> String {
    let drop: &[&str] = if tag == "w:pPr" { &["w:pStyle", "w:rPr", "w:sectPr", "w:pPrChange", "w:framePr", "w:cnfStyle", "w:divId"] } else { &["w:rStyle", "w:rPrChange", "w:ins", "w:del", "w:moveFrom", "w:moveTo"] };
    let order = if tag == "w:pPr" { PPR } else { RPR };
    with_props(outer, tag, order, &drop.iter().map(|n| (*n, None)).collect::<Vec<_>>())
}

impl Session {
    /// 스타일의 지금 모양(이은 스타일까지 풀어서)
    pub(super) fn style_look(&self, id: &str) -> Res<Value> {
        let t = Tree::parse(self.pack.text_of("word/styles.xml")).ok_or(FAIL)?;
        let k = find(&t, id).ok_or(FAIL)?;
        let ppr = format!("<w:pPr><w:pStyle w:val=\"{}\"/></w:pPr>", escape_attr(id));
        let own = matches!(t.attr(k, "w:customStyle").as_deref(), Some("1" | "true"));
        Ok(json!({ "id": id, "name": t.child(k, "w:name").and_then(|n| t.attr(n, "w:val")), "custom": own, "char": self.styles.chars("", &ppr, true), "para": self.styles.paras(&ppr) }))
    }

    fn style_name(&self, t: &Tree, name: &str, but: Option<&str>) -> Res<String> {
        // 쉼표는 워드에서 이름을 나누는 글자다
        let name = name.trim().replace([',', ';'], " ");
        if name.is_empty() || name.chars().count() > 200 { return Err("스타일 이름을 적으십시오.".into()) }
        let same = t.named("w:style").any(|k| t.attr(k, "w:styleId").as_deref() != but && t.child(k, "w:name").and_then(|n| t.attr(n, "w:val")).is_some_and(|n| n.eq_ignore_ascii_case(&name)));
        if same { Err("같은 이름의 스타일이 있습니다.".into()) } else { Ok(name) }
    }

    /// id가 있으면 그 스타일을 고치고(name·char·para), 없으면 at 자리의 모양으로 새 스타일을 만든다 → 스타일 이름표
    pub(super) fn style(&mut self, at: Pos, c: &Value, out: &mut Vec<Change>) -> Res<String> {
        let part = self.pack.find("word/styles.xml").ok_or(FAIL)?;
        let xml = self.pack.text(part).ok_or(FAIL)?.to_string();
        let t = Tree::parse(&xml).ok_or(FAIL)?;
        let (new, id) = if let Some(id) = c["id"].as_str() {
            let k = find(&t, id).ok_or(FAIL)?;
            let mut edits = vec![];
            if let Some(name) = c["name"].as_str() {
                let n = t.child(k, "w:name").ok_or(FAIL)?;
                edits.push((t.range(n), format!("<w:name w:val=\"{}\"/>", escape_attr(&self.style_name(&t, name, Some(id))?))));
            }
            let part = |k: Id, tag: &str| t.child(k, tag).map_or("", |x| t.outer(x));
            if c["para"].is_object() {
                let old = part(k, "w:pPr");
                edits.extend(put(&t, k, "w:pPr", with_props(old, "w:pPr", PPR, &para_sets(&c["para"], old))));
            }
            if c["char"].is_object() {
                // 짝인 글자 스타일(제목 1과 제목 1 Char)도 같은 글자 모양을 지닌다
                let pair = t.child(k, "w:link").and_then(|l| t.attr(l, "w:val")).and_then(|l| find(&t, &l));
                for k in [Some(k), pair].into_iter().flatten() {
                    let old = part(k, "w:rPr");
                    edits.extend(put(&t, k, "w:rPr", with_props(old, "w:rPr", RPR, &char_sets(&c["char"], old))));
                }
            }
            (ops::apply(&xml, 0..xml.len(), edits), id.to_string())
        } else {
            let name = self.style_name(&t, c["name"].as_str().unwrap_or(""), None)?;
            let (s, n) = self.story(at.0)?;
            let p = s.para(n)?;
            let ppr = s.ppr_of(&p);
            let base = self.styles.paras(ppr)["style"].as_str().unwrap_or("").to_string();
            let word: String = name.chars().filter(|c| c.is_alphanumeric()).collect();
            let id = std::iter::once(word.clone()).chain((1..).map(|i| format!("{word}{i}"))).find(|n| !n.is_empty() && t.named("w:style").all(|k| t.attr(k, "w:styleId").is_none_or(|o| !o.eq_ignore_ascii_case(n)))).ok_or(FAIL)?;
            let on = if base.is_empty() { String::new() } else { format!("<w:basedOn w:val=\"{}\"/>", escape_attr(&base)) };
            let new = format!("<w:style w:type=\"paragraph\" w:customStyle=\"1\" w:styleId=\"{id}\"><w:name w:val=\"{}\"/>{on}<w:qFormat/>{}{}</w:style>", escape_attr(&name), plain(ppr, "w:pPr"), plain(&s.rpr_at(&p, at.1), "w:rPr"));
            (put_inside(&xml, &new).ok_or(FAIL)?, id)
        };
        self.set(part, new, out);
        self.read_styles();
        Ok(id)
    }
}
