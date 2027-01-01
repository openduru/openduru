//! 고치기. 모두 '원본 XML 글 → 고친 XML 글'이고, 고친 곳 밖의 글자는 하나도 바꾸지 않는다.
use super::para::{open_fields, Kind, Para};
use super::tree::{escape, with_attr, Id, Tree};
use std::ops::Range;

pub type Result<T> = std::result::Result<T, String>;
pub type Edit = (Range<usize>, String);

const BROKEN: &str = "문서의 짜임이 특이해서 여기는 고칠 수 없어요.";
const SECTION: &str = "구역 나누기가 들어 있어서 함께 지울 수 없어요. 그 앞뒤를 따로 지워 주세요.";

/// 겹치지 않는 고침들을 `within` 안에서 한꺼번에 넣는다
pub fn apply(xml: &str, within: Range<usize>, mut edits: Vec<Edit>) -> String {
    edits.sort_by_key(|e| (e.0.start, e.0.end));
    let mut out = String::with_capacity(within.len() + 256);
    let mut at = within.start;
    for (r, new) in edits {
        if r.start < at { continue } // 이미 지운 곳 안
        out.push_str(&xml[at..r.start]);
        out.push_str(&new);
        at = r.end;
    }
    out.push_str(&xml[at..within.end]);
    out
}

/// 글이 든 부분 하나와 그 문단들
pub struct Story<'a> {
    pub tree: Tree<'a>,
    pub paras: Vec<Id>,
    open: Vec<usize>,
}

impl<'a> Story<'a> {
    pub fn read(xml: &'a str) -> Result<Self> {
        let tree = Tree::parse(xml).ok_or(BROKEN)?;
        let paras: Vec<Id> = tree.named("w:p").collect();
        let open = open_fields(&tree, &paras);
        Ok(Self { tree, paras, open })
    }
    pub fn para(&self, n: usize) -> Result<Para> {
        let id = *self.paras.get(n).ok_or(BROKEN)?;
        Ok(Para::read(&self.tree, id, self.open[n]))
    }
    /// 문단을 담은 칸·본문
    pub fn owner(&self, n: usize) -> Option<Id> {
        self.tree.nodes[self.paras[n]].parent
    }
    /// from번 문단부터 고를 때, 고른 다른 문단 안(글 상자)에 든 문단인가
    fn nested(&self, n: usize, from: usize) -> bool {
        self.tree.up(self.paras[n], "w:p").is_some_and(|p| p >= self.paras[from])
    }
    /// 같은 칸(본문)에서 바로 앞(뒤)에 있는 문단. 사이에 표가 있으면 None
    pub fn beside(&self, n: usize, back: bool) -> Option<usize> {
        let kids = &self.tree.nodes[self.owner(n)?].children;
        let i = kids.iter().position(|k| *k == self.paras[n])?;
        let mut rest: Box<dyn Iterator<Item = &Id>> = if back { Box::new(kids[..i].iter().rev()) } else { Box::new(kids[i + 1..].iter()) };
        let k = rest.find(|k| matches!(self.tree.name(**k), "w:p" | "w:tbl" | "w:sdt"))?;
        (self.tree.name(*k) == "w:p").then(|| self.paras.iter().position(|p| p == k))?
    }
    /// 자리 at 뒤에서 시작하는 첫 문단
    pub fn first_after(&self, at: usize) -> usize {
        self.paras.iter().position(|p| self.tree.nodes[*p].start >= at).unwrap_or(self.paras.len().saturating_sub(1))
    }
    pub fn ppr_of(&self, p: &Para) -> &'a str { self.ppr(p) }
    /// 커서 자리의 글이 쓸 글자 속성
    pub fn rpr_at(&self, p: &Para, o: usize) -> String {
        let o = o.min(p.units.len());
        p.units[..o].iter().rev().chain(&p.units[o..]).filter(|u| u.kind != Kind::Note).find_map(|u| u.run).map_or_else(|| mark_rpr(self.ppr(p)), |r| self.rpr_of(r).to_string())
    }
    fn whole(&self) -> Range<usize> {
        0..self.tree.xml.len()
    }
    fn ppr(&self, p: &Para) -> &'a str {
        p.ppr.map_or("", |k| self.tree.outer(k))
    }
    /// `<w:p>` 안에서 속성 뒤 글이 시작하는 곳
    fn body_start(&self, p: &Para) -> usize {
        p.ppr.map_or(self.tree.nodes[p.id].open_end, |k| self.tree.nodes[k].end)
    }
    /// 문단의 여는 태그(늘 `<w:p …>`). 번호표(paraId)는 문서에 하나뿐이어야 하므로 새 문단에서는 뺀다.
    fn open_tag(&self, p: &Para, fresh: bool) -> String {
        let mut tag = self.tree.open(p.id).to_string();
        if fresh {
            for a in ["w14:paraId", "w14:textId"] { tag = with_attr(&tag, a, None) }
        }
        if tag.ends_with("/>") { tag = format!("{}>", tag[..tag.len() - 2].trim_end()) }
        tag
    }
    fn rpr_of(&self, run: Id) -> &'a str {
        self.tree.child(run, "w:rPr").map_or("", |k| self.tree.outer(k))
    }
}

