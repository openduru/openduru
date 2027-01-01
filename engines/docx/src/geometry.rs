//! 쪽 배치 결과에서 커서와 고르기에 쓸 줄 자리를 뽑는다.
use crate::edit::para::{align, Kind, Unit};
use oxml_layout::Transform;
use oxml_layout::{PageFrame, PositionedElement};
use serde_json::{json, Value};
use std::rc::Rc;

/// 배치가 끼워 둔 줄 표시(OPENDURU PATCH 0104)와 표 칸 표시(0105)
const MARK: u32 = u32::MAX;
const CELL: u32 = u32::MAX - 1;

struct Run {
    node: u32,
    start: usize,
    /// 글자마다 왼쪽 자리, 마지막은 오른쪽 끝
    xs: Vec<f64>,
    size: f64,
}
const TAB: u8 = 0;
const OBJECT: u8 = 1;
/// 쪽 번호와 각주 번호처럼 원본 글자가 없는 글
const MADE: u8 = 2;

pub struct RawLine {
    top: f64,
    height: f64,
    base: f64,
    left: f64,
    runs: Vec<Run>,
    /// 탭(TAB), 개체(OBJECT), 저절로 채워진 글(MADE): 왼쪽, 폭
    extras: Vec<(u8, f64, f64)>,
}
impl RawLine {
    pub fn node(&self) -> Option<u32> { self.runs.first().map(|r| r.node) }
}

/// 표의 칸 하나가 놓인 자리와, 그 뒤에 처음 그린 줄의 차례
pub struct RawCell {
    next: usize,
    pub rect: [f64; 4],
}

/// 문단 번호, 글자 처음, 위, 높이, 기준선, 글자 크기, 글자 자리들, 글, 개체들(글자 번호, 왼쪽, 위, 폭, 높이)
pub struct Line {
    pub para: u32,
    pub start: usize,
    top: f64,
    height: f64,
    base: f64,
    size: f64,
    pub xs: Vec<f64>,
    text: String,
    pub objects: Vec<(usize, f64, f64, f64, f64)>,
}
impl Line {
    pub fn top(&self) -> f64 { self.top }
    pub fn end(&self) -> usize { self.start + self.xs.len() - 1 }
    pub fn json(&self) -> Value {
        let r = |v: f64| (v * 100.0).round() / 100.0;
        json!([self.para, self.start, r(self.top), r(self.height), r(self.base), r(self.size), self.xs.iter().map(|x| r(*x)).collect::<Vec<_>>(), self.text,
            self.objects.iter().map(|o| json!([o.0, r(o.1), r(o.2), r(o.3), r(o.4)])).collect::<Vec<_>>()])
    }
}

fn is_mark(e: &PositionedElement) -> bool {
    matches!(e, PositionedElement::Text(r) if r.glyph_ids.is_empty() && r.font_size == 0.0)
}

