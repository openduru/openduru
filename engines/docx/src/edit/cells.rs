//! 표의 칸: 합치기·나누기, 테두리·배경, 줄 높이와 칸 너비
use super::ops::{apply, with_props, Result, Story};
use super::table::{covering, empty_cell, num, place, place_out, put_tcpr, read, rescale, tcpr, width_xml, Cell, Grid, COMPLEX};
use super::tree::{with_attr, Id, Tree};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap};
use std::ops::Range;

type Edit = (Range<usize>, String);
/// 칸의 가장 좁은 너비(twip)
const NARROW: i64 = 120;
const TRPR: &[&str] = &["w:cnfStyle", "w:divId", "w:gridBefore", "w:gridAfter", "w:wBefore", "w:wAfter", "w:cantSplit", "w:trHeight", "w:tblHeader", "w:tblCellSpacing", "w:jc", "w:hidden"];
const TBLPR: &[&str] = &["w:tblStyle", "w:tblpPr", "w:tblOverlap", "w:bidiVisual", "w:tblStyleRowBandSize", "w:tblStyleColBandSize", "w:tblW", "w:jc", "w:tblCellSpacing", "w:tblInd", "w:tblBorders", "w:shd", "w:tblLayout", "w:tblCellMar", "w:tblLook", "w:tblCaption", "w:tblDescription"];
const EDGES: &[&str] = &["w:top", "w:left", "w:bottom", "w:right", "w:insideH", "w:insideV", "w:tl2br", "w:tr2bl"];
const FEW: &str = "합칠 칸을 둘 이상 골라 주세요.";

/// 위아래로 합친 칸까지 한 덩어리로 본 칸
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Area { row: usize, rows: usize, from: usize, span: usize }
impl Area {
    fn right(&self) -> usize { self.from + self.span }
    fn below(&self) -> usize { self.row + self.rows }
}

fn same<'a>(g: &'a Grid, row: usize, c: &Cell) -> Option<&'a Cell> {
    g.rows.get(row)?.1.iter().find(|x| x.from == c.from && x.span == c.span)
}
fn area(g: &Grid, row: usize, c: &Cell) -> Area {
    let mut top = row;
    if c.merge == Some(false) {
        while let Some(x) = top.checked_sub(1).and_then(|r| same(g, r, c)).filter(|x| x.merge.is_some()) {
            top -= 1;
            if x.merge == Some(true) { break }
        }
    }
    let mut end = row + 1;
    if c.merge.is_some() { while same(g, end, c).is_some_and(|x| x.merge == Some(false)) { end += 1 } }
    Area { row: top, rows: end - top, from: c.from, span: c.span }
}

/// 두 칸을 모서리로 하는 네모. 합친 칸이 걸치면 그 칸을 다 품을 때까지 넓힌다.
fn boxed(g: &Grid, a: Area, b: Area) -> Area {
    let (mut r0, mut r1, mut x0, mut x1) = (a.row.min(b.row), a.below().max(b.below()), a.from.min(b.from), a.right().max(b.right()));
    loop {
        let old = (r0, r1, x0, x1);
        for r in r0..r1 {
            let (left, right) = (x0, x1);
            for c in g.rows[r].1.iter().filter(|c| c.from < right && c.from + c.span > left) {
                let k = area(g, r, c);
                r0 = r0.min(k.row);
                r1 = r1.max(k.below());
                x0 = x0.min(k.from);
                x1 = x1.max(k.right());
            }
        }
        if old == (r0, r1, x0, x1) { return Area { row: r0, rows: r1 - r0, from: x0, span: x1 - x0 } }
    }
}

/// 고른 글의 두 끝이 든 칸으로 이룬 네모
fn chosen(s: &Story, from: usize, to: usize) -> Result<(Grid, Area)> {
    let (g, r, c) = place(s, from)?;
    let a = area(&g, r, &g.rows[r].1[c]);
    let same_table = |n: usize| -> Option<Area> {
        let mut tc = s.tree.up(*s.paras.get(n)?, "w:tc")?;
        loop {
            if let Some(r) = g.rows.iter().position(|r| r.1.iter().any(|c| c.id == tc)) { return Some(area(&g, r, g.rows[r].1.iter().find(|c| c.id == tc)?)) }
            tc = s.tree.up(tc, "w:tc")?;
        }
    };
    let b = same_table(to).ok_or("한 표 안에서 골라 주세요.")?;
    let all = boxed(&g, a, b);
    Ok((g, all))
}

fn sum(cols: &[i64], from: usize, span: usize) -> i64 { cols.iter().skip(from).take(span).sum() }
fn span_xml(span: usize) -> Option<String> { (span > 1).then(|| format!("<w:gridSpan w:val=\"{span}\"/>")) }
fn merge_xml(kind: Option<bool>) -> Option<String> {
    kind.map(|first| if first { "<w:vMerge w:val=\"restart\"/>" } else { "<w:vMerge/>" }.to_string())
}
fn cell_width(t: &Tree, g: &Grid, c: &Cell) -> i64 {
    let w = sum(&g.cols, c.from, c.span);
    if w > 0 { w } else { num(t, c.id, &["w:tcPr", "w:tcW"], "w:w").unwrap_or(0) }
}
fn trpr(t: &Tree, row: Id, sets: &[(&str, Option<String>)]) -> Edit {
    let old = t.child(row, "w:trPr");
    // w:tblPrEx 뒤에 온다
    let at = t.child(row, "w:tblPrEx").map_or(t.nodes[row].open_end, |k| t.nodes[k].end);
    (old.map_or(at..at, |k| t.range(k)), with_props(old.map_or("", |k| t.outer(k)), "w:trPr", TRPR, sets))
}
fn height(t: &Tree, row: Id) -> Option<(i64, String)> {
    let h = t.child(row, "w:trPr").and_then(|p| t.child(p, "w:trHeight"))?;
    Some((t.attr(h, "w:val")?.parse().ok()?, t.attr(h, "w:hRule").unwrap_or_else(|| "atLeast".into())))
}
fn height_xml(h: i64, rule: &str) -> Option<String> { Some(format!("<w:trHeight w:val=\"{}\" w:hRule=\"{rule}\"/>", h.max(1))) }
/// 글도 그림도 없는 칸
fn blank(t: &Tree, cell: Id) -> bool {
    t.nodes[cell].children.iter().all(|k| match t.name(*k) {
        "w:tcPr" => true,
        "w:p" => t.nodes[*k].children.iter().all(|c| t.name(*c) == "w:pPr"),
        _ => false,
    })
}
fn content<'a>(t: &Tree<'a>, cell: Id) -> &'a str {
    let n = &t.nodes[cell];
    &t.xml[t.child(cell, "w:tcPr").map_or(n.open_end, |p| t.nodes[p].end)..n.close]
}

