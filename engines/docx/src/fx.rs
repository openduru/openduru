//! 도형 읽기 앞 손질(OPENDURU PATCH 0030~).
//!
//! 0030: 묶음 도형의 `a:chExt`(자식 좌표 범위) 한 축이 0이면 rdocx가 묶음 변환을 만들지 못해
//! 자식 도형을 엉뚱하게 그린다. 워드는 그 축을 늘이거나 줄이지 않고(배율 1) 자식을 제 좌표에 그린다
//! (워드 출력 PDF: LO-tdf154478 상자 16개가 자식 좌표 그대로 놓임). 그래서 0인 축을 `a:ext`의 같은 축 값으로
//! 바꿔 배율 1이 되게 한다.

/// 본문·머리글·꼬리글 XML의 `a:xfrm` 안 0인 `a:chExt` 축을 `a:ext` 값으로. 바뀐 것이 없으면 None.
pub fn fix_zero_child_extent(xml: &str) -> Option<String> {
    if !xml.contains("<a:chExt") {
        return None;
    }
    let mut out = String::with_capacity(xml.len());
    let mut rest = xml;
    let mut changed = false;
    while let Some(start) = rest.find("<a:xfrm") {
        let Some(len) = rest[start..].find("</a:xfrm>") else { break };
        let end = start + len + "</a:xfrm>".len();
        out.push_str(&rest[..start]);
        let block = &rest[start..end];
        match fix_block(block) {
            Some(fixed) => {
                out.push_str(&fixed);
                changed = true;
            }
            None => out.push_str(block),
        }
        rest = &rest[end..];
    }
    out.push_str(rest);
    changed.then_some(out)
}

pub(crate) fn attr<'a>(tag: &'a str, name: &str) -> Option<&'a str> {
    let key = format!(" {name}=\"");
    let s = tag.find(&key)? + key.len();
    let e = tag[s..].find('"')? + s;
    Some(&tag[s..e])
}

fn tag_at<'a>(block: &'a str, name: &str) -> Option<(usize, &'a str)> {
    let s = block.find(name)?;
    let e = block[s..].find('>')? + s;
    Some((s, &block[s..=e]))
}