/// 속성 요소(rPr·pPr)의 자식을 바꾼다. 차례는 표준이 정한 것을 지킨다(어긋나면 워드가 문서를 고치겠다고 묻는다).
pub fn with_props(outer: &str, tag: &str, order: &[&str], sets: &[(&str, Option<String>)]) -> String {
    let kids: Vec<(String, String)> = Tree::parse(outer).filter(|t| !t.nodes.is_empty()).map_or(vec![], |t| {
        t.nodes[0].children.iter().map(|c| (t.name(*c).to_string(), t.outer(*c).to_string())).collect()
    });
    let place = |n: &str| order.iter().position(|o| *o == n).unwrap_or(order.len());
    let mut kids: Vec<_> = kids.into_iter().filter(|(n, _)| !sets.iter().any(|(s, _)| s == n)).collect();
    for (name, value) in sets {
        let Some(value) = value else { continue };
        let at = kids.iter().position(|(n, _)| place(n) > place(name)).unwrap_or(kids.len());
        kids.insert(at, (name.to_string(), value.clone()));
    }
    if kids.is_empty() { return String::new() }
    let open = if outer.is_empty() { format!("<{tag}>") } else { let o = &outer[..outer.find('>').unwrap_or(0)]; format!("{}>", o.trim_end_matches('/').trim_end()) };
    format!("{open}{}</{tag}>", kids.into_iter().map(|k| k.1).collect::<String>())
}

pub const RPR: &[&str] = &["w:rStyle", "w:rFonts", "w:b", "w:bCs", "w:i", "w:iCs", "w:caps", "w:smallCaps", "w:strike", "w:dstrike", "w:outline", "w:shadow", "w:emboss", "w:imprint", "w:noProof", "w:snapToGrid", "w:vanish", "w:webHidden", "w:color", "w:spacing", "w:w", "w:kern", "w:position", "w:sz", "w:szCs", "w:highlight", "w:u", "w:effect", "w:bdr", "w:shd", "w:fitText", "w:vertAlign", "w:rtl", "w:cs", "w:em", "w:lang", "w:eastAsianLayout", "w:specVanish", "w:oMath"];
pub const PPR: &[&str] = &["w:pStyle", "w:keepNext", "w:keepLines", "w:pageBreakBefore", "w:framePr", "w:widowControl", "w:numPr", "w:suppressLineNumbers", "w:pBdr", "w:shd", "w:tabs", "w:suppressAutoHyphens", "w:kinsoku", "w:wordWrap", "w:overflowPunct", "w:topLinePunct", "w:autoSpaceDE", "w:autoSpaceDN", "w:bidi", "w:adjustRightInd", "w:snapToGrid", "w:spacing", "w:ind", "w:contextualSpacing", "w:mirrorIndents", "w:suppressOverlap", "w:jc", "w:textDirection", "w:textAlignment", "w:textboxTightWrap", "w:outlineLvl", "w:divId", "w:cnfStyle", "w:rPr", "w:sectPr", "w:pPrChange"];

/// 문단 부호의 글자 속성을 글자 묶음에 쓸 수 있게(변경 추적 표시는 뺀다)
fn mark_rpr(ppr: &str) -> String {
    let Some(t) = Tree::parse(ppr).filter(|t| !t.nodes.is_empty()) else { return String::new() };
    let Some(r) = t.child(0, "w:rPr") else { return String::new() };
    with_props(t.outer(r), "w:rPr", RPR, &[("w:ins", None), ("w:del", None), ("w:moveFrom", None), ("w:moveTo", None), ("w:rPrChange", None)])
}
fn section_of(ppr: &str) -> Option<String> {
    let t = Tree::parse(ppr).filter(|t| !t.nodes.is_empty())?;
    t.child(0, "w:sectPr").map(|s| t.outer(s).to_string())
}

/// `<w:t>` 안에 넣을 글: 탭·줄 바꿈·쪽 나누기는 요소로
fn text_xml(text: &str) -> String {
    let mut out = String::new();
    for c in text.chars() {
        let tag = match c {
            '\t' => "<w:tab/>",
            '\u{b}' => "<w:br/>",
            '\u{c}' => "<w:br w:type=\"page\"/>",
            c if (c as u32) < 0x20 || matches!(c, '\u{FFFE}' | '\u{FFFF}') => continue,
            c => { out.push_str(&escape(&c.to_string())); continue }
        };
        out.push_str(&format!("</w:t>{tag}<w:t xml:space=\"preserve\">"));
    }
    out
}
/// 빈 `<w:t>`를 남기지 않은, 요소로 된 글
fn text_elements(text: &str) -> String {
    format!("<w:t xml:space=\"preserve\">{}</w:t>", text_xml(text)).replace("<w:t xml:space=\"preserve\"></w:t>", "")
}

/// 앞뒤 빈칸을 지키게
fn preserve(story: &Story, holder: Id) -> Option<Edit> {
    let t = &story.tree;
    (t.name(holder) == "w:t" && t.attr(holder, "xml:space").is_none()).then(|| {
        let n = &t.nodes[holder];
        (n.start..n.open_end, with_attr(t.open(holder), "xml:space", Some("preserve")))
    })
}

