//! 서식째 복사하고 붙이기: 고른 곳의 XML을 떼어 내고, 다른 자리에 끼운다
use super::ops::{self, apply, Result, Story};
use super::tree::{Id, Tree};
use std::ops::Range;

type Edit = (Range<usize>, String);
type Pos = (usize, usize);

/// 떼어 낸 것. `inline`이면 문단 없이 글자 묶음들이다
pub struct Piece { pub xml: String, pub inline: bool }

fn is_box(name: &str) -> bool { matches!(name, "w:body" | "w:tc" | "w:hdr" | "w:ftr" | "w:footnote" | "w:endnote" | "w:txbxContent" | "w:sdtContent") }

/// a부터 b까지. 두 끝이 표의 다른 칸이면 그 네모의 칸들만 든 표를 준다.
pub fn take(xml: &str, a: Pos, b: Pos) -> Result<Piece> {
    let s = Story::read(xml)?;
    let t = &s.tree;
    // 문단 n에서 from..to만 남긴 것
    let trimmed = |n: usize, from: usize, to: usize| -> Result<String> {
        let len = s.para(n)?.units.len();
        let x = if to < len { ops::delete(xml, (n, to), (n, len))?.0 } else { xml.to_string() };
        let x = if from > 0 { ops::delete(&x, (n, 0), (n, from))?.0 } else { x };
        let s = Story::read(&x)?;
        Ok(s.tree.outer(s.paras[n]).to_string())
    };
    if a.0 == b.0 {
        let p = trimmed(a.0, a.1, b.1)?;
        let t = Tree::parse(&p).ok_or("복사하지 못했어요.")?;
        let from = t.child(0, "w:pPr").map_or(t.nodes[0].open_end, |k| t.nodes[k].end);
        return Ok(Piece { xml: clean(&p[from..t.nodes[0].close.max(from)]), inline: true });
    }
    let chain = |n: usize| { let mut l = vec![s.paras[n]]; while let Some(p) = t.nodes[*l.last().unwrap()].parent { l.push(p) } l.reverse(); l };
    let (ca, cb) = (chain(a.0), chain(b.0));
    let mut k = ca.iter().zip(&cb).take_while(|(x, y)| x == y).count();
    if k == 0 { return Err("복사하지 못했어요.".into()) }
    if matches!(t.name(ca[k - 1]), "w:tbl" | "w:tr") { return Ok(Piece { xml: clean(&super::cells::cut_out(xml, a.0, b.0)?), inline: false }) }
    while k > 1 && !is_box(t.name(ca[k - 1])) { k -= 1 }
    let (Some(first), Some(last)) = (ca.get(k).copied(), cb.get(k).copied()) else { return Err("복사하지 못했어요.".into()) };
    let head = if first == s.paras[a.0] { trimmed(a.0, a.1, usize::MAX)? } else { t.outer(first).to_string() };
    let tail = if last == s.paras[b.0] { trimmed(b.0, 0, b.1)? } else { t.outer(last).to_string() };
    let between = &xml[t.nodes[first].end..t.nodes[last].start];
    Ok(Piece { xml: clean(&format!("{head}{between}{tail}")), inline: false })
}

/// 자리를 옮기면 뜻을 잃는 것(구역, 책갈피, 메모)과 문서에 하나뿐이어야 하는 번호표를 뺀다
fn clean(xml: &str) -> String {
    let whole = format!("<x>{xml}</x>");
    let Some(t) = Tree::parse(&whole) else { return xml.into() };
    let mut edits: Vec<Edit> = vec![];
    for i in 1..t.nodes.len() {
        if matches!(t.name(i), "w:sectPr" | "w:bookmarkStart" | "w:bookmarkEnd" | "w:commentRangeStart" | "w:commentRangeEnd" | "w:commentReference" | "w:permStart" | "w:permEnd" | "w:proofErr" | "w:lastRenderedPageBreak") {
            edits.push((t.range(i), String::new()));
        } else if t.open(i).contains(" w14:") && matches!(t.name(i), "w:p" | "w:tr") {
            let mut tag = t.open(i).to_string();
            for a in ["w14:paraId", "w14:textId"] { tag = super::tree::with_attr(&tag, a, None) }
            edits.push((t.nodes[i].start..t.nodes[i].open_end, tag));
        }
    }
    apply(&whole, 3..whole.len() - 4, edits)
}

