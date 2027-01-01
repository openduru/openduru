//! 표 행의 속성 예외(`w:tblPrEx`)를 칸 속성으로 옮기기(OPENDURU PATCH 0021).
//!
//! 워드는 행마다 붙은 `w:tblPrEx`(그 행에만 쓰는 표 테두리·칸 여백)를 표 속성보다 앞세워
//! 그 행의 칸에 적용한다. rdocx는 이 예외를 읽어 두기만 하고 쓰지 않아, 표 속성에 테두리가 없고
//! 행 예외에만 테두리가 있는 표(오래된 워드·다른 프로그램이 저장한 서식에 흔함)의 선이 모두 빠진다.
//! 읽기 전에 예외의 테두리·칸 여백을 그 행 칸들의 `w:tcBorders`·`w:tcMar`에 채워 둔다.
//! 칸에 이미 있는 면은 그대로 둔다(칸 속성이 예외보다 앞섬, ECMA-376 17.4.60·17.4.66).
//! 칸의 윗면은 표의 첫 행이면 예외의 top, 아니면 insideH, 아랫면은 마지막 행이면 bottom,
//! 아니면 insideH, 왼쪽은 첫 칸이면 left(start), 아니면 insideV, 오른쪽은 마지막 칸이면
//! right(end), 아니면 insideV.

#[derive(Clone, Copy, PartialEq)]
enum Kind {
    Tbl,
    Tr,
    Tc,
}

struct Node {
    kind: Kind,
    open_start: usize,
    open_end: usize, // index just past '>'
    close_start: usize,
    children: Vec<usize>,
}

fn tag_kind(s: &str, i: usize) -> Option<(Kind, bool)> {
    let rest = &s[i..];
    let (close, body) = if let Some(b) = rest.strip_prefix("</") { (true, b) } else if let Some(b) = rest.strip_prefix('<') { (false, b) } else { return None };
    for (name, kind) in [("w:tbl", Kind::Tbl), ("w:tr", Kind::Tr), ("w:tc", Kind::Tc)] {
        if let Some(after) = body.strip_prefix(name) {
            let c = after.as_bytes().first().copied().unwrap_or(b'>');
            if c == b'>' || c == b' ' || c == b'/' || c == b'\t' || c == b'\n' || c == b'\r' {
                return Some((kind, close));
            }
        }
    }
    None
}

fn element<'a>(s: &'a str, name: &str) -> Option<&'a str> {
    // 첫 <name ...>...</name> 또는 <name .../> 전체
    let open = format!("<{name}");
    let mut from = 0;
    while let Some(p) = s[from..].find(&open) {
        let i = from + p;
        let c = s.as_bytes().get(i + open.len()).copied().unwrap_or(b'>');
        if !(c == b'>' || c == b' ' || c == b'/') {
            from = i + open.len();
            continue;
        }
        let gt = s[i..].find('>')? + i;
        if s.as_bytes()[gt - 1] == b'/' {
            return Some(&s[i..=gt]);
        }
        let close = format!("</{name}>");
        let e = s[gt..].find(&close)? + gt + close.len();
        return Some(&s[i..e]);
    }
    None
}

fn side<'a>(block: &'a str, names: &[&'a str]) -> Option<(&'a str, &'a str)> {
    for n in names {
        if let Some(e) = element(block, &format!("w:{n}")) {
            return Some((n, e));
        }
    }
    None
}

/// `<w:left .../>`의 이름을 바꾼 것.
fn rename(edge: &str, from: &str, to: &str) -> String {
    let e = edge.replacen(&format!("<w:{from}"), &format!("<w:{to}"), 1);
    e.replacen(&format!("</w:{from}>"), &format!("</w:{to}>"), 1)
}