/// 고른 칸들을 하나로. 글은 읽는 차례로 이어 붙인다. → (고친 글, 커서를 둘 자리)
pub fn merge(xml: &str, from: usize, to: usize) -> Result<(String, usize)> {
    let s = Story::read(xml)?;
    let t = &s.tree;
    let (g, a) = chosen(&s, from, to)?;
    let rows = a.row..a.below();
    let mut parts = vec![];
    let mut count = 0;
    for r in rows.clone() {
        let inside: Vec<&Cell> = g.rows[r].1.iter().filter(|c| c.from < a.right() && c.from + c.span > a.from).collect();
        // 네모의 모서리가 줄마다 맞아야 한다(빈 곳이 있는 줄은 합칠 수 없다)
        if inside.first().is_none_or(|c| c.from != a.from) || inside.last().is_none_or(|c| c.from + c.span != a.right()) { return Err("줄마다 칸 수가 달라서 이 칸들은 합칠 수 없어요.".into()) }
        for c in inside.into_iter().filter(|c| c.merge != Some(false)) {
            count += 1;
            if !blank(t, c.id) { parts.push(content(t, c.id)) }
        }
    }
    if count < 2 { return Err(FEW.into()) }
    let first = |r: usize| g.rows[r].1.iter().position(|c| c.from == a.from).unwrap();
    let whole = rows.clone().all(|r| g.rows[r].1.len() == g.rows[r].1.iter().filter(|c| c.from >= a.from && c.from < a.right()).count());
    let width: i64 = { let r = &g.rows[a.row].1; r.iter().filter(|c| c.from >= a.from && c.from < a.right()).map(|c| cell_width(t, &g, c)).sum() };
    let mut edits: Vec<Edit> = vec![];
    for r in rows.clone() {
        // 표의 모든 칸을 품은 줄들은 한 줄로 줄인다
        if whole && r > a.row { edits.push((t.range(g.rows[r].0), String::new())); continue }
        let cells = &g.rows[r].1;
        let k = first(r);
        let merged = (a.rows > 1 && !whole).then_some(r == a.row);
        let pr = tcpr(t, cells[k].id, &[("w:tcW", width_xml(width)), ("w:gridSpan", span_xml(a.span)), ("w:vMerge", merge_xml(merged))]);
        let text = if r > a.row { "<w:p/>".to_string() } else if parts.is_empty() { content(t, cells[k].id).to_string() } else { parts.concat() };
        let last = cells.iter().filter(|c| c.from < a.right()).next_back().unwrap();
        edits.push((t.nodes[cells[k].id].start..t.nodes[last.id].end, format!("<w:tc>{pr}{text}</w:tc>")));
    }
    if whole && a.rows > 1 {
        let all: Vec<(i64, String)> = rows.filter_map(|r| height(t, g.rows[r].0)).collect();
        if let Some((_, rule)) = all.first() { edits.push(trpr(t, g.rows[a.row].0, &[("w:trHeight", height_xml(all.iter().map(|h| h.0).sum(), rule))])) }
    }
    let at = t.nodes[g.rows[a.row].1[first(a.row)].id].start + edits.iter().filter(|e| e.0.end <= t.nodes[g.rows[a.row].1[first(a.row)].id].start).map(|e| e.1.len() as i64 - e.0.len() as i64).sum::<i64>().max(0) as usize;
    Ok((apply(xml, 0..xml.len(), edits), at + 1))
}

