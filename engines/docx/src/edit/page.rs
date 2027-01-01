//! 구역: 편집 용지, 단, 구역 나누기, 머리말·꼬리말 연결
use super::ops::{apply, with_props, Result, Story, PPR};
use super::tree::{Id, Tree};
use serde_json::{json, Value};
use std::ops::Range;

type Edit = (Range<usize>, String);
const SECT: &[&str] = &["w:headerReference", "w:footerReference", "w:footnotePr", "w:endnotePr", "w:type", "w:pgSz", "w:pgMar", "w:paperSrc", "w:pgBorders", "w:lnNumType", "w:pgNumType", "w:cols", "w:formProt", "w:vAlign", "w:noEndnote", "w:titlePg", "w:textDirection", "w:bidi", "w:rtlGutter", "w:docGrid", "w:printerSettings", "w:sectPrChange"];
const NONE: &str = "이 문서는 구역 정보가 특이해서 바꿀 수 없어요.";

/// 문서의 구역들(변경 기록에 든 옛 구역은 빼고)
pub fn sections(t: &Tree) -> Vec<Id> {
    t.named("w:sectPr").filter(|k| t.nodes[*k].parent.is_some_and(|p| matches!(t.name(p), "w:pPr" | "w:body"))).collect()
}
/// 문단 `n`이 든 구역의 차례
pub fn section_of(s: &Story, n: usize) -> usize {
    let list = sections(&s.tree);
    let id = s.paras.get(n).copied().unwrap_or(0);
    list.iter().position(|k| *k > id).unwrap_or(list.len().saturating_sub(1))
}
/// 구역 정보가 없는 문서에는 넣어 준다
pub fn ensure(xml: &str) -> Result<String> {
    let t = Tree::parse(xml).ok_or(NONE)?;
    if !sections(&t).is_empty() { return Ok(xml.into()) }
    let body = t.named("w:body").next().ok_or(NONE)?;
    let at = t.nodes[body].close;
    Ok(apply(xml, 0..xml.len(), vec![(at..at, "<w:sectPr><w:pgSz w:w=\"11906\" w:h=\"16838\"/><w:pgMar w:top=\"1701\" w:right=\"1440\" w:bottom=\"1440\" w:left=\"1440\" w:header=\"851\" w:footer=\"992\" w:gutter=\"0\"/></w:sectPr>".into())]))
}

const MARGINS: [&str; 7] = ["top", "right", "bottom", "left", "header", "footer", "gutter"];
fn pt(t: &Tree, k: Option<Id>, a: &str) -> Option<f64> { t.attr(k?, a)?.parse::<f64>().ok().map(|v| v / 20.0) }

/// 문단이 든 구역의 편집 용지(pt)
pub fn look(s: &Story, n: usize) -> Value {
    let t = &s.tree;
    let list = sections(t);
    let i = section_of(s, n);
    let k = list.get(i).copied();
    let sub = |tag: &str| k.and_then(|k| t.child(k, tag));
    let mut out = json!({ "index": i, "count": list.len().max(1), "w": pt(t, sub("w:pgSz"), "w:w").unwrap_or(612.0), "h": pt(t, sub("w:pgSz"), "w:h").unwrap_or(792.0),
        "cols": sub("w:cols").and_then(|c| t.attr(c, "w:num")).and_then(|c| c.parse::<u32>().ok()).unwrap_or(1), "space": pt(t, sub("w:cols"), "w:space").unwrap_or(36.0),
        "line": sub("w:cols").and_then(|c| t.attr(c, "w:sep")).is_some_and(|v| v == "1" || v == "true" || v == "on"),
        "first": sub("w:titlePg").is_some_and(|k| !matches!(t.attr(k, "w:val").as_deref(), Some("0" | "false" | "off"))) });
    for m in MARGINS { out[m] = json!(pt(t, sub("w:pgMar"), &format!("w:{m}")).unwrap_or(if matches!(m, "header" | "footer") { 36.0 } else if m == "gutter" { 0.0 } else { 72.0 }).abs()) }
    out
}

