//! OPENDURU PATCH 0034: 사각형 말고도 도형 테두리 모양을 그린다.
//!
//! rdocx는 `rect`·`line` 말고는 도형 몸체를 그리지 않는다. 워드는 사용자 모양(`a:custGeom`의
//! a:pathLst)과 둥근 사각형·타원 같은 기본 모양을 그 모양대로 채우고 테두리를 긋는다.
//! 여기서는 ECMA-376(20.1.9 a:custGeom, 20.1.10.56 ST_ShapeType 기본 모양 정의)의 뜻대로
//! 도형 왼쪽 위를 원점으로 한 pt 단위 경로를 만든다.

use oxml_layout::{Color, FillRule, LineJoin, Paint, Path, PathCommand, PathElement, Point, Stroke};

/// OPENDURU PATCH 0081: 선 끝 모양(`a:headEnd`·`a:tailEnd`). 폭과 길이는 선 굵기의 배수.
#[derive(Debug, Clone, Copy, PartialEq)]
struct End {
    kind: EndKind,
    width: f64,
    length: f64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
enum EndKind {
    Triangle,
    Arrow,
    Stealth,
    Diamond,
    Oval,
}

/// 도형 테두리와 그 선의 모양.
#[derive(Debug, Clone)]
pub struct Outline {
    commands: Vec<PathCommand>,
    /// 점선의 마디. 선 굵기의 배수(ECMA-376 20.1.10.49 ST_PresetLineDashVal, 워드 PDF와 같음).
    dash: Option<Vec<f64>>,
    head: Option<End>,
    tail: Option<End>,
}

impl Outline {
    /// `origin`에 놓은 도형의 몸체·선·화살촉.
    pub fn paths(&self, origin: Point, fill: Option<Color>, stroke: Option<(Color, f64)>) -> Vec<PathElement> {
        let element = |commands: Vec<PathCommand>, fill: Option<Color>, stroke: Option<Stroke>| PathElement {
            path: Path { commands: moved(&commands, origin), fill_rule: FillRule::NonZero },
            fill: fill.map(Paint::Solid),
            stroke,
        };
        let mut out = Vec::new();
        let Some((color, width)) = stroke else {
            if fill.is_some() {
                out.push(element(self.commands.clone(), fill, None));
            }
            return out;
        };
        let mut line = Stroke::new(Paint::Solid(color), width);
        line.dash = self.dash.as_ref().map(|dash| dash.iter().map(|part| part * width).collect());
        let open = !self.commands.iter().any(|c| matches!(c, PathCommand::Close));
        if open {
            line.join = LineJoin::Round;
        }
        let mut points = Vec::new();
        if open && (self.head.is_some() || self.tail.is_some()) {
            points = flattened(&self.commands);
        }
        if points.len() < 2 {
            out.push(element(self.commands.clone(), fill, Some(line)));
            return out;
        }
        if fill.is_some() {
            out.push(element(self.commands.clone(), fill, None));
        }
        let mut ends = Vec::new();
        for end in [self.tail, self.head] {
            if let Some(end) = end {
                ends.extend(end_paths(end, &mut points, color, width));
            }
            points.reverse();
        }
        out.push(element(polyline(&points), None, Some(line)));
        out.extend(ends.into_iter().map(|(commands, fill, stroke)| element(commands, fill, stroke)));
        out
    }
}

pub(crate) fn moved(commands: &[PathCommand], origin: Point) -> Vec<PathCommand> {
    let m = |p: &Point| pt(p.x + origin.x, p.y + origin.y);
    commands
        .iter()
        .map(|c| match c {
            PathCommand::MoveTo(p) => PathCommand::MoveTo(m(p)),
            PathCommand::LineTo(p) => PathCommand::LineTo(m(p)),
            PathCommand::CurveTo { c1, c2, to } => PathCommand::CurveTo { c1: m(c1), c2: m(c2), to: m(to) },
            PathCommand::Close => PathCommand::Close,
        })
        .collect()
}

fn polyline(points: &[Point]) -> Vec<PathCommand> {
    points
        .iter()
        .enumerate()
        .map(|(i, p)| if i == 0 { PathCommand::MoveTo(*p) } else { PathCommand::LineTo(*p) })
        .collect()
}

/// 이어진 선 하나를 꺾은선으로. 선이 둘 이상이면 빈 값(화살촉을 붙이지 않음).
fn flattened(commands: &[PathCommand]) -> Vec<Point> {
    let mut out: Vec<Point> = Vec::new();
    for c in commands {
        match c {
            PathCommand::MoveTo(p) if out.is_empty() => out.push(*p),
            PathCommand::LineTo(p) => out.push(*p),
            PathCommand::CurveTo { c1, c2, to } => {
                let Some(from) = out.last().copied() else { return Vec::new() };
                for i in 1..=24 {
                    let t = f64::from(i) / 24.0;
                    let u = 1.0 - t;
                    let at = |a: f64, b: f64, c: f64, d: f64| {
                        u * u * u * a + 3.0 * u * u * t * b + 3.0 * u * t * t * c + t * t * t * d
                    };
                    out.push(pt(at(from.x, c1.x, c2.x, to.x), at(from.y, c1.y, c2.y, to.y)));
                }
            }
            _ => return Vec::new(),
        }
    }
    out.dedup_by(|a, b| (a.x - b.x).hypot(a.y - b.y) < 1e-6);
    out
}

/// 꺾은선 끝에서 `distance`만큼 거슬러 간 점과, 그 점까지 남는 점의 수.
fn back_from_end(points: &[Point], distance: f64) -> (Point, usize) {
    let mut left = distance;
    for i in (1..points.len()).rev() {
        let (a, b) = (points[i - 1], points[i]);
        let long = (a.x - b.x).hypot(a.y - b.y);
        if long >= left {
            let k = left / long.max(1e-9);
            return (pt(b.x + (a.x - b.x) * k, b.y + (a.y - b.y) * k), i);
        }
        left -= long;
    }
    (points[0], 1)
}

/// 꺾은선 끝에 다는 화살촉. 선이 화살촉 앞으로 나오지 않게 `points`의 끝을 줄인다.
/// 크기는 워드 PDF로 쟀다: 굵기 2pt까지는 2pt로 보고, 세모는 그 배수, 열린 화살은 30도로 벌린 두 획.
fn end_paths(
    end: End,
    points: &mut Vec<Point>,
    color: Color,
    width: f64,
) -> Vec<(Vec<PathCommand>, Option<Color>, Option<Stroke>)> {
    let unit = width.max(2.0);
    let (long, half) = (end.length * unit, end.width * unit / 2.0);
    let tip = points[points.len() - 1];
    let (base, _) = back_from_end(points, long);
    let far = (tip.x - base.x).hypot(tip.y - base.y).max(1e-9);
    let (dx, dy) = ((tip.x - base.x) / far, (tip.y - base.y) / far);
    // 끝점에서 뒤로 b, 옆으로 s만큼 떨어진 점
    let at = |b: f64, s: f64| pt(tip.x - dx * b - dy * s, tip.y - dy * b + dx * s);
    let closed = |p: Vec<Point>| {
        let mut c = polyline(&p);
        c.push(PathCommand::Close);
        c
    };
    let mut shorten = |by: f64| {
        let (cut, keep) = back_from_end(points, by);
        points.truncate(keep);
        points.push(cut);
    };
    match end.kind {
        EndKind::Triangle => {
            shorten(long * 0.8);
            vec![(closed(vec![at(long, half), at(0.0, 0.0), at(long, -half)]), Some(color), None)]
        }
        EndKind::Stealth => {
            shorten(long * 0.6);
            let notch = at(long * 2.0 / 3.0, 0.0);
            vec![(closed(vec![at(long, half), at(0.0, 0.0), at(long, -half), notch]), Some(color), None)]
        }
        EndKind::Diamond => vec![(
            closed(vec![at(-long / 2.0, 0.0), at(0.0, half), at(long / 2.0, 0.0), at(0.0, -half)]),
            Some(color),
            None,
        )],
        EndKind::Oval => {
            let mut c = vec![PathCommand::MoveTo(pt(tip.x + long / 2.0, tip.y))];
            arc(&mut c, tip.x, tip.y, long / 2.0, half, 0.0, 2.0 * std::f64::consts::PI);
            c.push(PathCommand::Close);
            vec![(c, Some(color), None)]
        }
        EndKind::Arrow => {
            shorten(width);
            let (long, half) = ((end.length + 0.5) * unit * 0.866, (end.width + 0.5) * unit / 2.0);
            let mut stroke = Stroke::new(Paint::Solid(color), width);
            stroke.cap = oxml_layout::LineCap::Round;
            let barbs = polyline(&[at(width + long, half), at(width, 0.0), at(width + long, -half)]);
            vec![(barbs, None, Some(stroke))]
        }
    }
}

/// 도형 선(`a:ln`)의 점선과 양 끝.
fn line_look(sp: &str) -> (Option<Vec<f64>>, Option<End>, Option<End>) {
    let Some(k) = sp.find("<a:ln") else { return (None, None, None) };
    let ln = &sp[k..];
    let ln = &ln[..ln.find("</a:ln>").unwrap_or_else(|| ln.find('>').unwrap_or(ln.len()))];
    let tag = |name: &str| ln.find(name).map(|k| &ln[k..k + ln[k..].find('>').unwrap_or(ln.len() - k)]);
    let dash = tag("<a:prstDash").and_then(|t| attr(t, "val")).and_then(|v| {
        Some(match v {
            "dot" => vec![1.0, 3.0],
            "dash" => vec![4.0, 3.0],
            "lgDash" => vec![8.0, 3.0],
            "dashDot" => vec![4.0, 3.0, 1.0, 3.0],
            "lgDashDot" => vec![8.0, 3.0, 1.0, 3.0],
            "lgDashDotDot" => vec![8.0, 3.0, 1.0, 3.0, 1.0, 3.0],
            "sysDot" => vec![1.0, 1.0],
            "sysDash" => vec![3.0, 1.0],
            "sysDashDot" => vec![3.0, 1.0, 1.0, 1.0],
            "sysDashDotDot" => vec![3.0, 1.0, 1.0, 1.0, 1.0, 1.0],
            _ => return None,
        })
    });
    let end = |name: &str| {
        let t = tag(name)?;
        let kind = match attr(t, "type")? {
            "triangle" => EndKind::Triangle,
            "arrow" => EndKind::Arrow,
            "stealth" => EndKind::Stealth,
            "diamond" => EndKind::Diamond,
            "oval" => EndKind::Oval,
            _ => return None,
        };
        let size = |name: &str| match attr(t, name) {
            Some("sm") => 2.0,
            Some("lg") => 5.0,
            _ => 3.0,
        };
        Some(End { kind, width: size("w"), length: size("len") })
    };
    (dash, end("<a:headEnd"), end("<a:tailEnd"))
}

fn attr<'a>(tag: &'a str, name: &str) -> Option<&'a str> {
    let key = format!(" {name}=\"");
    let s = tag.find(&key)? + key.len();
    let e = tag[s..].find('"')? + s;
    Some(&tag[s..e])
}