pub fn apply_row_exceptions(s: &str) -> Option<String> {
    if !s.contains("<w:tblPrEx") {
        return None;
    }
    // 1) 표·행·칸 나무
    let mut nodes: Vec<Node> = Vec::new();
    let mut stack: Vec<usize> = Vec::new();
    let mut roots: Vec<usize> = Vec::new();
    let bytes = s.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] != b'<' {
            i += 1;
            continue;
        }
        if let Some((kind, close)) = tag_kind(s, i) {
            let gt = match s[i..].find('>') {
                Some(g) => i + g,
                None => break,
            };
            if close {
                if let Some(top) = stack.pop() {
                    if nodes[top].kind != kind {
                        return None; // 짝이 안 맞으면 손대지 않음
                    }
                    nodes[top].close_start = i;
                }
            } else if bytes[gt - 1] != b'/' {
                let id = nodes.len();
                nodes.push(Node { kind, open_start: i, open_end: gt + 1, close_start: 0, children: Vec::new() });
                match stack.last() {
                    Some(&p) => nodes[p].children.push(id),
                    None => roots.push(id),
                }
                stack.push(id);
            }
            i = gt + 1;
            continue;
        }
        i += 1;
    }
    if !stack.is_empty() {
        return None;
    }
    // 2) 고칠 곳 모으기
    let mut edits: Vec<(usize, usize, String)> = Vec::new(); // (start, end, replacement)
    for t in 0..nodes.len() {
        if nodes[t].kind != Kind::Tbl {
            continue;
        }
        let rows: Vec<usize> = nodes[t].children.iter().copied().filter(|&c| nodes[c].kind == Kind::Tr).collect();
        let nrows = rows.len();
        for (ri, &r) in rows.iter().enumerate() {
            let cells: Vec<usize> = nodes[r].children.iter().copied().filter(|&c| nodes[c].kind == Kind::Tc).collect();
            let first_child = nodes[r].children.first().map_or(nodes[r].close_start, |&c| nodes[c].open_start);
            let head = &s[nodes[r].open_end..first_child];
            let Some(ex) = element(head, "w:tblPrEx") else { continue };
            let borders = element(ex, "w:tblBorders");
            let cell_mar = element(ex, "w:tblCellMar");
            if borders.is_none() && cell_mar.is_none() {
                continue;
            }
            let ncells = cells.len();
            for (ci, &c) in cells.iter().enumerate() {
                let inner_start = nodes[c].open_end;
                let first_inner = nodes[c].children.first().map_or(nodes[c].close_start, |&k| nodes[k].open_start);
                let cell_head = &s[inner_start..first_inner];
                let tc_pr = element(cell_head, "w:tcPr");
                let tc_pr_off = tc_pr.map(|p| inner_start + cell_head.find(p).unwrap());
                let mut new_borders = String::new();
                if let Some(b) = borders {
                    let existing = tc_pr.and_then(|p| element(p, "w:tcBorders")).unwrap_or("");
                    let want: [(&[&str], &[&str], &str); 4] = [
                        (&["top"], if ri == 0 { &["top"] } else { &["insideH"] }, "top"),
                        (&["left", "start"], if ci == 0 { &["left", "start"] } else { &["insideV"] }, "left"),
                        (&["bottom"], if ri + 1 == nrows { &["bottom"] } else { &["insideH"] }, "bottom"),
                        (&["right", "end"], if ci + 1 == ncells { &["right", "end"] } else { &["insideV"] }, "right"),
                    ];
                    for (have_names, from_names, out_name) in want {
                        if side(existing, have_names).is_some() {
                            continue;
                        }
                        if let Some((n, e)) = side(b, from_names) {
                            new_borders.push_str(&rename(e, n, out_name));
                        }
                    }
                }
                let mut new_mar = String::new();
                if let Some(m) = cell_mar {
                    let existing = tc_pr.and_then(|p| element(p, "w:tcMar")).unwrap_or("");
                    for (names, out) in [(&["top"][..], "top"), (&["left", "start"][..], "left"), (&["bottom"][..], "bottom"), (&["right", "end"][..], "right")] {
                        if side(existing, names).is_some() {
                            continue;
                        }
                        if let Some((n, e)) = side(m, names) {
                            new_mar.push_str(&rename(e, n, out));
                        }
                    }
                }
                if new_borders.is_empty() && new_mar.is_empty() {
                    continue;
                }
                match (tc_pr, tc_pr_off) {
                    (Some(p), Some(off)) if !p.ends_with("/>") => {
                        let mut np = p.to_string();
                        for (name, add) in [("w:tcBorders", &new_borders), ("w:tcMar", &new_mar)] {
                            if add.is_empty() {
                                continue;
                            }
                            if let Some(e) = element(&np, name) {
                                let pos = np.find(e).unwrap();
                                let ne = if e.ends_with("/>") {
                                    format!("{}>{add}</{name}>", &e[..e.len() - 2])
                                } else {
                                    let k = e.rfind(&format!("</{name}>")).unwrap();
                                    format!("{}{add}{}", &e[..k], &e[k..])
                                };
                                np.replace_range(pos..pos + e.len(), &ne);
                            } else {
                                // 규격 순서: tcBorders는 shd 앞, tcMar는 textDirection 앞
                                let before: &[&str] = if name == "w:tcBorders" {
                                    &["<w:shd", "<w:noWrap", "<w:tcMar", "<w:textDirection", "<w:tcFitText", "<w:vAlign", "<w:hideMark", "<w:headers", "<w:cellIns", "<w:cellDel", "<w:cellMerge", "<w:tcPrChange", "</w:tcPr>"]
                                } else {
                                    &["<w:textDirection", "<w:tcFitText", "<w:vAlign", "<w:hideMark", "<w:headers", "<w:cellIns", "<w:cellDel", "<w:cellMerge", "<w:tcPrChange", "</w:tcPr>"]
                                };
                                let pos = before.iter().filter_map(|b| np.find(b)).min().unwrap_or(np.len());
                                np.insert_str(pos, &format!("<{name}>{add}</{name}>"));
                            }
                        }
                        edits.push((off, off + p.len(), np));
                    }
                    _ => {
                        let mut np = String::from("<w:tcPr>");
                        if !new_borders.is_empty() {
                            np.push_str(&format!("<w:tcBorders>{new_borders}</w:tcBorders>"));
                        }
                        if !new_mar.is_empty() {
                            np.push_str(&format!("<w:tcMar>{new_mar}</w:tcMar>"));
                        }
                        np.push_str("</w:tcPr>");
                        match (tc_pr, tc_pr_off) {
                            (Some(p), Some(off)) => edits.push((off, off + p.len(), np)),
                            _ => edits.push((inner_start, inner_start, np)),
                        }
                    }
                }
            }
        }
    }
    if edits.is_empty() {
        return None;
    }
    edits.sort_by_key(|e| std::cmp::Reverse(e.0));
    let mut out = s.to_string();
    for (a, b, r) in edits {
        out.replace_range(a..b, &r);
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    #[test]
    fn copies_row_exception_borders_into_cells() {
        let x = concat!(
            r#"<w:tbl><w:tblPr/><w:tr><w:tblPrEx><w:tblBorders><w:top w:val="single" w:sz="6"/>"#,
            r#"<w:left w:val="single" w:sz="6"/><w:bottom w:val="single" w:sz="6"/><w:right w:val="single" w:sz="6"/>"#,
            r#"<w:insideH w:val="single" w:sz="2"/><w:insideV w:val="single" w:sz="2"/></w:tblBorders>"#,
            r#"<w:tblCellMar><w:left w:w="99" w:type="dxa"/></w:tblCellMar></w:tblPrEx>"#,
            r#"<w:tc><w:tcPr><w:tcW w:w="10"/><w:tcBorders><w:top w:val="nil"/></w:tcBorders><w:vAlign w:val="center"/></w:tcPr><w:p/></w:tc>"#,
            r#"<w:tc><w:p/></w:tc></w:tr></w:tbl>"#
        );
        let y = super::apply_row_exceptions(x).unwrap();
        // 첫 칸: 윗면은 칸 것 그대로, 왼쪽은 표 바깥 선, 오른쪽은 안쪽 세로 선
        assert!(y.contains(r#"<w:tcBorders><w:top w:val="nil"/><w:left w:val="single" w:sz="6"/><w:bottom w:val="single" w:sz="6"/><w:right w:val="single" w:sz="2"/></w:tcBorders><w:tcMar><w:left w:w="99" w:type="dxa"/></w:tcMar><w:vAlign"#), "{y}");
        // 둘째 칸: tcPr를 새로 만듦
        assert!(y.contains(r#"<w:tc><w:tcPr><w:tcBorders><w:top w:val="single" w:sz="6"/><w:left w:val="single" w:sz="2"/>"#), "{y}");
    }
}