/// 글자 a..b를 지우는 고침들. 잠긴 덩어리는 통째로만 지운다.
fn delete_edits(story: &Story, p: &Para, a: usize, b: usize) -> Result<Vec<Edit>> {
    let t = &story.tree;
    let gone = a..b.min(p.units.len());
    let mut out: Vec<Edit> = vec![];
    let mut done = vec![];
    for (i, u) in p.units.iter().enumerate().filter(|(i, _)| gone.contains(i)) {
        let Some(k) = u.atom else { continue };
        if done.contains(&k) { continue }
        done.push(k);
        let _ = i;
        let atom = &p.atoms[k];
        if !atom.whole || p.units.iter().enumerate().any(|(j, v)| v.atom == Some(k) && !gone.contains(&j)) { return Err(atom.lock.why().into()) }
        out.push((atom.range.clone(), String::new()));
    }
    let free: Vec<_> = p.units.iter().enumerate().filter(|(i, u)| gone.contains(i) && u.atom.is_none()).map(|x| x.1).collect();
    let left = |holder: Id| p.units.iter().enumerate().any(|(i, u)| u.holder == holder && !gone.contains(&i));
    let mut runs: Vec<Id> = free.iter().filter_map(|u| u.run).collect();
    runs.dedup();
    let mut whole_runs = vec![];
    for run in runs {
        // 남는 것이 없는 글자 묶음은 통째로
        let kids: Vec<Id> = t.nodes[run].children.iter().copied().filter(|c| !matches!(t.name(*c), "w:rPr" | "w:lastRenderedPageBreak")).collect();
        let holders = |c: &Id| free.iter().any(|u| u.holder == *c);
        if kids.iter().all(|c| holders(c) && !left(*c)) {
            whole_runs.push(run);
            continue;
        }
        for c in kids.into_iter().filter(holders) {
            if !left(c) {
                out.push((t.range(c), String::new()));
                continue;
            }
            out.extend(preserve(story, c));
            let mut r: Option<Range<usize>> = None;
            for u in free.iter().filter(|u| u.holder == c) {
                match &mut r {
                    Some(r) if r.end == u.range.start => r.end = u.range.end,
                    _ => out.extend(r.replace(u.range.clone()).map(|r| (r, String::new()))),
                }
            }
            out.extend(r.map(|r| (r, String::new())));
        }
    }
    // 글이 모두 사라진 링크도
    for run in &whole_runs {
        let link = t.nodes[*run].parent.filter(|l| t.name(*l) == "w:hyperlink" && t.nodes[*l].children.iter().all(|c| whole_runs.contains(c)));
        out.push((link.map_or(t.range(*run), |l| t.range(l)), String::new()));
    }
    out.sort_by_key(|e| (e.0.start, e.0.end));
    out.dedup();
    Ok(out)
}

/// 글자 o 앞의 바이트 자리
fn cut(story: &Story, p: &Para, o: usize) -> Result<usize> {
    let left = o.checked_sub(1).and_then(|i| p.units.get(i));
    let right = p.units.get(o);
    if let (Some(a), Some(b)) = (left.and_then(|u| u.atom), right.and_then(|u| u.atom)) {
        if a == b { return Err(p.atoms[a].lock.why().into()) }
    }
    if let Some(a) = left.or(right).and_then(|u| u.atom).map(|a| &p.atoms[a]) {
        if !a.whole && (left.is_some() && a.range.end == story.tree.nodes[p.id].close || left.is_none()) { return Err(a.lock.why().into()) }
    }
    if left.is_none() && right.is_none() && p.atoms.iter().any(|a| !a.whole) { return Err(p.atoms[0].lock.why().into()) }
    Ok(match (left, right) {
        (Some(l), _) => l.atom.map_or(l.range.end, |a| p.atoms[a].range.end),
        (None, Some(r)) => r.atom.map_or(r.range.start, |a| p.atoms[a].range.start),
        _ => story.body_start(p),
    })
}

/// 자리 c를 감싼 요소들을 닫고 다시 여는 글. 요소의 처음이나 끝이면 그 밖으로 나간다. → (자리, 닫기, 열기)
fn unzip(story: &Story, top: Id, mut c: usize) -> (usize, String, String) {
    let t = &story.tree;
    let mut inside = top;
    while let Some(k) = t.nodes[inside].children.iter().copied().find(|k| t.nodes[*k].open_end <= c && c <= t.nodes[*k].close && !t.is_empty_tag(*k)) { inside = k }
    while inside != top {
        let n = &t.nodes[inside];
        let start = t.child(inside, "w:rPr").map_or(n.open_end, |r| t.nodes[r].end);
        if c == n.close { c = n.end } else if c <= start { c = n.start } else { break }
        inside = n.parent.unwrap();
    }
    let (mut close, mut open) = (String::new(), String::new());
    while inside != top {
        close.push_str(&format!("</{}>", t.name(inside)));
        let mut tag = t.open(inside).to_string();
        if t.name(inside) == "w:t" { tag = with_attr(&tag, "xml:space", Some("preserve")) }
        if t.name(inside) == "w:r" { tag.push_str(story.rpr_of(inside)) }
        open.insert_str(0, &tag);
        inside = t.nodes[inside].parent.unwrap();
    }
    (c, close, open)
}

