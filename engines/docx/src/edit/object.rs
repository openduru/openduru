//! 그림의 자리: 글자처럼 두기와 띄우기, 옮기기
use super::tree::{with_attr, Tree};
use super::ops::apply;

const WP: &str = "xmlns:wp=\"http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing\"";
fn emu(pt: f64) -> i64 { (pt * 12700.0).round() as i64 }

/// 그림을 두는 방법: inline square topBottom behind front
pub fn wrap_of(xml: &str) -> Option<&'static str> {
    let t = Tree::parse(xml)?;
    if t.named("wp:inline").next().is_some() { return Some("inline") }
    let a = t.named("wp:anchor").next()?;
    let behind = matches!(t.attr(a, "behindDoc").as_deref(), Some("1" | "true"));
    Some(match t.nodes[a].children.iter().map(|c| t.name(*c)).find(|n| n.starts_with("wp:wrap")) {
        Some("wp:wrapSquare" | "wp:wrapTight" | "wp:wrapThrough") => "square",
        Some("wp:wrapTopAndBottom") => "topBottom",
        _ if behind => "behind",
        _ => "front",
    })
}

// ---------------- 돌리기·뒤집기·자르기 ----------------

/// 그림의 틀(`pic:spPr`의 `a:xfrm`)
fn frame(t: &Tree) -> Option<usize> { t.named("a:xfrm").find(|x| t.up(*x, "pic:pic").is_some()) }
/// 오른쪽으로 90도씩 돌린 수(그 사이 각도면 None), 좌우와 상하로 뒤집었는가
fn turned(t: &Tree) -> (Option<u8>, bool, bool) {
    let Some(k) = frame(t) else { return (Some(0), false, false) };
    let on = |a: &str| matches!(t.attr(k, a).as_deref(), Some("1" | "true"));
    let rot = angle(t, k);
    ((rot % QUARTER == 0).then_some((rot / QUARTER) as u8), on("flipH"), on("flipV"))
}
const QUARTER: i64 = 5_400_000;
fn angle(t: &Tree, k: usize) -> i64 { t.attr(k, "rot").and_then(|v| v.parse::<i64>().ok()).unwrap_or(0).rem_euclid(4 * QUARTER) }
/// 옆으로 누워 폭과 높이가 바뀌어 보이는가
pub fn lies(xml: &str) -> bool { xml.contains(" rot=\"") && Tree::parse(xml).is_some_and(|t| t.named("pic:pic").count() == 1 && turned(&t).0.is_some_and(|q| q % 2 == 1)) }
fn extent(t: &Tree) -> Option<(i64, i64)> {
    let k = t.named("wp:extent").next()?;
    Some((t.attr(k, "cx")?.parse().ok()?, t.attr(k, "cy")?.parse().ok()?))
}
/// 적힌 자리(돌리기 전 네모의 왼쪽 위)에서 보이는 네모의 왼쪽 위까지. 가운데를 두고 돌기 때문이다(EMU)
pub fn sway(t: &Tree) -> (i64, i64) {
    match (turned(t).0, extent(t)) { (Some(q), Some((w, h))) if q % 2 == 1 => ((w - h) / 2, (h - w) / 2), _ => (0, 0) }
}
/// 파일의 네 변(왼쪽 위 오른쪽 아래) → 보이는 네 변
fn seen(mut c: [f64; 4], (q, h, v): (u8, bool, bool)) -> [f64; 4] {
    if h { c.swap(0, 2) }
    if v { c.swap(1, 3) }
    for _ in 0..q { c = [c[3], c[0], c[1], c[2]] }
    c
}
/// 보이는 네 변 → 파일의 네 변
fn unseen(mut c: [f64; 4], (q, h, v): (u8, bool, bool)) -> [f64; 4] {
    for _ in 0..q { c = [c[1], c[2], c[3], c[0]] }
    if h { c.swap(0, 2) }
    if v { c.swap(1, 3) }
    c
}
fn cropped(t: &Tree) -> [f64; 4] {
    let k = t.named("a:srcRect").next();
    ["l", "t", "r", "b"].map(|a| k.and_then(|k| t.attr(k, a)).and_then(|v| v.parse::<f64>().ok()).unwrap_or(0.0) / 100_000.0)
}
/// 띄운 그림의 보이는 자리를 옮기고(EMU) 그만큼 적힌 자리를 고친다
fn shift(t: &Tree, d: (i64, i64), edits: &mut Vec<super::ops::Edit>) {
    for (name, d) in [("wp:positionH", d.0), ("wp:positionV", d.1)] {
        let Some(o) = t.named(name).next().and_then(|k| t.child(k, "wp:posOffset")).filter(|_| d != 0) else { continue };
        if let Ok(now) = t.inner(o).trim().parse::<i64>() { edits.push((t.range(o), format!("<wp:posOffset>{}</wp:posOffset>", now + d))) }
    }
}
fn sized(t: &Tree, (cx, cy): (i64, i64), edits: &mut Vec<super::ops::Edit>) {
    for k in t.named("wp:extent").chain(frame(t).and_then(|x| t.child(x, "a:ext"))) {
        edits.push((t.nodes[k].start..t.nodes[k].open_end, with_attr(&with_attr(t.open(k), "cx", Some(&cx.to_string())), "cy", Some(&cy.to_string()))));
    }
}

