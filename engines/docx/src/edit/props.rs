//! 글자·문단 모양: 앱이 보낸 값 → XML 요소, 문서에 적힌 값(스타일까지 풀어서) → 앱이 보일 값
use super::ops::{RPR, PPR};
use super::tree::{attr, escape_attr, with_attr, Tree};
use serde_json::{json, Value};
use std::collections::HashMap;

pub type Sets = Vec<(&'static str, Option<String>)>;

fn known(list: &'static [&'static str], name: &str) -> &'static str {
    list.iter().find(|n| **n == name).copied().unwrap_or("")
}
/// `outer`(rPr·pPr) 바로 아래 요소의 여는 태그
fn tag(outer: &str, name: &str) -> Option<String> {
    let t = Tree::parse(outer).filter(|t| !t.nodes.is_empty())?;
    let k = t.child(0, name)?;
    Some(t.open(k).trim_end_matches('>').trim_end_matches('/').trim_end().to_string() + "/>")
}
fn changed(outer: &str, name: &str, values: &[(&str, Option<String>)]) -> Option<String> {
    let mut t = tag(outer, name).unwrap_or(format!("<{name}/>"));
    for (k, v) in values { t = with_attr(&t, k, v.as_deref()) }
    (t != format!("<{name}/>")).then_some(t)
}

const HIGHLIGHTS: &[(&str, &str)] = &[("FFFF00", "yellow"), ("00FF00", "green"), ("00FFFF", "cyan"), ("FF00FF", "magenta"), ("0000FF", "blue"), ("FF0000", "red"), ("000080", "darkBlue"), ("008080", "darkCyan"), ("008000", "darkGreen"), ("800080", "darkMagenta"), ("800000", "darkRed"), ("808000", "darkYellow"), ("808080", "darkGray"), ("C0C0C0", "lightGray"), ("000000", "black"), ("FFFFFF", "white")];
fn hex(v: &Value) -> Option<String> {
    let s = v.as_str()?.trim_start_matches('#').to_uppercase();
    (s.len() == 6 && s.bytes().all(|b| b.is_ascii_hexdigit())).then_some(s)
}

/// 글자 모양: bold italic underline strike color highlight size font script spacing clear
pub fn char_sets(v: &Value, old: &str) -> Sets {
    let mut out: Sets = vec![];
    let mut put = |n: &str, x: Option<String>| out.push((known(RPR, n), x));
    if v["clear"] == true {
        for n in RPR.iter().filter(|n| !matches!(**n, "w:lang" | "w:rtl" | "w:cs" | "w:oMath")) { put(n, None) }
    }
    let Some(o) = v.as_object() else { return out };
    for (k, x) in o {
        let on = |name: &str| Some(if x == true { format!("<{name}/>") } else { format!("<{name} w:val=\"0\"/>") });
        match k.as_str() {
            "bold" => { put("w:b", on("w:b")); put("w:bCs", on("w:bCs")) }
            "italic" => { put("w:i", on("w:i")); put("w:iCs", on("w:iCs")) }
            "strike" => { put("w:strike", on("w:strike")); put("w:dstrike", None) }
            "underline" => put("w:u", Some(format!("<w:u w:val=\"{}\"/>", if x == true { "single" } else { "none" }))),
            "color" => put("w:color", hex(x).map(|c| format!("<w:color w:val=\"{c}\"/>"))),
            "highlight" => match hex(x) {
                Some(c) => match HIGHLIGHTS.iter().find(|h| h.0 == c) {
                    Some(h) => { put("w:highlight", Some(format!("<w:highlight w:val=\"{}\"/>", h.1))); put("w:shd", None) }
                    None => { put("w:highlight", None); put("w:shd", Some(format!("<w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"{c}\"/>"))) }
                },
                None => { put("w:highlight", Some("<w:highlight w:val=\"none\"/>".into())); put("w:shd", None) }
            },
            "size" => if let Some(pt) = x.as_f64().filter(|p| (1.0..=1638.0).contains(p)) {
                let n = (pt * 2.0).round() as i64;
                put("w:sz", Some(format!("<w:sz w:val=\"{n}\"/>")));
                put("w:szCs", Some(format!("<w:szCs w:val=\"{n}\"/>")));
            },
            "font" => if let Some(f) = x.as_str().filter(|f| !f.is_empty()) {
                let f = Some(f.to_string());
                put("w:rFonts", changed(old, "w:rFonts", &[("w:ascii", f.clone()), ("w:eastAsia", f.clone()), ("w:hAnsi", f), ("w:asciiTheme", None), ("w:eastAsiaTheme", None), ("w:hAnsiTheme", None)]));
            },
            "script" => put("w:vertAlign", match x.as_str() { Some("super") => Some("<w:vertAlign w:val=\"superscript\"/>".into()), Some("sub") => Some("<w:vertAlign w:val=\"subscript\"/>".into()), _ => Some("<w:vertAlign w:val=\"baseline\"/>".into()) }),
            "spacing" => if let Some(pt) = x.as_f64() { put("w:spacing", Some(format!("<w:spacing w:val=\"{}\"/>", (pt * 20.0).round() as i64))) },
            "scale" => if let Some(p) = x.as_f64().filter(|p| (1.0..=600.0).contains(p)) { put("w:w", Some(format!("<w:w w:val=\"{}\"/>", p.round() as i64))) },
            _ => {}
        }
    }
    out
}