/// 여는 태그의 속성들 (이름, 값의 자리)
pub fn attrs(tag: &str) -> Vec<(&str, Range<usize>)> {
    let b = tag.as_bytes();
    let mut out = vec![];
    let mut i = tag.find(char::is_whitespace).unwrap_or(tag.len());
    while i < b.len() {
        while i < b.len() && (b[i].is_ascii_whitespace() || b[i] == b'/' || b[i] == b'>') { i += 1 }
        let from = i;
        while i < b.len() && b[i] != b'=' && !b[i].is_ascii_whitespace() && b[i] != b'>' { i += 1 }
        let name = &tag[from..i];
        while i < b.len() && b[i] != b'"' && b[i] != b'\'' { if b[i] == b'>' { return out } i += 1 }
        let Some(q) = b.get(i).copied() else { break };
        let start = i + 1;
        i = start;
        while i < b.len() && b[i] != q { i += 1 }
        out.push((name, start..i));
        i += 1;
    }
    out
}

/// 요소의 속성 값을 바꾼다. `new`(요소 이름, 속성 이름, 값) → 새 값
pub fn remap(xml: &str, new: &dyn Fn(&str, &str, &str) -> Option<String>) -> String {
    let whole = format!("<x>{xml}</x>");
    let Some(t) = Tree::parse(&whole) else { return xml.into() };
    let mut edits: Vec<Edit> = vec![];
    for i in 1..t.nodes.len() {
        let (tag, at) = (t.open(i), t.nodes[i].start);
        for (name, r) in attrs(tag) {
            if let Some(v) = new(t.name(i), name, &tag[r.clone()]) { edits.push((at + r.start..at + r.end, v)) }
        }
    }
    apply(&whole, 3..whole.len() - 4, edits)
}
/// 속성들을 훑는다
pub fn scan(xml: &str, see: &mut dyn FnMut(&str, &str, &str)) {
    let whole = format!("<x>{xml}</x>");
    let Some(t) = Tree::parse(&whole) else { return };
    for i in 1..t.nodes.len() {
        let tag = t.open(i);
        for (name, r) in attrs(tag) { see(t.name(i), name, &tag[r]) }
    }
}
/// 맨 위 요소마다 빠진 이름 공간을 적는다. `had`는 붙일 문서가 이미 아는 것인가
pub fn declare(xml: &str, spaces: &[(String, String)]) -> String {
    let whole = format!("<x>{xml}</x>");
    let Some(t) = Tree::parse(&whole) else { return xml.into() };
    let edits = t.nodes[0].children.iter().filter_map(|k| {
        let (outer, open) = (t.outer(*k), t.open(*k));
        let add: String = spaces.iter().filter(|(p, _)| (outer.contains(&format!("<{p}:")) || outer.contains(&format!(" {p}:"))) && !open.contains(&format!("xmlns:{p}="))).map(|(p, u)| format!(" xmlns:{p}=\"{u}\"")).collect();
        if add.is_empty() { return None }
        let at = t.nodes[*k].start + 1 + t.name(*k).len();
        Some((at..at, add))
    }).collect();
    apply(&whole, 3..whole.len() - 4, edits)
}