fn fix_block(block: &str) -> Option<String> {
    let (cs, ch) = tag_at(block, "<a:chExt ")?;
    let (_, ext) = tag_at(block, "<a:ext ")?;
    let ccx = attr(ch, "cx")?;
    let ccy = attr(ch, "cy")?;
    if ccx != "0" && ccy != "0" {
        return None;
    }
    let ecx = attr(ext, "cx")?;
    let ecy = attr(ext, "cy")?;
    let ncx = if ccx == "0" { ecx } else { ccx };
    let ncy = if ccy == "0" { ecy } else { ccy };
    if ncx == "0" || ncy == "0" {
        return None;
    }
    let close = if ch.ends_with("/>") { "/>" } else { ">" };
    let new_tag = format!(r#"<a:chExt cx="{ncx}" cy="{ncy}"{close}"#);
    Some(format!("{}{}{}", &block[..cs], new_tag, &block[cs + ch.len()..]))
}

#[cfg(test)]
mod tests {
    #[test]
    fn zero_child_extent_becomes_unit_scale() {
        let x = r#"<a:xfrm><a:off x="0" y="0"/><a:ext cx="600" cy="500"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm>"#;
        let y = super::fix_zero_child_extent(x).unwrap();
        assert!(y.contains(r#"<a:chExt cx="600" cy="500"/>"#));
        let ok = r#"<a:xfrm><a:off x="0" y="0"/><a:ext cx="6" cy="5"/><a:chOff x="0" y="0"/><a:chExt cx="3" cy="5"/></a:xfrm>"#;
        assert!(super::fix_zero_child_extent(ok).is_none());
    }
}

// ───────────────────────── OPENDURU PATCH 0031 ─────────────────────────
// 묶음 도형(wpg:wgp)을 낱개 도형으로 풀기.
//
// rdocx는 떠 있는 묶음 도형을 도형 하나로 보아, 묶음 크기의 상자 하나에 첫 도형 글만 그린다.
// 워드는 묶음 안 도형·그림마다 제 자리(자식 좌표를 묶음 좌표로 바꾼 자리)에 그린다(ECMA-376 a:xfrm의
// off·ext·chOff·chExt 뜻 그대로). 그래서 읽기 전에 떠 있는 묶음을 같은 자리의 낱개 떠 있는 도형들로 바꾼다.
// 글 감싸기가 있는 묶음은 감싸기만 맡는 보이지 않는 상자를 묶음 자리에 하나 남긴다.
// 묶음 자체가 돌아가거나 뒤집혔거나, 위치가 정렬(wp:align)로 주어졌으면 그대로 둔다.

/// `<name` 요소(self-closing 포함)의 끝 위치(닫는 태그 뒤). 같은 이름 중첩을 센다.
pub(crate) fn element_end(s: &str, start: usize, name: &str) -> Option<usize> {
    let open = format!("<{name}");
    let close = format!("</{name}>");
    let first_gt = s[start..].find('>')? + start;
    if s.as_bytes()[first_gt - 1] == b'/' {
        return Some(first_gt + 1);
    }
    let mut depth = 1usize;
    let mut i = first_gt + 1;
    loop {
        let next_open = s[i..].find(&open).map(|k| k + i);
        let next_close = s[i..].find(&close).map(|k| k + i)?;
        match next_open {
            Some(o) if o < next_close => {
                let after = s.as_bytes().get(o + open.len()).copied().unwrap_or(b' ');
                let gt = s[o..].find('>')? + o;
                if (after == b' ' || after == b'>' || after == b'/') && s.as_bytes()[gt - 1] != b'/' {
                    depth += 1;
                }
                i = gt + 1;
            }
            _ => {
                depth -= 1;
                i = next_close + close.len();
                if depth == 0 {
                    return Some(i);
                }
            }
        }
    }
}

fn num(tag: &str, name: &str) -> Option<f64> {
    attr(tag, name)?.parse().ok()
}

#[derive(Clone, Copy)]
struct Map {
    sx: f64,
    sy: f64,
    tx: f64,
    ty: f64,
}

impl Map {
    fn apply(&self, x: f64, y: f64) -> (f64, f64) {
        (self.sx * x + self.tx, self.sy * y + self.ty)
    }
}

struct Leaf {
    uri: &'static str,
    xml: String,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

/// 묶음 xfrm(off, ext, chOff, chExt) → 자식 좌표를 부모 좌표로. 돌림·뒤집기면 None.
fn group_map(grp_sp_pr: &str, include_offset: bool) -> Option<Map> {
    let (_, xfrm_tag) = tag_at(grp_sp_pr, "<a:xfrm")?;
    if attr(xfrm_tag, "rot").is_some_and(|r| r != "0")
        || attr(xfrm_tag, "flipH").is_some_and(|v| v == "1" || v == "true")
        || attr(xfrm_tag, "flipV").is_some_and(|v| v == "1" || v == "true")
    {
        return None;
    }
    let (_, off) = tag_at(grp_sp_pr, "<a:off ")?;
    let (_, ext) = tag_at(grp_sp_pr, "<a:ext ")?;
    let (ox, oy) = (num(off, "x")?, num(off, "y")?);
    let (ex, ey) = (num(ext, "cx")?, num(ext, "cy")?);
    let (cox, coy) = tag_at(grp_sp_pr, "<a:chOff ")
        .and_then(|(_, t)| Some((num(t, "x")?, num(t, "y")?)))
        .unwrap_or((ox, oy));
    let (cex, cey) = tag_at(grp_sp_pr, "<a:chExt ")
        .and_then(|(_, t)| Some((num(t, "cx")?, num(t, "cy")?)))
        .unwrap_or((ex, ey));
    let sx = if cex > 0.0 { ex / cex } else { 1.0 };
    let sy = if cey > 0.0 { ey / cey } else { 1.0 };
    let (bx, by) = if include_offset { (ox, oy) } else { (0.0, 0.0) };
    Some(Map { sx, sy, tx: bx - cox * sx, ty: by - coy * sy })
}

fn compose(outer: Map, inner: Map) -> Map {
    // outer(inner(p))
    Map { sx: outer.sx * inner.sx, sy: outer.sy * inner.sy, tx: outer.sx * inner.tx + outer.tx, ty: outer.sy * inner.ty + outer.ty }
}

/// 묶음 안 자식들을 훑어 낱개 도형으로.
fn collect_children(inner: &str, map: Map, out: &mut Vec<Leaf>) -> Option<()> {
    let mut i = 0;
    while i < inner.len() {
        let rest = &inner[i..];
        let Some(k) = rest.find('<') else { break };
        let p = i + k;
        let r = &inner[p..];
        let (name, uri) = if r.starts_with("<wps:wsp>") || r.starts_with("<wps:wsp ") {
            ("wps:wsp", "http://schemas.microsoft.com/office/word/2010/wordprocessingShape")
        } else if r.starts_with("<pic:pic>") || r.starts_with("<pic:pic ") {
            ("pic:pic", "http://schemas.openxmlformats.org/drawingml/2006/picture")
        } else if r.starts_with("<wpg:grpSp>") || r.starts_with("<wpg:grpSp ") {
            ("wpg:grpSp", "")
        } else if r.starts_with("<wpg:graphicFrame") || r.starts_with("<wpc:") || r.starts_with("<mc:AlternateContent") {
            return None; // 모르는 자식이 있으면 묶음을 그대로 둔다
        } else {
            let e = r.find('>')? + p + 1;
            // 묶음 속성 요소들은 통째로 건너뛴다
            if r.starts_with("<wpg:grpSpPr") || r.starts_with("<wpg:cNvGrpSpPr") || r.starts_with("<wpg:cNvPr") {
                let nm = if r.starts_with("<wpg:grpSpPr") { "wpg:grpSpPr" } else if r.starts_with("<wpg:cNvGrpSpPr") { "wpg:cNvGrpSpPr" } else { "wpg:cNvPr" };
                i = element_end(inner, p, nm)?;
            } else {
                i = e;
            }
            continue;
        };
        let end = element_end(inner, p, name)?;
        let el = &inner[p..end];
        if name == "wpg:grpSp" {
            let gs = el.find("<wpg:grpSpPr")?;
            let ge = element_end(el, gs, "wpg:grpSpPr")?;
            let child = group_map(&el[gs..ge], true)?;
            let body_start = el.find('>')? + 1;
            let body = &el[body_start..el.len() - "</wpg:grpSp>".len()];
            collect_children(body, compose(map, child), out)?;
        } else {
            let xs = el.find("<a:xfrm")?;
            let xe = element_end(el, xs, "a:xfrm")?;
            let xfrm = &el[xs..xe];
            let (_, xtag) = tag_at(xfrm, "<a:xfrm")?;
            let (_, off) = tag_at(xfrm, "<a:off ")?;
            let (_, ext) = tag_at(xfrm, "<a:ext ")?;
            let (x0, y0) = map.apply(num(off, "x")?, num(off, "y")?);
            let (w, h) = (num(ext, "cx")? * map.sx, num(ext, "cy")? * map.sy);
            let mut keep = String::new();
            for a in ["rot", "flipH", "flipV"] {
                if let Some(v) = attr(xtag, a) {
                    keep.push_str(&format!(r#" {a}="{v}""#));
                }
            }
            let new_xfrm = format!(
                r#"<a:xfrm{keep}><a:off x="0" y="0"/><a:ext cx="{}" cy="{}"/></a:xfrm>"#,
                w.round() as i64,
                h.round() as i64
            );
            let xml = format!("{}{}{}", &el[..xs], new_xfrm, &el[xe..]);
            out.push(Leaf { uri, xml, x: x0, y: y0, w, h });
        }
        i = end;
    }
    Some(())
}

/// 묶음이 놓인 구역의 용지와 여백(EMU): (시작, 끝, 용지 길이)를 가로와 세로로.
#[derive(Clone, Copy)]
struct Sheet {
    across: [f64; 3],
    down: [f64; 3],
}

impl Sheet {
    /// 그 자리 뒤에 처음 나오는 구역 속성이 그 자리의 구역이다(ECMA-376 17.6.17). 머리글·꼬리글에는 없다.
    fn after(xml: &str) -> Option<Self> {
        let s = xml.find("<w:sectPr")?;
        let sect = &xml[s..element_end(xml, s, "w:sectPr")?];
        let (_, size) = tag_at(sect, "<w:pgSz")?;
        let (_, margin) = tag_at(sect, "<w:pgMar")?;
        let of = |tag: &str, name: &str| num(tag, name).map(|v| v * 635.0);
        let (w, h) = (of(size, "w:w")?, of(size, "w:h")?);
        let gutter = of(margin, "w:gutter").unwrap_or(0.0);
        Some(Self {
            across: [of(margin, "w:left")? + gutter, w - of(margin, "w:right")?, w],
            down: [of(margin, "w:top")?.abs(), h - of(margin, "w:bottom")?.abs(), h],
        })
    }
}

/// 묶음의 자리: 기준과 거기서 떨어진 거리. 맞춤(wp:align)은 용지와 여백을 기준으로 한 것만 용지에서 잰 거리로 바꾼다.
fn placed<'a>(position: &'a str, axis: Option<[f64; 3]>, size: f64) -> Option<(&'a str, f64)> {
    let from = attr(&position[..position.find('>')?], "relativeFrom")?;
    let inside = |name: &str| -> Option<&'a str> {
        let s = position.find(&format!("<{name}>"))? + name.len() + 2;
        Some(position[s..position[s..].find('<')? + s].trim())
    };
    let Some(align) = inside("wp:align") else {
        return Some((from, inside("wp:posOffset")?.parse().ok()?));
    };
    let [start, end, whole] = axis?;
    let (start, end) = match from {
        "margin" => (start, end),
        "page" => (0.0, whole),
        _ => return None,
    };
    let at = match align {
        "left" | "top" => start,
        "center" => (start + end - size) / 2.0,
        "right" | "bottom" => end - size,
        _ => return None,
    };
    Some(("page", at))
}

fn explode_anchor(drawing: &str, next_id: &mut u32, sheet: Option<Sheet>) -> Option<String> {
    let a_start = drawing.find("<wp:anchor")?;
    let a_end = element_end(drawing, a_start, "wp:anchor")?;
    let anchor = &drawing[a_start..a_end];
    let (_, open_tag) = tag_at(anchor, "<wp:anchor")?;
    let ph_s = anchor.find("<wp:positionH")?;
    let ph = &anchor[ph_s..element_end(anchor, ph_s, "wp:positionH")?];
    let pv_s = anchor.find("<wp:positionV")?;
    let pv = &anchor[pv_s..element_end(anchor, pv_s, "wp:positionV")?];
    let (_, extent) = tag_at(anchor, "<wp:extent ")?;
    let (rel_h, gx) = placed(ph, sheet.map(|s| s.across), num(extent, "cx")?)?;
    let (rel_v, gy) = placed(pv, sheet.map(|s| s.down), num(extent, "cy")?)?;
    let wrap_s = anchor.find("<wp:wrap")?;
    let wrap_name_end = anchor[wrap_s + 1..].find(|c: char| c == ' ' || c == '/' || c == '>')? + wrap_s + 1;
    let wrap_name = &anchor[wrap_s + 1..wrap_name_end];
    let wrap = &anchor[wrap_s..element_end(anchor, wrap_s, wrap_name)?];
    let g_s = anchor.find("<wpg:wgp")?;
    let g_e = element_end(anchor, g_s, "wpg:wgp")?;
    let wgp = &anchor[g_s..g_e];
    let gp_s = wgp.find("<wpg:grpSpPr")?;
    let gp_e = element_end(wgp, gp_s, "wpg:grpSpPr")?;
    let top = group_map(&wgp[gp_s..gp_e], false)?;
    let body = &wgp[wgp.find('>')? + 1..wgp.len() - "</wpg:wgp>".len()];
    let mut leaves = Vec::new();
    collect_children(body, top, &mut leaves)?;
    if leaves.is_empty() {
        return None;
    }
    let wp_ns = r#"xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing""#;
    let a_ns = r#"xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main""#;
    let mut out = String::new();
    let head = |tag: &str| -> String {
        // 원래 anchor 여는 태그를 쓰되 wp 이름공간을 확실히
        if tag.contains("xmlns:wp=") { tag.to_string() } else { tag.replacen("<wp:anchor", &format!("<wp:anchor {wp_ns}"), 1) }
    };
    // rdocx는 한 글자 조각(w:r) 안의 떠 있는 도형을 하나만 그리므로 도형마다 조각을 나눈다.
    let sep = "</w:r><w:r>";
    if wrap_name != "wp:wrapNone" {
        // 감싸기만 맡는 보이지 않는 상자
        let id = *next_id;
        *next_id += 1;
        out.push_str(&format!(
            concat!(
                "<w:drawing>{head}<wp:simplePos x=\"0\" y=\"0\"/>{ph}{pv}{extent}<wp:effectExtent l=\"0\" t=\"0\" r=\"0\" b=\"0\"/>{wrap}",
                "<wp:docPr id=\"{id}\" name=\"OpenDuru group wrap {id}\"/><wp:cNvGraphicFramePr/>",
                "<a:graphic {a_ns}><a:graphicData uri=\"http://schemas.microsoft.com/office/word/2010/wordprocessingShape\">",
                "<wps:wsp xmlns:wps=\"http://schemas.microsoft.com/office/word/2010/wordprocessingShape\"><wps:cNvSpPr/><wps:spPr><a:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"{cx}\" cy=\"{cy}\"/></a:xfrm>",
                "<a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></wps:spPr><wps:bodyPr/></wps:wsp>",
                "</a:graphicData></a:graphic></wp:anchor></w:drawing>"
            ),
            head = head(open_tag),
            ph = ph,
            pv = pv,
            extent = extent,
            wrap = wrap,
            id = id,
            a_ns = a_ns,
            cx = attr(extent, "cx")?,
            cy = attr(extent, "cy")?,
        ));
    }
    for leaf in leaves {
        if !out.is_empty() {
            out.push_str(sep);
        }
        let id = *next_id;
        *next_id += 1;
        let ns = if leaf.uri.ends_with("picture") {
            r#" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture""#
        } else {
            r#" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape""#
        };
        let first_gt = leaf.xml.find('>')?;
        let (lead, tail) = leaf.xml.split_at(first_gt);
        let leaf_xml = if lead.contains("xmlns:") { leaf.xml.clone() } else { format!("{lead}{ns}{tail}") };
        out.push_str(&format!(
            concat!(
                "<w:drawing>{head}<wp:simplePos x=\"0\" y=\"0\"/>",
                "<wp:positionH relativeFrom=\"{rh}\"><wp:posOffset>{x}</wp:posOffset></wp:positionH>",
                "<wp:positionV relativeFrom=\"{rv}\"><wp:posOffset>{y}</wp:posOffset></wp:positionV>",
                "<wp:extent cx=\"{w}\" cy=\"{h}\"/><wp:effectExtent l=\"0\" t=\"0\" r=\"0\" b=\"0\"/><wp:wrapNone/>",
                "<wp:docPr id=\"{id}\" name=\"OpenDuru group part {id}\"/><wp:cNvGraphicFramePr/>",
                "<a:graphic {a_ns}><a:graphicData uri=\"{uri}\">{leaf}</a:graphicData></a:graphic></wp:anchor></w:drawing>"
            ),
            head = head(open_tag),
            rh = rel_h,
            rv = rel_v,
            x = (gx + leaf.x).round() as i64,
            y = (gy + leaf.y).round() as i64,
            w = leaf.w.round().max(1.0) as i64,
            h = leaf.h.round().max(1.0) as i64,
            id = id,
            a_ns = a_ns,
            uri = leaf.uri,
            leaf = leaf_xml,
        ));
    }
    Some(out)
}

/// 본문·머리글·꼬리글 XML의 떠 있는 묶음 도형을 낱개 도형으로. 바뀐 것이 없으면 None.
pub fn explode_groups(xml: &str) -> Option<String> {
    if !xml.contains("<wpg:wgp") {
        return None;
    }
    let mut out = String::with_capacity(xml.len() + 1024);
    let mut i = 0;
    let mut changed = false;
    let mut next_id = 0x4F45_0000u32;
    loop {
        let nd = xml[i..].find("<w:drawing>").map(|k| k + i);
        let na = xml[i..].find("<mc:AlternateContent").map(|k| k + i);
        let (s, is_ac) = match (nd, na) {
            (Some(d), Some(a)) if a < d => (a, true),
            (Some(d), _) => (d, false),
            (None, Some(a)) => (a, true),
            (None, None) => break,
        };
        let name = if is_ac { "mc:AlternateContent" } else { "w:drawing" };
        let Some(e) = element_end(xml, s, name) else { break };
        out.push_str(&xml[i..s]);
        let block = &xml[s..e];
        // mc:AlternateContent면 워드가 고르는 mc:Choice의 그림을 풀고, 대체본째 바꾼다.
        let target = if is_ac {
            block.find("<mc:Choice").and_then(|c| {
                let ce = element_end(block, c, "mc:Choice")?;
                let ch = &block[c..ce];
                let ds = ch.find("<w:drawing>")?;
                let de = element_end(ch, ds, "w:drawing")?;
                Some(ch[ds..de].to_string())
            })
        } else {
            Some(block.to_string())
        };
        let fixed = target.and_then(|d| {
            if d.contains("<wpg:wgp") && d.contains("<wp:anchor") {
                explode_anchor(&d, &mut next_id, Sheet::after(&xml[e..]))
            } else {
                None
            }
        });
        match fixed {
            Some(f) => {
                out.push_str(&f);
                changed = true;
            }
            None => out.push_str(block),
        }
        i = e;
    }
    out.push_str(&xml[i..]);
    changed.then_some(out)
}

#[cfg(test)]
mod group_tests {
    #[test]
    fn explodes_a_floating_group() {
        let x = concat!(
            r#"<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="5" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">"#,
            r#"<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>1000</wp:posOffset></wp:positionH>"#,
            r#"<wp:positionV relativeFrom="paragraph"><wp:posOffset>2000</wp:posOffset></wp:positionV><wp:extent cx="200" cy="100"/><wp:wrapNone/><wp:docPr id="1" name="g"/>"#,
            r#"<a:graphic><a:graphicData uri="g"><wpg:wgp><wpg:cNvGrpSpPr/><wpg:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="200" cy="100"/><a:chOff x="0" y="0"/><a:chExt cx="400" cy="200"/></a:xfrm></wpg:grpSpPr>"#,
            r#"<wps:wsp><wps:cNvPr id="2" name="r"/><wps:spPr><a:xfrm rot="60000"><a:off x="100" y="40"/><a:ext cx="40" cy="20"/></a:xfrm><a:prstGeom prst="rect"/></wps:spPr><wps:bodyPr/></wps:wsp>"#,
            r#"</wpg:wgp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>"#
        );
        let y = super::explode_groups(x).unwrap();
        assert!(y.contains("<wp:posOffset>1050</wp:posOffset>"), "{y}");
        assert!(y.contains("<wp:posOffset>2020</wp:posOffset>"));
        assert!(y.contains(r#"<a:xfrm rot="60000"><a:off x="0" y="0"/><a:ext cx="20" cy="10"/>"#));
        assert!(!y.contains("wpg:wgp"));
        // 여백 가운데로 맞춘 묶음: 여백 사이(1,500~5,500)의 가운데에서 묶음 폭의 절반만큼 왼쪽
        let x = x.replace(r#"relativeFrom="column"><wp:posOffset>1000</wp:posOffset>"#, r#"relativeFrom="margin"><wp:align>center</wp:align>"#);
        assert!(super::explode_groups(&x).is_none());
        let y = super::explode_groups(&format!(r#"{x}<w:sectPr><w:pgSz w:w="6000" w:h="9000"/><w:pgMar w:top="1000" w:right="500" w:bottom="1000" w:left="1500"/></w:sectPr>"#)).unwrap();
        let at = 3500 * 635 - 100 + 50;
        assert!(y.contains(&format!(r#"<wp:positionH relativeFrom="page"><wp:posOffset>{at}</wp:posOffset>"#)), "{y}");
    }
}

// ───────────────────────── OPENDURU PATCH 0033 ─────────────────────────
// 도형 스타일(wps:style)의 채움·선을 도형 속성에 바로 적기.
//
// 워드는 도형 속성(wps:spPr)에 채움·선이 없으면 wps:style의 fillRef·lnRef(색과 테마 선 굵기)로 그린다
// (ECMA-376 20.1.4.2). rdocx는 spPr의 srgbClr만 읽어 이런 도형을 채움·선 없이 그린다. 그래서 읽기 전에
// 스타일 색을 테마로 풀어(lumMod·lumOff·shade·tint 반영) spPr에 a:solidFill·a:ln으로 적는다.

/// 테마의 색 체계(이름 → RRGGBB)와 선 굵기 목록(EMU).
pub struct ThemeInfo {
    colors: Vec<(String, String)>,
    line_widths: Vec<i64>,
    /// OPENDURU PATCH 0110: 글자 색을 정해 둔 스타일(물려받은 것까지). 빈 이름은 기본 문단 스타일.
    colored_styles: Vec<String>,
}

impl ThemeInfo {
    pub fn parse(theme: &str) -> Self {
        let mut colors = Vec::new();
        if let Some(s) = theme.find("<a:clrScheme") {
            let e = theme[s..].find("</a:clrScheme>").map_or(theme.len(), |k| s + k);
            let scheme = &theme[s..e];
            for name in ["dk1", "lt1", "dk2", "lt2", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6", "hlink", "folHlink"] {
                let open = format!("<a:{name}>");
                if let Some(k) = scheme.find(&open) {
                    let body = &scheme[k..scheme[k..].find(&format!("</a:{name}>")).map_or(scheme.len(), |j| k + j)];
                    let val = tag_at(body, "<a:srgbClr")
                        .and_then(|(_, t)| attr(t, "val"))
                        .or_else(|| tag_at(body, "<a:sysClr").and_then(|(_, t)| attr(t, "lastClr")));
                    if let Some(v) = val {
                        colors.push((name.to_string(), v.to_string()));
                    }
                }
            }
        }
        let mut line_widths = Vec::new();
        if let Some(s) = theme.find("<a:lnStyleLst") {
            let e = theme[s..].find("</a:lnStyleLst>").map_or(theme.len(), |k| s + k);
            let mut rest = &theme[s..e];
            while let Some(k) = rest.find("<a:ln ").or_else(|| rest.find("<a:ln>")) {
                let t_end = rest[k..].find('>').map_or(rest.len(), |j| k + j);
                let tag = &rest[k..t_end];
                line_widths.push(attr(tag, "w").and_then(|w| w.parse().ok()).unwrap_or(9525));
                rest = &rest[t_end..];
            }
        }
        Self { colors, line_widths, colored_styles: vec![] }
    }

    pub fn with_styles(mut self, styles: &str) -> Self {
        let mut all = vec![];
        for part in styles.split("<w:style ").skip(1) {
            let body = &part[..part.find("</w:style>").unwrap_or(part.len())];
            let Some(head) = body.find('>').map(|e| format!("<w:style {}", &body[..=e])) else { continue };
            let based = tag_at(body, "<w:basedOn ").and_then(|(_, t)| attr(t, "w:val")).unwrap_or("").to_string();
            let default = attr(&head, "w:default") == Some("1") && attr(&head, "w:type") == Some("paragraph");
            all.push((attr(&head, "w:styleId").unwrap_or("").to_string(), based, body.contains("<w:color "), default));
        }
        for (id, _, _, default) in &all {
            let mut at = id;
            for _ in 0..20 {
                let Some((_, based, colored, _)) = all.iter().find(|x| x.0 == *at) else { break };
                if *colored {
                    self.colored_styles.push(id.clone());
                    if *default {
                        self.colored_styles.push(String::new());
                    }
                    break;
                }
                at = based;
            }
        }
        self
    }

    fn scheme(&self, name: &str) -> Option<&str> {
        let name = match name {
            "tx1" => "dk1",
            "bg1" => "lt1",
            "tx2" => "dk2",
            "bg2" => "lt2",
            other => other,
        };
        self.colors.iter().find(|(n, _)| n == name).map(|(_, v)| v.as_str())
    }
}

fn hex_rgb(v: &str) -> Option<[f64; 3]> {
    if v.len() != 6 {
        return None;
    }
    let p = |i: usize| u8::from_str_radix(&v[i..i + 2], 16).ok().map(|b| f64::from(b) / 255.0);
    Some([p(0)?, p(2)?, p(4)?])
}

fn rgb_hex(c: [f64; 3]) -> String {
    let b = |x: f64| (x.clamp(0.0, 1.0) * 255.0).round() as u8;
    format!("{:02X}{:02X}{:02X}", b(c[0]), b(c[1]), b(c[2]))
}

fn to_hsl(c: [f64; 3]) -> [f64; 3] {
    let max = c[0].max(c[1]).max(c[2]);
    let min = c[0].min(c[1]).min(c[2]);
    let l = (max + min) / 2.0;
    if (max - min).abs() < 1e-12 {
        return [0.0, 0.0, l];
    }
    let d = max - min;
    let s = if l > 0.5 { d / (2.0 - max - min) } else { d / (max + min) };
    let h = if max == c[0] {
        (c[1] - c[2]) / d + if c[1] < c[2] { 6.0 } else { 0.0 }
    } else if max == c[1] {
        (c[2] - c[0]) / d + 2.0
    } else {
        (c[0] - c[1]) / d + 4.0
    } / 6.0;
    [h, s, l]
}

fn from_hsl(hsl: [f64; 3]) -> [f64; 3] {
    let [h, s, l] = hsl;
    if s == 0.0 {
        return [l, l, l];
    }
    let q = if l < 0.5 { l * (1.0 + s) } else { l + s - l * s };
    let p = 2.0 * l - q;
    let f = |mut t: f64| {
        if t < 0.0 { t += 1.0; }
        if t > 1.0 { t -= 1.0; }
        if t < 1.0 / 6.0 { p + (q - p) * 6.0 * t } else if t < 0.5 { q } else if t < 2.0 / 3.0 { p + (q - p) * (2.0 / 3.0 - t) * 6.0 } else { p }
    };
    [f(h + 1.0 / 3.0), f(h), f(h - 1.0 / 3.0)]
}

/// 색 요소(srgbClr·schemeClr와 그 변형)를 RRGGBB로. 완전 투명이면 None.
fn resolve_color(el: &str, theme: &ThemeInfo) -> Option<String> {
    let (_, head) = tag_at(el, "<a:")?;
    let base = if head.starts_with("<a:srgbClr") {
        attr(head, "val")?.to_string()
    } else if head.starts_with("<a:schemeClr") {
        theme.scheme(attr(head, "val")?)?.to_string()
    } else if head.starts_with("<a:sysClr") {
        attr(head, "lastClr")?.to_string()
    } else if head.starts_with("<a:prstClr") {
        match attr(head, "val")? {
            "black" => "000000".into(),
            "white" => "FFFFFF".into(),
            _ => return None,
        }
    } else {
        return None;
    };
    let mut c = hex_rgb(&base)?;
    let modval = |name: &str| -> Option<f64> {
        let (_, t) = tag_at(el, &format!("<a:{name} "))?;
        Some(attr(t, "val")?.parse::<f64>().ok()? / 100000.0)
    };
    if modval("alpha").is_some_and(|a| a <= 0.0) {
        return None;
    }
    if let Some(t) = modval("tint") {
        c = c.map(|x| x + (1.0 - x) * (1.0 - t));
    }
    if let Some(s) = modval("shade") {
        c = c.map(|x| x * s);
    }
    if modval("lumMod").is_some() || modval("lumOff").is_some() {
        let mut hsl = to_hsl(c);
        hsl[2] = hsl[2] * modval("lumMod").unwrap_or(1.0) + modval("lumOff").unwrap_or(0.0);
        hsl[2] = hsl[2].clamp(0.0, 1.0);
        c = from_hsl(hsl);
    }
    Some(rgb_hex(c))
}

fn style_ref(style: &str, name: &str) -> Option<(i64, String)> {
    let s = style.find(&format!("<a:{name} "))?;
    let e = element_end(style, s, &format!("a:{name}"))?;
    let el = &style[s..e];
    let (_, tag) = tag_at(el, &format!("<a:{name}"))?;
    // `fontRef`의 idx는 숫자가 아니라 major·minor다.
    let idx: i64 = attr(tag, "idx")?.parse().ok().or((name == "fontRef").then_some(1))?;
    let inner_start = tag.len();
    Some((idx, el[inner_start..].to_string()))
}

/// OPENDURU PATCH 0083: 도형 속성(`wps:spPr`)에 바로 적힌 테마 색을 RRGGBB로. 비치는 정도(alpha)는 옮긴다(0118).
fn fix_scheme_colors(wsp: &str, theme: &ThemeInfo) -> Option<String> {
    let start = wsp.find("<wps:spPr")?;
    let end = element_end(wsp, start, "wps:spPr")?;
    let mut out = wsp[..start].to_string();
    let mut i = start;
    let mut changed = false;
    while let Some(k) = wsp[i..end].find("<a:solidFill>") {
        let s = i + k;
        let e = element_end(wsp, s, "a:solidFill")?;
        out.push_str(&wsp[i..s]);
        let el = &wsp[s + "<a:solidFill>".len()..e];
        let color = el.contains("<a:schemeClr").then(|| resolve_color(el, theme)).flatten();
        let alpha = tag_at(el, "<a:alpha ").and_then(|(_, t)| attr(t, "val")).filter(|a| *a != "100000");
        match color {
            Some(c) => {
                out.push_str(&match alpha {
                    Some(alpha) => format!(r#"<a:solidFill><a:srgbClr val="{c}"><a:alpha val="{alpha}"/></a:srgbClr></a:solidFill>"#),
                    None => format!(r#"<a:solidFill><a:srgbClr val="{c}"/></a:solidFill>"#),
                });
                changed = true;
            }
            None => out.push_str(&wsp[s..e]),
        }
        i = e;
    }
    out.push_str(&wsp[i..]);
    changed.then_some(out)
}

fn fix_shape_style(wsp: &str, theme: &ThemeInfo) -> Option<String> {
    let st_s = wsp.find("<wps:style>")?;
    let st_e = element_end(wsp, st_s, "wps:style")?;
    let style = &wsp[st_s..st_e];
    let sp_s = wsp.find("<wps:spPr")?;
    let sp_e = element_end(wsp, sp_s, "wps:spPr")?;
    let sp = &wsp[sp_s..sp_e];
    if sp.ends_with("/>") {
        return None;
    }
    let ln_pos = sp.find("<a:ln>").or_else(|| sp.find("<a:ln "));
    let ln_end = ln_pos.and_then(|p| element_end(sp, p, "a:ln"));
    let outside_ln = match (ln_pos, ln_end) {
        (Some(p), Some(e)) => format!("{}{}", &sp[..p], &sp[e..]),
        _ => sp.to_string(),
    };
    let has_fill = ["<a:solidFill", "<a:noFill", "<a:gradFill", "<a:blipFill", "<a:pattFill", "<a:grpFill"]
        .iter()
        .any(|k| outside_ln.contains(k));
    let mut new_sp = sp.to_string();
    let mut changed = false;
    // 선
    let ln_has_fill = match (ln_pos, ln_end) {
        (Some(p), Some(e)) => ["<a:solidFill", "<a:noFill", "<a:gradFill", "<a:pattFill"].iter().any(|k| sp[p..e].contains(k)),
        _ => false,
    };
    if !ln_has_fill {
        if let Some((idx, color_el)) = style_ref(style, "lnRef") {
            if idx > 0 {
                let w = theme.line_widths.get((idx - 1) as usize).copied().unwrap_or(9525);
                let fill = match resolve_color(&color_el, theme) {
                    Some(c) => format!(r#"<a:solidFill><a:srgbClr val="{c}"/></a:solidFill>"#),
                    None => "<a:noFill/>".to_string(),
                };
                new_sp = match (ln_pos, ln_end) {
                    (Some(p), Some(e)) => {
                        let ln = &sp[p..e];
                        let (_, ln_tag) = tag_at(ln, "<a:ln")?;
                        let tag_open = if ln_tag.ends_with("/>") { ln_tag[..ln_tag.len() - 2].to_string() } else { ln_tag[..ln_tag.len() - 1].to_string() };
                        let tag_open = if attr(&tag_open, "w").is_none() { format!(r#"{tag_open} w="{w}""#) } else { tag_open };
                        let inner = if ln_tag.ends_with("/>") { String::new() } else { ln[ln_tag.len()..ln.len() - "</a:ln>".len()].to_string() };
                        format!("{}{}>{}{}</a:ln>{}", &sp[..p], tag_open, fill, inner, &sp[e..])
                    }
                    _ => {
                        let close = new_sp.rfind("</wps:spPr>")?;
                        format!(r#"{}<a:ln w="{w}">{fill}</a:ln>{}"#, &new_sp[..close], &new_sp[close..])
                    }
                };
                changed = true;
            }
        }
    }
    // 채움: 기하 다음, 선 앞에
    if !has_fill {
        if let Some((idx, color_el)) = style_ref(style, "fillRef") {
            if idx > 0 {
                let fill = match resolve_color(&color_el, theme) {
                    Some(c) => format!(r#"<a:solidFill><a:srgbClr val="{c}"/></a:solidFill>"#),
                    None => "<a:noFill/>".to_string(),
                };
                let at = new_sp
                    .find("<a:ln>")
                    .or_else(|| new_sp.find("<a:ln "))
                    .or_else(|| new_sp.find("<a:effectLst"))
                    .or_else(|| new_sp.rfind("</wps:spPr>"))?;
                new_sp = format!("{}{}{}", &new_sp[..at], fill, &new_sp[at..]);
                changed = true;
            }
        }
    }
    changed.then(|| format!("{}{}{}", &wsp[..sp_s], new_sp, &wsp[sp_e..]))
}

/// OPENDURU PATCH 0110: 도형 안 글의 색을 글자에도 스타일에도 정하지 않았으면 워드는 도형 스타일의
/// `a:fontRef` 색으로 그린다(진한 도형의 흰 글). 검정은 원래 기본이라 적지 않는다.
fn fix_font_color(wsp: &str, theme: &ThemeInfo) -> Option<String> {
    let style_start = wsp.find("<wps:style>")?;
    let style = &wsp[style_start..element_end(wsp, style_start, "wps:style")?];
    let color = resolve_color(&style_ref(style, "fontRef")?.1, theme).filter(|c| c != "000000")?;
    let start = wsp.find("<wps:txbx")?;
    let end = element_end(wsp, start, "wps:txbx")?;
    let colored = |id: &str| theme.colored_styles.iter().any(|x| x == id);
    let (mut out, mut i, mut paragraph) = (wsp[..start].to_string(), start, false);
    let mut changed = false;
    while let Some(k) = wsp[i..end].find("<w:") {
        let s = i + k;
        let e = s + wsp[s..end].find('>')? + 1;
        let tag = &wsp[s..e];
        out.push_str(&wsp[i..e]);
        i = e;
        match tag[3..].split([' ', '>', '/']).next() {
            Some("p") => paragraph = colored(""),
            Some("pStyle") => paragraph = colored(attr(tag, "w:val").unwrap_or("")),
            Some("r") if !paragraph && !tag.ends_with("/>") => {
                let mark = format!(r#"<w:color w:val="{color}"/>"#);
                if wsp[e..end].starts_with("<w:rPr>") {
                    let props = &wsp[e..element_end(wsp, e, "w:rPr")?];
                    let by_style = tag_at(props, "<w:rStyle ").and_then(|(_, t)| attr(t, "w:val")).is_some_and(colored);
                    if props.contains("<w:color ") || by_style {
                        continue;
                    }
                    out.push_str("<w:rPr>");
                    out.push_str(&mark);
                    i = e + "<w:rPr>".len();
                } else {
                    out.push_str(&format!("<w:rPr>{mark}</w:rPr>"));
                }
                changed = true;
            }
            _ => {}
        }
    }
    out.push_str(&wsp[i..]);
    changed.then_some(out)
}

/// 본문 XML의 모든 wps 도형에 스타일 채움·선을 적는다. 바뀐 것이 없으면 None.
pub fn apply_shape_styles(xml: &str, theme: &ThemeInfo) -> Option<String> {
    if !xml.contains("<wps:wsp") {
        return None;
    }
    let mut out = String::with_capacity(xml.len());
    let mut i = 0;
    let mut changed = false;
    while let Some(k) = xml[i..].find("<wps:wsp") {
        let s = i + k;
        let after = xml.as_bytes().get(s + 8).copied().unwrap_or(b' ');
        if after != b'>' && after != b' ' {
            out.push_str(&xml[i..s + 8]);
            i = s + 8;
            continue;
        }
        let Some(e) = element_end(xml, s, "wps:wsp") else { break };
        out.push_str(&xml[i..s]);
        let lettered = fix_font_color(&xml[s..e], theme);
        let colored = fix_scheme_colors(lettered.as_deref().unwrap_or(&xml[s..e]), theme).or(lettered);
        match fix_shape_style(colored.as_deref().unwrap_or(&xml[s..e]), theme).or(colored) {
            Some(f) => {
                out.push_str(&f);
                changed = true;
            }
            None => out.push_str(&xml[s..e]),
        }
        i = e;
    }
    out.push_str(&xml[i..]);
    changed.then_some(out)
}

#[cfg(test)]
mod style_tests {
    #[test]
    fn a_theme_color_written_on_the_shape_is_resolved() {
        let theme = super::ThemeInfo::parse(r#"<a:clrScheme name="x"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1></a:clrScheme>"#);
        let x = r#"<wps:wsp><wps:spPr><a:noFill/><a:ln w="1"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill></a:ln></wps:spPr></wps:wsp>"#;
        assert!(super::apply_shape_styles(x, &theme).unwrap().contains(r#"<a:solidFill><a:srgbClr val="000000"/></a:solidFill>"#));
    }

    #[test]
    fn text_in_a_shape_takes_the_font_color_of_its_style() {
        let styles = r#"<w:style w:type="paragraph" w:styleId="A"><w:rPr><w:color w:val="FF0000"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="B"><w:basedOn w:val="A"/></w:style>"#;
        let theme = super::ThemeInfo::parse(r#"<a:clrScheme><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1></a:clrScheme>"#).with_styles(styles);
        let x = r#"<wps:wsp><wps:spPr/><wps:style><a:fontRef idx="minor"><a:schemeClr val="lt1"/></a:fontRef></wps:style><wps:txbx><w:txbxContent><w:p><w:r><w:t>1</w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>2</w:t></w:r><w:r><w:rPr><w:color w:val="00FF00"/></w:rPr><w:t>3</w:t></w:r></w:p><w:p><w:pPr><w:pStyle w:val="B"/></w:pPr><w:r><w:t>4</w:t></w:r></w:p></w:txbxContent></wps:txbx></wps:wsp>"#;
        let y = super::apply_shape_styles(x, &theme).unwrap();
        assert!(y.contains(r#"<w:r><w:rPr><w:color w:val="FFFFFF"/></w:rPr><w:t>1"#), "{y}");
        assert!(y.contains(r#"<w:rPr><w:color w:val="FFFFFF"/><w:b/></w:rPr><w:t>2"#), "{y}");
        assert_eq!(y.matches("FFFFFF").count(), 2, "{y}");
    }

    #[test]
    fn style_fill_and_line_are_written_out() {
        let theme = super::ThemeInfo::parse(r#"<a:clrScheme><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1><a:accent1><a:srgbClr val="4472C4"/></a:accent1></a:clrScheme><a:lnStyleLst><a:ln w="6350"/><a:ln w="12700"/><a:ln w="19050"/></a:lnStyleLst>"#);
        let x = r#"<wps:wsp><wps:spPr><a:xfrm/><a:prstGeom prst="rect"/></wps:spPr><wps:style><a:lnRef idx="2"><a:schemeClr val="accent1"><a:shade val="50000"/></a:schemeClr></a:lnRef><a:fillRef idx="1"><a:schemeClr val="accent1"/></a:fillRef><a:effectRef idx="0"><a:schemeClr val="accent1"/></a:effectRef></wps:style><wps:bodyPr/></wps:wsp>"#;
        let y = super::apply_shape_styles(x, &theme).unwrap();
        assert!(y.contains(r#"<a:solidFill><a:srgbClr val="4472C4"/></a:solidFill><a:ln w="12700"><a:solidFill><a:srgbClr val="223962"/></a:solidFill></a:ln>"#), "{y}");
    }
}