fn num(tag: &str, name: &str) -> Option<f64> {
    attr(tag, name)?.parse().ok()
}

/// 도형 원문(anchor XML)에서 테두리 경로. 점선 없는 사각형이나 모르는 모양이면 None.
pub fn outline(raw: &[u8], width: f64, height: f64) -> Option<Outline> {
    let text = std::str::from_utf8(raw).ok()?;
    let sp = text.find(":spPr").map(|k| &text[k..])?;
    let sp = &sp[..sp[1..].find(":spPr>").map_or(sp.len(), |e| e + 1)];
    let (dash, head, tail) = line_look(sp);
    let mut path = outline_unflipped(sp, width, height).or_else(|| {
        let rect = dash.is_some() && sp.contains("prst=\"rect\"");
        rect.then(|| {
            let mut c = polyline(&[pt(0.0, 0.0), pt(width, 0.0), pt(width, height), pt(0.0, height)]);
            c.push(PathCommand::Close);
            c
        })
    })?;
    // 뒤집기(a:xfrm flipH/flipV)는 도형 상자 안에서 거울상으로.
    if let Some(k) = sp.find("<a:xfrm") {
        let e = sp[k..].find('>').map_or(sp.len(), |j| k + j);
        let tag = &sp[k..e];
        let fh = matches!(attr(tag, "flipH"), Some("1") | Some("true"));
        let fv = matches!(attr(tag, "flipV"), Some("1") | Some("true"));
        if fh || fv {
            let f = |p: &mut Point| {
                if fh { p.x = width - p.x; }
                if fv { p.y = height - p.y; }
            };
            for c in &mut path {
                match c {
                    PathCommand::MoveTo(p) | PathCommand::LineTo(p) => f(p),
                    PathCommand::CurveTo { c1, c2, to } => { f(c1); f(c2); f(to); }
                    PathCommand::Close => {}
                }
            }
        }
    }
    Some(Outline { commands: path, dash, head, tail })
}