/// 보이는 크기를 바꾼다(pt). 보이는 왼쪽 위 모서리는 그 자리에 둔다
pub fn resize(xml: &str, w: f64, h: f64) -> Option<String> {
    if w < 1.0 || h < 1.0 { return None }
    let t = Tree::parse(xml)?;
    if t.named("pic:pic").count() != 1 { return None }
    let lies = turned(&t).0.is_some_and(|q| q % 2 == 1);
    let new = if lies { (emu(h), emu(w)) } else { (emu(w), emu(h)) };
    let mut edits = vec![];
    if lies { let old = sway(&t); shift(&t, (old.0 - (new.0 - new.1) / 2, old.1 - (new.1 - new.0) / 2), &mut edits) }
    sized(&t, new, &mut edits);
    Some(apply(xml, 0..xml.len(), edits))
}

/// 고치는 창에 보일 지금 모습. 네 변과 크기는 보이는 그대로다: 자른 비율, 자르기 전 크기(pt)
pub fn look_of(xml: &str) -> Option<serde_json::Value> {
    let t = Tree::parse(xml)?;
    if t.named("pic:pic").count() != 1 { return None }
    let (q, h, v) = turned(&t);
    let crop = seen(cropped(&t), (q?, h, v));
    let (cx, cy) = extent(&t).map(|(a, b)| if q? % 2 == 1 { Some((b, a)) } else { Some((a, b)) })??;
    let (kw, kh) = (1.0 - crop[0] - crop[2], 1.0 - crop[1] - crop[3]);
    if kw <= 0.0 || kh <= 0.0 { return None }
    Some(serde_json::json!({ "crop": crop, "w": cx as f64 / 12700.0 / kw, "h": cy as f64 / 12700.0 / kh, "turn": q, "flipH": h, "flipV": v }))
}