/// 커서가 든 칸을 줄 `rows` × 칸 `cols`로 나눈다. 글은 첫 칸에 남는다.
pub fn split(xml: &str, n: usize, rows: usize, cols: usize) -> Result<(String, usize)> {
    let s = Story::read(xml)?;
    let t = &s.tree;
    let (g, r, c) = place(&s, n)?;
    let a = area(&g, r, &g.rows[r].1[c]);
    let (rows, cols) = (rows.clamp(1, 100), cols.clamp(1, 60));
    if rows == 1 && cols == 1 && a.rows == 1 { return Err("나눌 줄 수나 칸 수를 2 이상으로 정해 주세요.".into()) }
    let end = g.rows.iter().flat_map(|r| r.1.iter().map(|c| c.from + c.span)).max().unwrap_or(0);
    if g.cols.len() < end || g.cols.contains(&0) { return Err(COMPLEX.into()) }

    // 칸을 나누는 새 세로줄. 이미 있는 줄과 아주 가까우면 그 줄을 쓴다
    let old: Vec<i64> = (0..=g.cols.len()).map(|k| sum(&g.cols, 0, k)).collect();
    let (left, wide) = (old[a.from], old[a.right()] - old[a.from]);
    if wide / (cols as i64) < NARROW { return Err("칸이 너무 좁아서 그만큼 나눌 수 없어요.".into()) }
    let mut lines = old.clone();
    let mut cuts = vec![left];
    for i in 1..cols as i64 {
        let x = left + wide * i / cols as i64;
        let near = old[a.from + 1..a.right()].iter().copied().filter(|o| (o - x).abs() < 40 && !cuts.contains(o)).min_by_key(|o| (o - x).abs());
        let x = near.unwrap_or(x);
        if near.is_none() { lines.push(x) }
        cuts.push(x);
    }
    cuts.push(left + wide);
    lines.sort_unstable();
    lines.dedup();
    let new_cols: Vec<i64> = lines.windows(2).map(|w| w[1] - w[0]).collect();
    let find = |x: i64| lines.iter().position(|l| *l == x).unwrap_or(0);
    let to_new = |k: usize| find(old[k.min(old.len() - 1)]);
    let spans: Vec<(usize, i64)> = cuts.windows(2).map(|w| (find(w[1]) - find(w[0]), w[1] - w[0])).collect();

    let grow = rows.saturating_sub(a.rows);
    let groups = rows.min(a.rows);
    // 이 칸의 j번째 줄이 새 칸들 가운데 몇째 줄의 처음(또는 이어지는 줄)인가
    let kind = |j: usize| -> Option<bool> {
        let of = |j: usize| j * groups / a.rows;
        let size = (0..a.rows).filter(|k| of(*k) == of(j)).count();
        (size > 1).then(|| j == 0 || of(j - 1) != of(j))
    };
    let fresh = |src: Id, merge: Option<bool>| -> String {
        spans.iter().map(|(span, w)| empty_cell(t, src, &[("w:tcW", width_xml(*w)), ("w:gridSpan", span_xml(*span)), ("w:vMerge", merge_xml(merge))])).collect()
    };
    let last = a.below() - 1;
    let shrink = |row: Id, sets: &mut Vec<(&'static str, Option<String>)>| {
        for (tag, edge) in [("w:gridBefore", true), ("w:gridAfter", false)] {
            let Some(k) = num(t, row, &["w:trPr", tag], "w:val").filter(|k| *k > 0) else { continue };
            let k = k as usize;
            let count = if edge { to_new(k) } else { new_cols.len() - to_new((old.len() - 1).saturating_sub(k)) };
            sets.push((tag, Some(format!("<{tag} w:val=\"{count}\"/>"))));
        }
    };
    let shared = height(t, g.rows[last].0).filter(|_| grow > 0).map(|(h, rule)| height_xml(h / (grow as i64 + 1), &rule));
    let mut edits: Vec<Edit> = vec![];
    for (i, (row, cells)) in g.rows.iter().enumerate() {
        let mut sets = vec![];
        shrink(*row, &mut sets);
        if i == last { if let Some(h) = &shared { sets.push(("w:trHeight", h.clone())) } }
        if !sets.is_empty() { edits.push(trpr(t, *row, &sets)) }
        for c in cells {
            let target = i >= a.row && i < a.below() && c.from == a.from;
            if target {
                let merge = kind(i - a.row);
                let mut out = fresh(c.id, merge);
                if i == a.row {
                    let (span, w) = spans[0];
                    let pr = tcpr(t, c.id, &[("w:tcW", width_xml(w)), ("w:gridSpan", span_xml(span)), ("w:vMerge", merge_xml(merge))]);
                    let one = empty_cell(t, c.id, &[("w:tcW", width_xml(w)), ("w:gridSpan", span_xml(span)), ("w:vMerge", merge_xml(merge))]);
                    out = format!("{}{pr}{}</w:tc>{}", t.open(c.id), content(t, c.id), &out[one.len()..]);
                }
                edits.push((t.range(c.id), out));
                continue;
            }
            let span = to_new(c.from + c.span) - to_new(c.from);
            let mut sets = vec![];
            if span != c.span { sets.push(("w:gridSpan", span_xml(span))) }
            // 줄이 늘면 옆 칸들은 새 줄까지 위아래로 이어진다
            if grow > 0 && i == last && c.merge.is_none() { sets.push(("w:vMerge", merge_xml(Some(true)))) }
            if !sets.is_empty() { edits.push(put_tcpr(t, c.id, tcpr(t, c.id, &sets))) }
        }
    }
    if grow > 0 {
        let (row, cells) = &g.rows[last];
        let mut sets = vec![("w:tblHeader", None), ("w:cnfStyle", None), ("w:ins", None), ("w:del", None), ("w:trPrChange", None)];
        shrink(*row, &mut sets);
        if let Some(h) = &shared { sets.push(("w:trHeight", h.clone())) }
        let mut one = format!("<w:tr>{}", trpr(t, *row, &sets).1);
        for c in cells {
            if c.from == a.from { one.push_str(&fresh(c.id, None)); continue }
            let span = to_new(c.from + c.span) - to_new(c.from);
            one.push_str(&empty_cell(t, c.id, &[("w:gridSpan", span_xml(span)), ("w:vMerge", merge_xml(Some(false)))]));
        }
        one.push_str("</w:tr>");
        let at = t.nodes[*row].end;
        edits.push((at..at, one.repeat(grow)));
    }
    rescale(t, &g, &new_cols, &mut edits);
    Ok((apply(xml, 0..xml.len(), edits), t.nodes[g.table].start + 1))
}