fn outline_unflipped(sp: &str, width: f64, height: f64) -> Option<Vec<PathCommand>> {
    if let Some(k) = sp.find("<a:custGeom") {
        return cust_geom(&sp[k..], width, height);
    }
    let k = sp.find("<a:prstGeom")?;
    let tag_end = sp[k..].find('>')? + k;
    let prst = attr(&sp[k..tag_end], "prst")?;
    let adj = |name: &str, default: f64| -> f64 {
        let key = format!("name=\"{name}\" fmla=\"val ");
        sp.find(&key)
            .and_then(|p| {
                let s = p + key.len();
                let e = sp[s..].find('"')? + s;
                sp[s..e].trim().parse::<f64>().ok()
            })
            .unwrap_or(default)
    };
    preset(prst, width, height, &adj)
}

fn pt(x: f64, y: f64) -> Point {
    Point { x, y }
}

/// 타원 호를 3차 곡선으로(중심 cx,cy, 반지름 rx,ry, 시작각 a0, 회전각 sweep, 라디안).
fn arc(cmds: &mut Vec<PathCommand>, cx: f64, cy: f64, rx: f64, ry: f64, a0: f64, sweep: f64) {
    let n = (sweep.abs() / (std::f64::consts::FRAC_PI_2)).ceil().max(1.0) as usize;
    let step = sweep / n as f64;
    let k = 4.0 / 3.0 * (step / 4.0).tan();
    let mut a = a0;
    for _ in 0..n {
        let b = a + step;
        let (ca, sa, cb, sb) = (a.cos(), a.sin(), b.cos(), b.sin());
        cmds.push(PathCommand::CurveTo {
            c1: pt(cx + rx * (ca - k * sa), cy + ry * (sa + k * ca)),
            c2: pt(cx + rx * (cb + k * sb), cy + ry * (sb - k * cb)),
            to: pt(cx + rx * cb, cy + ry * sb),
        });
        a = b;
    }
}