/// 떼어 낸 것을 끼운다. → (고친 글, 커서를 둘 자리)
pub fn put(xml: &str, n: usize, o: usize, piece: &Piece) -> Result<(String, Pos)> {
    if piece.inline {
        let count = Story::read(&format!("<w:p>{}</w:p>", piece.xml))?.para(0)?.units.len();
        return Ok((ops::insert_runs(xml, n, o, &piece.xml)?, (n, o + count)));
    }
    let held = format!("<x>{}</x>", piece.xml);
    let inner = Story::read(&held)?;
    let kids: Vec<Id> = inner.tree.nodes[0].children.iter().copied().filter(|k| matches!(inner.tree.name(*k), "w:p" | "w:tbl" | "w:sdt")).collect();
    let (Some(first), Some(last)) = (kids.first(), kids.last()) else { return Ok((xml.into(), (n, o))) };
    let is_p = |k: &Id| inner.tree.name(*k) == "w:p";
    let total = inner.paras.len();
    let last_at = inner.paras.iter().position(|p| p == last);

    let split = ops::split(xml, n, o, None)?;
    let s = Story::read(&split)?;
    let end = s.tree.nodes[s.paras[n]].end;
    let next = s.first_after(end); // 뒤쪽 문단
    let at = s.tree.nodes[s.paras[next]].start;
    let mut x = apply(&split, 0..split.len(), vec![(at..at, piece.xml.clone())]);

    // 뒤: 마지막 문단은 뒤쪽 글과 이어진다
    let after = next + total;
    let mut cursor = (after, 0);
    if let Some(k) = last_at.filter(|_| is_p(last)) {
        let s = Story::read(&x)?;
        let (me, tail) = (s.para(next + k)?.units.len(), s.para(after)?);
        cursor = (next + k, me);
        let sect = s.ppr_of(&tail).contains("<w:sectPr");
        if tail.units.is_empty() && tail.atoms.is_empty() {
            if !sect { let r = s.tree.range(tail.id); x = apply(&x, 0..x.len(), vec![(r, String::new())]) }
        } else if let Ok(y) = ops::delete(&x, (next + k, me), (after, 0)) { x = y.0 }
    }
    // 앞: 첫 문단은 앞쪽 글에 이어진다
    let s = Story::read(&x)?;
    let head = s.para(n)?;
    let len = head.units.len();
    if len == 0 && head.atoms.is_empty() {
        let kids = &s.tree.nodes[s.owner(n).unwrap_or(0)].children;
        let before = kids.iter().position(|k| *k == head.id).and_then(|i| i.checked_sub(1)).map(|i| s.tree.name(kids[i]));
        // 표 둘이 맞닿으면 워드가 하나로 잇는다
        if is_p(first) || before != Some("w:tbl") {
            x = apply(&x, 0..x.len(), vec![(s.tree.range(head.id), String::new())]);
            cursor.0 -= 1;
        }
    } else if is_p(first) {
        if let Ok(y) = ops::delete(&x, (n, len), (next, 0)) {
            x = y.0;
            cursor = if cursor.0 == next { (n, len + cursor.1) } else { (cursor.0 - (next - n), cursor.1) };
        }
    }
    Ok((x, cursor))
}

/// 문단의 글자 하나를 다른 자리로 옮긴다(글자처럼 놓인 그림 끌기). → (고친 글, 옮긴 자리)
pub fn carry(xml: &str, from: Pos, to: Pos, narrow: bool) -> Result<(String, Pos)> {
    if to.0 == from.0 && (to.1 == from.1 || to.1 == from.1 + 1) { return Ok((xml.into(), from)) }
    let mut piece = take(xml, from, (from.0, from.1 + 1))?;
    if narrow {
        let (x, lost) = settle(&piece.xml);
        if lost { return Err("글 상자나 각주 안에는 도형과 글 상자를 넣을 수 없어요.".into()) }
        piece.xml = x;
    }
    // 뒤쪽 자리부터 고쳐야 앞쪽 번호가 밀리지 않는다
    if to > from {
        let x = ops::insert_runs(xml, to.0, to.1, &piece.xml)?;
        let x = ops::delete(&x, from, (from.0, from.1 + 1))?.0;
        Ok((x, if to.0 == from.0 { (to.0, to.1 - 1) } else { to }))
    } else {
        let x = ops::delete(xml, from, (from.0, from.1 + 1))?.0;
        Ok((ops::insert_runs(&x, to.0, to.1, &piece.xml)?, to))
    }
}

/// 글 상자나 각주 안에 둘 수 있게 고친다: 띄운 그림은 글자처럼 두고, 도형과 글 상자는 뺀다. → (고친 글, 뺀 것이 있는가)
pub fn settle(xml: &str) -> (String, bool) {
    let whole = format!("<x>{xml}</x>");
    let Some(t) = Tree::parse(&whole) else { return (xml.into(), false) };
    let (mut edits, mut lost, mut past): (Vec<Edit>, bool, usize) = (vec![], false, 0);
    for i in 1..t.nodes.len() {
        if t.nodes[i].start < past || !matches!(t.name(i), "w:drawing" | "w:pict" | "w:object" | "mc:AlternateContent") { continue }
        let x = t.outer(i);
        past = t.nodes[i].end;
        let boxed = x.contains("<w:txbxContent");
        if !boxed && !x.contains("<wp:anchor") && !x.contains("position:absolute") { continue }
        let new = (!boxed && t.name(i) == "w:drawing" && x.contains("<pic:pic")).then(|| super::object::rewrap(x, "inline", 0.0, 0.0, 1)).flatten();
        lost |= new.is_none();
        edits.push((t.range(i), new.unwrap_or_default()));
    }
    (apply(&whole, 3..whole.len() - 4, edits), lost)
}

#[cfg(test)]
mod tests {
    use super::*;
    const P: &str = "<w:body><w:p w14:paraId=\"1\"><w:pPr><w:jc w:val=\"center\"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>가나다</w:t></w:r></w:p><w:p><w:bookmarkStart w:id=\"1\"/><w:r><w:t>라마</w:t></w:r></w:p><w:p><w:r><w:t>바사</w:t></w:r></w:p><w:sectPr/></w:body>";
    fn texts(x: &str) -> Vec<String> {
        let s = Story::read(x).unwrap();
        (0..s.paras.len()).map(|n| s.para(n).unwrap().text()).collect()
    }

