//! 옛 VML 그림·도형이 놓이는 자리를 DrawingML로 옮기기(OPENDURU PATCH 0018). 도형 자체는 `vmlshape.rs`.
//!
//! 워드는 `<w:pict><v:shape …><v:imagedata r:id="…"/></v:shape></w:pict>` 꼴의 옛(VML) 그림과
//! 문서 개체 미리보기(`<w:object>` 안의 같은 꼴)를 오늘날 그림(DrawingML)과 똑같이 그린다.
//! rdocx는 본문의 VML 그림을 읽지 않아 그림이 빠지므로, 읽기 전에 같은 뜻의 DrawingML로 바꿔 둔다.
//! 바꾸는 규칙은 공개 규격(ECMA-376 VML·DrawingML)의 뜻 그대로다.
//! - `position:absolute`면 떠 있는 그림(wp:anchor), 아니면 글자처럼 놓인 그림(wp:inline)
//! - margin-left/top, width/height, z-index(음수면 글 뒤), mso-position-*(-relative), w10:wrap
//! - `mc:Fallback` 안(새 그림의 대체본)은 건드리지 않는다.

const EMU_PER_PT: f64 = 12700.0;

pub(crate) fn attr<'a>(tag: &'a str, name: &str) -> Option<&'a str> {
    let key = format!(" {name}=\"");
    let s = tag.find(&key)? + key.len();
    let e = tag[s..].find('"')? + s;
    Some(&tag[s..e])
}

/// VML 길이 → pt. 단위 없는 수는 화소(1/96 in)로 본다.
pub(crate) fn length_pt(v: &str) -> Option<f64> {
    let v = v.trim();
    let (num, unit) = match v.find(|c: char| c.is_ascii_alphabetic() || c == '%') {
        Some(k) => (&v[..k], &v[k..]),
        None => (v, "px"),
    };
    let n: f64 = num.trim().parse().ok()?;
    let f = match unit {
        "pt" => 1.0,
        "in" => 72.0,
        "cm" => 72.0 / 2.54,
        "mm" => 72.0 / 25.4,
        "pc" => 12.0,
        "px" => 0.75,
        "emu" => 1.0 / EMU_PER_PT,
        _ => return None,
    };
    Some(n * f).filter(|x| x.is_finite())
}

pub(crate) fn style_map(style: &str) -> Vec<(String, String)> {
    style
        .split(';')
        .filter_map(|kv| {
            let (k, v) = kv.split_once(':')?;
            Some((k.trim().to_ascii_lowercase(), v.trim().to_string()))
        })
        .collect()
}

const WP: &str = r#"xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing""#;

/// 도형이 놓이는 자리(style과 w10:wrap)
pub(crate) struct Placement<'a> {
    style: &'a [(String, String)],
    wrap: String,
}

