//! 문단을 글자 단위로 읽는다. 글자마다 원본 XML의 자리를 알고 있어, 커서 자리(문단 번호, 글자 번호)를 고칠 곳으로 바꿀 수 있다.
use super::tree::{entity, Id, Tree};
use std::ops::Range;

/// 고칠 수 없는 글
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Lock {
    Field,
    Control,
    Revision,
    Math,
    Ruby,
}
impl Lock {
    pub fn why(self) -> &'static str {
        match self {
            Lock::Field => "쪽 번호·차례·링크처럼 워드가 저절로 채우는 글은 아직 고칠 수 없어요.",
            Lock::Control => "양식 칸(콘텐츠 컨트롤) 안의 글은 아직 고칠 수 없어요.",
            Lock::Revision => "변경 추적이 남아 있는 글은 아직 고칠 수 없어요. 워드에서 변경 내용을 먼저 적용해 주세요.",
            Lock::Math => "수식은 아직 고칠 수 없어요.",
            Lock::Ruby => "윗주가 달린 글은 아직 고칠 수 없어요.",
        }
    }
}

/// 함께 지우거나 함께 두어야 하는 덩어리(필드 하나, 양식 칸 하나 등)
#[derive(Debug, Clone)]
pub struct Atom {
    pub lock: Lock,
    pub range: Range<usize>,
    /// 이 문단 안에서 시작하고 끝난다
    pub whole: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Text,
    Tab,
    Break,
    /// 그림·도형
    Object,
    /// 각주·미주 번호
    Note,
    Other,
}

/// 커서가 하나씩 건너는 글자
#[derive(Debug, Clone)]
pub struct Unit {
    pub ch: char,
    pub range: Range<usize>,
    pub kind: Kind,
    /// 든 `<w:r>`. 수식처럼 글자 묶음이 아니면 None
    pub run: Option<Id>,
    /// `<w:t>`나 `<w:tab/>` 같은 요소
    pub holder: Id,
    pub atom: Option<usize>,
}

pub struct Para {
    pub id: Id,
    pub ppr: Option<Id>,
    pub units: Vec<Unit>,
    pub atoms: Vec<Atom>,
}

pub const OBJECT: char = '\u{FFFC}';

/// 문단이 시작할 때 이미 열려 있는 필드의 수(차례처럼 여러 문단에 걸친 필드)
pub fn open_fields(tree: &Tree, paras: &[Id]) -> Vec<usize> {
    let mut depth = 0usize;
    let mut out = Vec::with_capacity(paras.len());
    let mut next = 0;
    for id in 0..tree.nodes.len() {
        if paras.get(next) == Some(&id) {
            out.push(depth);
            next += 1;
        }
        if tree.name(id) == "w:fldChar" {
            match tree.attr(id, "w:fldCharType").as_deref() {
                Some("begin") => depth += 1,
                Some("end") => depth = depth.saturating_sub(1),
                _ => {}
            }
        }
    }
    out
}

impl Para {
    pub fn read(tree: &Tree, id: Id, open: usize) -> Self {
        let mut p = Para { id, ppr: tree.child(id, "w:pPr"), units: vec![], atoms: vec![] };
        let mut field = Fields { depth: open, atom: None, here: false };
        let boxed = tree.up(id, "w:sdt").is_some();
        if open > 0 || boxed {
            p.atoms.push(Atom { lock: if boxed { Lock::Control } else { Lock::Field }, range: tree.nodes[id].open_end..tree.nodes[id].close, whole: false });
            field.atom = Some(0);
        }
        for c in &tree.nodes[id].children { p.walk(tree, *c, boxed.then_some(0), &mut field) }
        p
    }