/// 쪽의 줄과 표 칸들(그린 차례대로)
pub fn raw_lines(page: &PageFrame) -> (Vec<RawLine>, Vec<RawCell>) {
    fn walk(list: &[PositionedElement], t: Transform, held: &mut (Vec<Run>, Vec<(u8, f64, f64)>), out: &mut Vec<RawLine>, cells: &mut Vec<RawCell>) {
        let x = |v: f64, y: f64| t.a * v + t.c * y + t.e;
        let y = |v: f64, y: f64| t.b * v + t.d * y + t.f;
        for e in list {
            match e {
                PositionedElement::Text(r) if r.font_id.0 == CELL => {
                    let (a, b) = ((x(r.origin.x, r.origin.y), y(r.origin.x, r.origin.y)), (x(r.origin.x + r.advances[0], r.origin.y + r.advances[1]), y(r.origin.x + r.advances[0], r.origin.y + r.advances[1])));
                    cells.push(RawCell { next: out.len(), rect: [a.0.min(b.0), a.1.min(b.1), (a.0 - b.0).abs(), (a.1 - b.1).abs()] });
                }
                PositionedElement::Text(r) if r.font_id.0 == MARK => {
                    let a = &r.advances;
                    let mut extras: Vec<_> = a[4..].chunks_exact(3).map(|c| (if c[0] == 2.0 { OBJECT } else { TAB }, x(c[1], a[0]), c[2] * t.a.abs())).collect();
                    extras.append(&mut held.1);
                    extras.sort_by(|a, b| a.1.total_cmp(&b.1));
                    out.push(RawLine {
                        top: y(a[2], a[0]), height: a[1] * t.d.abs().max(t.b.abs()), base: y(a[2], r.origin.y), left: x(r.origin.x, a[0]),
                        runs: std::mem::take(&mut held.0),
                        extras,
                    });
                }
                PositionedElement::Text(r) => {
                    let Some(s) = r.source else {
                        if r.field_kind.is_some() || r.field_source.is_some() || r.note.is_some() { held.1.push((MADE, x(r.origin.x, r.origin.y), r.advances.iter().sum::<f64>() * t.a.abs())) }
                        continue
                    };
                    let chars = (s.char_end - s.char_start) as usize;
                    let mut at = r.origin.x;
                    let mut edges = vec![at];
                    for a in &r.advances { at += a; edges.push(at) }
                    // 글자 수와 그림 수가 다르면(합자 등) 고르게 나눈다
                    if edges.len() != chars + 1 { edges = (0..=chars).map(|k| r.origin.x + (at - r.origin.x) * k as f64 / chars.max(1) as f64).collect() }
                    held.0.push(Run { node: s.node.get(), start: s.char_start as usize, xs: edges.into_iter().map(|v| x(v, r.origin.y)).collect(), size: r.font_size * t.d.abs().max(t.b.abs()) });
                }
                PositionedElement::MultilingualText(r) => {
                    let Some(s) = r.source else {
                        if r.field_kind.is_some() || r.field_source.is_some() || r.note.is_some() { held.1.push((MADE, x(r.origin.x, r.origin.y), r.x_advances.iter().sum::<f64>() * t.a.abs())) }
                        continue
                    };
                    let chars = (s.char_end - s.char_start) as usize;
                    let mut width = vec![0.0; chars];
                    let base = r.clusters.iter().map(|c| c.char_start).min().unwrap_or(0);
                    for c in &r.clusters {
                        let w: f64 = r.x_advances.get(c.glyph_start as usize..c.glyph_end as usize).map_or(0.0, |a| a.iter().sum());
                        let n = (c.char_end - c.char_start).max(1) as f64;
                        for k in c.char_start - base..c.char_end - base { if let Some(x) = width.get_mut(k as usize) { *x = w / n } }
                    }
                    if r.bidi_level % 2 == 1 { width.reverse() }
                    let mut at = r.origin.x;
                    let mut edges = vec![at];
                    for w in width { at += w; edges.push(at) }
                    if r.bidi_level % 2 == 1 { edges.reverse() }
                    held.0.push(Run { node: s.node.get(), start: s.char_start as usize, xs: edges.into_iter().map(|v| x(v, r.origin.y)).collect(), size: r.font_size * t.d.abs().max(t.b.abs()) });
                }
                PositionedElement::Group(g) => {
                    // 글 상자는 제 줄들을 가지고, 윗주처럼 줄 안에 든 묶음의 글은 바깥 줄에 붙는다
                    let mut own = (vec![], vec![]);
                    walk(&g.children, g.transform.then(t), &mut own, out, cells);
                    held.0.append(&mut own.0);
                    held.1.append(&mut own.1);
                }
                PositionedElement::MarkedContent { children, .. } => walk(children, t, held, out, cells),
                _ => {}
            }
        }
    }
    let (mut out, mut cells) = (vec![], vec![]);
    walk(&page.elements, Transform::IDENTITY, &mut (vec![], vec![]), &mut out, &mut cells);
    (out, cells)
}

/// 쪽에 그린 그림들의 자리와 내용 번호
pub fn images(page: &PageFrame) -> Vec<([f64; 4], u64)> {
    fn walk(list: &[PositionedElement], t: Transform, out: &mut Vec<([f64; 4], u64)>) {
        for e in list {
            match e {
                PositionedElement::Image { rect, media_id, .. } => {
                    let p = |x: f64, y: f64| (t.a * x + t.c * y + t.e, t.b * x + t.d * y + t.f);
                    let (a, b) = (p(rect.x, rect.y), p(rect.x + rect.width, rect.y + rect.height));
                    out.push(([a.0.min(b.0), a.1.min(b.1), (a.0 - b.0).abs(), (a.1 - b.1).abs()], media_id.0));
                }
                PositionedElement::Group(g) => walk(&g.children, g.transform.then(t), out),
                PositionedElement::MarkedContent { children, .. } => walk(children, t, out),
                _ => {}
            }
        }
    }
    let mut out = vec![];
    walk(&page.elements, Transform::IDENTITY, &mut out);
    out
}

/// 칸마다 그 안의 첫 문단과, 그 문단에서 몇 번 밖으로 나간 칸인가. 이 쪽에 글이 없는 칸은 뺀다.
pub fn cells(raw: &(Vec<RawLine>, Vec<RawCell>)) -> Vec<(u32, usize, [f64; 4])> {
    let (lines, cells) = raw;
    let holds = |c: &RawCell| lines.get(c.next).is_some_and(|l| {
        let [x, y, w, h] = c.rect;
        l.left >= x - 1.0 && l.left <= x + w + 1.0 && l.top >= y - 1.0 && l.top <= y + h + 1.0
    });
    let mut out = vec![];
    for (i, c) in cells.iter().enumerate().filter(|c| holds(c.1)) {
        let Some(node) = lines[c.next].node() else { continue };
        out.push((node, cells[i + 1..].iter().take_while(|d| d.next == c.next).filter(|d| holds(d)).count(), c.rect));
    }
    out
}

