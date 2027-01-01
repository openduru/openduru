//! 옛 VML 도형·글 상자·묶음·워드아트를 DrawingML 도형으로 바꾸기(OPENDURU PATCH 0061·0062).
//!
//! 워드 2007 호환 문서는 도형을 `<w:pict>` 안의 VML로만 적는다. rdocx는 본문의 VML을 읽지 않아
//! 글 상자째 사라지므로, 읽기 전에 같은 뜻의 DrawingML(`wps:wsp`)로 바꿔 둔다.
//! 규칙은 공개 규격(ECMA-376 4부 VML)의 뜻 그대로다.
//! - 모양: 도형 틀(v:shapetype)의 path·수식(v:formulas)·조절값(adj)을 풀어 a:custGeom으로
//! - 채움·선: 기본값은 흰 채움, 검은 0.75pt 선
//! - 묶음: coordorigin·coordsize로 자식 자리를 펴서 낱개로(엔진은 묶음을 그리지 않는다)
//! - 세로 글: 상자만 그리고, 글은 90도 돌린 투명한 글 상자로 겹친다
//! - 워드아트(v:textpath): 글자 윤곽을 모양으로. 줄은 글꼴의 줄 높이로 쌓아 가운데로 맞추고,
//!   먹이 닿는 자리 전체를 도형 상자에 꽉 채운다(워드 PDF에서 잰 규칙)

use crate::fx::element_end;
use crate::vml::{attr, length_pt, style_map, Placement};
use std::collections::HashMap;

/// 글자 윤곽을 주는 함수: (글꼴 이름, 굵게, 기울임, 글) → 윤곽(y는 아래로, 임의의 단위)
pub type Outliner<'a> = dyn Fn(&str, bool, bool, &str) -> Option<Vec<Seg>> + 'a;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Seg {
    Move(f64, f64),
    Line(f64, f64),
    Curve(f64, f64, f64, f64, f64, f64),
    Close,
}

const EMU: f64 = 12700.0;
const WPS: &str = "http://schemas.microsoft.com/office/word/2010/wordprocessingShape";

#[derive(Default, Clone)]
struct ShapeType {
    tag: String,
    formulas: Vec<String>,
}

/// 문서에 적힌 도형 틀. 뒤쪽 도형이 앞에서 정의한 틀을 부른다.
pub struct Types(HashMap<String, ShapeType>);

impl Types {
    pub fn collect(xml: &str) -> Self {
        let mut map = HashMap::new();
        let mut i = 0;
        while let Some(s) = xml[i..].find("<v:shapetype ").map(|k| k + i) {
            let Some(e) = element_end(xml, s, "v:shapetype") else { break };
            let block = &xml[s..e];
            let tag = open_tag(block).to_string();
            if let Some(id) = attr(&tag, "id") {
                map.insert(id.to_string(), ShapeType { formulas: formulas(block), tag: tag.clone() });
            }
            i = e;
        }
        Self(map)
    }
}

fn formulas(block: &str) -> Vec<String> {
    block.split("<v:f ").skip(1).filter_map(|f| attr(&format!(" {f}"), "eqn").map(str::to_string)).collect()
}

fn open_tag(block: &str) -> &str {
    &block[..block.find('>').map_or(block.len(), |e| e + 1)]
}

/// 자식 요소들(이름, 원문). 글·주석은 건너뛴다.
fn children(inner: &str) -> Vec<(&str, &str)> {
    let mut out = vec![];
    let mut i = 0;
    while let Some(s) = inner[i..].find('<').map(|k| k + i) {
        let name_end = inner[s + 1..].find([' ', '>', '/']).map_or(inner.len(), |k| k + s + 1);
        let name = &inner[s + 1..name_end];
        if name.is_empty() || name.starts_with(['!', '?']) {
            i = s + 1;
            continue;
        }
        let Some(e) = element_end(inner, s, name) else { break };
        out.push((name, &inner[s..e]));
        i = e;
    }
    out
}

fn inner(block: &str) -> &str {
    let open = open_tag(block);
    if open.ends_with("/>") { return ""; }
    &block[open.len()..block.rfind("</").unwrap_or(block.len()).max(open.len())]
}

struct Shape<'a> {
    name: &'a str,
    tag: &'a str,
    body: Vec<(&'a str, &'a str)>,
    style: Vec<(String, String)>,
    kind: Option<&'a ShapeType>,
}

impl<'a> Shape<'a> {
    fn new(name: &'a str, block: &'a str, types: &'a Types) -> Self {
        let tag = open_tag(block);
        let kind = attr(tag, "type").and_then(|t| types.0.get(t.trim_start_matches('#')));
        Self { name, tag, body: children(inner(block)), style: style_map(attr(tag, "style").unwrap_or("")), kind }
    }
    /// 도형에 적힌 값, 없으면 틀의 값
    fn get(&self, name: &str) -> Option<&str> {
        attr(self.tag, name).or_else(|| self.kind.and_then(|k| attr(&k.tag, name)))
    }
    fn css(&self, name: &str) -> Option<&str> {
        self.style.iter().find(|(n, _)| n == name).map(|(_, v)| v.as_str())
    }
    fn child(&self, name: &str) -> Option<&'a str> {
        self.body.iter().find(|(n, _)| *n == name).map(|(_, b)| *b)
    }
}

fn on(v: Option<&str>, default: bool) -> bool {
    v.map_or(default, |v| !matches!(v, "f" | "false" | "0"))
}