fn preset(prst: &str, w: f64, h: f64, adj: &dyn Fn(&str, f64) -> f64) -> Option<Vec<PathCommand>> {
    use std::f64::consts::PI;
    let mut c = Vec::new();
    let ss = w.min(h);
    // OPENDURU PATCH 0081: 선과 연결선(ECMA-376 presetShapeDefinitions).
    let part = |name: &str| adj(name, 50000.0) / 100000.0;
    let line = |p: &[(f64, f64)]| Some(polyline(&p.iter().map(|&(x, y)| pt(x, y)).collect::<Vec<_>>()));
    let curves = |p: &[(f64, f64)]| {
        let mut c = vec![PathCommand::MoveTo(pt(0.0, 0.0))];
        for q in p.chunks_exact(3) {
            c.push(PathCommand::CurveTo { c1: pt(q[0].0, q[0].1), c2: pt(q[1].0, q[1].1), to: pt(q[2].0, q[2].1) });
        }
        Some(c)
    };
    match prst {
        "line" | "straightConnector1" => return line(&[(0.0, 0.0), (w, h)]),
        "bentConnector2" => return line(&[(0.0, 0.0), (w, 0.0), (w, h)]),
        "bentConnector3" => {
            let x = w * part("adj1");
            return line(&[(0.0, 0.0), (x, 0.0), (x, h), (w, h)]);
        }
        "bentConnector4" => {
            let (x, y) = (w * part("adj1"), h * part("adj2"));
            return line(&[(0.0, 0.0), (x, 0.0), (x, y), (w, y), (w, h)]);
        }
        "bentConnector5" => {
            let (x, y, z) = (w * part("adj1"), h * part("adj2"), w * part("adj3"));
            return line(&[(0.0, 0.0), (x, 0.0), (x, y), (z, y), (z, h), (w, h)]);
        }
        "curvedConnector2" => return curves(&[(w / 2.0, 0.0), (w, h / 2.0), (w, h)]),
        "curvedConnector3" => {
            let x = w * part("adj1");
            return curves(&[
                (x / 2.0, 0.0), (x, h / 4.0), (x, h / 2.0),
                (x, h * 0.75), ((w + x) / 2.0, h), (w, h),
            ]);
        }
        "curvedConnector4" => {
            let (x, y) = (w * part("adj1"), h * part("adj2"));
            let m = (w + x) / 2.0;
            return curves(&[
                (x / 2.0, 0.0), (x, y / 4.0), (x, y / 2.0),
                (x, y * 0.75), ((x + m) / 2.0, y), (m, y),
                ((m + w) / 2.0, y), (w, (h + y) / 2.0), (w, h),
            ]);
        }
        "curvedConnector5" => {
            let (x, y, z) = (w * part("adj1"), h * part("adj2"), w * part("adj3"));
            let (m, n) = ((x + z) / 2.0, (h + y) / 2.0);
            return curves(&[
                (x / 2.0, 0.0), (x, y / 4.0), (x, y / 2.0),
                (x, y * 0.75), ((x + m) / 2.0, y), (m, y),
                ((z + m) / 2.0, y), (z, (n + y) / 2.0), (z, n),
                (z, (n + h) / 2.0), ((z + w) / 2.0, h), (w, h),
            ]);
        }
        "ellipse" | "flowChartConnector" => {
            c.push(PathCommand::MoveTo(pt(w, h / 2.0)));
            arc(&mut c, w / 2.0, h / 2.0, w / 2.0, h / 2.0, 0.0, 2.0 * PI);
            c.push(PathCommand::Close);
        }
        "roundRect" | "flowChartAlternateProcess" => {
            let r = (ss * adj("adj", 16667.0) / 100000.0).clamp(0.0, ss / 2.0);
            c.push(PathCommand::MoveTo(pt(r, 0.0)));
            c.push(PathCommand::LineTo(pt(w - r, 0.0)));
            arc(&mut c, w - r, r, r, r, -PI / 2.0, PI / 2.0);
            c.push(PathCommand::LineTo(pt(w, h - r)));
            arc(&mut c, w - r, h - r, r, r, 0.0, PI / 2.0);
            c.push(PathCommand::LineTo(pt(r, h)));
            arc(&mut c, r, h - r, r, r, PI / 2.0, PI / 2.0);
            c.push(PathCommand::LineTo(pt(0.0, r)));
            arc(&mut c, r, r, r, r, PI, PI / 2.0);
            c.push(PathCommand::Close);
        }
        "triangle" | "flowChartExtract" => {
            let a = adj("adj", 50000.0) / 100000.0;
            c.extend([
                PathCommand::MoveTo(pt(w * a, 0.0)),
                PathCommand::LineTo(pt(w, h)),
                PathCommand::LineTo(pt(0.0, h)),
                PathCommand::Close,
            ]);
        }
        "rtTriangle" => c.extend([
            PathCommand::MoveTo(pt(0.0, 0.0)),
            PathCommand::LineTo(pt(w, h)),
            PathCommand::LineTo(pt(0.0, h)),
            PathCommand::Close,
        ]),
        "diamond" | "flowChartDecision" => c.extend([
            PathCommand::MoveTo(pt(w / 2.0, 0.0)),
            PathCommand::LineTo(pt(w, h / 2.0)),
            PathCommand::LineTo(pt(w / 2.0, h)),
            PathCommand::LineTo(pt(0.0, h / 2.0)),
            PathCommand::Close,
        ]),
        "parallelogram" => {
            let x = ss * adj("adj", 25000.0) / 100000.0;
            c.extend([
                PathCommand::MoveTo(pt(x, 0.0)),
                PathCommand::LineTo(pt(w, 0.0)),
                PathCommand::LineTo(pt(w - x, h)),
                PathCommand::LineTo(pt(0.0, h)),
                PathCommand::Close,
            ]);
        }
        _ => return None,
    }
    Some(c)
}

