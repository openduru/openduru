//! 표 만들기, 줄과 칸 넣기·지우기
use super::ops::{apply, with_props, Result, Story, PPR};
use super::tree::{with_attr, Id, Tree};
use std::ops::Range;

type Edit = (Range<usize>, String);
pub(super) const COMPLEX: &str = "이 표는 짜임이 복잡해서 줄과 칸을 바꿀 수 없어요.";
const TCPR: &[&str] = &["w:cnfStyle", "w:tcW", "w:gridSpan", "w:hMerge", "w:vMerge", "w:tcBorders", "w:shd", "w:noWrap", "w:tcMar", "w:textDirection", "w:tcFitText", "w:vAlign", "w:hideMark"];

/// 새 표. 폭은 twip
pub fn new_table(rows: usize, cols: usize, width: i64) -> String {
    let w = width / cols as i64;
    let border = ["top", "left", "bottom", "right", "insideH", "insideV"].map(|s| format!("<w:{s} w:val=\"single\" w:sz=\"4\" w:space=\"0\" w:color=\"auto\"/>")).concat();
    let cell = format!("<w:tc><w:tcPr><w:tcW w:w=\"{w}\" w:type=\"dxa\"/></w:tcPr><w:p><w:pPr><w:spacing w:after=\"0\" w:line=\"240\" w:lineRule=\"auto\"/></w:pPr></w:p></w:tc>");
    format!(
        "<w:tbl><w:tblPr><w:tblW w:w=\"{}\" w:type=\"dxa\"/><w:tblBorders>{border}</w:tblBorders><w:tblCellMar><w:left w:w=\"108\" w:type=\"dxa\"/><w:right w:w=\"108\" w:type=\"dxa\"/></w:tblCellMar><w:tblLook w:val=\"04A0\"/></w:tblPr><w:tblGrid>{}</w:tblGrid>{}</w:tbl>",
        w * cols as i64,
        format!("<w:gridCol w:w=\"{w}\"/>").repeat(cols),
        format!("<w:tr>{}</w:tr>", cell.repeat(cols)).repeat(rows),
    )
}

pub(super) struct Cell {
    pub id: Id,
    pub from: usize,
    pub span: usize,
    /// None 합치지 않음, Some(true) 합친 칸의 처음, Some(false) 이어지는 칸
    pub merge: Option<bool>,
}
pub(super) struct Grid {
    pub table: Id,
    pub rows: Vec<(Id, Vec<Cell>)>,
    pub cols: Vec<i64>,
}

pub(super) fn num(t: &Tree, id: Id, path: &[&str], attr: &str) -> Option<i64> {
    let k = path.iter().try_fold(id, |at, n| t.child(at, n))?;
    t.attr(k, attr)?.parse().ok()
}

pub(super) fn read(t: &Tree, table: Id) -> Result<Grid> {
    let mut rows = vec![];
    for r in t.nodes[table].children.iter().copied() {
        match t.name(r) {
            "w:tr" => {}
            "w:sdt" | "w:customXml" | "w:ins" | "w:del" => return Err(COMPLEX.into()),
            _ => continue,
        }
        let mut at = num(t, r, &["w:trPr", "w:gridBefore"], "w:val").unwrap_or(0).max(0) as usize;
        let mut cells = vec![];
        for c in t.nodes[r].children.iter().copied() {
            match t.name(c) {
                "w:tc" => {}
                "w:sdt" | "w:customXml" => return Err(COMPLEX.into()),
                _ => continue,
            }
            let pr = t.child(c, "w:tcPr");
            if pr.is_some_and(|p| t.child(p, "w:hMerge").is_some()) { return Err(COMPLEX.into()) }
            let span = num(t, c, &["w:tcPr", "w:gridSpan"], "w:val").unwrap_or(1).max(1) as usize;
            let merge = pr.and_then(|p| t.child(p, "w:vMerge")).map(|m| t.attr(m, "w:val").as_deref() == Some("restart"));
            cells.push(Cell { id: c, from: at, span, merge });
            at += span;
        }
        rows.push((r, cells));
    }
    let cols = t.child(table, "w:tblGrid").map_or(vec![], |g| {
        t.nodes[g].children.iter().filter(|c| t.name(**c) == "w:gridCol").map(|c| t.attr(*c, "w:w").and_then(|w| w.parse().ok()).unwrap_or(0)).collect()
    });
    Ok(Grid { table, rows, cols })
}