/// 글을 넣는다. `rpr`은 아직 글이 없는 자리에서 미리 고른 글자 모양이다.
pub fn insert(xml: &str, n: usize, o: usize, text: &str, rpr: Option<&str>) -> Result<String> {
    let s = Story::read(xml)?;
    let p = s.para(n)?;
    let t = &s.tree;
    let at = cut(&s, &p, o)?;
    let free = |u: &&super::para::Unit| u.atom.is_none();
    let left = o.checked_sub(1).and_then(|i| p.units.get(i)).filter(free);
    let right = p.units.get(o).filter(free);
    let link = |u: &super::para::Unit| u.run.and_then(|r| t.up(r, "w:hyperlink"));
    let run_xml = |rpr: &str| format!("<w:r>{rpr}{}</w:r>", text_elements(text));
    if rpr.is_none() {
        // 링크 끝에서 친 글은 링크 밖으로 나간다
        if let Some(l) = left.and_then(link).filter(|l| right.and_then(link) != Some(*l)) {
            let rpr = right.and_then(|u| u.run).map_or(mark_rpr(s.ppr(&p)), |r| s.rpr_of(r).into());
            let e = t.nodes[l].end;
            return Ok(apply(xml, s.whole(), vec![(e..e, run_xml(&rpr))]));
        }
        for u in [left, right].into_iter().flatten() {
            let first = left.is_none();
            let at = if first { u.range.start } else { u.range.end };
            match u.kind {
                Kind::Text => {
                    let mut edits: Vec<Edit> = preserve(&s, u.holder).into_iter().collect();
                    edits.push((at..at, text_xml(text)));
                    return Ok(tidy(apply(xml, s.whole(), edits), at));
                }
                Kind::Note => continue,
                Kind::Object if first => continue,
                _ => return Ok(apply(xml, s.whole(), vec![(at..at, text_elements(text))])),
            }
        }
    }
    // 새 글자 묶음으로
    let near = p.units[..o.min(p.units.len())].iter().rev().chain(&p.units[o.min(p.units.len())..]).filter(|u| u.kind != Kind::Note).find_map(|u| u.run);
    let rpr = rpr.map(String::from).unwrap_or_else(|| match near {
        Some(r) => with_props(s.rpr_of(r), "w:rPr", RPR, &[("w:rStyle", None)]),
        None => mark_rpr(s.ppr(&p)),
    });
    if t.is_empty_tag(p.id) {
        return Ok(apply(xml, s.whole(), vec![(t.range(p.id), format!("{}{}</w:p>", s.open_tag(&p, false), run_xml(&rpr)))]));
    }
    let (c, close, open) = unzip(&s, p.id, at);
    let c = if p.units.is_empty() { t.nodes[p.id].close } else { c };
    Ok(apply(xml, s.whole(), vec![(c..c, format!("{close}{}{open}", run_xml(&rpr)))]))
}

/// 이미 만들어진 글자 묶음들(`<w:r>…`)을 끼운다
pub fn insert_runs(xml: &str, n: usize, o: usize, runs: &str) -> Result<String> {
    let s = Story::read(xml)?;
    let p = s.para(n)?;
    let t = &s.tree;
    let at = cut(&s, &p, o)?;
    if t.is_empty_tag(p.id) { return Ok(apply(xml, s.whole(), vec![(t.range(p.id), format!("{}{runs}</w:p>", s.open_tag(&p, false)))])) }
    let (c, close, open) = unzip(&s, p.id, at);
    let c = if p.units.is_empty() { t.nodes[p.id].close } else { c };
    let mut edits: Vec<Edit> = vec![(c..c, format!("{close}{runs}{open}"))];
    if close.contains("</w:t>") { edits.extend(o.checked_sub(1).and_then(|i| p.units.get(i)).and_then(|u| preserve(&s, u.holder))) }
    Ok(apply(xml, s.whole(), edits))
}

/// 방금 고친 둘레의 빈 `<w:t>`를 치운다
fn tidy(xml: String, near: usize) -> String {
    // 앞에서 속성을 더했으면 자리가 밀려 글자 가운데일 수 있다
    let near = (0..=near.min(xml.len())).rev().find(|k| xml.is_char_boundary(*k)).unwrap_or(0);
    let from = xml[..near].rfind("<w:r>").max(xml[..near].rfind("<w:r ")).unwrap_or(0);
    let Some(to) = xml[near..].find("</w:r>").map(|k| near + k) else { return xml };
    let fixed = xml[from..to].replace("<w:t xml:space=\"preserve\"></w:t>", "");
    if fixed.len() == to - from { return xml }
    format!("{}{fixed}{}", &xml[..from], &xml[to..])
}

/// 문단을 나눈다. `next`는 문단 끝에서 나눌 때 새 문단이 쓸 스타일이다.
pub fn split(xml: &str, n: usize, o: usize, next: Option<&str>) -> Result<String> {
    let s = Story::read(xml)?;
    let p = s.para(n)?;
    let t = &s.tree;
    let at = cut(&s, &p, o)?;
    let ppr = s.ppr(&p);
    let first = with_props(ppr, "w:pPr", PPR, &[("w:sectPr", None)]);
    let second = with_props(ppr, "w:pPr", PPR, &[("w:pageBreakBefore", None)]);
    let edits = if o == 0 && !p.units.is_empty() {
        // 앞에 빈 문단을 넣는다. 원래 문단은 손대지 않는다.
        let rpr = p.units[0].run.map_or("", |r| s.rpr_of(r));
        let first = if rpr.is_empty() { first } else { with_props(&first, "w:pPr", PPR, &[("w:rPr", Some(rpr.into()))]) };
        let start = t.nodes[p.id].start;
        vec![(start..start, format!("{}{first}</w:p>", s.open_tag(&p, true)))]
    } else if o >= p.units.len() {
        let second = match next {
            Some(style) => with_props("", "w:pPr", PPR, &[("w:pStyle", Some(format!("<w:pStyle w:val=\"{}\"/>", super::tree::escape_attr(style)))), ("w:sectPr", section_of(ppr))]),
            None => match p.units.iter().rev().filter(|u| u.kind != Kind::Note).find_map(|u| u.run).map(|r| s.rpr_of(r)) {
                Some(rpr) => with_props(&second, "w:pPr", PPR, &[("w:rPr", (!rpr.is_empty()).then(|| with_props(rpr, "w:rPr", RPR, &[("w:rStyle", None)])))]),
                None => second,
            },
        };
        let rest = &xml[s.body_start(&p)..t.nodes[p.id].close];
        let head = format!("{}{first}{rest}</w:p>", s.open_tag(&p, false));
        vec![(t.range(p.id), format!("{head}{}{second}</w:p>", s.open_tag(&p, true)))]
    } else {
        let (c, close, open) = unzip(&s, p.id, at);
        let mut keep: Vec<Edit> = vec![];
        if close.contains("</w:t>") { keep.extend(p.units.get(o - 1).and_then(|u| preserve(&s, u.holder))) }
        let head = apply(xml, s.body_start(&p)..c, keep);
        let tail = &xml[c..t.nodes[p.id].close];
        vec![(t.range(p.id), format!("{}{first}{head}{close}</w:p>{}{second}{open}{tail}</w:p>", s.open_tag(&p, false), s.open_tag(&p, true)))]
    };
    Ok(apply(xml, s.whole(), edits))
}