fn changed(t: &Tree, k: Id, v: &Value) -> String {
    let mut sets: Vec<(&str, Option<String>)> = vec![];
    let tw = |v: &Value| v.as_f64().map(|v| (v * 20.0).round() as i64);
    let old = |tag: &str| t.child(k, tag).map_or(format!("<{tag}/>"), |c| t.open(c).to_string());
    if v["w"].is_number() || v["h"].is_number() {
        let tag = old("w:pgSz");
        let now = |a: &str| super::tree::attr(&tag, a).and_then(|x| x.parse::<i64>().ok());
        let (w, h) = (tw(&v["w"]).or(now("w:w")).unwrap_or(11906).clamp(144, 31680), tw(&v["h"]).or(now("w:h")).unwrap_or(16838).clamp(144, 31680));
        sets.push(("w:pgSz", Some(format!("<w:pgSz w:w=\"{w}\" w:h=\"{h}\"{}/>", if w > h { " w:orient=\"landscape\"" } else { "" }))));
    }
    if MARGINS.iter().any(|m| v[*m].is_number()) {
        let tag = old("w:pgMar");
        let one = |m: &str| tw(&v[m]).map(|x| x.clamp(0, 31680)).or_else(|| super::tree::attr(&tag, &format!("w:{m}")).and_then(|x| x.parse().ok())).unwrap_or(if matches!(m, "header" | "footer") { 720 } else if m == "gutter" { 0 } else { 1440 });
        sets.push(("w:pgMar", Some(format!("<w:pgMar{}/>", MARGINS.map(|m| format!(" w:{m}=\"{}\"", one(m))).concat()))));
    }
    if let Some(n) = v["cols"].as_u64() {
        let space = tw(&v["space"]).unwrap_or(425).max(0);
        sets.push(("w:cols", Some(if n < 2 { format!("<w:cols w:space=\"{space}\"/>") } else { format!("<w:cols w:num=\"{}\"{} w:space=\"{space}\"/>", n.min(45), if v["line"] == true { " w:sep=\"1\"" } else { "" }) })));
    }
    if let Some(x) = v["type"].as_str() { sets.push(("w:type", matches!(x, "continuous" | "evenPage" | "oddPage" | "nextColumn").then(|| format!("<w:type w:val=\"{x}\"/>")))) }
    if let Some(x) = v["first"].as_bool() { sets.push(("w:titlePg", x.then(|| "<w:titlePg/>".into()))) }
    if let Some(x) = v.get("start") { sets.push(("w:pgNumType", x.as_u64().map(|n| format!("<w:pgNumType w:start=\"{n}\"/>")))) }
    with_props(t.outer(k), "w:sectPr", SECT, &sets)
}

/// 편집 용지를 바꾼다. scope: all(문서 전체) section(이 구역) here(이 문단부터 새 구역)
pub fn set(xml: &str, n: usize, scope: &str, v: &Value) -> Result<String> {
    let xml = ensure(xml)?;
    let s = Story::read(&xml)?;
    let t = &s.tree;
    let list = sections(t);
    let i = section_of(&s, n);
    if scope != "here" {
        let edits = list.iter().enumerate().filter(|(k, _)| scope == "all" || *k == i).map(|(_, k)| (t.range(*k), changed(t, *k, v))).collect();
        return Ok(apply(&xml, 0..xml.len(), edits));
    }
    let k = list[i];
    // 본문 바로 아래의 덩어리(표 안이면 그 표)
    let body = t.named("w:body").next().ok_or(NONE)?;
    let mut top = *s.paras.get(n).ok_or(NONE)?;
    while let Some(p) = t.nodes[top].parent.filter(|p| *p != body) { top = p }
    let kids = &t.nodes[body].children;
    let at = kids.iter().position(|c| *c == top).ok_or(NONE)?;
    let before = at.checked_sub(1).map(|j| kids[j]);
    let ends = |p: Id| t.child(p, "w:pPr").is_some_and(|q| t.child(q, "w:sectPr").is_some());
    let mut edits: Vec<Edit> = vec![];
    let mut v = v.clone();
    let mut split = false;
    if before.is_none_or(|b| t.name(b) == "w:p" && ends(b)) {
        // 이미 구역의 처음이다
    } else {
        if v["type"].is_null() { v["type"] = json!("nextPage") }
        let old = t.outer(k).to_string();
        split = true;
        match before.filter(|b| t.name(*b) == "w:p" && !t.is_empty_tag(*b)) {
            Some(b) => {
                let ppr = t.child(b, "w:pPr");
                let new = with_props(ppr.map_or("", |p| t.outer(p)), "w:pPr", PPR, &[("w:sectPr", Some(old))]);
                let open = t.nodes[b].open_end;
                edits.push((ppr.map_or(open..open, |p| t.range(p)), new));
            }
            None => { let x = t.nodes[top].start; edits.push((x..x, format!("<w:p><w:pPr>{old}</w:pPr></w:p>"))) }
        }
    }
    let mut new = changed(t, k, &v);
    // 뒤 구역은 머리말을 앞 구역에서 이어받는다. 그림이 든 머리말을 두 구역이 함께 가리키면 워드가 깨진 문서로 본다
    if split {
        let u = Tree::parse(&new).ok_or(NONE)?;
        let refs = u.nodes[0].children.iter().filter(|c| matches!(u.name(**c), "w:headerReference" | "w:footerReference")).map(|c| (u.range(*c), String::new())).collect();
        new = apply(&new, 0..new.len(), refs);
    }
    edits.push((t.range(k), new));
    Ok(apply(&xml, 0..xml.len(), edits))
}