/// 문단이 든 가장 안쪽 표와 줄, 칸 번호
pub(super) fn place(s: &Story, n: usize) -> Result<(Grid, usize, usize)> { place_out(s, n, 0) }
/// 표 안의 표에서 `level`번 밖으로 나간 표
pub(super) fn place_out(s: &Story, n: usize, level: usize) -> Result<(Grid, usize, usize)> {
    let t = &s.tree;
    let out = "표 안에 커서를 두고 눌러 주세요.";
    let mut tc = t.up(*s.paras.get(n).ok_or(out)?, "w:tc").ok_or(out)?;
    for _ in 0..level { tc = t.up(tc, "w:tc").ok_or(out)? }
    let tbl = t.up(tc, "w:tbl").ok_or(out)?;
    while t.up(tc, "w:tc").is_some_and(|k| t.up(k, "w:tbl") == Some(tbl)) { tc = t.up(tc, "w:tc").unwrap() }
    let g = read(t, tbl)?;
    let r = g.rows.iter().position(|r| r.1.iter().any(|c| c.id == tc)).ok_or(COMPLEX)?;
    let c = g.rows[r].1.iter().position(|c| c.id == tc).unwrap();
    Ok((g, r, c))
}

pub(super) fn tcpr(t: &Tree, cell: Id, sets: &[(&str, Option<String>)]) -> String {
    with_props(t.child(cell, "w:tcPr").map_or("", |p| t.outer(p)), "w:tcPr", TCPR, sets)
}
pub(super) fn width_xml(w: i64) -> Option<String> {
    Some(format!("<w:tcW w:w=\"{w}\" w:type=\"dxa\"/>"))
}
/// 모양만 이어받은 빈 칸
pub(super) fn empty_cell(t: &Tree, cell: Id, sets: &[(&str, Option<String>)]) -> String {
    let p = t.nodes[cell].children.iter().copied().find(|c| t.name(*c) == "w:p");
    let ppr = p.and_then(|p| t.child(p, "w:pPr")).map_or("", |k| t.outer(k));
    let rpr = p.and_then(|p| t.child(p, "w:r")).and_then(|r| t.child(r, "w:rPr")).map(|k| t.outer(k).to_string());
    let mut set = vec![("w:sectPr", None), ("w:numPr", None), ("w:pPrChange", None)];
    if rpr.is_some() { set.push(("w:rPr", rpr)) }
    format!("<w:tc>{}<w:p>{}</w:p></w:tc>", tcpr(t, cell, sets), with_props(ppr, "w:pPr", PPR, &set))
}
pub(super) fn put_tcpr(t: &Tree, cell: Id, new: String) -> Edit {
    let n = &t.nodes[cell];
    (t.child(cell, "w:tcPr").map_or(n.open_end..n.open_end, |p| t.range(p)), new)
}

pub(super) fn covering(row: &[Cell], col: usize) -> Option<&Cell> {
    row.iter().find(|c| c.from <= col && col < c.from + c.span)
}

/// 줄 넣기. → (고친 글, 커서를 둘 칸의 문단을 품은 자리)
pub fn add_row(xml: &str, n: usize, below: bool) -> Result<(String, usize)> {
    let s = Story::read(xml)?;
    let t = &s.tree;
    let (g, r, col) = place(&s, n)?;
    let (row, cells) = &g.rows[r];
    let near = if below { g.rows.get(r + 1) } else { Some(&g.rows[r]) };
    let mut new = String::from("<w:tr>");
    let mut spot = 0;
    if let Some(pr) = t.child(*row, "w:trPr") {
        let kept: String = t.nodes[pr].children.iter().filter(|k| !matches!(t.name(**k), "w:tblHeader" | "w:cnfStyle" | "w:ins" | "w:del" | "w:trPrChange")).map(|k| t.outer(*k)).collect();
        if !kept.is_empty() { new.push_str(&format!("<w:trPr>{kept}</w:trPr>")) }
    }
    for (i, c) in cells.iter().enumerate() {
        // 위아래로 합친 칸의 가운데에 넣으면 새 칸도 합친 칸에 든다
        let inside = near.and_then(|r| covering(&r.1, c.from)).is_some_and(|x| x.merge == Some(false));
        if i == col { spot = new.len() }
        new.push_str(&empty_cell(t, c.id, &[("w:vMerge", inside.then(|| "<w:vMerge/>".to_string()))]));
    }
    new.push_str("</w:tr>");
    let at = if below { t.nodes[*row].end } else { t.nodes[*row].start };
    Ok((apply(xml, 0..xml.len(), vec![(at..at, new)]), at + spot + 1))
}