impl<'a> Placement<'a> {
    pub fn read(style: &'a [(String, String)], block: &str) -> Self {
        let wrap = block.find("<w10:wrap").and_then(|s| block[s..].find('>').map(|e| block[s..=s + e].to_string())).unwrap_or_default();
        Self { style, wrap }
    }
    fn get(&self, k: &str) -> Option<&str> {
        self.style.iter().find(|(n, _)| n == k).map(|(_, v)| v.as_str())
    }
    pub fn offset(&self) -> (f64, f64) {
        let v = |a: &str, b: &str| self.get(a).or(self.get(b)).and_then(length_pt).unwrap_or(0.0);
        (v("margin-left", "left"), v("margin-top", "top"))
    }
    fn align(&self, k: &str) -> Option<&str> {
        self.get(k).filter(|a| matches!(*a, "left" | "center" | "right" | "inside" | "outside" | "top" | "bottom"))
    }
    pub fn aligned(&self) -> bool {
        self.align("mso-position-horizontal").is_some() || self.align("mso-position-vertical").is_some()
    }
    pub fn wraps(&self) -> bool {
        !matches!(attr(&self.wrap, "type"), None | Some("none"))
    }
    pub fn inline(&self, w: f64, h: f64, graphic: &str) -> String {
        let (cx, cy) = ((w * EMU_PER_PT).round() as i64, (h * EMU_PER_PT).round() as i64);
        format!(r#"<w:drawing><wp:inline {WP} distT="0" distB="0" distL="0" distR="0"><wp:extent cx="{cx}" cy="{cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/>{graphic}</wp:inline></w:drawing>"#)
    }
    /// 떠 있는 그림. 기준이 없으면 VML 기본값(가로 text=단, 세로 text=문단).
    pub fn anchor(&self, (x, y): (f64, f64), (w, h): (f64, f64), wraps: bool, graphic: &str) -> String {
        let get = |k: &str| self.get(k);
        let (cx, cy) = (((w * EMU_PER_PT).round() as i64).max(1), ((h * EMU_PER_PT).round() as i64).max(1));
    let h_rel = match get("mso-position-horizontal-relative").unwrap_or("text") {
        "page" => "page",
        "margin" => "margin",
        "char" => "character",
        "left-margin-area" => "leftMargin",
        "right-margin-area" => "rightMargin",
        "inner-margin-area" => "insideMargin",
        "outer-margin-area" => "outsideMargin",
        _ => "column",
    };
    let v_rel = match get("mso-position-vertical-relative").unwrap_or("text") {
        "page" => "page",
        "margin" => "margin",
        "line" => "line",
        "top-margin-area" => "topMargin",
        "bottom-margin-area" => "bottomMargin",
        "inner-margin-area" => "insideMargin",
        "outer-margin-area" => "outsideMargin",
        _ => "paragraph",
    };
    let position = |align: Option<&str>, at: f64| match align {
        Some(a) => format!("<wp:align>{a}</wp:align>"),
        None => format!("<wp:posOffset>{}</wp:posOffset>", (at * EMU_PER_PT).round() as i64),
    };
    let pos_h = position(self.align("mso-position-horizontal"), x);
    let pos_v = position(self.align("mso-position-vertical"), y);
    let z: i64 = get("z-index").and_then(|z| z.parse().ok()).unwrap_or(0);
    let behind = z < 0;
    // 글 뒤 도형의 z-index는 DrawingML relativeHeight에서 503316480을 뺀 값이다
    let height = if behind { (z + 503_316_480).max(0) } else { z.min(i64::from(u32::MAX >> 1)) };
    let wrap_type = if wraps { attr(&self.wrap, "type").unwrap_or("none") } else { "none" };
    let side = attr(&self.wrap, "side").unwrap_or("both");
    let side = match side {
        "left" | "right" | "largest" => side,
        _ => "bothSides",
    };
    let wrap = match wrap_type {
        "square" => format!(r#"<wp:wrapSquare wrapText="{side}"/>"#),
        "tight" | "through" => format!(
            r#"<wp:wrapSquare wrapText="{side}"/>"#
        ),
        "topAndBottom" => "<wp:wrapTopAndBottom/>".to_string(),
        _ => "<wp:wrapNone/>".to_string(),
    };
    let dist = |k: &str, d: f64| -> i64 {
        (get(k).and_then(length_pt).unwrap_or(d) * EMU_PER_PT).round() as i64
    };
    format!(
        concat!(
            r#"<w:drawing><wp:anchor {wp} distT="{dt}" distB="{db}" distL="{dl}" distR="{dr}" simplePos="0" "#,
            r#"relativeHeight="{height}" behindDoc="{behind}" locked="0" layoutInCell="1" allowOverlap="1">"#,
            r#"<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="{h_rel}">{pos_h}</wp:positionH>"#,
            r#"<wp:positionV relativeFrom="{v_rel}">{pos_v}</wp:positionV>"#,
            r#"<wp:extent cx="{cx}" cy="{cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/>{wrap}{graphic}</wp:anchor></w:drawing>"#
        ),
        wp = WP,
        dt = dist("mso-wrap-distance-top", 0.0),
        db = dist("mso-wrap-distance-bottom", 0.0),
        dl = dist("mso-wrap-distance-left", 9.0),
        dr = dist("mso-wrap-distance-right", 9.0),
        height = height,
        behind = u8::from(behind),
        h_rel = h_rel,
        pos_h = pos_h,
        v_rel = v_rel,
        pos_v = pos_v,
        cx = cx,
        cy = cy,
        wrap = wrap,
        graphic = graphic
    )
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn converts_inline_and_floating_pictures() {
        let x = r#"<w:r><w:pict><v:shape style="width:72pt;height:36pt"><v:imagedata r:id="rId5" o:title=""/></v:shape></w:pict></w:r>"#;
        let y = crate::vmlshape::convert(x, &|_, _, _, _| None).unwrap();
        assert!(y.contains("<wp:inline") && y.contains(r#"r:embed="rId5""#) && y.contains(r#"cx="914400""#));
        let x = r#"<w:pict><v:shape style="position:absolute;margin-left:12.4pt;margin-top:-.2pt;width:1in;height:10pt;z-index:-5;mso-position-horizontal-relative:page"><v:imagedata r:id="rId6"/></v:shape></w:pict>"#;
        let y = crate::vmlshape::convert(x, &|_, _, _, _| None).unwrap();
        assert!(y.contains(r#"relativeFrom="page"><wp:posOffset>157480<"#));
        assert!(y.contains(r#"relativeFrom="paragraph"><wp:posOffset>-2540<"#));
        assert!(y.contains(r#"behindDoc="1""#) && y.contains("<wp:wrapNone/>"));
        let fallback = r#"<mc:Fallback><w:pict><v:shape style="width:1pt;height:1pt"><v:imagedata r:id="r"/></v:shape></w:pict></mc:Fallback>"#;
        assert!(crate::vmlshape::convert(fallback, &|_, _, _, _| None).is_none());
    }
}