/// 문단 모양: align line(배) lineExact(pt) before after left right first(pt) style breakBefore keepNext list(번호 목록 번호, 단계)
pub fn para_sets(v: &Value, old: &str) -> Sets {
    let mut out: Sets = vec![];
    let tw = |x: &Value| x.as_f64().map(|p| ((p * 20.0).round() as i64).to_string());
    let has = |k: &str| v.get(k).is_some();
    if let Some(a) = v["align"].as_str() {
        out.push(("w:jc", Some(format!("<w:jc w:val=\"{}\"/>", match a { "center" => "center", "right" => "right", "justify" => "both", "distribute" => "distribute", _ => "left" }))));
    }
    if ["line", "lineExact", "before", "after"].iter().any(|k| has(k)) {
        let mut s = vec![];
        if let Some(l) = v["line"].as_f64() { s.extend([("w:line", Some(((l * 240.0).round() as i64).to_string())), ("w:lineRule", Some("auto".into()))]) }
        if let Some(l) = tw(&v["lineExact"]) { s.extend([("w:line", Some(l)), ("w:lineRule", Some("exact".into()))]) }
        if let Some(b) = tw(&v["before"]) { s.extend([("w:before", Some(b)), ("w:beforeLines", None), ("w:beforeAutospacing", None)]) }
        if let Some(b) = tw(&v["after"]) { s.extend([("w:after", Some(b)), ("w:afterLines", None), ("w:afterAutospacing", None)]) }
        out.push(("w:spacing", changed(old, "w:spacing", &s)));
    }
    if ["left", "right", "first"].iter().any(|k| has(k)) {
        let mut s = vec![];
        if let Some(l) = tw(&v["left"]) { s.extend([("w:left", Some(l)), ("w:leftChars", None), ("w:start", None), ("w:startChars", None)]) }
        if let Some(l) = tw(&v["right"]) { s.extend([("w:right", Some(l)), ("w:rightChars", None), ("w:end", None), ("w:endChars", None)]) }
        if let Some(f) = v["first"].as_f64() {
            let n = Some(((f.abs() * 20.0).round() as i64).to_string());
            s.extend([("w:firstLine", if f >= 0.0 { n.clone() } else { None }), ("w:hanging", if f < 0.0 { n } else { None }), ("w:firstLineChars", None), ("w:hangingChars", None)]);
        }
        out.push(("w:ind", changed(old, "w:ind", &s)));
    }
    if let Some(s) = v["style"].as_str() { out.push(("w:pStyle", (!s.is_empty()).then(|| format!("<w:pStyle w:val=\"{}\"/>", escape_attr(s))))) }
    for (k, n) in [("breakBefore", "w:pageBreakBefore"), ("keepNext", "w:keepNext"), ("keepLines", "w:keepLines")] {
        if has(k) { out.push((known(PPR, n), (v[k] == true).then(|| format!("<{n}/>")))) }
    }
    if let Some(l) = v.get("list") {
        out.push(("w:numPr", Some(match l["id"].as_i64() {
            Some(id) => format!("<w:numPr><w:ilvl w:val=\"{}\"/><w:numId w:val=\"{id}\"/></w:numPr>", l["level"].as_i64().unwrap_or(0).clamp(0, 8)),
            None => "<w:numPr><w:ilvl w:val=\"0\"/><w:numId w:val=\"0\"/></w:numPr>".into(),
        })));
    }
    out
}

