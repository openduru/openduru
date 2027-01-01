//! 엑셀 파일을 화면이 그리기 좋은 꼴로 내준다. 읽기는 rxls가 하고, 여기서는 고르고 옮겨 적기만 한다.
//! 셀 식은 다시 셈하지 않는다. 엑셀이 마지막에 저장한 값을 보인다.

#![recursion_limit = "512"]

use rxls::{BorderStyle, CellStyle, CfRule, ChartBarDirection, ChartKind, Color, DrawingObjectKind, DvOp, Error, HAlign, ImageFmt, VAlign, Workbook};
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::fmt::Write as _;

/// 한 시트에서 내주는 칸의 한도. 더 있으면 more로 알린다
pub const MOST_CELLS: usize = 2_000_000;

/// 두 번째는 ODS인가. ODS는 보일 글이 파일에 적혀 있어 형식으로 다시 만들지 않는다
pub struct Book(Workbook, bool);

/// 왜 못 열었는지: password | wrong-password | old | unknown | damaged
#[derive(Debug, PartialEq, Clone)]
pub struct Fail(pub &'static str, pub String);

const OLE: [u8; 8] = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

impl Book {
    pub fn open(bytes: &[u8], password: Option<&str>) -> Result<Book, Fail> {
        let r = match open(bytes) {
            Err(Error::EncryptedPackage) => {
                // 엑셀은 '읽기 전용 권장' 같은 때에 이 암호를 저절로 건다
                let pw = password.unwrap_or("VelvetSweatshop");
                let plain = office_crypto::decrypt_from_bytes(bytes.to_vec(), pw).map_err(|e| match e {
                    office_crypto::DecryptError::Unimplemented(s) => Fail("damaged", s),
                    e => Fail(if password.is_some() { "wrong-password" } else { "password" }, e.to_string()),
                })?;
                if !plain.starts_with(b"PK") {
                    return Err(Fail(if password.is_some() { "wrong-password" } else { "password" }, String::new()));
                }
                open(&plain)
            }
            r => r,
        };
        let ods = bytes.get(..160).is_some_and(|b| b.windows(24).any(|w| w == b"opendocument.spreadsheet"));
        r.map(|w| Book(w, ods)).map_err(|e| {
            let why = match e {
                Error::Encrypted => "old-password",
                Error::LegacyBiff => "old",
                Error::NotOle2 | Error::MissingWorkbook => "unknown",
                _ if !bytes.starts_with(&OLE) && !bytes.starts_with(b"PK") => "unknown",
                _ => "damaged",
            };
            Fail(why, e.to_string())
        })
    }

    /// 시트 목록. at은 sheet()에 줄 번호
    pub fn sheets(&self) -> Value {
        let list: Vec<Value> = self.0.sheets.iter().enumerate().map(|(i, s)| json!({ "at": i, "name": s.name, "hidden": s.is_hidden(), "grid": s.is_worksheet, "tab": s.tab_color().map(hex) })).collect();
        json!({ "sheets": list, "active": self.0.active_sheet_index() })
    }

    /// 시트 하나의 모든 것. 그림의 바이트는 image()로 따로 받는다
    pub fn sheet(&self, at: usize) -> Option<String> {
        let s = self.0.sheets.get(at)?;
        let mut looks = Looks::default();
        // 칸은 수십만 개가 될 수 있어 값 나무(Value)를 만들지 않고 바로 글로 적는다
        let (mut cells, mut count, mut more) = (String::from("["), 0usize, self.0.is_partial());
        let mut hollow: Vec<Value> = Vec::new(); // 모양만 있는 빈칸
        for c in s.display_cells() {
            if matches!(c.value, rxls::Cell::Text(t) if t == BLANK) {
                if let Some(i) = looks.id(s.resolved_cell_style(c.row, c.col).as_ref()) {
                    hollow.push(json!([c.row, c.col, i]));
                }
                continue;
            }
            if count >= MOST_CELLS {
                more = true;
                break;
            }
            count += 1;
            let style = s.resolved_cell_style(c.row, c.col);
            let value = c.value.cached_value().unwrap_or(c.value);
            let num = value.as_f64().filter(|n| n.is_finite() && !matches!(value, rxls::Cell::Text(_)));
            // t: 글 · n: 수(날짜 포함) · b: 참거짓 · e: 오류
            let kind = if value.is_error() { 'e' } else if value.is_bool() { 'b' } else if num.is_some() { 'n' } else { 't' };
            if count > 1 {
                cells.push(',');
            }
            let _ = write!(cells, "[{},{},", c.row, c.col);
            let code = style.as_ref().and_then(|s| s.num_fmt.as_deref()).filter(|f| !self.1 && !f.is_empty() && !f.eq_ignore_ascii_case("general") && !value.is_error() && !value.is_bool());
            let shown = code.map(|f| match (num, value) { (Some(n), _) => openduru_numfmt::number(n, f, self.0.date1904), (_, rxls::Cell::Text(t)) => openduru_numfmt::text(t, f), _ => openduru_numfmt::Shown { text: c.formatted.into(), ..Default::default() } });
            text(&mut cells, shown.as_ref().map_or(c.formatted, |s| &s.text));
            match looks.id(style.as_ref()) {
                Some(i) => { let _ = write!(cells, ",{i}"); }
                None => cells.push_str(",null"),
            }
            let _ = write!(cells, ",\"{kind}\"");
            let mut open = false;
            let mut key = |cells: &mut String, k: &str| { cells.push_str(if open { "," } else { ",{" }); open = true; let _ = write!(cells, "\"{k}\":"); };
            if let Some(n) = num {
                key(&mut cells, "v");
                let _ = write!(cells, "{n}");
                // 일반 형식의 수는 화면이 칸 폭에 맞춰 소수점 아래를 줄여 보인다
                if style.as_ref().and_then(|s| s.num_fmt.as_deref()).is_none_or(|f| f.is_empty() || f.eq_ignore_ascii_case("general")) && !value.is_datetime() {
                    key(&mut cells, "g");
                    cells.push('1');
                }
                if let Some(ink) = style.as_ref().and_then(|s| s.num_fmt.as_deref()).and_then(|f| format_ink(f, n)) {
                    key(&mut cells, "k");
                    text(&mut cells, ink);
                }
                // 글 형식(@)의 칸에 든 수는 왼쪽에 놓인다
                if code == Some("@") {
                    key(&mut cells, "q");
                    cells.push('1');
                }
                // 회계 형식처럼 사이를 채우는 글자: [몇 번째 글자 앞, 글자]
                if let Some((at, with)) = shown.as_ref().and_then(|s| s.fill) {
                    key(&mut cells, "p");
                    let _ = write!(cells, "{}", json!([at, with.to_string()]));
                }
            }
            if let Some(f) = c.value.get_formula() {
                key(&mut cells, "f");
                text(&mut cells, f);
            }
            if let Some(runs) = c.rich_text {
                key(&mut cells, "r");
                cells.push_str(&Value::Array(runs.iter().map(|r| json!([r.text, font(&r.font)])).collect()).to_string());
            }
            if let Some(l) = c.hyperlink {
                key(&mut cells, "l");
                text(&mut cells, l);
            }
            cells.push_str(if open { "}]" } else { "]" });
        }
        cells.push(']');
        let mut blanks: Vec<Value> = s.blank_cell_styles().keys().filter(|(r, c)| s.cell(*r, *c).is_none()).filter_map(|&(r, c)| Some(json!([r, c, looks.id(Some(&s.resolved_cell_style(r, c)?))]))).collect();
        blanks.append(&mut hollow);
        // 표 모양이 입힌 빈칸도 색과 줄이 있다
        let mut table_blanks = Vec::new();
        for t in s.tables() {
            let (r1, c1, r2, c2) = t.range;
            if (r2.saturating_sub(r1) as u64 + 1) * (c2.saturating_sub(c1) as u64 + 1) > 200_000 {
                continue;
            }
            for r in r1..=r2 {
                for c in c1..=c2 {
                    if s.cell(r, c).is_none() && !s.blank_cell_styles().contains_key(&(r, c)) {
                        if let Some(l) = s.resolved_cell_style(r, c) {
                            table_blanks.push(json!([r, c, looks.id(Some(&l))]));
                        }
                    }
                }
            }
        }
        let cols: Vec<Value> = s.column_styles().iter().map(|(c, l)| json!([c, looks.id(Some(l))])).collect();
        let rows: Vec<Value> = s.row_styles().iter().map(|(r, l)| json!([r, looks.id(Some(l))])).collect();
        let base = looks.id(s.default_cell_style());
        let view = s.sheet_view();
        let conds: Vec<Value> = s.conditional_formats().iter().enumerate().map(|(i, c)| {
            let m = s.conditional_format_metadata().get(i);
            json!({ "at": c.sqref, "rule": rule(&c.rule), "order": m.and_then(|m| m.priority), "stop": m.is_some_and(|m| m.stop_if_true), "look": m.and_then(|m| m.differential_style.as_ref()).map(look) })
        }).collect();
        let draws: Vec<Value> = s.drawing_metadata().iter().map(|d| {
            let kind = match d.kind { DrawingObjectKind::Image => "image", DrawingObjectKind::Chart => "chart", _ => "shape" };
            json!({ "kind": kind, "at": d.object_index, "from": d.from_cell, "to": d.to_cell, "fromOff": d.from_offset_emu, "toOff": d.to_offset_emu, "size": d.absolute_size_emu, "alt": d.alt_text, "z": d.z_order,
                "crop": d.crop.map(|c| [c.left_ppm, c.top_ppm, c.right_ppm, c.bottom_ppm]), "turn": d.rotation_mdeg, "colors": d.chart_palette.iter().copied().map(hex).collect::<Vec<_>>(),
                "across": d.chart_bar_direction == ChartBarDirection::Horizontal,
                "series": d.chart_series_caches.iter().map(|c| { let pts = |v: &[rxls::ChartCachedPoint]| v.iter().map(|p| json!([p.index, p.value])).collect::<Vec<_>>(); json!({ "name": pts(&c.name), "cats": pts(&c.categories), "vals": pts(&c.values), "sizes": pts(&c.bubble_sizes) }) }).collect::<Vec<_>>(),
                "lacks": d.chart_unsupported_reasons.iter().map(|r| format!("{r:?}")).collect::<Vec<_>>() })
        }).collect();
        blanks.append(&mut table_blanks);
        let rest = json!({
            "name": s.name, "more": more, "blanks": blanks, "looks": looks.list, "base": base,
            "colLooks": cols, "rowLooks": rows,
            "widths": s.column_widths(), "widthsPt": s.physical_column_widths(), "width": s.default_column_width(), "widthBase": s.implicit_ooxml_column_width().flatten(),
            "heights": s.row_heights(), "height": s.default_row_height(),
            "autoRows": s.row_heights().keys().filter(|r| !s.row_height_is_manual(**r)).collect::<Vec<_>>(),
            "hideCols": s.hidden_columns(), "hideRows": s.hidden_rows(),
            "merges": s.merged_ranges(), "freeze": view.freeze, "lines": !view.hide_gridlines, "heads": view.show_headers.unwrap_or(true), "zoom": view.zoom, "rtl": view.right_to_left,
            "filter": s.autofilter_range(), "notes": s.comments().iter().map(|c| json!([c.row, c.col, c.text, c.author])).collect::<Vec<_>>(),
            "conds": conds, "draws": draws, "images": s.images().iter().map(|i| json!({ "from": i.from, "to": i.to })).collect::<Vec<_>>(),
            "charts": s.charts().iter().map(|c| json!({ "kind": chart(c.kind), "title": c.title, "legend": c.legend, "labels": c.data_labels, "x": c.x_axis_title, "y": c.y_axis_title, "from": c.from, "to": c.to,
                "series": c.series.iter().map(|x| json!({ "name": x.name, "cats": x.categories, "vals": x.values })).collect::<Vec<_>>() })).collect::<Vec<_>>(),
        }).to_string();
        Some(format!("{{\"cells\":{cells},{}", &rest[1..]))
    }

    pub fn image(&self, sheet: usize, at: usize) -> Option<(&'static str, &[u8])> {
        let i = self.0.sheets.get(sheet)?.images().get(at)?;
        Some((match i.format { ImageFmt::Png => "image/png", _ => "image/jpeg" }, &i.data))
    }
}

fn open(bytes: &[u8]) -> Result<Workbook, Error> {
    match plain(bytes) {
        Some(b) => Workbook::open(&b).or_else(|_| Workbook::open(bytes)),
        None => Workbook::open(bytes),
    }
}

/// rxls가 놓치는 꼴을 같은 뜻의 다른 꼴로 바꿔 읽는다. 바꿀 곳이 없으면 None. 다른 파일은 눌린 채 그대로 옮긴다
/// - 엑셀은 조건부 서식과 표 모양의 단색 바탕을 뒤색(bgColor)에 적고 무늬 이름을 빼기도 하는데, rxls는 앞색만 본다: 앞색에도 같은 색을 적는다
/// - rxls는 XLSX에서 글 없이 모양만 있는 칸(테두리만 친 서식의 빈칸)을 버린다: 표시 글자(BLANK)를 넣어 읽고, sheet()에서 다시 빈칸으로 돌린다
fn plain(bytes: &[u8]) -> Option<Vec<u8>> {
    use std::io::{Cursor, Read, Write};
    let mut z = zip::ZipArchive::new(Cursor::new(bytes)).ok()?;
    let mut fixed = std::collections::HashMap::new();
    for i in 0..z.len() {
        let mut f = z.by_index(i).ok()?;
        let Ok(name) = f.name().map(|n| n.to_string()) else { continue };
        let (styles, sheet) = (name == "xl/styles.xml", name.starts_with("xl/worksheets/") && name.ends_with(".xml"));
        if !(styles || sheet) || f.size() > 128 << 20 {
            continue;
        }
        let mut xml = Vec::with_capacity(f.size() as usize);
        if f.by_ref().take(128 << 20).read_to_end(&mut xml).is_err() {
            continue;
        }
        let new = if styles { std::str::from_utf8(&xml).ok().and_then(plain_fills).map(String::into_bytes) } else { plain_cells(&xml) };
        if let Some(n) = new {
            fixed.insert(i, n);
        }
    }
    if fixed.is_empty() {
        return None;
    }
    let mut out = zip::ZipWriter::new(Cursor::new(Vec::with_capacity(bytes.len() + 4096)));
    for i in 0..z.len() {
        let f = z.by_index_raw(i).ok()?;
        if let Some(n) = fixed.get(&i) {
            out.start_file(f.name().ok()?.to_string(), zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored)).ok()?;
            out.write_all(n).ok()?;
        } else {
            out.raw_copy_file(f).ok()?;
        }
    }
    Some(out.finish().ok()?.into_inner())
}
/// 모양만 있는 빈칸을 나타내는 글(쓰이지 않는 글자 자리)
const BLANK: &str = "\u{F8F0}";
/// `<c r="A1" s="2"/>`·`<c r="A1" s="2"></c>` → 표시 글자가 든 칸. 바꿀 것이 없으면 None
pub fn plain_cells(xml: &[u8]) -> Option<Vec<u8>> {
    let mut out: Vec<u8> = Vec::new();
    let (mut from, mut i, mut count) = (0, 0, 0usize);
    while let Some(n) = xml[i..].windows(3).position(|w| w == b"<c ") {
        let head = i + n;
        let Some(end) = xml[head..].iter().position(|b| *b == b'>').map(|n| head + n) else { break };
        i = end + 1;
        let closed = xml[end - 1] == b'/';
        if !closed && !xml[i..].starts_with(b"</c>") {
            continue;
        }
        let tag = &xml[head..if closed { end - 1 } else { end }];
        let has = |a: &[u8]| tag.windows(a.len()).any(|w| w == a);
        if !has(b" s=\"") || has(b" s=\"0\"") || count >= MOST_CELLS {
            continue;
        }
        // 종류가 적혀 있으면 빼고 다시 적는다
        let kind = tag.windows(4).position(|w| w == b" t=\"").map(|a| (a, tag[a + 4..].iter().position(|b| *b == b'"').map_or(tag.len(), |n| a + 5 + n)));
        count += 1;
        out.extend_from_slice(&xml[from..head]);
        match kind {
            Some((a, b)) => { out.extend_from_slice(&tag[..a]); out.extend_from_slice(&tag[b..]); }
            None => out.extend_from_slice(tag),
        }
        out.extend_from_slice(b" t=\"str\"><v>");
        out.extend_from_slice(BLANK.as_bytes());
        out.extend_from_slice(b"</v></c>");
        i = if closed { i } else { i + 4 };
        from = i;
    }
    (count > 0).then(|| {
        out.extend_from_slice(&xml[from..]);
        out
    })
}
/// 바꿀 것이 없으면 None
pub fn plain_fills(xml: &str) -> Option<String> {
    let (from, to) = (xml.find("<dxfs")?, xml.find("</dxfs>")?);
    let mut out = xml.get(..from)?.to_string();
    let (mut left, mut changed) = (xml.get(from..to)?, false);
    while let Some(i) = left.find("<patternFill") {
        let end = left[i..].find("</patternFill>").map(|n| i + n);
        let head = left[i..].find('>').map(|n| i + n + 1);
        let (Some(head), Some(end)) = (head, end) else { break };
        // 속이 빈 <patternFill/>이면 닫는 표시가 다음 것의 것이다
        if left[..head].ends_with("/>") || head > end {
            out.push_str(&left[..head]);
            left = &left[head..];
            continue;
        }
        let (tag, body) = (&left[i..head], &left[head..end]);
        let back = body.find("<bgColor").and_then(|b| Some(&body[b + 8..b + body[b..].find('>')?]));
        let solid = !tag.contains("patternType") || tag.contains("\"solid\"");
        out.push_str(&left[..i]);
        match back {
            Some(c) if solid => {
                let c = c.trim_end_matches('/');
                out.push_str(&format!("<patternFill patternType=\"solid\"><fgColor{c}/><bgColor{c}/>"));
                changed = true;
            }
            _ => out.push_str(&left[i..end]),
        }
        left = &left[end..];
    }
    out.push_str(left);
    out.push_str(xml.get(to..)?);
    changed.then_some(out)
}