/// 그림을 돌리거나(turn: 오른쪽으로 90도씩) 보이는 대로 뒤집거나(flip: h v) 자른다(crop: 보이는 네 변의 비율)
pub fn look(xml: &str, c: &serde_json::Value) -> Option<String> {
    let t = Tree::parse(xml)?;
    if t.named("pic:pic").count() != 1 { return None }
    let k = frame(&t)?;
    let (q, h, v) = turned(&t);
    let mut edits = vec![];
    if let Some(list) = c["crop"].as_array() {
        let q = (q?, h, v);
        let new: Vec<f64> = list.iter().filter_map(|x| x.as_f64()).map(|x| x.clamp(0.0, 0.99)).collect();
        let new: [f64; 4] = new.try_into().ok()?;
        let old = seen(cropped(&t), q);
        let (kw, kh) = (1.0 - old[0] - old[2], 1.0 - old[1] - old[3]);
        let (nw, nh) = (1.0 - new[0] - new[2], 1.0 - new[1] - new[3]);
        if kw <= 0.0 || kh <= 0.0 || nw < 0.01 || nh < 0.01 { return None }
        let (cx, cy) = extent(&t)?;
        let side = q.0 % 2 == 1;
        let (vw, vh) = if side { (cy as f64 / kw, cx as f64 / kh) } else { (cx as f64 / kw, cy as f64 / kh) };
        let (sw, sh) = ((vw * nw).round() as i64, (vh * nh).round() as i64);
        let size = if side { (sh, sw) } else { (sw, sh) };
        // 남는 부분은 보던 자리에 그대로 둔다
        let old_sway = sway(&t);
        let sway = if side { ((size.0 - size.1) / 2, (size.1 - size.0) / 2) } else { (0, 0) };
        shift(&t, (((new[0] - old[0]) * vw).round() as i64 + old_sway.0 - sway.0, ((new[1] - old[1]) * vh).round() as i64 + old_sway.1 - sway.1), &mut edits);
        sized(&t, size, &mut edits);
        let src = unseen(new, q).map(|x| (x * 100_000.0).round() as i64);
        let mut tag = String::from("<a:srcRect");
        for (n, x) in ["l", "t", "r", "b"].iter().zip(src) { if x != 0 { tag += &format!(" {n}=\"{x}\"") } }
        let tag = if src == [0; 4] { String::new() } else { tag + "/>" };
        match t.named("a:srcRect").next() {
            Some(k) => edits.push((t.range(k), tag)),
            None => { let end = t.nodes[t.named("a:blip").next()?].end; edits.push((end..end, tag)) }
        }
    } else {
        let (mut rot, mut h, mut v) = (angle(&t, k), h, v);
        rot += c["turn"].as_i64().unwrap_or(0) * QUARTER;
        match c["flip"].as_str() { Some("h") => { h = !h; rot = -rot } Some("v") => { v = !v; rot = -rot } _ => {} }
        // 두 번 뒤집은 것은 반 바퀴 돌린 것과 같다
        if h && v { (h, v) = (false, false); rot += 2 * QUARTER }
        rot = rot.rem_euclid(4 * QUARTER);
        let mut open = with_attr(t.open(k), "rot", (rot != 0).then(|| rot.to_string()).as_deref());
        open = with_attr(&open, "flipH", h.then_some("1"));
        open = with_attr(&open, "flipV", v.then_some("1"));
        edits.push((t.nodes[k].start..t.nodes[k].open_end, open));
        // 네모꼴로 돌린 그림은 따로 비울 자리가 없다. 남겨 두면 워드가 줄을 그만큼 더 띄운다
        if rot % QUARTER == 0 { for e in t.named("wp:effectExtent") { edits.push((t.range(e), "<wp:effectExtent l=\"0\" t=\"0\" r=\"0\" b=\"0\"/>".into())) } }
    }
    Some(apply(xml, 0..xml.len(), edits))
}