/// 고른 줄 a..=b를 지운다. 남는 줄이 없으면 표를 지운다.
pub fn delete_rows(xml: &str, from: usize, to: usize) -> Result<(String, usize)> {
    let s = Story::read(xml)?;
    let t = &s.tree;
    let ((g, a, _), (h, b, _)) = (place(&s, from)?, place(&s, to)?);
    if g.table != h.table { return Err("한 표 안에서 골라 주세요.".into()) }
    let (a, b) = (a.min(b), a.max(b));
    if a == 0 && b + 1 == g.rows.len() { return drop_table(&s, g.table) }
    let mut edits: Vec<Edit> = (a..=b).map(|r| (t.range(g.rows[r].0), String::new())).collect();
    // 합친 칸의 처음이 지워지면 다음 줄이 처음이 된다
    if let Some(next) = g.rows.get(b + 1) {
        for c in next.1.iter().filter(|c| c.merge == Some(false)) {
            let started = (a..=b).any(|r| covering(&g.rows[r].1, c.from).is_some_and(|x| x.merge == Some(true)));
            if started { edits.push(put_tcpr(t, c.id, tcpr(t, c.id, &[("w:vMerge", Some("<w:vMerge w:val=\"restart\"/>".into()))]))) }
        }
    }
    let start = t.nodes[g.rows[a].0].start;
    let spot = if b + 1 < g.rows.len() { start } else { t.nodes[g.rows[a - 1].0].start };
    Ok((apply(xml, 0..xml.len(), edits), spot + 1))
}

/// 표를 지운다. 칸이나 본문에는 문단이 하나는 남아야 한다.
fn drop_table(s: &Story, table: Id) -> Result<(String, usize)> {
    let t = &s.tree;
    let kids = &t.nodes[t.nodes[table].parent.ok_or(COMPLEX)?].children;
    let after = kids.iter().position(|k| *k == table).and_then(|i| kids.get(i + 1)).is_some_and(|k| matches!(t.name(*k), "w:p" | "w:tbl"));
    let r = t.range(table);
    let at = r.start;
    Ok((apply(t.xml, 0..t.xml.len(), vec![(r, if after { String::new() } else { "<w:p/>".into() })]), at + 1))
}
pub fn delete_table(xml: &str, n: usize) -> Result<(String, usize)> {
    let s = Story::read(xml)?;
    let t = &s.tree;
    let table = s.paras.get(n).and_then(|p| t.up(*p, "w:tbl")).ok_or("표 안에 커서를 두고 눌러 주세요.")?;
    drop_table(&s, table)
}

/// 표 폭은 그대로 두고 칸 폭을 새로 나눈다
pub(super) fn rescale(t: &Tree, g: &Grid, cols: &[i64], edits: &mut Vec<Edit>) {
    if let Some(grid) = t.child(g.table, "w:tblGrid") {
        let body: String = cols.iter().map(|w| format!("<w:gridCol w:w=\"{w}\"/>")).collect();
        edits.push((t.range(grid), format!("<w:tblGrid>{body}</w:tblGrid>")));
    }
}