/// 그릴 때 쓸, 줄 표시를 걷어 낸 쪽
pub fn without_marks(page: &PageFrame) -> PageFrame {
    fn clean(list: &mut Vec<PositionedElement>) {
        list.retain(|e| !is_mark(e));
        for e in list {
            match e {
                PositionedElement::Group(g) => clean(&mut g.children),
                PositionedElement::MarkedContent { children, .. } => clean(children),
                _ => {}
            }
        }
    }
    let mut page = page.clone();
    clean(&mut page.elements);
    page
}

/// 두 쪽이 똑같이 보이는가. 문단 번호나 문서 짜임 번호처럼 보이지 않는 값은 견주지 않는다.
/// `fonts`는 배치마다 글꼴 번호가 가리키는 글꼴(번호는 배치마다 다시 매겨진다).
pub fn same_look(a: &PageFrame, b: &PageFrame, fonts: (&[u64], &[u64])) -> bool {
    fn same(a: &[PositionedElement], b: &[PositionedElement], fonts: (&[u64], &[u64])) -> bool {
        let font = |x: oxml_layout::FontId, y: oxml_layout::FontId| fonts.0.get(x.0 as usize) == fonts.1.get(y.0 as usize);
        let (mut a, mut b) = (a.iter().filter(|e| !is_mark(e)), b.iter().filter(|e| !is_mark(e)));
        loop {
            let ok = match (a.next(), b.next()) {
                (None, None) => return true,
                (Some(PositionedElement::Text(x)), Some(PositionedElement::Text(y))) => {
                    x.origin == y.origin && x.glyph_ids == y.glyph_ids && font(x.font_id, y.font_id) && x.font_size == y.font_size && x.color == y.color
                        && x.bold == y.bold && x.italic == y.italic && x.advances == y.advances
                }
                (Some(PositionedElement::MultilingualText(x)), Some(PositionedElement::MultilingualText(y))) => {
                    x.origin == y.origin && x.glyph_ids == y.glyph_ids && font(x.font_id, y.font_id) && x.font_size == y.font_size && x.color == y.color
                        && x.bold == y.bold && x.italic == y.italic && x.x_advances == y.x_advances && x.x_offsets == y.x_offsets && x.y_offsets == y.y_offsets
                }
                (Some(PositionedElement::Group(x)), Some(PositionedElement::Group(y))) => {
                    x.transform == y.transform && x.clip == y.clip && x.opacity == y.opacity && x.effects == y.effects && same(&x.children, &y.children, fonts)
                }
                (Some(PositionedElement::MarkedContent { children: x, .. }), Some(PositionedElement::MarkedContent { children: y, .. })) => same(x, y, fonts),
                (Some(x), Some(y)) => x == y,
                _ => false,
            };
            if !ok { return false }
        }
    }
    a.width == b.width && a.height == b.height && a.background == b.background && same(&a.elements, &b.elements, fonts)
}

/// 문단 하나의 글자들과 엔진이 센 글자 번호의 짝
pub struct ParaUnits {
    pub para: u32,
    units: Vec<Unit>,
    map: Vec<usize>,
    /// 그림 높이(pt): 글자 번호 → 높이
    heights: Vec<(usize, f64)>,
}
impl ParaUnits {
    pub fn new(para: u32, units: Vec<Unit>, engine: &str, heights: Vec<(usize, f64)>) -> Self {
        let map = align(engine, &units);
        Self { para, units, map, heights }
    }
}