/// 두는 방법을 바꾼 `<w:drawing>`. x·y는 띄울 때 문단에서 떨어질 거리(pt)
pub fn rewrap(xml: &str, kind: &str, x: f64, y: f64, order: i64) -> Option<String> {
    let t = Tree::parse(xml)?;
    if t.name(0) != "w:drawing" { return None }
    let old = *t.nodes[0].children.iter().find(|c| matches!(t.name(**c), "wp:inline" | "wp:anchor"))?;
    let keep = |names: &[&str]| t.nodes[old].children.iter().filter(|c| names.contains(&t.name(**c))).map(|c| t.outer(*c)).collect::<String>();
    // 이름 공간은 겉 요소에 적혀 있을 수 있다
    let spaces: String = [t.open(0), t.open(old)].iter().flat_map(|o| o.split_whitespace().filter(|a| a.starts_with("xmlns:") && !a.starts_with("xmlns:wp=")).map(|a| a.trim_end_matches(['>', '/']).to_string()).collect::<Vec<_>>()).collect::<std::collections::BTreeSet<_>>().into_iter().map(|a| format!(" {a}")).collect();
    let (extent, effect) = (keep(&["wp:extent"]), keep(&["wp:effectExtent"]));
    let tail = keep(&["wp:docPr", "wp:cNvGraphicFramePr", "a:graphic"]);
    if extent.is_empty() { return None }
    if kind == "inline" { return Some(format!("<w:drawing><wp:inline {WP}{spaces} distT=\"0\" distB=\"0\" distL=\"0\" distR=\"0\">{extent}{effect}{tail}</wp:inline></w:drawing>")) }
    let (wrap, behind) = match kind { "square" => ("<wp:wrapSquare wrapText=\"bothSides\"/>", 0), "topBottom" => ("<wp:wrapTopAndBottom/>", 0), "behind" => ("<wp:wrapNone/>", 1), "front" => ("<wp:wrapNone/>", 0), _ => return None };
    let place = if t.name(old) == "wp:anchor" { keep(&["wp:positionH", "wp:positionV"]) } else {
        format!("<wp:positionH relativeFrom=\"column\"><wp:posOffset>{}</wp:posOffset></wp:positionH><wp:positionV relativeFrom=\"paragraph\"><wp:posOffset>{}</wp:posOffset></wp:positionV>", emu(x) - sway(&t).0, emu(y) - sway(&t).1)
    };
    Some(format!("<w:drawing><wp:anchor {WP}{spaces} distT=\"0\" distB=\"0\" distL=\"114300\" distR=\"114300\" simplePos=\"0\" relativeHeight=\"{order}\" behindDoc=\"{behind}\" locked=\"0\" layoutInCell=\"1\" allowOverlap=\"1\"><wp:simplePos x=\"0\" y=\"0\"/>{place}{extent}{effect}{wrap}{tail}</wp:anchor></w:drawing>"))
}

/// 띄운 그림을 옮긴다. d는 지금 자리에서 옮길 거리, at은 쪽 왼쪽 위에서 잰 새 자리(pt)
pub fn place(xml: &str, d: Option<(f64, f64)>, at: (f64, f64)) -> Option<String> {
    let t = Tree::parse(xml)?;
    let mut edits = vec![];
    let sway = sway(&t);
    for (tag, d, at, sway) in [("wp:positionH", d.map(|d| d.0), at.0, sway.0), ("wp:positionV", d.map(|d| d.1), at.1, sway.1)] {
        let k = t.named("wp:anchor").next().and_then(|a| t.child(a, tag))?;
        let offset = t.child(k, "wp:posOffset").and_then(|o| Some((o, t.inner(o).trim().parse::<i64>().ok()?)));
        match (offset, d) {
            (Some((o, now)), Some(d)) => edits.push((t.range(o), format!("<wp:posOffset>{}</wp:posOffset>", now + emu(d)))),
            // 가운데 맞춤처럼 정해 둔 자리는 쪽에서 잰 자리로 바꾼다
            _ => edits.push((t.range(k), format!("<{tag} relativeFrom=\"page\"><wp:posOffset>{}</wp:posOffset></{tag}>", emu(at) - sway))),
        }
    }
    let a = t.named("wp:anchor").next()?;
    edits.push((t.nodes[a].start..t.nodes[a].open_end, with_attr(t.open(a), "simplePos", Some("0"))));
    Some(apply(xml, 0..xml.len(), edits))
}