/// 같은 모양은 한 번만 적고 번호로 가리킨다
#[derive(Default)]
struct Looks {
    list: Vec<Value>,
    seen: HashMap<String, usize>,
    /// 바로 앞에 나온 모양들. 대개 같은 모양이 이어지므로 여기서 먼저 찾는다
    near: Vec<(CellStyle, usize)>,
}
impl Looks {
    fn id(&mut self, s: Option<&CellStyle>) -> Option<usize> {
        let s = s?;
        if let Some((_, i)) = self.near.iter().find(|(l, _)| l == s) {
            return Some(*i);
        }
        let v = look(s);
        let i = *self.seen.entry(v.to_string()).or_insert_with(|| {
            self.list.push(v);
            self.list.len() - 1
        });
        if self.near.len() >= 24 {
            self.near.remove(0);
        }
        self.near.push((s.clone(), i));
        Some(i)
    }
}

/// 표시 형식에 적힌 글자색([Red] 따위). 조건([>100])이 든 형식은 따지지 않는다
pub fn format_ink(format: &str, value: f64) -> Option<&'static str> {
    if !format.contains('[') {
        return None;
    }
    let (mut parts, mut quoted, mut skip) = (vec![String::new()], false, false);
    for c in format.chars() {
        if skip {
            skip = false;
        } else if c == '\\' && !quoted {
            skip = true;
            continue;
        } else if c == '"' {
            quoted = !quoted;
            continue;
        } else if !quoted && c == ';' {
            parts.push(String::new());
            continue;
        } else if !quoted {
            parts.last_mut().unwrap().push(c);
        }
    }
    if parts.iter().any(|p| p.contains("[<") || p.contains("[>") || p.contains("[=")) {
        return None;
    }
    let at = if value < 0.0 && parts.len() > 1 { 1 } else if value == 0.0 && parts.len() > 2 { 2 } else { 0 };
    let part = parts[at].to_lowercase();
    [("[red]", "#ff0000"), ("[빨강]", "#ff0000"), ("[blue]", "#0000ff"), ("[파랑]", "#0000ff"), ("[green]", "#00ff00"), ("[녹색]", "#00ff00"), ("[black]", "#000000"), ("[검정]", "#000000"), ("[white]", "#ffffff"), ("[흰색]", "#ffffff"),
        ("[yellow]", "#ffff00"), ("[노랑]", "#ffff00"), ("[magenta]", "#ff00ff"), ("[자홍]", "#ff00ff"), ("[cyan]", "#00ffff"), ("[녹청]", "#00ffff")].iter().find(|(n, _)| part.contains(n)).map(|x| x.1)
}