/// 테두리 하나: null이면 없음, {style, size(pt), color}
fn edge_xml(side: &str, v: &Value) -> String {
    let style = v["style"].as_str().filter(|s| !s.is_empty() && s.bytes().all(|b| b.is_ascii_alphanumeric())).unwrap_or("single");
    if v.is_null() || style == "none" { return format!("<{side} w:val=\"nil\"/>") }
    let size = (v["size"].as_f64().unwrap_or(0.5) * 8.0).round().clamp(2.0, 96.0) as i64;
    format!("<{side} w:val=\"{style}\" w:sz=\"{size}\" w:space=\"0\" w:color=\"{}\"/>", hex(&v["color"]).unwrap_or("auto".into()))
}
fn hex(v: &Value) -> Option<String> {
    let c = v.as_str()?.trim_start_matches('#');
    (c.len() == 6 && c.bytes().all(|b| b.is_ascii_hexdigit())).then(|| c.to_ascii_uppercase())
}
fn borders(t: &Tree, cell: Id, sets: &BTreeMap<&'static str, String>) -> Option<String> {
    let old = t.child(cell, "w:tcPr").and_then(|p| t.child(p, "w:tcBorders")).map_or("", |b| t.outer(b));
    let mut list: Vec<(&str, Option<String>)> = vec![];
    for (side, xml) in sets {
        // 같은 쪽의 다른 이름
        if *side == "w:left" { list.push(("w:start", None)) }
        if *side == "w:right" { list.push(("w:end", None)) }
        list.push((side, Some(xml.clone())));
    }
    Some(with_props(old, "w:tcBorders", EDGES, &list))
}

/// 고른 칸들의 모양. borders: {top,left,bottom,right,h,v,down,up}, shade, valign, margin(pt), width·height(pt)
pub fn dress(xml: &str, from: usize, to: usize, v: &Value) -> Result<String> {
    let s = Story::read(xml)?;
    let t = &s.tree;
    let (g, a) = chosen(&s, from, to)?;
    let want = v["borders"].as_object();
    let side = |k: &str| want.and_then(|w| w.get(k));
    let mut lines: HashMap<Id, BTreeMap<&'static str, String>> = HashMap::new();
    let mut cells: Vec<(Id, bool)> = vec![];
    for r in a.row..a.below() {
        for c in g.rows[r].1.iter().filter(|c| c.from >= a.from && c.from + c.span <= a.right()) {
            cells.push((c.id, c.merge != Some(false)));
            let k = area(&g, r, c);
            let mut put = |name: &'static str, from: &str| if let Some(x) = side(from) { lines.entry(c.id).or_default().insert(name, edge_xml(name, x)); };
            put("w:left", if k.from == a.from { "left" } else { "v" });
            put("w:right", if k.right() == a.right() { "right" } else { "v" });
            if r == k.row { put("w:top", if k.row == a.row { "top" } else { "h" }) }
            if r == k.row || r + 1 == k.below() { put("w:bottom", if k.below() == a.below() { "bottom" } else { "h" }) }
            put("w:tl2br", "down");
            put("w:tr2bl", "up");
        }
    }
    // 맞닿은 바깥 칸의 같은 선도 함께 바꾼다. 두 칸이 다르게 정하면 굵은 선이 이겨서 지운 선이 남아 보인다
    let mut touch = |c: Option<&Cell>, name: &'static str, from: &str| if let (Some(c), Some(x)) = (c, side(from)) { lines.entry(c.id).or_default().insert(name, edge_xml(name, x)); };
    for r in a.row..a.below() {
        touch(g.rows[r].1.iter().find(|c| c.from + c.span == a.from), "w:right", "left");
        touch(g.rows[r].1.iter().find(|c| c.from == a.right()), "w:left", "right");
    }
    for x in a.from..a.right() {
        touch(a.row.checked_sub(1).and_then(|r| covering(&g.rows[r].1, x)), "w:bottom", "top");
        touch(g.rows.get(a.below()).and_then(|r| covering(&r.1, x)), "w:top", "bottom");
    }
    let mut sets: HashMap<Id, Vec<(&str, Option<String>)>> = HashMap::new();
    for (id, l) in &lines { sets.entry(*id).or_default().push(("w:tcBorders", borders(t, *id, l))) }
    for (id, _) in &cells {
        let list = sets.entry(*id).or_default();
        if let Some(x) = v.get("shade") { list.push(("w:shd", hex(x).map(|c| format!("<w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"{c}\"/>")).or(Some("<w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"auto\"/>".into())))) }
        if let Some(x) = v["valign"].as_str() { list.push(("w:vAlign", matches!(x, "center" | "bottom").then(|| format!("<w:vAlign w:val=\"{x}\"/>")))) }
        if let Some(m) = v["margin"].as_object() {
            let old = t.child(*id, "w:tcPr").and_then(|p| t.child(p, "w:tcMar")).map_or("", |b| t.outer(b));
            let mut one: Vec<(&str, Option<String>)> = vec![];
            for (k, tag, other) in [("top", "w:top", ""), ("left", "w:left", "w:start"), ("bottom", "w:bottom", ""), ("right", "w:right", "w:end")] {
                let Some(pt) = m.get(k).and_then(Value::as_f64) else { continue };
                if !other.is_empty() { one.push((other, None)) }
                one.push((tag, Some(format!("<{tag} w:w=\"{}\" w:type=\"dxa\"/>", (pt * 20.0).round().max(0.0) as i64))));
            }
            list.push(("w:tcMar", Some(with_props(old, "w:tcMar", &["w:top", "w:left", "w:bottom", "w:right"], &one)).filter(|x| !x.is_empty())));
        }
    }
    let mut edits: Vec<Edit> = sets.into_iter().filter(|s| !s.1.is_empty()).map(|(id, list)| put_tcpr(t, id, tcpr(t, id, &list))).collect();
    if let Some(h) = v.get("height") {
        let rule = v["rule"].as_str().filter(|r| *r == "exact").unwrap_or("atLeast");
        for r in a.row..a.below() { edits.push(trpr(t, g.rows[r].0, &[("w:trHeight", h.as_f64().and_then(|h| height_xml((h * 20.0).round() as i64, rule)))])) }
    }
    if let Some(x) = v.get("header").and_then(Value::as_bool) {
        for r in 0..a.below() { if x || r >= a.row { edits.push(trpr(t, g.rows[r].0, &[("w:tblHeader", x.then(|| "<w:tblHeader/>".to_string()))])) } }
    }
    edits.dedup_by(|a, b| a.0 == b.0 && a.1 == b.1);
    Ok(apply(xml, 0..xml.len(), edits))
}