/// 짝을 잃은 책갈피·메모 범위 표시. 지우는 자리에 남겨 둔다.
fn orphans(xml: &str) -> String {
    let Some(t) = Tree::parse(&format!("<x>{xml}</x>")).map(|t| t.nodes.iter().enumerate().skip(1).filter_map(|(i, _)| {
        let name = t.name(i);
        let (kind, start) = [("bookmark", "w:bookmarkStart", "w:bookmarkEnd"), ("comment", "w:commentRangeStart", "w:commentRangeEnd"), ("perm", "w:permStart", "w:permEnd")]
            .iter().find_map(|(k, a, b)| if name == *a { Some((*k, true)) } else { (name == *b).then_some((*k, false)) })?;
        Some((kind, start, t.attr(i, "w:id").unwrap_or_default(), t.outer(i).to_string()))
    }).collect::<Vec<_>>()) else { return String::new() };
    t.iter().filter(|m| !t.iter().any(|q| q.0 == m.0 && q.2 == m.2 && q.1 != m.1)).map(|m| m.3.as_str()).collect()
}

/// (n1, o1)부터 (n2, o2)까지 지운다. 두 문단이 같은 칸(본문)에 있으면 하나로 잇고, 아니면 글만 지운다.
/// → (고친 글, 커서를 둘 자리)
pub fn delete(xml: &str, (n1, o1): (usize, usize), (n2, o2): (usize, usize)) -> Result<(String, (usize, usize))> {
    let s = Story::read(xml)?;
    if n1 == n2 {
        let p = s.para(n1)?;
        return Ok((apply(xml, s.whole(), delete_edits(&s, &p, o1, o2)?), (n1, o1)));
    }
    let (a, b) = (s.para(n1)?, s.para(n2)?);
    if s.owner(n1) != s.owner(n2) {
        let mut edits = vec![];
        for n in n1..=n2 {
            let p = s.para(n)?;
            // 글 상자 안의 문단은 그 상자를 든 문단과 함께 지워진다
            let len = p.units.len();
            edits.extend(delete_edits(&s, &p, if n == n1 { o1 } else { 0 }, if n == n2 { o2 } else { len })?);
        }
        return Ok((apply(xml, s.whole(), edits), (n1, o1)));
    }
    let t = &s.tree;
    let (pa, pb) = (s.ppr(&a), s.ppr(&b));
    let between = &xml[t.nodes[a.id].end..t.nodes[b.id].start];
    if section_of(pa).is_some() || between.contains("<w:sectPr") { return Err(SECTION.into()) }
    let fields = |x: &str| x.matches("w:fldCharType=\"begin\"").count() as i64 - x.matches("w:fldCharType=\"end\"").count() as i64;
    if fields(between) != 0 || a.atoms.iter().chain(&b.atoms).any(|k| !k.whole) { return Err(super::para::Lock::Field.why().into()) }
    let head = apply(xml, s.body_start(&a)..t.nodes[a.id].close, delete_edits(&s, &a, o1, usize::MAX)?);
    let tail = apply(xml, s.body_start(&b)..t.nodes[b.id].close, delete_edits(&s, &b, 0, o2)?);
    // 빈 문단에서 이어지면 뒤 문단의 모양을 지킨다
    let ppr = if a.units.is_empty() || o1 == 0 && o2 < b.units.len() { pb.to_string() } else {
        with_props(pa, "w:pPr", PPR, &[("w:sectPr", section_of(pb))])
    };
    let new = format!("{}{ppr}{head}{}{tail}</w:p>", s.open_tag(&a, false), orphans(between));
    Ok((apply(xml, s.whole(), vec![(t.nodes[a.id].start..t.nodes[b.id].end, new)]), (n1, o1)))
}

/// 글자 o에서 글자 묶음을 둘로 나눈다(글과 글자 번호는 그대로)
fn split_run(xml: String, n: usize, o: usize) -> Result<String> {
    let s = Story::read(&xml)?;
    let p = s.para(n)?;
    let (Some(l), Some(r)) = (o.checked_sub(1).and_then(|i| p.units.get(i)), p.units.get(o)) else { drop(s); return Ok(xml) };
    let Some(run) = l.run.filter(|x| r.run == Some(*x)) else { drop(s); return Ok(xml) };
    // 윗주가 달린 글은 나누지 않고 통째로 바꾼다
    let ruby = |u: &super::para::Unit| s.tree.up(u.holder, "w:ruby");
    if ruby(l).is_some() && ruby(l) == ruby(r) { drop(s); return Ok(xml) }
    let top = s.tree.nodes[run].parent.unwrap();
    let (c, close, open) = unzip(&s, top, l.range.end);
    let mut edits: Vec<Edit> = preserve(&s, l.holder).into_iter().collect();
    edits.push((c..c, format!("{close}{open}")));
    let out = apply(&xml, s.whole(), edits);
    Ok(out)
}