pub fn add_col(xml: &str, n: usize, right: bool) -> Result<(String, usize)> {
    let s = Story::read(xml)?;
    let t = &s.tree;
    let (g, r, c) = place(&s, n)?;
    let here = &g.rows[r].1[c];
    let edge = here.from + if right { here.span } else { 0 };
    if g.cols.is_empty() || g.cols.contains(&0) { return Err(COMPLEX.into()) }
    let total: i64 = g.cols.iter().sum();
    let wide = g.cols[(if right { edge - 1 } else { edge }).min(g.cols.len() - 1)];
    let k = total as f64 / (total + wide) as f64;
    let mut cols: Vec<i64> = g.cols.iter().map(|w| (*w as f64 * k).round() as i64).collect();
    let new = total - cols.iter().sum::<i64>();
    cols.insert(edge.min(cols.len()), new);
    let sum = |from: usize, span: usize| cols.iter().skip(from).take(span).sum::<i64>();
    let mut edits = vec![];
    let mut at = 0;
    for (i, (_, cells)) in g.rows.iter().enumerate() {
        for c in cells {
            if c.from < edge && edge < c.from + c.span { // 이 칸 가운데를 지난다: 칸이 넓어진다
                edits.push(put_tcpr(t, c.id, tcpr(t, c.id, &[("w:tcW", width_xml(sum(c.from, c.span + 1))), ("w:gridSpan", Some(format!("<w:gridSpan w:val=\"{}\"/>", c.span + 1)))])));
                continue;
            }
            let shift = (c.from >= edge) as usize;
            edits.push(put_tcpr(t, c.id, tcpr(t, c.id, &[("w:tcW", width_xml(sum(c.from + shift, c.span)))])));
        }
        let near = if right { cells.iter().find(|c| c.from + c.span == edge) } else { cells.iter().find(|c| c.from == edge) };
        if let Some(c) = near {
            let spot = if right { t.nodes[c.id].end } else { t.nodes[c.id].start };
            if i == r { at = spot }
            edits.push((spot..spot, empty_cell(t, c.id, &[("w:tcW", width_xml(new)), ("w:gridSpan", None)])));
        }
    }
    rescale(t, &g, &cols, &mut edits);
    let moved: i64 = edits.iter().filter(|e| e.0.end <= at && e.0.start < at).map(|e| e.1.len() as i64 - e.0.len() as i64).sum();
    Ok((apply(xml, 0..xml.len(), edits), (at as i64 + moved) as usize + 1))
}

pub fn delete_cols(xml: &str, from: usize, to: usize) -> Result<(String, usize)> {
    let s = Story::read(xml)?;
    let t = &s.tree;
    let ((g, r, c), (h, r2, c2)) = (place(&s, from)?, place(&s, to)?);
    if g.table != h.table { return Err("한 표 안에서 골라 주세요.".into()) }
    let (x, y) = (&g.rows[r].1[c], &h.rows[r2].1[c2]);
    let (a, b) = (x.from.min(y.from), (x.from + x.span).max(y.from + y.span));
    let end = g.rows.iter().flat_map(|r| r.1.iter().map(|c| c.from + c.span)).max().unwrap_or(0);
    if a == 0 && b >= end { return drop_table(&s, g.table) }
    let mut edits = vec![];
    for (row, cells) in &g.rows {
        let mut left = 0;
        for c in cells {
            let cut = (c.from + c.span).min(b).saturating_sub(c.from.max(a));
            if cut == 0 { left += 1; continue }
            if cut == c.span { edits.push((t.range(c.id), String::new())); continue }
            left += 1;
            let w: i64 = (c.from..c.from + c.span).filter(|k| *k < a || *k >= b).filter_map(|k| g.cols.get(k)).sum();
            let span = c.span - cut;
            edits.push(put_tcpr(t, c.id, tcpr(t, c.id, &[("w:tcW", width_xml(w)), ("w:gridSpan", (span > 1).then(|| format!("<w:gridSpan w:val=\"{span}\"/>")))])));
        }
        if left == 0 { edits.push((t.range(*row), String::new())) }
    }
    let cols: Vec<i64> = g.cols.iter().enumerate().filter(|(k, _)| *k < a || *k >= b).map(|x| *x.1).collect();
    rescale(t, &g, &cols, &mut edits);
    // 표 폭도 줄인다
    if let Some(w) = t.child(g.table, "w:tblPr").and_then(|p| t.child(p, "w:tblW")).filter(|w| t.attr(*w, "w:type").as_deref() == Some("dxa")) {
        edits.push((t.range(w), with_attr(t.outer(w), "w:w", Some(&cols.iter().sum::<i64>().to_string()))));
    }
    let at = t.nodes[g.table].start;
    Ok((apply(xml, 0..xml.len(), edits), at + 1))
}