/// 표를 새 칸 너비로 다시 적는다
fn widths(t: &Tree, g: &Grid, cols: &[i64], total: bool) -> Vec<Edit> {
    let mut edits = vec![];
    for c in g.rows.iter().flat_map(|r| &r.1) { edits.push(put_tcpr(t, c.id, tcpr(t, c.id, &[("w:tcW", width_xml(sum(cols, c.from, c.span)))]))) }
    rescale(t, g, cols, &mut edits);
    if total {
        if let Some(w) = t.child(g.table, "w:tblPr").and_then(|p| t.child(p, "w:tblW")).filter(|w| t.attr(*w, "w:type").as_deref() != Some("auto")) {
            edits.push((t.range(w), format!("<w:tblW w:w=\"{}\" w:type=\"dxa\"/>", cols.iter().sum::<i64>())));
        }
    }
    edits
}
/// 화면에 그린 세로줄의 자리(pt)로 칸 너비를 다시 잡는다. 적힌 너비와 그린 너비가 다른 표가 많다.
fn drawn_cols(g: &Grid, edges: &Value) -> Vec<i64> {
    let mut cols = g.cols.clone();
    let end = g.rows.iter().flat_map(|r| r.1.iter().map(|c| c.from + c.span)).max().unwrap_or(0);
    if cols.len() < end { cols.resize(end, 0) }
    let mut seen: Vec<(usize, f64)> = edges.as_array().into_iter().flatten().filter_map(|e| Some((e[0].as_u64()? as usize, e[1].as_f64()?))).filter(|e| e.0 <= cols.len()).collect();
    seen.sort_by_key(|e| e.0);
    seen.dedup_by_key(|e| e.0);
    for w in seen.windows(2) {
        let (a, b, wide) = (w[0].0, w[1].0, ((w[1].1 - w[0].1) * 20.0).round() as i64);
        if wide <= 0 { continue }
        let had = sum(&cols, a, b - a);
        let mut left = wide;
        for k in a..b {
            let w = if k + 1 == b { left } else if had > 0 { cols[k] * wide / had } else { wide / (b - a) as i64 };
            cols[k] = w;
            left -= w;
        }
    }
    cols
}

/// 세로줄을 끌어 옮긴다. `line`은 몇 번째 세로줄인가, `dx`는 twip
pub fn move_line(xml: &str, n: usize, level: usize, line: usize, dx: i64, edges: &Value) -> Result<String> {
    let s = Story::read(xml)?;
    let t = &s.tree;
    let (g, _, _) = place_out(&s, n, level)?;
    let mut cols = drawn_cols(&g, edges);
    let end = cols.len();
    if line > end || end == 0 { return Err(COMPLEX.into()) }
    let dx = dx.max(if line > 0 { (NARROW - cols[line - 1]).min(0) } else { i64::MIN }).min(if line < end { (cols[line] - NARROW).max(0) } else { i64::MAX });
    if line > 0 { cols[line - 1] += dx }
    if line < end { cols[line] -= dx }
    let mut edits = widths(t, &g, &cols, true);
    if line == 0 {
        let pr = t.child(g.table, "w:tblPr").ok_or(COMPLEX)?;
        if t.child(pr, "w:tblpPr").is_none() {
            let now = t.child(pr, "w:tblInd").and_then(|k| t.attr(k, "w:w")).and_then(|w| w.parse::<i64>().ok()).unwrap_or(0);
            edits.retain(|e| e.0.start < t.nodes[pr].start || e.0.end > t.nodes[pr].end);
            let mut sets = vec![("w:tblInd", Some(format!("<w:tblInd w:w=\"{}\" w:type=\"dxa\"/>", now + dx)))];
            if t.child(pr, "w:tblW").is_some_and(|w| t.attr(w, "w:type").as_deref() != Some("auto")) { sets.push(("w:tblW", Some(format!("<w:tblW w:w=\"{}\" w:type=\"dxa\"/>", cols.iter().sum::<i64>())))) }
            edits.push((t.range(pr), with_props(t.outer(pr), "w:tblPr", TBLPR, &sets)));
        }
    }
    Ok(apply(xml, 0..xml.len(), edits))
}

/// 줄 하나의 높이(twip)를 정한다. 칸 여백은 적힌 높이에 들지 않는다.
pub fn row_height(xml: &str, n: usize, level: usize, row: usize, h: i64) -> Result<String> {
    let s = Story::read(xml)?;
    let t = &s.tree;
    let (g, _, _) = place_out(&s, n, level)?;
    let id = g.rows.get(row).ok_or(COMPLEX)?.0;
    let pad = |k: Option<Id>, tag: &str| k.and_then(|m| num(t, m, &[tag], "w:w")).unwrap_or(0);
    let table = t.child(g.table, "w:tblPr").and_then(|p| t.child(p, "w:tblCellMar"));
    let margin = ["w:top", "w:bottom"].iter().map(|side| {
        g.rows[row].1.iter().map(|c| pad(t.child(c.id, "w:tcPr").and_then(|p| t.child(p, "w:tcMar")), side)).max().unwrap_or(0).max(pad(table, side))
    }).sum::<i64>();
    let rule = height(t, id).map_or("atLeast".to_string(), |h| h.1);
    let (r, new) = trpr(t, id, &[("w:trHeight", height_xml(h - margin, if rule == "exact" { "exact" } else { "atLeast" }))]);
    Ok(apply(xml, 0..xml.len(), vec![(r, new)]))
}