/// VML 색 → RRGGBB. `#ff0000 [3213]`처럼 뒤에 붙는 것은 버린다.
fn color(v: &str) -> Option<String> {
    let v = v.split_whitespace().next()?;
    if let Some(h) = v.strip_prefix('#') {
        let h: String = if h.len() == 3 { h.chars().flat_map(|c| [c, c]).collect() } else { h.to_string() };
        return (h.len() == 6 && h.bytes().all(|b| b.is_ascii_hexdigit())).then(|| h.to_uppercase());
    }
    Some(match v.to_ascii_lowercase().as_str() {
        "black" | "windowtext" => "000000",
        "white" | "window" => "FFFFFF",
        "red" => "FF0000",
        "green" => "008000",
        "blue" => "0000FF",
        "yellow" => "FFFF00",
        "gray" => "808080",
        "silver" => "C0C0C0",
        "maroon" => "800000",
        "olive" => "808000",
        "lime" => "00FF00",
        "aqua" => "00FFFF",
        "teal" => "008080",
        "navy" => "000080",
        "fuchsia" => "FF00FF",
        "purple" => "800080",
        _ => return None,
    }.to_string())
}

/// `v:stroke`의 점선(`dashstyle`)과 양 끝(`startarrow`·`endarrow`)을 DrawingML로(OPENDURU PATCH 0081).
fn line_look(tag: &str) -> String {
    let dash = match attr(tag, "dashstyle").map(|v| v.trim().to_ascii_lowercase()).as_deref() {
        Some("shortdot" | "1 1") => "sysDot",
        Some("shortdash" | "3 1") => "sysDash",
        Some("shortdashdot") => "sysDashDot",
        Some("shortdashdotdot") => "sysDashDotDot",
        Some("dot") => "dot",
        Some("dash") => "dash",
        Some("longdash") => "lgDash",
        Some("dashdot") => "dashDot",
        Some("longdashdot") => "lgDashDot",
        Some("longdashdotdot") => "lgDashDotDot",
        _ => "",
    };
    let mut out = String::new();
    if !dash.is_empty() {
        out += &format!(r#"<a:prstDash val="{dash}"/>"#);
    }
    for (name, side) in [("headEnd", "start"), ("tailEnd", "end")] {
        let kind = match attr(tag, &format!("{side}arrow")) {
            Some("block") => "triangle",
            Some("classic") => "stealth",
            Some("open") => "arrow",
            Some("diamond") => "diamond",
            Some("oval") => "oval",
            _ => continue,
        };
        let size = |key: &str, small: &str, large: &str| match attr(tag, &format!("{side}arrow{key}")) {
            Some(v) if v == small => "sm",
            Some(v) if v == large => "lg",
            _ => "med",
        };
        out += &format!(
            r#"<a:{name} type="{kind}" w="{}" len="{}"/>"#,
            size("width", "narrow", "wide"),
            size("length", "short", "long")
        );
    }
    out
}

fn paint(s: &Shape) -> (String, String) {
    let fill_el = s.child("v:fill").map(open_tag);
    let filled = on(s.get("filled"), true) && on(fill_el.and_then(|t| attr(t, "on")), true) && s.name != "v:line"
        && fill_el.and_then(|t| attr(t, "opacity")).is_none_or(|o| !matches!(o, "0" | "0f" | "0%"));
    let fill = if filled {
        let c = s.get("fillcolor").or_else(|| fill_el.and_then(|t| attr(t, "color"))).and_then(color).unwrap_or_else(|| "FFFFFF".into());
        format!(r#"<a:solidFill><a:srgbClr val="{c}"/></a:solidFill>"#)
    } else {
        "<a:noFill/>".into()
    };
    let line_el = s.child("v:stroke").map(open_tag);
    let stroked = on(s.get("stroked"), true) && on(line_el.and_then(|t| attr(t, "on")), true);
    let line = if stroked {
        let c = s.get("strokecolor").or_else(|| line_el.and_then(|t| attr(t, "color"))).and_then(color).unwrap_or_else(|| "000000".into());
        let w = s.get("strokeweight").or_else(|| line_el.and_then(|t| attr(t, "weight"))).and_then(length_pt).unwrap_or(0.75);
        let look = line_el.map(line_look).unwrap_or_default();
        format!(r#"<a:ln w="{}"><a:solidFill><a:srgbClr val="{c}"/></a:solidFill>{look}</a:ln>"#, (w * EMU).round() as i64)
    } else {
        "<a:ln><a:noFill/></a:ln>".into()
    };
    (fill, line)
}

// ---------------------------------------------------------------- 모양

fn pair(v: Option<&str>, default: (f64, f64)) -> (f64, f64) {
    let Some(v) = v else { return default };
    let mut it = v.split([',', ' ']).filter(|t| !t.is_empty()).map(|t| t.parse::<f64>().ok());
    match (it.next().flatten(), it.next().flatten()) {
        (Some(a), Some(b)) => (a, b),
        _ => default,
    }
}

fn eval(eqns: &[String], adj: &[f64], (w, h): (f64, f64)) -> Option<Vec<f64>> {
    let mut out: Vec<f64> = vec![];
    for eqn in eqns {
        let mut parts = eqn.split_whitespace();
        let op = parts.next()?;
        let mut v = [0.0; 3];
        for (k, t) in parts.take(3).enumerate() {
            v[k] = if let Some(n) = t.strip_prefix('@') {
                *out.get(n.parse::<usize>().ok()?)?
            } else if let Some(n) = t.strip_prefix('#') {
                adj.get(n.parse::<usize>().ok()?).copied().unwrap_or(0.0)
            } else {
                match t {
                    "width" => w,
                    "height" => h,
                    "xcenter" => w / 2.0,
                    "ycenter" => h / 2.0,
                    "pixelWidth" | "pixelHeight" | "pixelLineWidth" | "lineDrawn" | "emuWidth" | "emuHeight" => 0.0,
                    _ => t.parse().ok()?,
                }
            };
        }
        let [a, b, c] = v;
        let fd = |d: f64| (d / 65536.0).to_radians();
        out.push(match op {
            "val" => a,
            "sum" => a + b - c,
            "prod" | "product" => if c == 0.0 { 0.0 } else { a * b / c },
            "mid" => (a + b) / 2.0,
            "abs" => a.abs(),
            "min" => a.min(b),
            "max" => a.max(b),
            "if" => if a > 0.0 { b } else { c },
            "mod" => (a * a + b * b + c * c).sqrt(),
            "sqrt" => a.max(0.0).sqrt(),
            "sin" => a * fd(b).sin(),
            "cos" => a * fd(b).cos(),
            "tan" => a * fd(b).tan(),
            "atan2" => b.atan2(a).to_degrees() * 65536.0,
            "cosatan2" => a * c.atan2(b).cos(),
            "sinatan2" => a * c.atan2(b).sin(),
            "sumangle" => a + b * 65536.0 - c * 65536.0,
            "ellipse" => if b == 0.0 { 0.0 } else { c * (1.0 - (a / b) * (a / b)).max(0.0).sqrt() },
            _ => return None,
        });
    }
    Some(out)
}

/// 경로의 명령과 값들. 빠진 값(`,,`)은 0이다.
fn path_ops(path: &str, vals: &[f64], adj: &[f64]) -> Option<Vec<(String, Vec<f64>)>> {
    const TWO: [&str; 13] = ["nf", "ns", "ae", "al", "at", "ar", "wa", "wr", "qx", "qy", "qb", "ha", "hb"];
    let b = path.as_bytes();
    let mut i = 0;
    let mut out = vec![];
    while i < b.len() {
        if b[i].is_ascii_whitespace() || b[i] == b',' {
            i += 1;
            continue;
        }
        if !b[i].is_ascii_alphabetic() { return None; }
        let two = path.get(i..i + 2).filter(|t| TWO.contains(t));
        let op = two.unwrap_or(path.get(i..i + 1)?);
        i += op.len();
        let (mut args, mut need, mut comma) = (vec![], true, false);
        while i < b.len() && !b[i].is_ascii_alphabetic() {
            match b[i] {
                b',' => {
                    if need { args.push(0.0); }
                    need = true;
                    comma = true;
                    i += 1;
                }
                b'@' | b'#' => {
                    let s = i + 1;
                    let mut e = s;
                    while e < b.len() && b[e].is_ascii_digit() { e += 1; }
                    let n: usize = path[s..e].parse().ok()?;
                    args.push(if b[i] == b'@' { *vals.get(n)? } else { adj.get(n).copied().unwrap_or(0.0) });
                    need = false;
                    i = e;
                }
                c if c == b'-' || c == b'+' || c == b'.' || c.is_ascii_digit() => {
                    let s = i;
                    i += 1;
                    while i < b.len() && (b[i].is_ascii_digit() || b[i] == b'.') { i += 1; }
                    args.push(path[s..i].parse().ok()?);
                    need = false;
                }
                _ => i += 1,
            }
        }
        if need && comma { args.push(0.0); }
        out.push((op.to_string(), args));
    }
    Some(out)
}

/// 타원 호. 상자(l,t,r,b) 안의 타원에서 a0부터 sweep만큼
fn arc(out: &mut Vec<Seg>, (l, t, r, b): (f64, f64, f64, f64), a0: f64, sweep: f64) {
    let (cx, cy, rx, ry) = ((l + r) / 2.0, (t + b) / 2.0, (r - l) / 2.0, (b - t) / 2.0);
    let n = (sweep.abs() / std::f64::consts::FRAC_PI_2).ceil().max(1.0) as usize;
    let step = sweep / n as f64;
    let k = 4.0 / 3.0 * (step / 4.0).tan();
    for j in 0..n {
        let (a, z) = (a0 + step * j as f64, a0 + step * (j + 1) as f64);
        out.push(Seg::Curve(
            cx + rx * (a.cos() - k * a.sin()), cy + ry * (a.sin() + k * a.cos()),
            cx + rx * (z.cos() + k * z.sin()), cy + ry * (z.sin() - k * z.cos()),
            cx + rx * z.cos(), cy + ry * z.sin(),
        ));
    }
}

fn trace(ops: &[(String, Vec<f64>)]) -> Option<Vec<Seg>> {
    let mut out = vec![];
    let (mut x, mut y) = (0.0, 0.0);
    let mut start = (0.0, 0.0);
    for (op, a) in ops {
        match op.as_str() {
            "m" | "t" => {
                let c = a.chunks_exact(2).next()?;
                (x, y) = if op == "m" { (c[0], c[1]) } else { (x + c[0], y + c[1]) };
                start = (x, y);
                out.push(Seg::Move(x, y));
            }
            "l" | "r" => for c in a.chunks_exact(2) {
                (x, y) = if op == "l" { (c[0], c[1]) } else { (x + c[0], y + c[1]) };
                out.push(Seg::Line(x, y));
            },
            "c" | "v" => for c in a.chunks_exact(6) {
                let (dx, dy) = if op == "c" { (0.0, 0.0) } else { (x, y) };
                out.push(Seg::Curve(dx + c[0], dy + c[1], dx + c[2], dy + c[3], dx + c[4], dy + c[5]));
                (x, y) = (dx + c[4], dy + c[5]);
            },
            // 사분 타원: qx는 가로로, qy는 세로로 나선다. 점이 여럿이면 번갈아.
            "qx" | "qy" => {
                let mut across = op == "qx";
                const K: f64 = 0.552_284_75;
                for c in a.chunks_exact(2) {
                    let (nx, ny) = (c[0], c[1]);
                    out.push(if across {
                        Seg::Curve(x + (nx - x) * K, y, nx, ny + (y - ny) * K, nx, ny)
                    } else {
                        Seg::Curve(x, y + (ny - y) * K, nx + (x - nx) * K, ny, nx, ny)
                    });
                    (x, y) = (nx, ny);
                    across = !across;
                }
            }
            // 호: 상자와 시작·끝 방향. at·ar 는 시계 반대, wa·wr 는 시계 방향. ar·wr 는 새로 시작한다.
            "at" | "ar" | "wa" | "wr" => for c in a.chunks_exact(8) {
                let (rx, ry) = ((c[2] - c[0]) / 2.0, (c[3] - c[1]) / 2.0);
                if rx == 0.0 || ry == 0.0 { return None; }
                let ang = |px: f64, py: f64| ((py - (c[1] + c[3]) / 2.0) / ry).atan2((px - (c[0] + c[2]) / 2.0) / rx);
                let (a0, a1) = (ang(c[4], c[5]), ang(c[6], c[7]));
                let tau = std::f64::consts::TAU;
                let sweep = if op.starts_with('w') { (a1 - a0).rem_euclid(tau) } else { -(a0 - a1).rem_euclid(tau) };
                let (sx, sy) = ((c[0] + c[2]) / 2.0 + rx * a0.cos(), (c[1] + c[3]) / 2.0 + ry * a0.sin());
                if op.ends_with('r') { out.push(Seg::Move(sx, sy)); start = (sx, sy); } else { out.push(Seg::Line(sx, sy)); }
                arc(&mut out, (c[0], c[1], c[2], c[3]), a0, sweep);
                (x, y) = ((c[0] + c[2]) / 2.0 + rx * a1.cos(), (c[1] + c[3]) / 2.0 + ry * a1.sin());
            },
            "x" => { out.push(Seg::Close); (x, y) = start; }
            "e" | "nf" | "ns" | "ha" | "hb" => {}
            _ => return None,
        }
    }
    (!out.is_empty()).then_some(out)
}

fn cust_geom(segs: &[Seg], (ox, oy): (f64, f64), (w, h): (f64, f64)) -> String {
    // 정수 좌표로 적으므로 작은 좌표계는 키워 둔다
    let k = (100_000.0 / w.max(h).max(1.0)).clamp(1.0, 1000.0);
    let p = |x: f64, y: f64| format!(r#"<a:pt x="{}" y="{}"/>"#, ((x - ox) * k).round() as i64, ((y - oy) * k).round() as i64);
    let mut s = format!(r#"<a:custGeom><a:avLst/><a:pathLst><a:path w="{}" h="{}">"#, (w * k).round().max(1.0) as i64, (h * k).round().max(1.0) as i64);
    for g in segs {
        s += &match *g {
            Seg::Move(x, y) => format!("<a:moveTo>{}</a:moveTo>", p(x, y)),
            Seg::Line(x, y) => format!("<a:lnTo>{}</a:lnTo>", p(x, y)),
            Seg::Curve(a, b, c, d, e, f) => format!("<a:cubicBezTo>{}{}{}</a:cubicBezTo>", p(a, b), p(c, d), p(e, f)),
            Seg::Close => "<a:close/>".into(),
        };
    }
    s + "</a:path></a:pathLst></a:custGeom>"
}

fn geometry(s: &Shape, outliner: &Outliner) -> Option<String> {
    let prst = |n: &str, av: &str| format!(r#"<a:prstGeom prst="{n}"><a:avLst>{av}</a:avLst></a:prstGeom>"#);
    if let Some(tp) = s.child("v:textpath").map(open_tag) {
        if let Some(text) = attr(tp, "string").filter(|_| on(attr(tp, "on"), true)) {
            let raw = unescape(attr(tp, "style").unwrap_or(""));
            let css = style_map(&raw);
            let get = |k: &str| css.iter().find(|(n, _)| n == k).map(|(_, v)| v.trim_matches(['"', '\'']).to_string());
            let segs = outliner(
                &get("font-family").unwrap_or_else(|| "Times New Roman".into()),
                get("font-weight").is_some_and(|w| w == "bold" || w.parse().is_ok_and(|n: u32| n >= 600)),
                get("font-style").as_deref() == Some("italic"),
                &unescape(text),
            )?;
            let (x0, y0, x1, y1) = bounds(&segs)?;
            return Some(cust_geom(&segs, (x0, y0), (x1 - x0, y1 - y0)));
        }
    }
    match s.name {
        "v:rect" => return Some(prst("rect", "")),
        "v:oval" => return Some(prst("ellipse", "")),
        "v:roundrect" => {
            // arcsize: 짧은 변에 견준 비율(끝의 f는 65536분의 1). 기본 0.2
            let a = attr(s.tag, "arcsize").map_or(Some(0.2), |v| match v.strip_suffix('f') {
                Some(n) => n.parse::<f64>().ok().map(|n| n / 65536.0),
                None => v.strip_suffix('%').map_or_else(|| v.parse().ok(), |n| n.parse::<f64>().ok().map(|n| n / 100.0)),
            }).unwrap_or(0.2);
            return Some(prst("roundRect", &format!(r#"<a:gd name="adj" fmla="val {}"/>"#, (a.clamp(0.0, 0.5) * 100_000.0).round() as i64)));
        }
        "v:line" => return Some(cust_geom(&[Seg::Move(0.0, 0.0), Seg::Line(1.0, 1.0)], (0.0, 0.0), (1.0, 1.0))),
        _ => {}
    }
    if matches!(s.kind.and_then(|k| attr(&k.tag, "o:spt")), Some("202" | "1" | "109")) && attr(s.tag, "path").is_none() {
        return Some(prst("rect", ""));
    }
    let Some(path) = s.get("path") else { return Some(prst("rect", "")) };
    let size = pair(s.get("coordsize"), (1000.0, 1000.0));
    let origin = pair(s.get("coordorigin"), (0.0, 0.0));
    let mut adj: Vec<f64> = s.kind.and_then(|k| attr(&k.tag, "adj")).map_or(vec![], |v| v.split(',').map(|n| n.trim().parse().unwrap_or(0.0)).collect());
    for (i, v) in attr(s.tag, "adj").unwrap_or("").split(',').enumerate() {
        if let Ok(n) = v.trim().parse() {
            if adj.len() <= i { adj.resize(i + 1, 0.0); }
            adj[i] = n;
        }
    }
    let own: Vec<String> = s.child("v:formulas").map(formulas).unwrap_or_default();
    let eqns = if own.is_empty() { s.kind.map(|k| k.formulas.clone()).unwrap_or_default() } else { own };
    let segs = eval(&eqns, &adj, size).and_then(|v| path_ops(path, &v, &adj)).and_then(|o| trace(&o));
    Some(segs.map_or_else(|| prst("rect", ""), |g| cust_geom(&g, origin, size)))
}

fn unescape(s: &str) -> String {
    s.replace("&#xA;", "\n").replace("&#10;", "\n").replace("&#xD;", "").replace("&#13;", "").replace("&quot;", "\"").replace("&apos;", "'").replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&")
}

fn bounds(segs: &[Seg]) -> Option<(f64, f64, f64, f64)> {
    let (mut x0, mut y0, mut x1, mut y1) = (f64::MAX, f64::MAX, f64::MIN, f64::MIN);
    let mut add = |x: f64, y: f64| { x0 = x0.min(x); y0 = y0.min(y); x1 = x1.max(x); y1 = y1.max(y); };
    let (mut px, mut py) = (0.0, 0.0);
    for s in segs {
        match *s {
            Seg::Move(x, y) | Seg::Line(x, y) => { add(x, y); (px, py) = (x, y); }
            Seg::Curve(a, b, c, d, e, f) => {
                for j in 1..=8 {
                    let t = j as f64 / 8.0;
                    let u = 1.0 - t;
                    let at = |p: f64, q: f64, r: f64, s: f64| u * u * u * p + 3.0 * u * u * t * q + 3.0 * u * t * t * r + t * t * t * s;
                    add(at(px, a, c, e), at(py, b, d, f));
                }
                (px, py) = (e, f);
            }
            Seg::Close => {}
        }
    }
    (x1 > x0 && y1 > y0).then_some((x0, y0, x1, y1))
}

/// 여러 줄 글의 윤곽. 줄은 글꼴의 줄 높이로 쌓고 가운데로 맞춘다.
pub fn text_outline(face: &ttf_parser::Face, text: &str) -> Option<Vec<Seg>> {
    struct Pen { segs: Vec<Seg>, x: f64, y: f64, cx: f64, cy: f64 }
    impl Pen {
        fn at(&self, x: f32, y: f32) -> (f64, f64) { (self.x + x as f64, self.y - y as f64) }
        fn to(&mut self, x: f64, y: f64) { (self.cx, self.cy) = (x, y); }
    }
    impl ttf_parser::OutlineBuilder for Pen {
        fn move_to(&mut self, x: f32, y: f32) { let (x, y) = self.at(x, y); self.segs.push(Seg::Move(x, y)); self.to(x, y); }
        fn line_to(&mut self, x: f32, y: f32) { let (x, y) = self.at(x, y); self.segs.push(Seg::Line(x, y)); self.to(x, y); }
        fn quad_to(&mut self, a: f32, b: f32, x: f32, y: f32) {
            let ((a, b), (x, y), (px, py)) = (self.at(a, b), self.at(x, y), (self.cx, self.cy));
            let f = |p: f64, q: f64| p + (q - p) * 2.0 / 3.0;
            self.segs.push(Seg::Curve(f(px, a), f(py, b), f(x, a), f(y, b), x, y));
            self.to(x, y);
        }
        fn curve_to(&mut self, a: f32, b: f32, c: f32, d: f32, x: f32, y: f32) {
            let ((a, b), (c, d), (x, y)) = (self.at(a, b), self.at(c, d), self.at(x, y));
            self.segs.push(Seg::Curve(a, b, c, d, x, y));
            self.to(x, y);
        }
        fn close(&mut self) { self.segs.push(Seg::Close); }
    }
    let os2 = face.tables().os2;
    let pitch = os2.map_or(face.height() as f64, |t| t.windows_ascender() as f64 - t.windows_descender() as f64);
    let mut pen = Pen { segs: vec![], x: 0.0, y: 0.0, cx: 0.0, cy: 0.0 };
    for (n, line) in text.lines().enumerate() {
        let glyphs: Vec<_> = line.chars().map(|c| face.glyph_index(c)).collect();
        if glyphs.iter().any(Option::is_none) { return None; }
        let adv = |g: ttf_parser::GlyphId| face.glyph_hor_advance(g).unwrap_or(0) as f64;
        pen.x = -glyphs.iter().flatten().map(|g| adv(*g)).sum::<f64>() / 2.0;
        pen.y = n as f64 * pitch;
        for g in glyphs.into_iter().flatten() {
            face.outline_glyph(g, &mut pen);
            pen.x += adv(g);
        }
    }
    (!pen.segs.is_empty()).then_some(pen.segs)
}

// ---------------------------------------------------------------- 자리와 묶음

struct Part {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    uri: &'static str,
    xml: String,
}

/// 부모 좌표 → pt
#[derive(Clone, Copy)]
struct Map { ox: f64, oy: f64, sx: f64, sy: f64 }

fn degrees(v: Option<&str>) -> f64 {
    v.and_then(|v| v.strip_suffix("fd").map_or_else(|| v.parse().ok(), |n| n.parse::<f64>().ok().map(|n| n / 65536.0))).unwrap_or(0.0)
}

fn inset(v: Option<&str>) -> [f64; 4] {
    let mut out = [7.2, 3.6, 7.2, 3.6];
    for (i, t) in v.unwrap_or("").split(',').take(4).enumerate() {
        if let Some(n) = length_pt(t).filter(|_| !t.trim().is_empty()) { out[i] = n; }
    }
    out
}

struct Ctx<'a> { types: &'a Types, outliner: &'a Outliner<'a>, next_id: &'a mut u32 }

/// 도형 하나 → 그릴 조각들. 상자는 부모가 정한 (x, y, w, h) pt.
fn parts(s: &Shape, (x, y, w, h): (f64, f64, f64, f64), ctx: &mut Ctx, out: &mut Vec<Part>) -> Option<()> {
    if s.css("visibility") == Some("hidden") { return Some(()); }
    if s.name == "v:group" {
        let (ox, oy) = pair(attr(s.tag, "coordorigin"), (0.0, 0.0));
        let (cw, ch) = pair(attr(s.tag, "coordsize"), (1000.0, 1000.0));
        if cw == 0.0 || ch == 0.0 || degrees(s.css("rotation")) != 0.0 || s.css("flip").is_some() { return None; }
        let map = Map { ox: x - ox * w / cw, oy: y - oy * h / ch, sx: w / cw, sy: h / ch };
        for (name, block) in &s.body {
            if !matches!(*name, "v:shape" | "v:rect" | "v:roundrect" | "v:oval" | "v:line" | "v:group" | "v:image") { continue; }
            let c = Shape::new(name, block, ctx.types);
            let n = |k: &str| c.css(k).and_then(|v| v.trim_end_matches("px").parse::<f64>().ok());
            let (bx, by, bw, bh) = if *name == "v:line" {
                let (a, b) = (pair(attr(c.tag, "from"), (0.0, 0.0)), pair(attr(c.tag, "to"), (0.0, 0.0)));
                (a.0, a.1, b.0 - a.0, b.1 - a.1)
            } else {
                (n("left").or_else(|| n("margin-left")).unwrap_or(0.0), n("top").or_else(|| n("margin-top")).unwrap_or(0.0), n("width")?, n("height")?)
            };
            parts(&c, (map.ox + bx * map.sx, map.oy + by * map.sy, bw * map.sx, bh * map.sy), ctx, out)?;
        }
        return Some(());
    }
    let id = *ctx.next_id;
    *ctx.next_id += 1;
    let e = |v: f64| (v * EMU).round() as i64;
    // 선은 끝이 왼쪽·위로 갈 수 있다 → 상자를 바로 세우고 뒤집는다
    let flip = s.css("flip").unwrap_or("");
    let (fx, fy) = (flip.contains('x') ^ (w < 0.0), flip.contains('y') ^ (h < 0.0));
    let (x, y, w, h) = (x.min(x + w), y.min(y + h), w.abs(), h.abs());
    let rot = degrees(s.css("rotation"));
    let xfrm = |w: f64, h: f64, rot: f64, fx: bool, fy: bool| format!(
        r#"<a:xfrm{}{}{}><a:off x="0" y="0"/><a:ext cx="{}" cy="{}"/></a:xfrm>"#,
        if rot != 0.0 { format!(r#" rot="{}""#, (rot.rem_euclid(360.0) * 60_000.0).round() as i64) } else { String::new() },
        if fx { r#" flipH="1""# } else { "" }, if fy { r#" flipV="1""# } else { "" }, e(w).max(1), e(h).max(1),
    );
    // 자르기(crop…: 소수 또는 65536분의 1인 "…f")와 투명한 색(chromakey)
    let image = s.child("v:imagedata").map(open_tag).unwrap_or("");
    let crop: String = [("l", "cropleft"), ("t", "croptop"), ("r", "cropright"), ("b", "cropbottom")].iter().filter_map(|(k, name)| {
        let v = attr(image, name)?;
        let v = v.strip_suffix('f').map_or_else(|| v.parse::<f64>().ok(), |f| f.parse::<f64>().ok().map(|f| f / 65536.0))?;
        Some(format!(r#" {k}="{}""#, (v * 100_000.0).round() as i64))
    }).collect();
    let crop = if crop.is_empty() { crop } else { format!("<a:srcRect{crop}/>") };
    let clear = attr(image, "chromakey").and_then(color).map_or_else(String::new, |c| format!(
        r#"<a:clrChange><a:clrFrom><a:srgbClr val="{c}"/></a:clrFrom><a:clrTo><a:srgbClr val="{c}"><a:alpha val="0"/></a:srgbClr></a:clrTo></a:clrChange>"#));
    let gray = s.child("v:imagedata").is_some_and(|b| on(attr(open_tag(b), "grayscale"), false));
    if let Some(rel) = s.child("v:imagedata").map(open_tag).and_then(|t| attr(t, "r:id").or_else(|| attr(t, "o:relid"))) {
        if rel.is_empty() || rel.contains(['<', '>', '&']) { return None; }
        out.push(Part { x, y, w, h, uri: "http://schemas.openxmlformats.org/drawingml/2006/picture", xml: format!(
            r#"<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="{id}" name="Picture {id}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="{rel}">{clear}{}</a:blip>{crop}<a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr>{}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>"#,
            if gray { "<a:grayscl/>" } else { "" }, xfrm(w, h, rot, fx, fy)) });
        return Some(());
    }
    let (fill, line) = paint(s);
    let geom = geometry(s, ctx.outliner)?;
    let wsp = |sp: String, text: String, body: String| format!(r#"<wps:wsp xmlns:wps="{WPS}"><wps:cNvSpPr/><wps:spPr>{sp}</wps:spPr>{text}<wps:bodyPr{body}/></wps:wsp>"#);
    let text = s.child("v:textbox").and_then(|b| {
        let k = b.find("<w:txbxContent")?;
        let content = &b[k..element_end(b, k, "w:txbxContent")?];
        let fixed = convert_with(content, ctx.types, ctx.outliner, ctx.next_id);
        Some((open_tag(b), format!("<wps:txbx>{}</wps:txbx>", fixed.unwrap_or_else(|| content.to_string()))))
    });
    let shape = format!("{}{geom}{fill}{line}", xfrm(w, h, rot, fx, fy));
    let Some((tag, text)) = text else {
        out.push(Part { x, y, w, h, uri: WPS, xml: wsp(shape, String::new(), String::new()) });
        return Some(());
    };
    let css = style_map(attr(tag, "style").unwrap_or(""));
    let get = |k: &str| css.iter().find(|(n, _)| n == k).map(|(_, v)| v.as_str());
    let [l, t, r, b] = inset(attr(tag, "inset"));
    let anchor = match s.css("v-text-anchor") { Some(a) if a.starts_with("middle") => "ctr", Some(a) if a.starts_with("bottom") => "b", _ => "t" };
    let body = |[l, t, r, b]: [f64; 4]| format!(r#" lIns="{}" tIns="{}" rIns="{}" bIns="{}" anchor="{anchor}""#, e(l), e(t), e(r), e(b));
    if get("layout-flow").is_some_and(|f| f.starts_with("vertical")) {
        // 세로 글: 상자와 같은 가운데에, 가로세로를 바꾼 투명한 글 상자를 90도 돌려 놓는다
        let up = get("mso-layout-flow-alt") == Some("bottom-to-top");
        out.push(Part { x, y, w, h, uri: WPS, xml: wsp(shape, String::new(), String::new()) });
        let sp = format!(r#"{}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln>"#, xfrm(h, w, rot + if up { 270.0 } else { 90.0 }, false, false));
        let ins = if up { [b, l, t, r] } else { [t, r, b, l] };
        out.push(Part { x: x + (w - h) / 2.0, y: y + (h - w) / 2.0, w: h, h: w, uri: WPS, xml: wsp(sp, text, body(ins)) });
        return Some(());
    }
    out.push(Part { x, y, w, h, uri: WPS, xml: wsp(shape, text, body([l, t, r, b])) });
    Some(())
}

/// `w:pict`·`w:object` 한 덩어리를 그림 조각들로. 바꿀 수 없으면 None.
fn pict(block: &str, ctx: &mut Ctx) -> Option<String> {
    let kids = children(inner(block));
    let mut out: Vec<String> = vec![];
    for (name, b) in kids {
        if !matches!(name, "v:shape" | "v:rect" | "v:roundrect" | "v:oval" | "v:line" | "v:group") { continue; }
        let s = Shape::new(name, b, ctx.types);
        if attr(s.tag, "o:hr").is_some_and(|v| on(Some(v), false)) { return None; }
        let place = Placement::read(&s.style, b);
        let (x, y) = place.offset();
        let line = |k: &str| attr(s.tag, k).and_then(|v| { let mut p = v.split(',').map(|t| length_pt(t.trim())); Some((p.next()??, p.next()??)) });
        let (bx, by, w, h) = if name == "v:line" {
            let (a, z) = (line("from")?, line("to")?);
            (a.0, a.1, z.0 - a.0, z.1 - a.1)
        } else {
            (x, y, s.css("width").and_then(length_pt)?, s.css("height").and_then(length_pt)?)
        };
        let mut list = vec![];
        parts(&s, (bx, by, w, h), ctx, &mut list)?;
        if s.css("position") != Some("absolute") {
            let [p] = list.as_slice() else { return None };
            *ctx.next_id += 1;
            out.push(place.inline(p.w, p.h, &graphic(p, *ctx.next_id)));
            continue;
        }
        // 정렬로 놓이는 묶음은 조각 자리를 풀 수 없다
        if list.len() > 1 && name == "v:group" && place.aligned() { return None; }
        if name == "v:group" && place.wraps() {
            // 감싸기만 맡는 보이지 않는 상자
            *ctx.next_id += 1;
            let ghost = Part { x: bx, y: by, w, h, uri: WPS, xml: format!(r#"<wps:wsp xmlns:wps="{WPS}"><wps:cNvSpPr/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="{}" cy="{}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></wps:spPr><wps:bodyPr/></wps:wsp>"#, (w * EMU).round() as i64, (h * EMU).round() as i64) };
            out.push(place.anchor((bx, by), (w, h), true, &graphic(&ghost, *ctx.next_id)));
        }
        for (i, p) in list.iter().enumerate() {
            *ctx.next_id += 1;
            out.push(place.anchor((p.x, p.y), (p.w, p.h), i == 0 && name != "v:group", &graphic(p, *ctx.next_id)));
        }
    }
    // rdocx는 글 조각(w:r) 하나에서 떠 있는 도형을 하나만 그리므로 도형마다 조각을 나눈다
    (!out.is_empty()).then(|| out.join("</w:r><w:r>"))
}

fn graphic(p: &Part, id: u32) -> String {
    format!(r#"<wp:docPr id="{id}" name="OpenDuru VML {id}"/><wp:cNvGraphicFramePr/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="{}">{}</a:graphicData></a:graphic>"#, p.uri, p.xml)
}

/// 본문 XML의 VML 도형을 모두 DrawingML로. 바뀐 것이 없으면 None.
pub fn convert(xml: &str, outliner: &Outliner) -> Option<String> {
    if !xml.contains("<v:") { return None; }
    let mut id = 0x4F46_0000u32;
    convert_with(xml, &Types::collect(xml), outliner, &mut id)
}

fn convert_with(xml: &str, types: &Types, outliner: &Outliner, next_id: &mut u32) -> Option<String> {
    let mut out = String::with_capacity(xml.len());
    let mut i = 0;
    let mut changed = false;
    loop {
        let next = ["<mc:Fallback", "<w:pict", "<w:object"].iter().filter_map(|t| xml[i..].find(t).map(|k| (k + i, &t[1..]))).min();
        let Some((s, name)) = next else { break };
        let Some(e) = element_end(xml, s, name) else { break };
        out.push_str(&xml[i..s]);
        let block = &xml[s..e];
        // mc:Fallback은 새 그림이 이미 있는 대체본이라 그대로 둔다
        let fixed = if name == "mc:Fallback" { None } else { pict(block, &mut Ctx { types, outliner, next_id }) };
        changed |= fixed.is_some();
        out.push_str(fixed.as_deref().unwrap_or(block));
        i = e;
    }
    out.push_str(&xml[i..]);
    changed.then_some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    const NONE: &Outliner = &|_, _, _, _| None;

    #[test]
    fn text_box_becomes_a_shape() {
        let x = r##"<w:r><w:pict><v:shapetype id="_x0000_t202" coordsize="21600,21600" o:spt="202" path="m,l,21600r21600,l21600,xe"/><v:shape type="#_x0000_t202" style="position:absolute;margin-left:10pt;margin-top:5pt;width:100pt;height:50pt;z-index:3" filled="f"><v:textbox inset="0,,2pt"><w:txbxContent><w:p/></w:txbxContent></v:textbox></v:shape></w:pict></w:r>"##;
        let y = convert(x, NONE).unwrap();
        assert!(y.contains("<wps:txbx><w:txbxContent><w:p/></w:txbxContent></wps:txbx>") && y.contains(r#"<wp:posOffset>127000<"#));
        assert!(y.contains(r#"lIns="0" tIns="45720" rIns="25400" bIns="45720""#) && y.contains(r#"<a:noFill/><a:ln w="9525">"#));
    }

    #[test]
    fn fills_in_omitted_path_values() {
        let ops = path_ops("m10800,l8280,8259,,8259qx@0,@1xe", &[1.0, 2.0], &[]).unwrap();
        assert_eq!(ops[0].1, [10800.0, 0.0]);
        assert_eq!(ops[1].1, [8280.0, 8259.0, 0.0, 8259.0]);
        assert_eq!(ops[2].1, [1.0, 2.0]);
        assert_eq!(path_ops("m,l,21600r21600,", &[], &[]).unwrap()[2].1, [21600.0, 0.0]);
        assert_eq!(eval(&["val #0".into(), "sum width 0 @0".into(), "prod @1 1 2".into()], &[600.0], (1000.0, 1.0)).unwrap(), [600.0, 400.0, 200.0]);
    }

    #[test]
    fn group_children_get_their_own_places() {
        let x = r#"<w:pict><v:group style="position:absolute;margin-left:10pt;margin-top:20pt;width:100pt;height:50pt" coordorigin="100,100" coordsize="1000,500"><v:rect style="position:absolute;left:200;top:300;width:500;height:100"/><v:line from="600,100" to="100,600"/></v:group></w:pict>"#;
        let y = convert(x, NONE).unwrap();
        assert!(y.contains(&format!("<wp:posOffset>{}<", 20 * 12700)) && y.contains(&format!("<wp:posOffset>{}<", 40 * 12700)));
        assert!(y.contains(r#"flipH="1""#) && y.matches("<wp:anchor").count() == 2 && y.contains("</w:r><w:r>"));
    }

    #[test]
    fn vertical_text_is_a_turned_box() {
        let x = r#"<w:pict><v:rect style="position:absolute;width:20pt;height:100pt"><v:textbox style="layout-flow:vertical;mso-layout-flow-alt:bottom-to-top" inset="1pt,2pt,3pt,4pt"><w:txbxContent><w:p/></w:txbxContent></v:textbox></v:rect></w:pict>"#;
        let y = convert(x, NONE).unwrap();
        assert!(y.contains(r#"rot="16200000""#) && y.contains(r#"lIns="50800" tIns="12700" rIns="25400" bIns="38100""#));
        assert!(y.contains(&format!("<wp:posOffset>{}<", -40 * 12700)));
    }
}