#[cfg(test)]
mod tests {
    use super::*;
    const X: &str = "<w:drawing><wp:inline xmlns:wp=\"w\" xmlns:a=\"a\" distT=\"0\"><wp:extent cx=\"1\" cy=\"2\"/><wp:docPr id=\"1\"/><a:graphic/></wp:inline></w:drawing>";
    const P: &str = "<w:drawing><wp:anchor xmlns:wp=\"w\" xmlns:a=\"a\" xmlns:pic=\"p\"><wp:positionH relativeFrom=\"page\"><wp:posOffset>1000000</wp:posOffset></wp:positionH><wp:positionV relativeFrom=\"page\"><wp:posOffset>1000000</wp:posOffset></wp:positionV><wp:extent cx=\"2000000\" cy=\"1000000\"/><wp:effectExtent l=\"9\" t=\"9\" r=\"9\" b=\"9\"/><a:graphic><pic:pic><pic:blipFill><a:blip r:embed=\"r\"/><a:stretch/></pic:blipFill><pic:spPr><a:xfrm><a:ext cx=\"2000000\" cy=\"1000000\"/></a:xfrm></pic:spPr></pic:pic></a:graphic></wp:anchor></w:drawing>";
    #[test]
    fn turns_flips_and_crops_what_is_seen() {
        use serde_json::json;
        let x = look(P, &json!({ "turn": 1 })).unwrap();
        assert!(x.contains("rot=\"5400000\"") && x.contains("effectExtent l=\"0\"") && lies(&x), "{x}");
        assert_eq!(look_of(&x).unwrap()["w"].as_f64().unwrap().round(), 79.0);
        // 보이는 왼쪽 절반을 자르면 파일에서는 아래쪽이 잘린다. 남는 부분은 제자리에 있다
        let y = look(&x, &json!({ "crop": [0.5, 0, 0, 0] })).unwrap();
        assert!(y.contains("<a:blip r:embed=\"r\"/><a:srcRect b=\"50000\"/>") && y.contains("cx=\"2000000\" cy=\"500000\""), "{y}");
        assert!(y.contains("<wp:posOffset>1250000</wp:posOffset></wp:positionH>") && y.contains("<wp:posOffset>1250000</wp:posOffset></wp:positionV>"), "{y}");
        assert_eq!(look_of(&y).unwrap()["crop"], json!([0.5, 0.0, 0.0, 0.0]));
        // 되돌리면 처음 모습
        let z = look(&look(&y, &json!({ "crop": [0, 0, 0, 0] })).unwrap(), &json!({ "turn": -1 })).unwrap();
        assert_eq!(z, P.replace("\"9\"", "\"0\""));
        // 누운 그림을 좌우로 뒤집으면 도는 쪽이 바뀐다
        let f = look(&x, &json!({ "flip": "h" })).unwrap();
        assert!(f.contains("rot=\"16200000\"") && f.contains("flipH=\"1\""), "{f}");
        let f = look(&look(P, &json!({ "flip": "h" })).unwrap(), &json!({ "flip": "v" })).unwrap();
        assert!(f.contains("rot=\"10800000\"") && !f.contains("flip"), "{f}");
        let r = resize(&x, 100.0, 200.0).unwrap();
        assert!(r.contains("cx=\"2540000\" cy=\"1270000\""), "{r}");
    }
    #[test]
    fn floats_moves_and_comes_back() {
        let x = rewrap(X, "square", 10.0, 0.0, 7).unwrap();
        assert_eq!(wrap_of(&x), Some("square"));
        assert!(x.contains("xmlns:a=\"a\"") && x.contains("<wp:posOffset>127000</wp:posOffset>"));
        let y = place(&x, Some((-5.0, 1.0)), (0.0, 0.0)).unwrap();
        assert!(y.contains("<wp:posOffset>63500</wp:posOffset></wp:positionH>") && y.contains("<wp:posOffset>12700</wp:posOffset></wp:positionV>"), "{y}");
        assert_eq!(wrap_of(&rewrap(&y, "behind", 0.0, 0.0, 7).unwrap()), Some("behind"));
        let z = rewrap(&y, "inline", 0.0, 0.0, 7).unwrap();
        assert!(wrap_of(&z) == Some("inline") && !z.contains("position"));
    }
}