/// 고른 칸들의 너비를 같게. 첫 줄의 칸들을 기준으로 삼는다.
pub fn even_cols(xml: &str, from: usize, to: usize, edges: &Value) -> Result<String> {
    let s = Story::read(xml)?;
    let (g, a) = chosen(&s, from, to)?;
    let mut cols = drawn_cols(&g, edges);
    // 칸 하나만 골랐으면 그 줄 전체
    let a = if a.span > 1 { a } else { Area { row: a.row, rows: 1, from: 0, span: cols.len() } };
    let row: Vec<(usize, usize)> = (a.row..a.below()).map(|r| g.rows[r].1.iter().filter(|c| c.from >= a.from && c.from + c.span <= a.right()).map(|c| (c.from, c.span)).collect::<Vec<_>>()).max_by_key(|r| r.len()).unwrap_or_default();
    if row.len() < 2 { return Err("너비를 같게 할 칸을 둘 이상 골라 주세요.".into()) }
    let one = row.iter().map(|c| sum(&cols, c.0, c.1)).sum::<i64>() / row.len() as i64;
    for (x, span) in row {
        let had = sum(&cols, x, span).max(1);
        let mut left = one;
        for k in x..x + span {
            let w = if k + 1 == x + span { left } else { cols[k] * one / had };
            cols[k] = w;
            left -= w;
        }
    }
    let t = &s.tree;
    Ok(apply(xml, 0..xml.len(), widths(t, &g, &cols, true)))
}
/// 고른 줄들의 높이를 h(twip)로 같게
pub fn even_rows(xml: &str, from: usize, to: usize, h: i64) -> Result<String> {
    let s = Story::read(xml)?;
    let (_, a) = chosen(&s, from, to)?;
    let mut x = xml.to_string();
    for r in a.row..a.below() { x = row_height(&x, from, 0, r, h)? }
    Ok(x)
}

/// 커서 칸부터 칸마다 글을 채운다(다른 표에서 복사한 칸). → (고친 글, 표 밖이라 넣지 못한 칸 수)
pub fn fill(xml: &str, n: usize, rows: &[Vec<String>]) -> Result<(String, usize)> {
    let s = Story::read(xml)?;
    let (g, r, c) = place(&s, n)?;
    let t = &s.tree;
    // 합친 칸의 이어지는 줄은 건너뛴다
    let mut lines = (r..g.rows.len()).map(|r| g.rows[r].1.iter().filter(|c| c.merge != Some(false)).collect::<Vec<_>>());
    let skip = g.rows[r].1[..c].iter().filter(|c| c.merge != Some(false)).count();
    let (mut list, mut out) = (vec![], 0);
    for texts in rows {
        let line = lines.next().unwrap_or_default();
        for (k, text) in texts.iter().enumerate() {
            let Some(cell) = line.get(skip + k) else { out += 1; continue };
            let inside: Vec<usize> = (0..s.paras.len()).filter(|p| t.nodes[cell.id].start < t.nodes[s.paras[*p]].start && t.nodes[s.paras[*p]].end < t.nodes[cell.id].end).collect();
            if let (Some(a), Some(b)) = (inside.first(), inside.last()) { list.push((*a, *b, text)) }
        }
    }
    list.sort_by_key(|x| std::cmp::Reverse(x.0));
    let mut x = xml.to_string();
    for (a, b, text) in list {
        let s = Story::read(&x)?;
        let end = s.para(b)?.units.len();
        let rpr = s.rpr_at(&s.para(a)?, 0);
        if (a, 0) != (b, end) { x = super::ops::delete(&x, (a, 0), (b, end))?.0 }
        if !text.is_empty() { x = super::ops::insert_text(&x, a, 0, text, Some(&rpr))?.0 }
    }
    Ok((x, out))
}

/// 고른 네모의 칸만 모은 표(복사용)
pub fn cut_out(xml: &str, from: usize, to: usize) -> Result<String> {
    let s = Story::read(xml)?;
    let t = &s.tree;
    let (g, a) = chosen(&s, from, to)?;
    let mut edits: Vec<Edit> = vec![];
    for (r, (row, cells)) in g.rows.iter().enumerate() {
        if r < a.row || r >= a.below() { edits.push((t.range(*row), String::new())); continue }
        let (e, new) = trpr(t, *row, &[("w:gridBefore", None), ("w:gridAfter", None), ("w:wBefore", None), ("w:wAfter", None)]);
        if e.start != e.end { edits.push((e, new)) }
        for c in cells.iter().filter(|c| c.from < a.from || c.from + c.span > a.right()) { edits.push((t.range(c.id), String::new())) }
    }
    if g.cols.len() >= a.right() { rescale(t, &g, &g.cols[a.from..a.right()], &mut edits) }
    if let Some(w) = t.child(g.table, "w:tblPr").and_then(|p| t.child(p, "w:tblW")).filter(|_| a.span < g.cols.len()) { edits.push((t.range(w), with_attr(&with_attr(t.outer(w), "w:w", Some(&sum(&g.cols, a.from, a.span).to_string())), "w:type", Some("dxa")))) }
    Ok(apply(xml, t.range(g.table), edits))
}

/// 문단 `n`에서 `level`번 밖으로 나간 칸의 자리: [표, 줄, 칸, 줄 수, 칸 수, 표의 줄 수, 표의 칸 수]
pub struct Spots { grids: HashMap<Id, Option<Grid>> }
impl Spots {
    pub fn new() -> Self { Self { grids: HashMap::new() } }
    pub fn find(&mut self, s: &Story, n: usize, level: usize) -> Option<Value> {
        let t = &s.tree;
        let mut tc = t.up(*s.paras.get(n)?, "w:tc")?;
        for _ in 0..level { tc = t.up(tc, "w:tc")? }
        let table = t.up(tc, "w:tbl")?;
        let g = self.grids.entry(table).or_insert_with(|| read(t, table).ok()).as_ref()?;
        let row = g.rows.iter().position(|r| Some(r.0) == t.nodes[tc].parent)?;
        let a = area(g, row, g.rows[row].1.iter().find(|c| c.id == tc)?);
        let end = g.rows.iter().flat_map(|r| r.1.iter().map(|c| c.from + c.span)).max()?;
        Some(json!([table, a.row, a.from, a.rows, a.span, g.rows.len(), end]))
    }
}