fn cust_geom(geom: &str, w: f64, h: f64) -> Option<Vec<PathCommand>> {
    let end = geom.find("</a:custGeom>").unwrap_or(geom.len());
    let geom = &geom[..end];
    let mut cmds = Vec::new();
    let mut rest = geom;
    while let Some(k) = rest.find("<a:path ").or_else(|| rest.find("<a:path>")) {
        let tag_end = rest[k..].find('>')? + k;
        let tag = &rest[k..=tag_end];
        let body_end = if tag.ends_with("/>") { tag_end + 1 } else { rest[k..].find("</a:path>").map_or(rest.len(), |e| k + e) };
        let body = &rest[tag_end + 1..body_end.max(tag_end + 1)];
        rest = &rest[body_end..];
        if attr(tag, "fill") == Some("none") && attr(tag, "stroke") == Some("0") {
            continue;
        }
        let pw = num(tag, "w").filter(|v| *v > 0.0).unwrap_or(w * 12700.0);
        let ph = num(tag, "h").filter(|v| *v > 0.0).unwrap_or(h * 12700.0);
        let (sx, sy) = (w / pw, h / ph);
        let mut cur = pt(0.0, 0.0);
        let mut b = body;
        loop {
            let Some(k) = b.find('<') else { break };
            b = &b[k..];
            let pts = |el: &str| -> Vec<Point> {
                let mut v = Vec::new();
                let mut r = el;
                while let Some(p) = r.find("<a:pt ") {
                    let e = r[p..].find('>').map_or(r.len(), |j| p + j);
                    let t = &r[p..e];
                    if let (Some(x), Some(y)) = (num(t, "x"), num(t, "y")) {
                        v.push(pt(x * sx, y * sy));
                    }
                    r = &r[e..];
                }
                v
            };
            let close_of = |name: &str| -> usize {
                b.find(&format!("</a:{name}>")).map_or_else(|| b.find('>').map_or(b.len(), |e| e + 1), |e| e + name.len() + 5)
            };
            if b.starts_with("<a:moveTo") {
                let e = close_of("moveTo");
                if let Some(p) = pts(&b[..e]).first() {
                    cmds.push(PathCommand::MoveTo(*p));
                    cur = *p;
                }
                b = &b[e..];
            } else if b.starts_with("<a:lnTo") {
                let e = close_of("lnTo");
                if let Some(p) = pts(&b[..e]).first() {
                    cmds.push(PathCommand::LineTo(*p));
                    cur = *p;
                }
                b = &b[e..];
            } else if b.starts_with("<a:cubicBezTo") {
                let e = close_of("cubicBezTo");
                let v = pts(&b[..e]);
                if v.len() == 3 {
                    cmds.push(PathCommand::CurveTo { c1: v[0], c2: v[1], to: v[2] });
                    cur = v[2];
                }
                b = &b[e..];
            } else if b.starts_with("<a:quadBezTo") {
                let e = close_of("quadBezTo");
                let v = pts(&b[..e]);
                if v.len() == 2 {
                    let c1 = pt(cur.x + 2.0 / 3.0 * (v[0].x - cur.x), cur.y + 2.0 / 3.0 * (v[0].y - cur.y));
                    let c2 = pt(v[1].x + 2.0 / 3.0 * (v[0].x - v[1].x), v[1].y + 2.0 / 3.0 * (v[0].y - v[1].y));
                    cmds.push(PathCommand::CurveTo { c1, c2, to: v[1] });
                    cur = v[1];
                }
                b = &b[e..];
            } else if b.starts_with("<a:arcTo") {
                let e = b.find('>').map_or(b.len(), |j| j + 1);
                let t = &b[..e];
                if let (Some(wr), Some(hr), Some(st), Some(sw)) = (num(t, "wR"), num(t, "hR"), num(t, "stAng"), num(t, "swAng")) {
                    let (rx, ry) = (wr * sx, hr * sy);
                    let a0 = (st / 60000.0).to_radians();
                    let sweep = (sw / 60000.0).to_radians();
                    let cx = cur.x - rx * a0.cos();
                    let cy = cur.y - ry * a0.sin();
                    arc(&mut cmds, cx, cy, rx, ry, a0, sweep);
                    let a1 = a0 + sweep;
                    cur = pt(cx + rx * a1.cos(), cy + ry * a1.sin());
                }
                b = &b[e..];
            } else if b.starts_with("<a:close") {
                cmds.push(PathCommand::Close);
                b = &b[b.find('>').map_or(b.len(), |j| j + 1)..];
            } else {
                b = &b[b.find('>').map_or(b.len(), |j| j + 1)..];
            }
        }
    }
    (!cmds.is_empty()).then_some(cmds)
}