    fn walk(&mut self, tree: &Tree, id: Id, atom: Option<usize>, field: &mut Fields) {
        let mut inside = |p: &mut Self, lock: Lock, from: Id| {
            let a = atom.unwrap_or_else(|| {
                p.atoms.push(Atom { lock, range: tree.range(id), whole: true });
                p.atoms.len() - 1
            });
            for c in &tree.nodes[from].children { p.walk(tree, *c, Some(a), field) }
        };
        match tree.name(id) {
            "w:r" => self.run(tree, id, atom, field),
            "w:hyperlink" | "w:smartTag" | "w:customXml" | "w:dir" | "w:bdo" => {
                for c in &tree.nodes[id].children { self.walk(tree, *c, atom, field) }
            }
            "w:sdt" => if let Some(c) = tree.child(id, "w:sdtContent") { inside(self, Lock::Control, c) },
            "w:fldSimple" => inside(self, Lock::Field, id),
            "w:ins" | "w:moveTo" | "w:del" | "w:moveFrom" => inside(self, Lock::Revision, id),
            "m:oMath" | "m:oMathPara" => {
                self.atoms.push(Atom { lock: Lock::Math, range: tree.range(id), whole: true });
                let atom = Some(self.atoms.len() - 1);
                self.units.push(Unit { ch: OBJECT, range: tree.range(id), kind: Kind::Other, run: None, holder: id, atom });
            }
            _ => {}
        }
    }

    fn run(&mut self, tree: &Tree, run: Id, atom: Option<usize>, field: &mut Fields) {
        // 지운 글은 보이지 않는다
        if tree.nodes[run].parent.is_some_and(|p| matches!(tree.name(p), "w:del" | "w:moveFrom")) { return }
        for c in tree.nodes[run].children.iter().copied() {
            let name = tree.name(c);
            if name == "w:fldChar" {
                match tree.attr(c, "w:fldCharType").as_deref() {
                    Some("begin") => {
                        field.depth += 1;
                        if field.atom.is_none() {
                            self.atoms.push(Atom { lock: Lock::Field, range: tree.nodes[run].start..tree.nodes[self.id].close, whole: false });
                            field.atom = Some(self.atoms.len() - 1);
                            field.here = true;
                        }
                    }
                    Some("end") => {
                        field.depth = field.depth.saturating_sub(1);
                        if field.depth == 0 {
                            if let Some(a) = field.atom.take() {
                                self.atoms[a].whole = field.here;
                                self.atoms[a].range.end = tree.nodes[run].end;
                            }
                        }
                    }
                    _ => {}
                }
                continue;
            }
            let atom = atom.or(field.atom);
            let mut one = |ch: char, kind: Kind| self.units.push(Unit { ch, range: tree.range(c), kind, run: Some(run), holder: c, atom });
            match name {
                "w:t" => {
                    let (mut at, text) = (tree.nodes[c].open_end, tree.inner(c));
                    let mut rest = text;
                    while let Some(ch) = rest.chars().next() {
                        let (ch, n) = (ch == '&').then(|| entity(rest)).flatten().unwrap_or((ch, ch.len_utf8()));
                        self.units.push(Unit { ch, range: at..at + n, kind: Kind::Text, run: Some(run), holder: c, atom });
                        at += n;
                        rest = &rest[n..];
                    }
                }
                "w:tab" | "w:ptab" => one('\t', Kind::Tab),
                "w:br" | "w:cr" => one('\n', Kind::Break),
                "w:noBreakHyphen" => one('\u{2011}', Kind::Other),
                "w:softHyphen" => one('\u{ad}', Kind::Other),
                "w:sym" => one(OBJECT, Kind::Other),
                "w:drawing" | "w:pict" | "w:object" | "mc:AlternateContent" => one(OBJECT, Kind::Object),
                "w:footnoteReference" | "w:endnoteReference" => one(OBJECT, Kind::Note),
                "w:ruby" => {
                    self.atoms.push(Atom { lock: Lock::Ruby, range: tree.range(run), whole: true });
                    let a = Some(atom.unwrap_or(self.atoms.len() - 1));
                    if let Some(base) = tree.child(c, "w:rubyBase") {
                        let first = self.units.len();
                        for r in tree.nodes[base].children.iter().copied().filter(|r| tree.name(*r) == "w:r") { self.run(tree, r, a, &mut Fields { depth: 0, atom: None, here: false }) }
                        for u in &mut self.units[first..] { u.run = Some(run) }
                    }
                }
                _ => {}
            }
        }
    }

    pub fn text(&self) -> String {
        self.units.iter().map(|u| u.ch).collect()
    }
}

struct Fields {
    depth: usize,
    atom: Option<usize>,
    /// 지금 열린 필드가 이 문단에서 시작했다
    here: bool,
}