/// 커서가 든 칸의 모양(칸 모양 창에 채울 값)
pub fn look(s: &Story, n: usize) -> Result<Value> {
    let t = &s.tree;
    let (g, r, c) = place(s, n)?;
    let cell = &g.rows[r].1[c];
    let a = area(&g, r, cell);
    let pr = t.child(cell.id, "w:tcPr");
    let sub = |tag: &str| pr.and_then(|p| t.child(p, tag));
    let tbl = t.child(g.table, "w:tblPr");
    let mar = |side: &str, other: &str| {
        let of = |k: Option<Id>| k.and_then(|m| t.child(m, side).or_else(|| t.child(m, other))).and_then(|k| t.attr(k, "w:w")).and_then(|w| w.parse::<f64>().ok());
        of(sub("w:tcMar")).or_else(|| of(tbl.and_then(|p| t.child(p, "w:tblCellMar"))))
    };
    let edge = |k: Id| {
        let val = t.attr(k, "w:val").unwrap_or_default();
        if matches!(val.as_str(), "nil" | "none" | "") { return Value::Null }
        json!({ "style": val, "size": t.attr(k, "w:sz").and_then(|s| s.parse::<f64>().ok()).unwrap_or(4.0) / 8.0, "color": t.attr(k, "w:color").filter(|c| c != "auto").map(|c| format!("#{c}")) })
    };
    // 칸에 없으면 표의 선
    let side = |own: &str, other: &str, table: &str| {
        sub("w:tcBorders").and_then(|b| t.child(b, own).or_else(|| t.child(b, other))).or_else(|| tbl.and_then(|p| t.child(p, "w:tblBorders")).and_then(|b| t.child(b, table))).map(edge)
    };
    let end = g.rows.iter().flat_map(|r| r.1.iter().map(|c| c.from + c.span)).max().unwrap_or(0);
    let mut lines = serde_json::Map::new();
    for (k, own, other, outer) in [("top", "w:top", "", a.row == 0), ("left", "w:left", "w:start", a.from == 0), ("bottom", "w:bottom", "", a.below() == g.rows.len()), ("right", "w:right", "w:end", a.right() == end)] {
        let table = if outer { own } else if matches!(k, "top" | "bottom") { "w:insideH" } else { "w:insideV" };
        if let Some(v) = side(own, other, table) { lines.insert(k.into(), v); }
    }
    let shade = sub("w:shd").and_then(|k| t.attr(k, "w:fill")).filter(|c| c != "auto").map(|c| format!("#{c}"));
    let (h, rule) = height(t, g.rows[r].0).map_or((None, "auto".to_string()), |h| (Some(h.0 as f64 / 20.0), h.1));
    Ok(json!({ "rows": a.rows, "cols": a.span, "borders": lines, "shade": shade, "valign": sub("w:vAlign").and_then(|k| t.attr(k, "w:val")).unwrap_or("top".into()),
        "margin": { "top": mar("w:top", "w:top").unwrap_or(0.0) / 20.0, "left": mar("w:left", "w:start").unwrap_or(108.0) / 20.0, "bottom": mar("w:bottom", "w:bottom").unwrap_or(0.0) / 20.0, "right": mar("w:right", "w:end").unwrap_or(108.0) / 20.0 },
        "height": h, "rule": rule, "header": t.child(g.rows[r].0, "w:trPr").is_some_and(|p| t.child(p, "w:tblHeader").is_some()) }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tc(pr: &str, text: &str) -> String {
        let run = if text.is_empty() { String::new() } else { format!("<w:r><w:t>{text}</w:t></w:r>") };
        format!("<w:tc><w:tcPr>{pr}</w:tcPr><w:p>{run}</w:p></w:tc>")
    }
    #[test]
    fn fills_cells_from_the_cursor() {
        let x = doc(&[100, 100], &[tc("", "a") + &tc("", "b"), tc("", "c") + &tc("", "d")]);
        let rows = [vec!["1".to_string(), "2\n3".into()], vec!["".into()], vec!["9".into()]];
        let (y, out) = fill(&x, 0, &rows).unwrap();
        let s = Story::read(&y).unwrap();
        let texts: Vec<String> = (0..s.paras.len()).map(|n| s.para(n).unwrap().text()).collect();
        assert_eq!((texts, out), (["1", "2", "3", "", "d", ""].map(String::from).to_vec(), 1));
    }
    fn doc(cols: &[i64], rows: &[String]) -> String {
        let grid: String = cols.iter().map(|w| format!("<w:gridCol w:w=\"{w}\"/>")).collect();
        format!("<w:body><w:tbl><w:tblPr><w:tblW w:w=\"0\" w:type=\"auto\"/></w:tblPr><w:tblGrid>{grid}</w:tblGrid>{}</w:tbl><w:p/></w:body>", rows.iter().map(|r| format!("<w:tr>{r}</w:tr>")).collect::<String>())
    }
    fn nine() -> String {
        let row = |a: &str| (1..4).map(|i| tc("", &format!("{a}{i}"))).collect::<String>();
        doc(&[1000, 1000, 1000], &[row("a"), row("b"), row("c")])
    }
    fn shape(xml: &str) -> Vec<Vec<(usize, Option<bool>)>> {
        let t = Tree::parse(xml).unwrap();
        let k = t.named("w:tbl").next().unwrap();
        read(&t, k).unwrap().rows.iter().map(|r| r.1.iter().map(|c| (c.span, c.merge)).collect()).collect()
    }
    fn texts(xml: &str) -> Vec<String> {
        let s = Story::read(xml).unwrap();
        (0..s.paras.len()).map(|n| s.para(n).unwrap().text()).filter(|t| !t.is_empty()).collect()
    }

    #[test]
    fn merges_a_block_and_splits_it_back() {
        let (x, at) = merge(&nine(), 0, 4).unwrap();
        assert_eq!(shape(&x), [vec![(2, Some(true)), (1, None)], vec![(2, Some(false)), (1, None)], vec![(1, None); 3]]);
        assert_eq!(texts(&x), ["a1", "a2", "b1", "b2", "a3", "b3", "c1", "c2", "c3"]);
        assert!(x[at..].starts_with("w:tc>"));
        let (y, _) = split(&x, 0, 2, 2).unwrap();
        assert_eq!(shape(&y), vec![vec![(1, None); 3]; 3]);
        assert!(y.contains("<w:gridCol w:w=\"1000\"/><w:gridCol w:w=\"1000\"/><w:gridCol w:w=\"1000\"/>"));
        assert_eq!(texts(&y), texts(&x));
    }

    #[test]
    fn a_merge_grows_to_hold_merged_cells() {
        let (x, _) = merge(&nine(), 0, 1).unwrap(); // a1+a2
        let (y, _) = merge(&x, 0, 3).unwrap(); // a1a2 와 b1 → b2까지
        assert_eq!(shape(&y)[..2], [vec![(2, Some(true)), (1, None)], vec![(2, Some(false)), (1, None)]]);
        assert!(merge(&nine(), 0, 0).is_err());
    }

    #[test]
    fn merging_whole_rows_leaves_one_row() {
        let (x, _) = merge(&nine(), 0, 5).unwrap();
        assert_eq!(shape(&x), [vec![(3, None)], vec![(1, None); 3]]);
    }

    #[test]
    fn splitting_adds_lines_for_the_other_cells() {
        let (x, _) = split(&nine(), 4, 3, 2).unwrap(); // b2
        assert_eq!(shape(&x), [
            vec![(1, None), (2, None), (1, None)],
            vec![(1, Some(true)), (1, None), (1, None), (1, Some(true))],
            vec![(1, Some(false)), (1, None), (1, None), (1, Some(false))],
            vec![(1, Some(false)), (1, None), (1, None), (1, Some(false))],
            vec![(1, None), (2, None), (1, None)],
        ]);
        assert!(x.contains("<w:gridCol w:w=\"500\"/><w:gridCol w:w=\"500\"/>"));
        assert!(split(&nine(), 0, 1, 9).is_err());
    }

    #[test]
    fn borders_follow_the_edges_of_the_choice() {
        let line = json!({ "style": "single", "size": 1, "color": "#ff0000" });
        let x = dress(&nine(), 0, 4, &json!({ "borders": { "top": line, "left": null, "h": line }, "shade": "#00ff00" })).unwrap();
        let s = Story::read(&x).unwrap();
        let of = |n: usize| look(&s, n).unwrap();
        assert_eq!((&of(0)["borders"]["top"], &of(0)["borders"]["left"], &of(0)["borders"]["bottom"]), (&json!({ "style": "single", "size": 1.0, "color": "#FF0000" }), &Value::Null, &json!({ "style": "single", "size": 1.0, "color": "#FF0000" })));
        assert!(of(1)["borders"].get("left").is_none());
        assert_eq!((&of(4)["shade"], &of(5)["shade"]), (&json!("#00FF00"), &Value::Null));
        // 이웃 칸이 따로 정한 선도 함께 바뀐다
        let x = dress(&x, 6, 8, &json!({ "borders": { "top": null } })).unwrap();
        let x = dress(&x, 3, 4, &json!({ "borders": { "bottom": line } })).unwrap();
        assert_eq!(look(&Story::read(&x).unwrap(), 6).unwrap()["borders"]["top"]["size"], 1.0);
    }

    #[test]
    fn dragging_a_line_trades_width() {
        let x = move_line(&nine(), 0, 0, 1, 300, &Value::Null).unwrap();
        assert!(x.contains("<w:gridCol w:w=\"1300\"/><w:gridCol w:w=\"700\"/><w:gridCol w:w=\"1000\"/>"));
        let x = move_line(&nine(), 0, 0, 1, 5000, &json!([[0, 0.0], [1, 100.0], [2, 150.0]])).unwrap();
        assert!(x.contains("<w:gridCol w:w=\"2880\"/><w:gridCol w:w=\"120\"/>"), "{x}");
        let x = move_line(&nine(), 0, 0, 0, 100, &Value::Null).unwrap();
        assert!(x.contains("<w:tblInd w:w=\"100\" w:type=\"dxa\"/>") && x.contains("<w:gridCol w:w=\"900\"/>"));
        let x = row_height(&nine(), 0, 0, 1, 600).unwrap();
        assert_eq!(x.matches("<w:trHeight w:val=\"600\" w:hRule=\"atLeast\"/>").count(), 1);
        let x = even_cols(&move_line(&nine(), 0, 0, 1, 300, &Value::Null).unwrap(), 0, 1, &Value::Null).unwrap();
        assert!(x.contains("<w:gridCol w:w=\"1000\"/><w:gridCol w:w=\"1000\"/><w:gridCol w:w=\"1000\"/>"));
    }

    #[test]
    fn copies_only_the_chosen_block() {
        let x = cut_out(&nine(), 1, 5).unwrap();
        assert_eq!(texts(&format!("<w:body>{x}</w:body>")), ["a2", "a3", "b2", "b3"]);
    }
}