/// 다음·이전 칸의 첫 문단 번호. 마지막 칸 다음이면 None
pub fn next_cell(s: &Story, n: usize, back: bool) -> Result<Option<usize>> {
    let (g, r, c) = place(s, n)?;
    let all: Vec<Id> = g.rows.iter().flat_map(|r| r.1.iter().filter(|c| c.merge != Some(false)).map(|c| c.id)).collect();
    let me = g.rows[r].1[c].id;
    let Some(i) = all.iter().position(|x| *x == me) else { return Ok(None) };
    let Some(to) = (if back { i.checked_sub(1) } else { Some(i + 1) }).and_then(|i| all.get(i)) else { return Ok(None) };
    let range = s.tree.range(*to);
    Ok(s.paras.iter().position(|p| range.contains(&s.tree.nodes[*p].start)))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn doc(rows: &str) -> String {
        format!("<w:body><w:tbl><w:tblGrid><w:gridCol w:w=\"100\"/><w:gridCol w:w=\"300\"/></w:tblGrid>{rows}</w:tbl><w:p/></w:body>")
    }
    fn tc(pr: &str, text: &str) -> String {
        format!("<w:tc><w:tcPr>{pr}</w:tcPr><w:p><w:r><w:t>{text}</w:t></w:r></w:p></w:tc>")
    }
    fn shape(xml: &str) -> Vec<Vec<(usize, Option<bool>)>> {
        let t = Tree::parse(xml).unwrap();
        let Some(k) = t.named("w:tbl").next() else { return vec![] };
        read(&t, k).unwrap().rows.iter().map(|r| r.1.iter().map(|c| (c.span, c.merge)).collect()).collect()
    }

    #[test]
    fn makes_a_table_with_every_cell() {
        let t = new_table(2, 3, 900);
        assert_eq!(shape(&t), vec![vec![(1, None); 3]; 2]);
    }

    #[test]
    fn rows_respect_merged_cells() {
        let m = "<w:vMerge w:val=\"restart\"/>";
        let x = doc(&format!("<w:tr>{}{}</w:tr><w:tr>{}{}</w:tr>", tc(m, "a"), tc("", "b"), tc("<w:vMerge/>", ""), tc("", "c")));
        let (y, at) = add_row(&x, 1, true).unwrap();
        assert_eq!(shape(&y), [[(1, Some(true)), (1, None)], [(1, Some(false)), (1, None)], [(1, Some(false)), (1, None)]]);
        assert!(y[at..].starts_with("w:tc>"));
        assert_eq!(shape(&add_row(&x, 1, false).unwrap().0)[0], [(1, None), (1, None)]);
        assert_eq!(shape(&delete_rows(&x, 0, 0).unwrap().0), [[(1, Some(true)), (1, None)]]);
        assert_eq!(delete_rows(&x, 0, 3).unwrap().0, "<w:body><w:p/></w:body>");
    }

    #[test]
    fn columns_widen_and_narrow_joined_cells() {
        let x = doc(&format!("<w:tr>{}</w:tr><w:tr>{}{}</w:tr>", tc("<w:gridSpan w:val=\"2\"/>", "a"), tc("", "b"), tc("", "c")));
        let (y, at) = add_col(&x, 1, true).unwrap();
        assert_eq!(shape(&y), [vec![(3, None)], vec![(1, None); 3]]);
        assert!(y[at..].starts_with("w:tc>"));
        assert!(y.contains("<w:gridCol w:w=\"80\"/><w:gridCol w:w=\"80\"/><w:gridCol w:w=\"240\"/>"), "{y}");
        assert_eq!(shape(&delete_cols(&x, 2, 2).unwrap().0), [vec![(1, None)], vec![(1, None)]]);
        assert_eq!(delete_cols(&x, 0, 0).unwrap().0, "<w:body><w:p/></w:body>");
    }

    #[test]
    fn walks_cells_in_order() {
        let x = doc(&format!("<w:tr>{}{}</w:tr>", tc("", "a"), tc("", "b")));
        let s = Story::read(&x).unwrap();
        assert_eq!((next_cell(&s, 0, false).unwrap(), next_cell(&s, 1, false).unwrap(), next_cell(&s, 1, true).unwrap()), (Some(1), None, Some(0)));
    }
}