struct Style {
    name: String,
    kind: String,
    base: Option<String>,
    next: Option<String>,
    ppr: String,
    rpr: String,
    default: bool,
    shown: bool,
}

/// styles.xml을 읽어 둔 것
#[derive(Default)]
pub struct Styles {
    list: Vec<String>,
    map: HashMap<String, Style>,
    ppr: String,
    rpr: String,
    theme: String,
    language: String,
}

impl Styles {
    pub fn read(xml: &str, theme: &str, language: &str) -> Self {
        let mut s = Styles { theme: theme.into(), language: language.into(), ..Default::default() };
        let Some(t) = Tree::parse(xml) else { return s };
        let val = |id: usize, n: &str| t.child(id, n).and_then(|k| t.attr(k, "w:val"));
        let part = |id: usize, n: &str| t.child(id, n).map_or(String::new(), |k| t.outer(k).to_string());
        for id in t.named("w:rPrDefault") { s.rpr = part(id, "w:rPr") }
        for id in t.named("w:pPrDefault") { s.ppr = part(id, "w:pPr") }
        for id in t.named("w:style") {
            let Some(sid) = t.attr(id, "w:styleId") else { continue };
            s.list.push(sid.clone());
            s.map.insert(sid, Style {
                name: val(id, "w:name").unwrap_or_default(),
                kind: t.attr(id, "w:type").unwrap_or_default(),
                base: val(id, "w:basedOn"),
                next: val(id, "w:next"),
                ppr: part(id, "w:pPr"),
                rpr: part(id, "w:rPr"),
                default: matches!(t.attr(id, "w:default").as_deref(), Some("1" | "true")),
                shown: t.child(id, "w:semiHidden").is_none() || t.child(id, "w:qFormat").is_some(),
            });
        }
        s
    }

    /// 이름이 맞는 스타일의 이름표(글 안에 넣을 수 있게 고친 글)
    pub fn named(&self, name: &str) -> Option<String> {
        self.list.iter().find(|id| self.map[*id].name.eq_ignore_ascii_case(name)).map(|id| super::tree::escape_attr(id))
    }

    /// 앱의 스타일 목록: [이름표, 이름]
    pub fn names(&self) -> Value {
        self.list.iter().filter_map(|id| self.map.get(id).filter(|s| s.kind == "paragraph" && s.shown).map(|s| json!([id, s.name]))).collect()
    }
    fn default_paragraph(&self) -> Option<&str> {
        self.list.iter().find(|id| self.map[*id].kind == "paragraph" && self.map[*id].default).map(String::as_str)
    }
    /// 문단 끝에서 Enter를 치면 쓸 스타일(제목 뒤의 본문처럼). 그대로면 None
    pub fn after(&self, style: &str) -> Option<String> {
        self.map.get(style)?.next.clone().filter(|n| n != style && self.map.contains_key(n))
    }
    fn chain(&self, id: Option<&str>) -> Vec<&Style> {
        let mut out: Vec<&Style> = vec![];
        let mut at = id.and_then(|i| self.map.get(i));
        while let Some(s) = at {
            if out.len() > 20 { break }
            out.push(s);
            at = s.base.as_deref().and_then(|b| self.map.get(b));
        }
        out
    }