/// 고른 글의 글자 속성을 바꾼다. `sets`는 (요소 이름, 새 요소). 문단 끝까지 고르면 문단 부호에도 준다.
pub fn format_runs(xml: &str, from: (usize, usize), to: (usize, usize), sets: &dyn Fn(&str) -> Vec<(&'static str, Option<String>)>) -> Result<String> {
    let mut x = xml.to_string();
    for (n, o) in [to, from] { x = split_run(x, n, o)? }
    let s = Story::read(&x)?;
    let t = &s.tree;
    let mut edits: Vec<Edit> = vec![];
    let mut change = |old: Option<Id>, at: usize| {
        let outer = old.map_or("", |r| t.outer(r));
        edits.push((old.map_or(at..at, |r| t.range(r)), with_props(outer, "w:rPr", RPR, &sets(outer))));
    };
    let mut marks = vec![];
    for n in from.0..=to.0 {
        if n > from.0 && s.nested(n, from.0) { continue }
        let p = s.para(n)?;
        let (a, b) = (if n == from.0 { from.1 } else { 0 }, if n == to.0 { to.1 } else { p.units.len() });
        let chosen: Vec<_> = p.units.iter().take(b).skip(a).filter(|u| u.kind != Kind::Note).collect();
        let mut runs: Vec<Id> = chosen.iter().filter_map(|u| u.run).collect();
        // 윗주가 달린 글은 안쪽 글자 묶음이 제 모양을 따로 가진다
        for r in chosen.iter().filter_map(|u| t.up(u.holder, "w:ruby")) {
            if let Some(base) = t.child(r, "w:rubyBase") { runs.extend(t.nodes[base].children.iter().copied().filter(|c| t.name(*c) == "w:r")) }
        }
        runs.sort_unstable();
        runs.dedup();
        for r in runs { change(t.child(r, "w:rPr"), t.nodes[r].open_end) }
        if n < to.0 || a == 0 && b >= p.units.len() { marks.push(p) }
    }
    for p in marks {
        let ppr = s.ppr(&p);
        let old = p.ppr.and_then(|k| t.child(k, "w:rPr")).map_or("", |r| t.outer(r));
        let mut new = with_props(old, "w:rPr", RPR, &sets(old));
        if new.is_empty() && old.is_empty() { continue }
        // 문단 부호에만 있는 표시(변경 추적)는 앞에 온다
        if let Some(k) = ["<w:ins ", "<w:del "].iter().find_map(|m| old.find(m)) { let _ = k; new = old.into() }
        put_ppr(&s, &p, with_props(ppr, "w:pPr", PPR, &[("w:rPr", (!new.is_empty()).then_some(new))]), &mut edits);
    }
    Ok(apply(&x, s.whole(), edits))
}

fn put_ppr(s: &Story, p: &Para, ppr: String, edits: &mut Vec<Edit>) {
    let n = &s.tree.nodes[p.id];
    if s.tree.is_empty_tag(p.id) {
        edits.push((n.start..n.end, format!("{}{ppr}</w:p>", s.open_tag(p, false))));
    } else {
        edits.push((p.ppr.map_or(n.open_end..n.open_end, |k| s.tree.range(k)), ppr));
    }
}

/// 문단 속성을 바꾼다
pub fn format_paras(xml: &str, from: usize, to: usize, sets: &dyn Fn(&str) -> Vec<(&'static str, Option<String>)>) -> Result<String> {
    let s = Story::read(xml)?;
    let mut edits = vec![];
    for n in from..=to {
        if n > from && s.nested(n, from) { continue }
        let p = s.para(n)?;
        let ppr = s.ppr(&p);
        put_ppr(&s, &p, with_props(ppr, "w:pPr", PPR, &sets(ppr)), &mut edits);
    }
    Ok(apply(xml, s.whole(), edits))
}

/// 여러 문단으로 된 글을 넣는다. → (고친 글, 커서를 둘 자리)
pub fn insert_text(xml: &str, n: usize, o: usize, text: &str, rpr: Option<&str>) -> Result<(String, (usize, usize))> {
    let lines: Vec<String> = text.replace("\r\n", "\n").split(['\n', '\r']).map(|l| l.chars().filter(|c| (*c as u32) >= 0x20 && !matches!(c, '\u{FFFE}' | '\u{FFFF}') || matches!(c, '\t' | '\u{b}' | '\u{c}')).collect()).collect();
    let len = |l: &str| l.chars().count();
    let put = |x: String, n: usize, o: usize, l: &str| if l.is_empty() { Ok(x) } else { insert(&x, n, o, l, rpr) };
    let first = put(xml.into(), n, o, &lines[0])?;
    let o = o + len(&lines[0]);
    if lines.len() == 1 { return Ok((first, (n, o))) }
    let x = split(&first, n, o, None)?;
    let s = Story::read(&x)?;
    let p = s.para(n)?;
    let r = rpr.map_or_else(|| s.rpr_at(&p, o), String::from);
    let ppr = with_props(s.ppr(&p), "w:pPr", PPR, &[("w:pageBreakBefore", None)]);
    let middle: String = lines[1..lines.len() - 1].iter().map(|l| if l.is_empty() { format!("<w:p>{ppr}</w:p>") } else { format!("<w:p>{ppr}<w:r>{r}{}</w:r></w:p>", text_elements(l)) }).collect();
    let end = s.tree.nodes[p.id].end;
    let x = apply(&x, s.whole(), vec![(end..end, middle)]);
    let m = Story::read(&x)?.first_after(end) + lines.len() - 2;
    let last = &lines[lines.len() - 1];
    Ok((put(x, m, 0, last)?, (m, len(last))))
}

/// 여러 곳의 글을 한꺼번에 바꾼다. list: (문단, 처음, 끝) — 겹치지 않아야 한다. 잠긴 글은 건너뛴다. → (고친 글, 바꾼 수)
pub fn replace(xml: &str, list: &[(usize, usize, usize)], text: &str) -> Result<(String, usize)> {
    let s = Story::read(xml)?;
    let mut edits = vec![];
    let mut count = 0;
    for &(n, a, b) in list {
        let p = s.para(n)?;
        if a >= b || b > p.units.len() || p.units[a..b].iter().any(|u| u.atom.is_some()) { continue }
        count += 1;
        if text.is_empty() { edits.extend(delete_edits(&s, &p, a, b)?); continue }
        let u = &p.units[a];
        if u.kind == Kind::Text {
            edits.extend(preserve(&s, u.holder));
            edits.push((u.range.clone(), text_xml(text)));
        } else {
            edits.push((u.range.clone(), text_elements(text)));
        }
        edits.extend(delete_edits(&s, &p, a + 1, b)?);
    }
    edits.sort_by_key(|e| (e.0.start, e.0.end));
    edits.dedup();
    Ok((apply(xml, s.whole(), edits), count))
}

/// 문단 자리에 블록(표)을 넣는다. 빈 문단이면 그 앞에, 아니면 그 자리에서 나누어 사이에. → (고친 글, 넣은 것의 첫 문단 번호)
pub fn insert_block(xml: &str, n: usize, o: usize, block: &str) -> Result<(String, usize)> {
    let s = Story::read(xml)?;
    let p = s.para(n)?;
    cut(&s, &p, o)?;
    let len = p.units.len();
    if o > 0 && o < len {
        let split = split(xml, n, o, None)?;
        return insert_block(&split, n + 1, 0, block);
    }
    let node = &s.tree.nodes[p.id];
    if o == 0 { return Ok((apply(xml, s.whole(), vec![(node.start..node.start, block.into())]), n)) }
    // 표 뒤에는 늘 문단이 있어야 한다
    let kids = &s.tree.nodes[node.parent.ok_or(BROKEN)?].children;
    let after = kids.iter().position(|k| *k == p.id).and_then(|i| kids.get(i + 1)).is_some_and(|k| s.tree.name(*k) == "w:p");
    // 문단 안(글 상자)의 문단 수만큼 번호가 밀린다
    let inner = s.paras.iter().skip(n + 1).take_while(|q| s.tree.nodes[**q].end < node.end).count();
    let tail = if after { "" } else { "<w:p/>" };
    Ok((apply(xml, s.whole(), vec![(node.end..node.end, format!("{block}{tail}"))]), n + 1 + inner))
}

#[cfg(test)]
mod tests {
    use super::*;

    const P: &str = "<w:body><w:p w14:paraId=\"1\"><w:pPr><w:jc w:val=\"center\"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>가나 다</w:t></w:r></w:p><w:p><w:r><w:t>라마</w:t></w:r></w:p></w:body>";
    fn texts(x: &str) -> Vec<String> {
        let s = Story::read(x).unwrap();
        (0..s.paras.len()).map(|n| s.para(n).unwrap().text()).collect()
    }

    #[test]
    fn types_into_the_run_it_follows() {
        let x = insert(P, 0, 2, "A & B\t끝", None).unwrap();
        assert_eq!(texts(&x), ["가나A & B\t끝 다", "라마"]);
        assert!(x.contains("<w:t xml:space=\"preserve\">가나A &amp; B</w:t><w:tab/><w:t xml:space=\"preserve\">끝 다</w:t>"), "{x}");
        // 고친 글자 묶음 밖은 그대로
        assert!(x.ends_with(&P[P.find("</w:r></w:p>").unwrap()..]));
        assert_eq!(insert("<w:p/>", 0, 0, "a", None).unwrap(), "<w:p><w:r><w:t xml:space=\"preserve\">a</w:t></w:r></w:p>");
        let x = insert("<w:p><w:pPr><w:rPr><w:i/></w:rPr></w:pPr></w:p>", 0, 0, "a", None).unwrap();
        assert_eq!(x, "<w:p><w:pPr><w:rPr><w:i/></w:rPr></w:pPr><w:r><w:rPr><w:i/></w:rPr><w:t xml:space=\"preserve\">a</w:t></w:r></w:p>");
    }

    #[test]
    fn splits_and_joins_back() {
        for o in 0..=4 {
            let x = split(P, 0, o, None).unwrap();
            let all = "가나 다".chars().collect::<Vec<_>>();
            assert_eq!(texts(&x), [all[..o].iter().collect::<String>(), all[o..].iter().collect(), "라마".into()], "{x}");
            assert_eq!(x.matches("w14:paraId").count(), 1);
            assert_eq!(x.matches("<w:jc").count(), 2);
            let (y, at) = delete(&x, (0, o), (1, 0)).unwrap();
            assert_eq!((texts(&y), at), (texts(P), (0, o)));
            assert_eq!(y.matches("<w:jc").count(), 1);
        }
        assert!(split(P, 0, 4, Some("Normal")).unwrap().contains("<w:p><w:pPr><w:pStyle w:val=\"Normal\"/></w:pPr></w:p>"));
    }

    #[test]
    fn keeps_section_breaks_where_they_were() {
        let x = "<w:body><w:p><w:pPr><w:sectPr/></w:pPr><w:r><w:t>ab</w:t></w:r></w:p><w:p/></w:body>";
        let y = split(x, 0, 1, None).unwrap();
        assert!(y.find("<w:sectPr").unwrap() > y.find("</w:p>").unwrap(), "{y}");
        assert_eq!(delete(x, (0, 2), (1, 0)).unwrap_err(), SECTION);
        assert!(delete(&y, (0, 1), (1, 0)).unwrap().0.contains("<w:pPr><w:sectPr/></w:pPr>"));
    }

    #[test]
    fn deletes_across_blocks_and_keeps_lonely_marks() {
        let x = "<w:body><w:p><w:r><w:t>ab</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:bookmarkStart w:id=\"3\"/><w:r><w:t>x</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:p><w:r><w:t>cd</w:t></w:r></w:p></w:body>";
        let (y, _) = delete(x, (0, 1), (2, 1)).unwrap();
        assert_eq!(texts(&y), ["ad"]);
        assert!(!y.contains("w:tbl") && y.contains("<w:bookmarkStart w:id=\"3\"/>"));
        // 칸이 다르면 글만 지운다
        let (y, _) = delete(x, (0, 1), (1, 1)).unwrap();
        assert_eq!(texts(&y), ["a", "", "cd"]);
    }

    #[test]
    fn fields_go_whole_or_not_at_all() {
        let x = "<w:p><w:r><w:t>a</w:t></w:r><w:fldSimple w:instr=\"PAGE\"><w:r><w:t>12</w:t></w:r></w:fldSimple><w:r><w:t>b</w:t></w:r></w:p>";
        assert!(delete(x, (0, 0), (0, 2)).is_err());
        assert!(insert(x, 0, 2, "q", None).is_err());
        assert_eq!(delete(x, (0, 1), (0, 3)).unwrap().0, "<w:p><w:r><w:t>a</w:t></w:r><w:r><w:t>b</w:t></w:r></w:p>");
        assert_eq!(texts(&insert(x, 0, 3, "q", None).unwrap()), ["a12qb"]);
        assert_eq!(texts(&insert(x, 0, 1, "q", None).unwrap()), ["aq12b"]);
    }

    #[test]
    fn formats_exactly_the_chosen_text_in_schema_order() {
        let set = |_: &str| vec![("w:sz", Some("<w:sz w:val=\"40\"/>".to_string())), ("w:i", Some("<w:i/>".to_string()))];
        let x = format_runs(P, (0, 1), (0, 2), &set).unwrap();
        assert_eq!(texts(&x), texts(P));
        assert_eq!(x.matches("<w:rPr><w:b/><w:i/><w:sz w:val=\"40\"/></w:rPr>").count(), 1, "{x}");
        assert_eq!(x.matches("<w:rPr><w:b/></w:rPr>").count(), 2);
        let y = format_runs(P, (0, 2), (1, 1), &set).unwrap();
        assert_eq!(texts(&y), texts(P));
        assert_eq!(y.matches("<w:sz w:val=\"40\"/>").count(), 3); // 글 둘과 첫 문단의 문단 부호
        let z = format_paras(P, 0, 1, &|_| vec![("w:keepNext", Some("<w:keepNext/>".into())), ("w:jc", None)]).unwrap();
        assert_eq!(z.matches("<w:pPr><w:keepNext/></w:pPr>").count(), 2);
    }

    #[test]
    fn formats_a_word_with_a_reading_above_it_as_one() {
        let ruby = "<w:r><w:ruby><w:rubyPr/><w:rt><w:r><w:t>a</w:t></w:r></w:rt><w:rubyBase><w:r><w:t>가나</w:t></w:r></w:rubyBase></w:ruby></w:r>";
        let x = format!("<w:body><w:p>{ruby}<w:r><w:t>다</w:t></w:r></w:p></w:body>");
        let y = format_runs(&x, (0, 1), (0, 3), &|_| vec![("w:b", Some("<w:b/>".into()))]).unwrap();
        assert_eq!(y.matches("<w:ruby>").count(), 1);
        assert!(y.contains("<w:rt><w:r><w:t>a</w:t></w:r></w:rt><w:rubyBase><w:r><w:rPr><w:b/></w:rPr><w:t>가나</w:t>"), "{y}");
        assert_eq!(texts(&y), texts(&x));
    }
    #[test]
    fn pastes_several_paragraphs() {
        let (x, at) = insert_text(P, 0, 2, "1\r\n2\n\n3", None).unwrap();
        assert_eq!((texts(&x), at), (["가나1", "2", "", "3 다", "라마"].map(String::from).to_vec(), (3, 1)));
        assert_eq!(x.matches("<w:rPr><w:b/></w:rPr>").count(), 3);
        assert_eq!(insert_text(P, 0, 4, "a\nb", None).unwrap().1, (1, 1));
    }

    #[test]
    fn replaces_many_places_at_once() {
        let (x, n) = replace(P, &[(0, 0, 2), (0, 3, 4), (1, 0, 2)], "x").unwrap();
        assert_eq!((texts(&x), n), (["x x", "x"].map(String::from).to_vec(), 3));
        assert_eq!(texts(&replace(P, &[(0, 1, 4)], "").unwrap().0), ["가", "라마"]);
    }

    #[test]
    fn finds_neighbours_without_a_table_between() {
        let s = Story::read("<b><w:p/><w:p><w:p/></w:p><w:tbl><w:p/></w:tbl><w:p/></b>").unwrap();
        assert_eq!((s.beside(0, false), s.beside(1, true), s.beside(1, false), s.beside(4, true), s.beside(0, true)), (Some(1), Some(0), None, None, None));
    }

    #[test]
    fn a_block_always_has_a_paragraph_after_it() {
        let t = "<w:tbl><w:p/></w:tbl>";
        assert_eq!(insert_block("<w:body><w:p/></w:body>", 0, 0, t).unwrap(), (format!("<w:body>{t}<w:p/></w:body>"), 0));
        let (x, n) = insert_block("<w:tc><w:p><w:r><w:t>ab</w:t></w:r></w:p></w:tc>", 0, 2, t).unwrap();
        assert!(x.ends_with(&format!("{t}<w:p/></w:tc>")) && n == 1, "{x}");
        assert_eq!(texts(&insert_block(P, 0, 1, t).unwrap().0), ["가", "", "나 다", "라마"]);
    }
}