/// 엔진이 센 글자 번호 → 이 문단의 글자 번호. 엔진은 그림을 세지 않고 필드 값·대문자 등이 다를 수 있어 나란히 놓고 맞춘다.
pub fn align(engine: &str, units: &[Unit]) -> Vec<usize> {
    let e: Vec<char> = engine.chars().collect();
    let same = |i: usize, j: usize| e[i] == units[j].ch || e[i].to_lowercase().eq(units[j].ch.to_lowercase());
    let (mut i, mut j) = (0, 0);
    let mut out = Vec::with_capacity(e.len() + 1);
    while i < e.len() {
        if j < units.len() && same(i, j) {
            out.push(j);
            i += 1;
            j += 1;
            continue;
        }
        if j < units.len() && units[j].ch == OBJECT {
            j += 1;
            continue;
        }
        // 가장 가까이에서 다시 맞는 곳
        let mut found = None;
        'near: for d in 1..200usize {
            for a in 0..=d {
                let b = d - a;
                if i + a < e.len() && j + b < units.len() && (0..3).all(|k| i + a + k >= e.len() || j + b + k >= units.len() || same(i + a + k, j + b + k)) {
                    found = Some((a, b));
                    break 'near;
                }
            }
        }
        let Some((a, b)) = found else { break };
        out.extend(std::iter::repeat_n(j, a));
        i += a;
        j += b;
    }
    out.resize(e.len(), j.min(units.len()));
    // 끝: 남은 그림까지 지나간 자리
    out.push(if i >= e.len() && units[j.min(units.len())..].iter().all(|u| u.ch == OBJECT) { j } else { units.len() });
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(x: &str) -> (Vec<(char, bool)>, Vec<(Lock, bool, String)>) {
        let t = Tree::parse(x).unwrap();
        let ids: Vec<Id> = t.named("w:p").collect();
        let open = open_fields(&t, &ids);
        let k = ids.len() - 1;
        let p = Para::read(&t, ids[k], open[k]);
        (p.units.iter().map(|u| (u.ch, u.atom.is_some())).collect(), p.atoms.iter().map(|a| (a.lock, a.whole, x[a.range.clone()].to_string())).collect())
    }

    #[test]
    fn reads_text_tabs_pictures_and_fields() {
        let f = |t| format!("<w:r><w:fldChar w:fldCharType=\"{t}\"/></w:r>");
        let field = format!("{}<w:r><w:instrText>PAGE</w:instrText></w:r>{}<w:r><w:t>3</w:t></w:r>{}", f("begin"), f("separate"), f("end"));
        let (u, a) = read(&format!("<w:p><w:pPr/><w:r><w:t>a&amp;</w:t><w:tab/><w:drawing><w:p/></w:drawing></w:r>{field}<w:r><w:t>b</w:t></w:r></w:p>").replace("<w:p/>", ""));
        assert_eq!(u, [('a', false), ('&', false), ('\t', false), (OBJECT, false), ('3', true), ('b', false)]);
        assert_eq!(a, [(Lock::Field, true, field)]);
    }

    #[test]
    fn a_field_over_several_paragraphs_is_not_whole() {
        let (u, a) = read("<w:body><w:p><w:r><w:fldChar w:fldCharType=\"begin\"/></w:r></w:p><w:p><w:r><w:t>x</w:t></w:r><w:r><w:fldChar w:fldCharType=\"end\"/></w:r><w:r><w:t>y</w:t></w:r></w:p></w:body>");
        assert_eq!(u, [('x', true), ('y', false)]);
        assert!(!a[0].1);
    }

    #[test]
    fn hides_deleted_text_and_locks_revisions() {
        let (u, a) = read("<w:p><w:del><w:r><w:delText>no</w:delText></w:r></w:del><w:ins><w:r><w:t>i</w:t></w:r></w:ins><m:oMath/></w:p>");
        assert_eq!(u, [('i', true), (OBJECT, true)]);
        assert_eq!(a.iter().map(|x| x.0).collect::<Vec<_>>(), [Lock::Revision, Lock::Revision, Lock::Math]);
    }

    #[test]
    fn lines_up_engine_text_with_units() {
        let t = Tree::parse("<w:p><w:r><w:drawing/><w:t>ab</w:t><w:drawing/><w:t>cd</w:t></w:r></w:p>").unwrap();
        let p = Para::read(&t, 0, 0);
        assert_eq!(align("ABcd", &p.units), [1, 2, 4, 5, 6]);
        assert_eq!(align("ab12cd", &p.units), [1, 2, 4, 4, 4, 5, 6]);
        assert_eq!(align("", &p.units[..1]), [0]);
    }
}