    fn theme_font(&self, which: &str) -> Option<String> {
        crate::theme_font(&self.theme, which, &self.language)
    }

    /// 글자 모양을 스타일까지 풀어서. `korean`이면 한글 글꼴 이름을 준다.
    pub fn chars(&self, rpr: &str, ppr: &str, korean: bool) -> Value {
        let run = |x: &str, n: &str| tag(x, n);
        let pstyle = tag(ppr, "w:pStyle").and_then(|t| attr(&t, "w:val"));
        let rstyle = run(rpr, "w:rStyle").and_then(|t| attr(&t, "w:val"));
        let mut layers = vec![rpr];
        layers.extend(self.chain(rstyle.as_deref()).iter().map(|s| s.rpr.as_str()));
        layers.extend(self.chain(pstyle.as_deref().or(self.default_paragraph())).iter().map(|s| s.rpr.as_str()));
        layers.push(&self.rpr);
        let find = |n: &str| layers.iter().find_map(|l| run(l, n));
        let on = |n: &str| find(n).is_some_and(|t| !matches!(attr(&t, "w:val").as_deref(), Some("0" | "false" | "off" | "none")));
        let val = |n: &str| find(n).and_then(|t| attr(&t, "w:val"));
        let (name, theme) = if korean { ("w:eastAsia", "w:eastAsiaTheme") } else { ("w:ascii", "w:asciiTheme") };
        let font = layers.iter().find_map(|l| {
            let t = run(l, "w:rFonts")?;
            attr(&t, theme).and_then(|w| self.theme_font(&w)).or_else(|| attr(&t, name))
        });
        let highlight = val("w:highlight").and_then(|v| HIGHLIGHTS.iter().find(|h| h.1 == v).map(|h| h.0.to_string()))
            .or_else(|| find("w:shd").and_then(|t| attr(&t, "w:fill")).filter(|f| f != "auto"));
        json!({
            "bold": on("w:b"), "italic": on("w:i"), "strike": on("w:strike") || on("w:dstrike"), "underline": on("w:u"),
            "size": val("w:sz").and_then(|v| v.parse::<f64>().ok()).map_or(10.0, |v| v / 2.0),
            "font": font.unwrap_or_else(|| if korean { "바탕".into() } else { "Times New Roman".into() }),
            "color": val("w:color").filter(|c| c != "auto").unwrap_or("000000".into()),
            "highlight": highlight,
            "script": match val("w:vertAlign").as_deref() { Some("superscript") => "super", Some("subscript") => "sub", _ => "none" },
            "spacing": val("w:spacing").and_then(|v| v.parse::<f64>().ok()).map_or(0.0, |v| v / 20.0),
            "scale": val("w:w").and_then(|v| v.trim_end_matches('%').parse::<f64>().ok()).unwrap_or(100.0),
        })
    }