#[cfg(test)]
mod tests {
    #[test]
    fn custom_path_scales_to_the_shape() {
        let raw = br#"<wps:spPr><a:custGeom><a:pathLst><a:path w="100" h="50"><a:moveTo><a:pt x="0" y="0"/></a:moveTo><a:lnTo><a:pt x="100" y="50"/></a:lnTo><a:close/></a:path></a:pathLst></a:custGeom></wps:spPr>"#;
        let p = super::outline(raw, 200.0, 100.0).unwrap();
        assert_eq!(p.commands.len(), 3);
        assert!(matches!(p.commands[1], oxml_layout::PathCommand::LineTo(q) if (q.x - 200.0).abs() < 1e-9 && (q.y - 100.0).abs() < 1e-9));
        let raw = br#"<wps:spPr><a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom></wps:spPr>"#;
        assert!(super::outline(raw, 10.0, 10.0).is_some());
        let raw = br#"<wps:spPr><a:prstGeom prst="rect"/></wps:spPr>"#;
        assert!(super::outline(raw, 10.0, 10.0).is_none());
    }

    fn black() -> oxml_layout::Color {
        oxml_layout::Color::from_hex("000000")
    }

    #[test]
    fn a_line_end_has_the_size_word_gives_it() {
        // 워드 PDF: 굵기 1pt는 2pt로 보아 세모가 6x6, 3pt는 9x9
        for (width, long) in [(1.0, 6.0), (3.0, 9.0)] {
            let raw = br#"<wps:spPr><a:prstGeom prst="straightConnector1"/><a:ln><a:tailEnd type="triangle"/></a:ln></wps:spPr>"#;
            let o = super::outline(raw, 100.0, 0.0).unwrap();
            let p = o.paths(oxml_layout::Point { x: 10.0, y: 5.0 }, None, Some((black(), width)));
            assert_eq!(p.len(), 2);
            let oxml_layout::PathCommand::LineTo(end) = p[0].path.commands[1] else { panic!() };
            assert!(end.x < 110.0 - long / 2.0);
            let oxml_layout::PathCommand::MoveTo(back) = p[1].path.commands[0] else { panic!() };
            assert!((back.x - (110.0 - long)).abs() < 1e-9 && (back.y - 5.0).abs() - long / 2.0 < 1e-9);
        }
    }

    #[test]
    fn dashes_follow_the_width_and_a_plain_line_has_none() {
        let raw = br#"<wps:spPr><a:prstGeom prst="rect"/><a:ln><a:prstDash val="dash"/></a:ln></wps:spPr>"#;
        let p = super::outline(raw, 10.0, 10.0).unwrap().paths(oxml_layout::Point { x: 0.0, y: 0.0 }, None, Some((black(), 2.0)));
        assert_eq!(p[0].stroke.as_ref().unwrap().dash, Some(vec![8.0, 6.0]));
        let raw = br#"<wps:spPr><a:prstGeom prst="line"/><a:ln><a:prstDash val="solid"/></a:ln></wps:spPr>"#;
        let p = super::outline(raw, 10.0, 10.0).unwrap().paths(oxml_layout::Point { x: 0.0, y: 0.0 }, None, Some((black(), 2.0)));
        assert_eq!(p[0].stroke.as_ref().unwrap().dash, None);
    }
}