/// 줄마다 어느 글자들이 어디 놓였는지 푼다
pub fn lines(raw: &[RawLine], find: &dyn Fn(u32) -> Option<Rc<ParaUnits>>) -> Vec<Line> {
    let mut out: Vec<Line> = vec![];
    for l in raw {
        let Some(p) = l.node().and_then(find) else { continue };
        let (n, units) = (p.units.len(), &p.units);
        let at = |k: usize| p.map.get(k).copied().unwrap_or(n);
        // 글자 번호 → (왼쪽, 오른쪽)
        let mut spots: Vec<(usize, f64, f64)> = vec![];
        for r in &l.runs {
            for (k, w) in r.xs.windows(2).enumerate() {
                let u = at(r.start + k);
                if u < n { spots.push((u, w[0], w[1])) }
            }
        }
        let first = spots.iter().map(|s| s.0).min();
        // 저절로 채워진 글 하나가 차지하는 글자들
        let made = |k: usize| -> Option<std::ops::Range<usize>> {
            let u = units.get(k)?;
            if u.kind == Kind::Note { return Some(k..k + 1) }
            let a = u.atom.filter(|_| !spots.iter().any(|s| s.0 == k))?;
            let from = (0..k).rev().take_while(|i| units[*i].atom == Some(a)).last().unwrap_or(k);
            Some(from..from + units[from..].iter().take_while(|u| u.atom == Some(a)).count())
        };
        let before: Vec<u8> = l.extras.iter().map_while(|e| spots.first().is_none_or(|s| e.1 < s.1 + 0.01).then_some(e.0)).collect();
        // 글보다 앞에 있는 탭·그림
        let mut start = first.unwrap_or_else(|| l.runs.first().map_or(n, |r| at(r.start)));
        let solid = |u: &Unit| matches!(u.kind, Kind::Tab | Kind::Object | Kind::Other);
        if first.is_some() {
            for e in before.iter().rev() {
                if start == 0 { break }
                match made(start - 1) { Some(r) if *e == MADE => start = r.start, None if solid(&units[start - 1]) => start -= 1, _ => {} }
            }
        }
        if units[..start.min(n)].iter().all(|u| u.kind == Kind::Object) { start = 0 }
        let last = spots.iter().map(|s| s.0 + 1).max().unwrap_or(start);
        let mut end = last;
        // 글 사이에 든 것은 이미 셌으니 글 뒤의 것만 센다
        let right = spots.iter().map(|s| s.2).fold(f64::MIN, f64::max);
        let (mut rest, mut marks) = (0, 0);
        for e in l.extras.iter().filter(|e| first.is_none() || e.1 > right - 0.01) { if e.0 == MADE { marks += 1 } else { rest += 1 } }
        while end < n {
            if let Some(r) = made(end).filter(|_| marks > 0) { end = r.end; marks -= 1 }
            else if made(end).is_none() && solid(&units[end]) && (rest > 0 || units[end].kind != Kind::Tab) { end += 1; rest = usize::saturating_sub(rest, 1) }
            else { break }
        }
        if end < n && units[end..].iter().all(|u| matches!(u.kind, Kind::Object | Kind::Break)) { end = n }
        // 줄을 끝낸 줄 바꿈은 그 줄에 든다
        if end < n && units[end].kind == Kind::Break { end += 1 }
        // 앞줄에서 이어진 같은 문단이면 앞줄의 끝을 이 줄의 처음에 맞춘다
        if let Some(prev) = out.last_mut().filter(|q| q.para == p.para && q.start <= start && q.start < start.max(1)) {
            let right = *prev.xs.last().unwrap();
            prev.xs.truncate((start - prev.start + 1).max(1));
            prev.xs.resize(start - prev.start + 1, right);
            prev.text = units[prev.start..start].iter().map(|u| u.ch).collect();
        }
        let mut extras = l.extras.iter();
        let mut x = l.left;
        let mut xs = Vec::with_capacity(end - start + 1);
        let mut objects = vec![];
        let mut fill = (0.0, 0.0);
        for u in start..end {
            let drawn = spots.iter().filter(|s| s.0 == u).fold(None, |m: Option<(f64, f64)>, s| Some(m.map_or((s.1, s.2), |m| (m.0.min(s.1), m.1.max(s.2)))));
            let mut spot = drawn;
            let group = if spot.is_none() { made(u) } else { None };
            if let Some(r) = group {
                if u == r.start || u == start {
                    let mut look = extras.clone();
                    fill = (0.0, 0.0);
                    if let Some(e) = look.find(|e| e.0 == MADE) { extras = look; fill = (e.1, e.2 / r.len() as f64) }
                }
                if fill.1 > 0.0 { let k = (u - r.start) as f64; spot = Some((fill.0 + fill.1 * k, fill.0 + fill.1 * (k + 1.0))) }
            } else if spot.is_none() && solid(&units[u]) {
                let want = if units[u].kind == Kind::Tab { TAB } else { OBJECT };
                let mut look = extras.clone();
                if let Some(e) = look.find(|e| e.0 == want) {
                    extras = look;
                    spot = Some((e.1, e.1 + e.2));
                    if let Some(h) = p.heights.iter().find(|h| h.0 == u) { objects.push((u, e.1, l.base - h.1, e.2, h.1)) }
                }
            }
            let (a, b) = spot.unwrap_or((x, x));
            if u == start { x = a }
            xs.push(if xs.is_empty() { a } else { x.max(a) });
            x = b;
        }
        xs.push(x);
        let size = l.runs.iter().map(|r| r.size).fold(0.0, f64::max);
        out.push(Line {
            para: p.para, start, top: l.top, height: l.height, base: l.base, size: if size > 0.0 { size } else { (l.height * 0.6).min(12.0) }, xs,
            text: units[start..end].iter().map(|u| u.ch).collect(), objects,
        });
    }
    out
}