    pub fn paras(&self, ppr: &str) -> Value {
        let id = tag(ppr, "w:pStyle").and_then(|t| attr(&t, "w:val"));
        let mut layers = vec![ppr];
        let chain = self.chain(id.as_deref().or(self.default_paragraph()));
        layers.extend(chain.iter().map(|s| s.ppr.as_str()));
        layers.push(&self.ppr);
        // 속성마다 가장 가까운 것이 이긴다
        let get = |n: &str, names: &[&str]| layers.iter().find_map(|l| tag(l, n).and_then(|t| names.iter().find_map(|a| attr(&t, a))));
        let pt = |n: &str, names: &[&str]| get(n, names).and_then(|v| v.parse::<f64>().ok()).unwrap_or(0.0) / 20.0;
        let line = get("w:spacing", &["w:line"]).and_then(|v| v.parse::<f64>().ok()).unwrap_or(240.0);
        let exact = get("w:spacing", &["w:lineRule"]).is_some_and(|r| r != "auto");
        let list = layers.iter().find_map(|l| {
            let t = Tree::parse(l).filter(|t| !t.nodes.is_empty())?;
            let k = t.child(0, "w:numPr")?;
            let v = |n: &str| t.child(k, n).and_then(|x| t.attr(x, "w:val")).and_then(|x| x.parse::<i64>().ok());
            Some((v("w:numId")?, v("w:ilvl").unwrap_or(0)))
        }).filter(|l| l.0 != 0);
        let hanging = pt("w:ind", &["w:hanging"]);
        json!({
            "align": match get("w:jc", &["w:val"]).as_deref() { Some("center") => "center", Some("right" | "end") => "right", Some("both") => "justify", Some("distribute") => "distribute", _ => "left" },
            "line": if exact { Value::Null } else { json!(line / 240.0) },
            "lineExact": if exact { json!(line / 20.0) } else { Value::Null },
            "before": pt("w:spacing", &["w:before"]), "after": pt("w:spacing", &["w:after"]),
            "left": pt("w:ind", &["w:left", "w:start"]), "right": pt("w:ind", &["w:right", "w:end"]),
            "first": if hanging != 0.0 { -hanging } else { pt("w:ind", &["w:firstLine"]) },
            "style": id.as_deref().or(self.default_paragraph()),
            "list": list.map(|l| json!({ "id": l.0, "level": l.1 })),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const STYLES: &str = r#"<w:styles><w:docDefaults><w:rPrDefault><w:rPr><w:sz w:val="20"/><w:rFonts w:ascii="A" w:eastAsia="가"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="259" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
      <w:style w:type="paragraph" w:default="1" w:styleId="a"><w:name w:val="Normal"/><w:pPr><w:jc w:val="both"/></w:pPr></w:style>
      <w:style w:type="paragraph" w:styleId="1"><w:name w:val="heading 1"/><w:basedOn w:val="a"/><w:next w:val="a"/><w:pPr><w:spacing w:after="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:style></w:styles>"#;

    #[test]
    fn resolves_styles_and_direct_formatting() {
        let s = Styles::read(STYLES, "", "ko-KR");
        let c = s.chars("<w:rPr><w:i/></w:rPr>", "<w:pPr><w:pStyle w:val=\"1\"/></w:pPr>", true);
        assert_eq!((&c["bold"], &c["italic"], &c["size"], &c["font"]), (&json!(true), &json!(true), &json!(16.0), &json!("가")));
        assert_eq!(s.chars("<w:rPr><w:b w:val=\"0\"/></w:rPr>", "<w:pPr><w:pStyle w:val=\"1\"/></w:pPr>", false)["bold"], json!(false));
        let p = s.paras("<w:pPr><w:pStyle w:val=\"1\"/></w:pPr>");
        assert_eq!((&p["align"], &p["after"], &p["style"]), (&json!("justify"), &json!(0.0), &json!("1")));
        assert_eq!(s.after("1").as_deref(), Some("a"));
        assert_eq!(s.names(), json!([["a", "Normal"], ["1", "heading 1"]]));
    }

    #[test]
    fn keeps_other_values_in_the_same_element() {
        let s = para_sets(&json!({ "after": 6 }), "<w:pPr><w:spacing w:before=\"20\" w:afterLines=\"50\" w:after=\"1\"/></w:pPr>");
        assert_eq!(s, [("w:spacing", Some("<w:spacing w:before=\"20\" w:after=\"120\"/>".to_string()))]);
        let s = para_sets(&json!({ "first": -10 }), "<w:pPr><w:ind w:left=\"400\" w:firstLineChars=\"100\" w:firstLine=\"200\"/></w:pPr>");
        assert_eq!(s, [("w:ind", Some("<w:ind w:left=\"400\" w:hanging=\"200\"/>".to_string()))]);
        let s = char_sets(&json!({ "font": "굴림" }), "<w:rPr><w:rFonts w:asciiTheme=\"minorHAnsi\" w:hint=\"eastAsia\"/></w:rPr>");
        assert_eq!(s, [("w:rFonts", Some("<w:rFonts w:hint=\"eastAsia\" w:ascii=\"굴림\" w:eastAsia=\"굴림\" w:hAnsi=\"굴림\"/>".to_string()))]);
    }
}