    #[test]
    fn settles_floats_for_a_text_box() {
        let pic = "<w:r><w:drawing><wp:anchor><wp:extent cx=\"1\" cy=\"2\"/><a:graphic><pic:pic/></a:graphic></wp:anchor></w:drawing></w:r>";
        let (x, lost) = settle(pic);
        assert!(!lost && x.contains("<wp:inline") && x.contains("<pic:pic/>") && !x.contains("anchor"), "{x}");
        let (x, lost) = settle("<w:p><w:r><mc:AlternateContent><mc:Choice><w:drawing><wp:inline><w:txbxContent><w:p/></w:txbxContent></wp:inline></w:drawing></mc:Choice></mc:AlternateContent></w:r><w:r><w:t>가</w:t></w:r></w:p>");
        assert!(lost && x == "<w:p><w:r></w:r><w:r><w:t>가</w:t></w:r></w:p>", "{x}");
    }

    #[test]
    fn copies_letters_with_their_look() {
        let c = take(P, (0, 1), (0, 2)).unwrap();
        assert!(c.inline && c.xml == "<w:r><w:rPr><w:b/></w:rPr><w:t xml:space=\"preserve\">나</w:t></w:r>", "{}", c.xml);
        let (x, at) = put(P, 1, 1, &c).unwrap();
        assert_eq!((texts(&x), at), (vec!["가나다".into(), "라나마".into(), "바사".into()], (1, 2)));
    }

    #[test]
    fn copies_paragraphs_and_joins_them_to_the_text() {
        let c = take(P, (0, 1), (2, 1)).unwrap();
        assert!(!c.inline && !c.xml.contains("bookmark") && !c.xml.contains("paraId"));
        let (x, at) = put(P, 1, 1, &c).unwrap();
        assert_eq!((texts(&x), at), (["가나다", "라나다", "라마", "바마", "바사"].map(String::from).to_vec(), (3, 1)));
        // 빈 문단에 붙이면 그 문단은 사라진다
        let (x, at) = put("<w:body><w:p/><w:sectPr/></w:body>", 0, 0, &c).unwrap();
        assert_eq!((texts(&x), at), (["나다", "라마", "바"].map(String::from).to_vec(), (2, 1)));
        assert!(x.starts_with("<w:body><w:p><w:pPr><w:jc w:val=\"center\"/>"));
    }

    #[test]
    fn copies_cells_and_whole_tables() {
        let tc = |t: &str| format!("<w:tc><w:p><w:r><w:t>{t}</w:t></w:r></w:p></w:tc>");
        let x = format!("<w:body><w:p><w:r><w:t>앞</w:t></w:r></w:p><w:tbl><w:tr>{}{}</w:tr><w:tr>{}{}</w:tr></w:tbl><w:p/></w:body>", tc("a"), tc("b"), tc("c"), tc("d"));
        let c = take(&x, (2, 0), (4, 1)).unwrap();
        assert_eq!(texts(&format!("<x>{}</x>", c.xml)), ["b", "d"]);
        let (y, at) = put(&x, 0, 1, &c).unwrap();
        assert_eq!((texts(&y), at), (["앞", "b", "d", "", "a", "b", "c", "d", ""].map(String::from).to_vec(), (3, 0)));
        // 표 밖에서 표 안까지 고르면 표 전체
        assert_eq!(texts(&format!("<x>{}</x>", take(&x, (0, 0), (2, 1)).unwrap().xml)), ["앞", "a", "b", "c", "d"]);
    }

    #[test]
    fn carries_one_letter() {
        assert_eq!(texts(&carry(P, (0, 0), (0, 3), false).unwrap().0)[0], "나다가");
        assert_eq!(texts(&carry(P, (2, 1), (0, 1), false).unwrap().0), ["가사나다", "라마", "바"]);
        assert_eq!(remap("<w:a w:x=\"1\" r:id='q'/>", &|_, a, v| (a == "r:id").then(|| format!("{v}2"))), "<w:a w:x=\"1\" r:id='q2'/>");
        assert_eq!(declare("<w:r><q:a/></w:r><w:r/>", &[("q".into(), "u".into())]), "<w:r xmlns:q=\"u\"><q:a/></w:r><w:r/>");
    }
}