fn text(out: &mut String, s: &str) {
    out.push_str(&serde_json::to_string(s).unwrap_or_else(|_| "\"\"".into()));
}
fn hex(c: Color) -> String {
    let [r, g, b] = c.as_rgb();
    format!("#{r:02x}{g:02x}{b:02x}")
}
fn put(m: &mut Map<String, Value>, k: &str, v: Option<Value>) {
    if let Some(v) = v {
        m.insert(k.into(), v);
    }
}
fn font(f: &rxls::Font) -> Value {
    let mut m = Map::new();
    put(&mut m, "font", f.name.as_ref().map(|n| json!(n)));
    put(&mut m, "size", f.size_pt.map(|n| json!(n)));
    put(&mut m, "ink", f.color.map(|c| json!(hex(c))));
    for (k, on) in [("bold", f.bold), ("italic", f.italic), ("under", f.underline), ("strike", f.strikethrough)] {
        put(&mut m, k, on.then_some(json!(true)));
    }
    let script = match f.script { rxls::FormatScript::Superscript => Some(1), rxls::FormatScript::Subscript => Some(-1), _ => None };
    put(&mut m, "script", script.map(|s| json!(s)));
    Value::Object(m)
}
fn line(b: BorderStyle, c: Option<Color>, all: Option<Color>) -> Option<Value> {
    let k = match b { BorderStyle::None => return None, BorderStyle::Medium => 2, BorderStyle::Thick => 3, BorderStyle::Double => 4,
        BorderStyle::MediumDashed | BorderStyle::MediumDashDot | BorderStyle::MediumDashDotDot | BorderStyle::SlantDashDot => 2, _ => 1 };
    // 점선이면 셋째에 종류를 적는다(paint.js의 DASH와 같은 이름)
    let dash = match b {
        BorderStyle::Hair => "hair", BorderStyle::Dotted => "dotted", BorderStyle::Dashed => "dashed", BorderStyle::DashDot | BorderStyle::MediumDashDot => "dashDot",
        BorderStyle::DashDotDot | BorderStyle::MediumDashDotDot => "dashDotDot", BorderStyle::MediumDashed => "mediumDashed", BorderStyle::SlantDashDot => "slantDashDot", _ => "",
    };
    let color = c.or(all).map(hex);
    Some(if dash.is_empty() { json!([k, color]) } else { json!([k, color, dash]) })
}
fn look(s: &CellStyle) -> Value {
    let mut m = match s.font.as_ref().map(font) { Some(Value::Object(m)) => m, _ => Map::new() };
    // 무늬 바탕은 앞색과 뒤색을 섞지 않고 엑셀처럼 단색만 정확히, 나머지는 무늬 이름을 함께 준다
    let fill = s.pattern_fill.and_then(|p| if format!("{:?}", p.pattern) == "Solid" { p.foreground.or(p.background) } else { None }).or(s.fill);
    put(&mut m, "fill", fill.map(|c| json!(hex(c))));
    if let Some(p) = s.pattern_fill {
        let name = format!("{:?}", p.pattern);
        if name != "Solid" && name != "None" {
            m.insert("pattern".into(), json!([name, p.foreground.map(hex), p.background.map(hex)]));
        }
    }
    if let Some(b) = &s.border {
        put(&mut m, "bl", line(b.left, b.left_color, b.color));
        put(&mut m, "br", line(b.right, b.right_color, b.color));
        put(&mut m, "bt", line(b.top, b.top_color, b.color));
        put(&mut m, "bb", line(b.bottom, b.bottom_color, b.color));
    }
    if let Some(a) = &s.align {
        put(&mut m, "h", a.horizontal.map(|h| json!(match h { HAlign::Left => "left", HAlign::Center => "center", HAlign::Right => "right", h => h.as_str() })));
        put(&mut m, "across", a.across.then_some(json!(true))); // 선택 영역의 가운데로
        put(&mut m, "v", a.vertical.map(|v| json!(if v == VAlign::Top { "top" } else if v == VAlign::Bottom { "bottom" } else { "middle" })));
        put(&mut m, "wrap", a.wrap.then_some(json!(true)));
        put(&mut m, "turn", (a.rotation != 0).then_some(json!(a.rotation)));
        put(&mut m, "indent", (a.indent != 0).then_some(json!(a.indent)));
        put(&mut m, "fit", a.shrink_to_fit.then_some(json!(true)));
    }
    Value::Object(m)
}
fn op(o: DvOp) -> &'static str {
    match o { DvOp::Between => "between", DvOp::NotBetween => "outside", DvOp::Equal => "=", DvOp::NotEqual => "<>", DvOp::GreaterThan => ">", DvOp::LessThan => "<", DvOp::GreaterThanOrEqual => ">=", _ => "<=" }
}
fn rule(r: &CfRule) -> Value {
    match r {
        CfRule::CellIs { op: o, formula1, formula2, fill } => json!({ "k": "is", "op": op(*o), "a": formula1, "b": formula2, "fill": hex(*fill) }),
        CfRule::ColorScale2 { min, max } => json!({ "k": "scale", "colors": [hex(*min), hex(*max)] }),
        CfRule::ColorScale3 { min, mid, max } => json!({ "k": "scale", "colors": [hex(*min), hex(*mid), hex(*max)] }),
        CfRule::DataBar { color } => json!({ "k": "bar", "fill": hex(*color) }),
        CfRule::TopBottom { rank, bottom, percent, fill } => json!({ "k": "top", "n": rank, "bottom": bottom, "percent": percent, "fill": hex(*fill) }),
        CfRule::AboveAverage { below, fill } => json!({ "k": "average", "below": below, "fill": hex(*fill) }),
        CfRule::DuplicateValues { unique, fill } => json!({ "k": "twice", "unique": unique, "fill": hex(*fill) }),
        CfRule::Expression { formula, fill } => json!({ "k": "formula", "a": formula, "fill": hex(*fill) }),
        #[allow(unreachable_patterns)]
        _ => Value::Null,
    }
}
fn chart(k: ChartKind) -> &'static str {
    match k { ChartKind::Bar => "bar", ChartKind::Line => "line", ChartKind::Pie => "pie", ChartKind::Scatter => "scatter", ChartKind::Area => "area", ChartKind::Doughnut => "doughnut", ChartKind::Radar => "radar", _ => "bubble" }
}

#[cfg(target_arch = "wasm32")]
mod web {
    use super::{Book, Fail};
    use js_sys::{Array, Reflect, Uint8Array};
    use wasm_bindgen::prelude::*;

    fn js(f: Fail) -> JsValue {
        let e = js_sys::Error::new(&f.1);
        let _ = Reflect::set(&e, &"code".into(), &f.0.into());
        e.into()
    }
    #[wasm_bindgen(js_name = Book)]
    pub struct WebBook(Book);
    #[wasm_bindgen(js_class = Book)]
    impl WebBook {
        #[wasm_bindgen(constructor)]
        pub fn new(bytes: &[u8], password: Option<String>) -> Result<WebBook, JsValue> {
            Book::open(bytes, password.as_deref()).map(WebBook).map_err(js)
        }
        /// JSON 글
        pub fn sheets(&self) -> String {
            self.0.sheets().to_string()
        }
        pub fn sheet(&self, at: usize) -> Option<String> {
            self.0.sheet(at)
        }
        /// [종류, 바이트]
        pub fn image(&self, sheet: usize, at: usize) -> Option<Array> {
            self.0.image(sheet, at).map(|(m, b)| Array::of2(&m.into(), &Uint8Array::from(b).into()))
        }
    }
}