/// 구역 `i`가 쓰는 머리말(꼬리말)의 연결 이름표. 없으면 앞 구역의 것을 이어 쓴다.
pub fn reference(t: &Tree, i: usize, tag: &str, kind: &str) -> Option<String> {
    let list = sections(t);
    list.iter().take(i + 1).rev().find_map(|k| t.nodes[*k].children.iter().find(|c| t.name(**c) == tag && t.attr(**c, "w:type").as_deref().unwrap_or("default") == kind).and_then(|c| t.attr(*c, "r:id")))
}
/// 첫 구역에 머리말(꼬리말)을 잇는다. 뒤의 구역은 이것을 이어 쓴다.
pub fn attach(xml: &str, tag: &str, rid: &str) -> Result<String> {
    let t = Tree::parse(xml).ok_or(NONE)?;
    let k = *sections(&t).first().ok_or(NONE)?;
    let new = format!("<{tag} xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\" w:type=\"default\" r:id=\"{rid}\"/>");
    if t.is_empty_tag(k) { return Ok(apply(xml, 0..xml.len(), vec![(t.range(k), format!("<w:sectPr>{new}</w:sectPr>"))])) }
    let at = t.nodes[k].open_end;
    Ok(apply(xml, 0..xml.len(), vec![(at..at, new)]))
}
/// 모든 구역에서 머리말(꼬리말)을 뗀다
pub fn detach(xml: &str, tag: &str) -> Result<String> {
    let t = Tree::parse(xml).ok_or(NONE)?;
    let edits = sections(&t).iter().flat_map(|k| t.nodes[*k].children.iter().filter(|c| t.name(**c) == tag).map(|c| (t.range(*c), String::new())).collect::<Vec<_>>()).collect();
    Ok(apply(xml, 0..xml.len(), edits))
}

#[cfg(test)]
mod tests {
    use super::*;
    const X: &str = "<w:body><w:p><w:r><w:t>a</w:t></w:r></w:p><w:p><w:r><w:t>b</w:t></w:r></w:p><w:sectPr><w:pgSz w:w=\"11906\" w:h=\"16838\"/><w:pgMar w:top=\"1000\" w:left=\"800\"/></w:sectPr></w:body>";

    #[test]
    fn changes_paper_and_starts_a_new_section() {
        let x = set(X, 0, "all", &json!({ "w": 842.0, "h": 595.0, "left": 50 })).unwrap();
        assert!(x.contains("<w:pgSz w:w=\"16840\" w:h=\"11900\" w:orient=\"landscape\"/><w:pgMar w:top=\"1000\" w:right=\"1440\" w:bottom=\"1440\" w:left=\"1000\""), "{x}");
        let x = set(X, 1, "here", &json!({ "cols": 2, "space": 20 })).unwrap();
        let s = Story::read(&x).unwrap();
        assert_eq!((section_of(&s, 0), section_of(&s, 1), look(&s, 0)["cols"].as_u64(), look(&s, 1)["cols"].as_u64()), (0, 1, Some(1), Some(2)));
        assert_eq!(s.paras.len(), 2);
        // 구역의 처음에서는 나누지 않는다
        assert_eq!(sections(&Tree::parse(&set(&x, 1, "here", &json!({ "cols": 3 })).unwrap()).unwrap()).len(), 2);
        assert_eq!(sections(&Tree::parse(&set("<w:body><w:p/></w:body>", 0, "section", &json!({ "w": 500 })).unwrap()).unwrap()).len(), 1);
    }

    #[test]
    fn links_headers_once_for_all_sections() {
        let x = attach(&set(X, 1, "here", &json!({})).unwrap(), "w:headerReference", "rId9").unwrap();
        let t = Tree::parse(&x).unwrap();
        assert_eq!((reference(&t, 1, "w:headerReference", "default").as_deref(), reference(&t, 1, "w:footerReference", "default")), (Some("rId9"), None));
        let y = set(&x, 0, "all", &json!({})).unwrap();
        let y = set(&y.replace("<w:r><w:t>b", "<w:r><w:t>c</w:t></w:r></w:p><w:p><w:r><w:t>b"), 2, "here", &json!({})).unwrap();
        assert_eq!(y.matches("headerReference").count(), 1, "{y}");
        assert!(!detach(&x, "w:headerReference").unwrap().contains("headerReference"));
    }
}
