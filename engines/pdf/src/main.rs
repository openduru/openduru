//! odpdf: 오픈두루 PDF 엔진 시제품 — 한 줄 안의 글자 고치기.
//!
//! lopdf(MIT)로 쪽 내용(글자 그리기 명령)을 읽고 고쳐 저장하고, hayro(MIT OR Apache-2.0)로 고치기 전후 쪽을
//! 그려 "고친 줄 밖은 그대로인지" 확인한다. 새 글꼴이 필요하면 subsetter(MIT OR Apache-2.0)로 필요한 글자만
//! 잘라 넣는다. 원본 파일은 바꾸지 않고 언제나 새 파일로 저장한다.
//!
//! 글꼴 4단계(줄마다 판단)
//!   1. 같은 글꼴: 고칠 글자가 문서 속 글꼴에 모두 있으면 그 글꼴 그대로(가장 깔끔)
//!   2. 이 PC 글꼴: 없는 글자가 있으면 --fonts 폴더(사용자 PC 글꼴 폴더)에서 같은 이름 글꼴을 찾아 그 줄 조각을 다시 씀
//!   3. 대체 글꼴: 그것도 없으면 오픈두루 폭 맞춤 대체 글꼴(짝 표)로 다시 씀. 모양이 달라지므로 --accept-look-change가 있어야 함
//!   4. 고칠 수 없음: Type3 글꼴, 글자 정보(ToUnicode) 없음, 넣기 금지 글꼴 → 고치지 않고 이유를 알림
//!
//! 쓰는 법
//!   odpdf lines <in.pdf> --page N                       줄 목록(글꼴·단계 판단용 정보)
//!   odpdf edit <in.pdf> <out.pdf> --page N --find 옛글 --replace 새글
//!         [--nth K] [--fonts DIR]... [--subst map.json]... [--accept-look-change] [--allow-wider] [--preview DIR]
//! 결과는 한 줄 JSON. 종료 코드: 0 고침, 3 확인 필요(2·3단계, 넓어짐), 4 고칠 수 없음, 1 오류.
use lopdf::content::{Content, Operation};
use lopdf::{dictionary, Dictionary, Document, Object, ObjectId, Stream, StringFormat};
use serde_json::json;
use skrifa::raw::TableProvider;
use skrifa::{FontRef, MetadataProvider};
use std::collections::{BTreeMap, HashMap};
use std::path::PathBuf;

// ---------------------------------------------------------------- 글꼴 정보

#[derive(Debug, Clone)]
struct FontInfo {
    res: Vec<u8>,
    subtype: String,
    base: String,
    two_byte: bool,
    to_uni: HashMap<u32, String>,
    from_uni: HashMap<String, u32>,
    widths: HashMap<u32, f64>,
    default_w: f64,
    has_to_unicode: bool,
}

impl FontInfo {
    fn width(&self, code: u32) -> f64 { *self.widths.get(&code).unwrap_or(&self.default_w) }
    fn decode(&self, bytes: &[u8]) -> Vec<(u32, String)> {
        let mut out = vec![];
        if self.two_byte {
            for ch in bytes.chunks(2) {
                let c = if ch.len() == 2 { ((ch[0] as u32) << 8) | ch[1] as u32 } else { ch[0] as u32 };
                out.push((c, self.to_uni.get(&c).cloned().unwrap_or_else(|| "\u{FFFD}".into())));
            }
        } else {
            for &b in bytes {
                let c = b as u32;
                let s = self.to_uni.get(&c).cloned().unwrap_or_else(|| {
                    if !self.has_to_unicode && (0x20..0x7f).contains(&b) { (b as char).to_string() } else { "\u{FFFD}".into() }
                });
                out.push((c, s));
            }
        }
        out
    }
    fn encode(&self, codes: &[u32]) -> Vec<u8> {
        let mut v = vec![];
        for &c in codes {
            if self.two_byte { v.push((c >> 8) as u8); v.push(c as u8); } else { v.push(c as u8); }
        }
        v
    }
    /// 고칠 수 없는 글꼴이면 그 이유
    fn not_editable_reason(&self) -> Option<&'static str> {
        if self.subtype == "Type3" && !self.has_to_unicode { return Some("Type3 글꼴(글자 모양을 그림처럼 넣은 글꼴)에 글자 정보가 없어 어떤 글자인지 알 수 없어요"); }
        if self.two_byte && !self.has_to_unicode { return Some("글꼴에 글자 정보(ToUnicode)가 없어 어떤 글자인지 알 수 없어요"); }
        None
    }
}

fn name_str(o: &Object) -> String {
    match o {
        Object::Name(n) => match std::str::from_utf8(n) {
            Ok(s) => s.to_string(),
            // 한글 프로그램은 한국어 글꼴 이름을 EUC-KR(CP949) 바이트로 넣는다(예: 휴먼명조)
            Err(_) => encoding_rs::EUC_KR.decode(n).0.to_string(),
        },
        _ => String::new(),
    }
}

fn num(o: &Object) -> Option<f64> {
    match o { Object::Integer(i) => Some(*i as f64), Object::Real(r) => Some(*r), _ => None }
}

fn deref<'a>(doc: &'a Document, o: &'a Object) -> &'a Object {
    doc.dereference(o).map(|(_, x)| x).unwrap_or(o)
}

fn hex_to_u32(h: &[u8]) -> u32 { h.iter().fold(0u32, |a, &b| (a << 8) | b as u32) }

fn utf16be(h: &[u8]) -> String {
    let u: Vec<u16> = h.chunks(2).map(|c| if c.len() == 2 { ((c[0] as u16) << 8) | c[1] as u16 } else { c[0] as u16 }).collect();
    String::from_utf16_lossy(&u)
}

/// ToUnicode CMap의 bfchar·bfrange만 읽는 작은 해석기
fn parse_tounicode(data: &[u8]) -> (HashMap<u32, String>, usize) {
    #[derive(Debug)]
    enum T { Hex(Vec<u8>), Open, Close, Word(String) }
    let mut toks = vec![];
    let mut i = 0;
    while i < data.len() {
        let c = data[i];
        if c == b'<' {
            let mut j = i + 1;
            let mut hex = String::new();
            while j < data.len() && data[j] != b'>' { if (data[j] as char).is_ascii_hexdigit() { hex.push(data[j] as char); } j += 1; }
            if hex.len() % 2 == 1 { hex.push('0'); }
            let bytes = (0..hex.len()).step_by(2).map(|k| u8::from_str_radix(&hex[k..k + 2], 16).unwrap_or(0)).collect();
            toks.push(T::Hex(bytes));
            i = j + 1;
        } else if c == b'[' { toks.push(T::Open); i += 1; }
        else if c == b']' { toks.push(T::Close); i += 1; }
        else if c == b'%' { while i < data.len() && data[i] != b'\n' { i += 1; } }
        else if c.is_ascii_whitespace() { i += 1; }
        else {
            let mut j = i;
            while j < data.len() && !data[j].is_ascii_whitespace() && !b"<[]%".contains(&data[j]) { j += 1; }
            toks.push(T::Word(String::from_utf8_lossy(&data[i..j]).to_string()));
            i = j.max(i + 1);
        }
    }
    let mut m = HashMap::new();
    let mut code_len = 1usize;
    let mut k = 0;
    let mut mode = "";
    while k < toks.len() {
        match &toks[k] {
            T::Word(w) if w == "beginbfchar" => { mode = "char"; k += 1; }
            T::Word(w) if w == "beginbfrange" => { mode = "range"; k += 1; }
            T::Word(w) if w == "begincodespacerange" => { mode = "space"; k += 1; }
            T::Word(w) if w.starts_with("end") => { mode = ""; k += 1; }
            _ if mode == "space" => {
                if let T::Hex(h) = &toks[k] { code_len = code_len.max(h.len()); }
                k += 1;
            }
            _ if mode == "char" => {
                if let (Some(T::Hex(s)), Some(T::Hex(d))) = (toks.get(k), toks.get(k + 1)) {
                    code_len = code_len.max(s.len());
                    m.insert(hex_to_u32(s), utf16be(d));
                    k += 2;
                } else { k += 1; }
            }
            _ if mode == "range" => {
                match (toks.get(k), toks.get(k + 1), toks.get(k + 2)) {
                    (Some(T::Hex(lo)), Some(T::Hex(hi)), Some(T::Hex(d))) => {
                        code_len = code_len.max(lo.len());
                        let (lo, hi) = (hex_to_u32(lo), hex_to_u32(hi));
                        let mut dst: Vec<u16> = d.chunks(2).map(|c| if c.len() == 2 { ((c[0] as u16) << 8) | c[1] as u16 } else { c[0] as u16 }).collect();
                        for c in lo..=hi.min(lo + 0xFFFF) {
                            m.insert(c, String::from_utf16_lossy(&dst));
                            if let Some(last) = dst.last_mut() { *last = last.wrapping_add(1); }
                        }
                        k += 3;
                    }
                    (Some(T::Hex(lo)), Some(T::Hex(_)), Some(T::Open)) => {
                        let lo = hex_to_u32(lo);
                        let mut j = k + 3; let mut n = 0;
                        while let Some(T::Hex(d)) = toks.get(j) { m.insert(lo + n, utf16be(d)); n += 1; j += 1; }
                        k = j + 1;
                    }
                    _ => { k += 1; }
                }
            }
            _ => { k += 1; }
        }
    }
    (m, code_len)
}

fn font_info(doc: &Document, res: &[u8], f: &Dictionary) -> FontInfo {
    let subtype = f.get(b"Subtype").map(name_str).unwrap_or_default();
    let base = f.get(b"BaseFont").map(name_str).unwrap_or_default();
    let mut two_byte = subtype == "Type0";
    let mut to_uni = HashMap::new();
    let mut has_tu = false;
    if let Ok(o) = f.get(b"ToUnicode") {
        if let Object::Stream(s) = deref(doc, o) {
            let data = s.decompressed_content().unwrap_or_else(|_| s.content.clone());
            let (m, cl) = parse_tounicode(&data);
            if !m.is_empty() { has_tu = true; }
            to_uni = m;
            if subtype != "Type0" && cl >= 2 { two_byte = true; }
        }
    }
    let mut widths = HashMap::new();
    let mut default_w = 1000.0;
    if subtype == "Type0" {
        if let Ok(Object::Array(d)) = f.get(b"DescendantFonts").map(|o| deref(doc, o)) {
            if let Some(Object::Dictionary(cid)) = d.first().map(|o| deref(doc, o)) {
                if let Some(dw) = cid.get(b"DW").ok().and_then(num) { default_w = dw; }
                if let Ok(Object::Array(w)) = cid.get(b"W").map(|o| deref(doc, o)) {
                    let mut i = 0;
                    while i < w.len() {
                        let c0 = num(deref(doc, &w[i])).unwrap_or(0.0) as u32;
                        match w.get(i + 1).map(|o| deref(doc, o)) {
                            Some(Object::Array(ws)) => {
                                for (k, x) in ws.iter().enumerate() { if let Some(v) = num(x) { widths.insert(c0 + k as u32, v); } }
                                i += 2;
                            }
                            Some(o2) => {
                                let c1 = num(o2).unwrap_or(0.0) as u32;
                                let v = w.get(i + 2).map(|o| deref(doc, o)).and_then(num).unwrap_or(default_w);
                                for c in c0..=c1.min(c0 + 0xFFFF) { widths.insert(c, v); }
                                i += 3;
                            }
                            None => break,
                        }
                    }
                }
            }
        }
    } else {
        default_w = 0.0;
        let first = f.get(b"FirstChar").ok().and_then(num).unwrap_or(0.0) as u32;
        if let Ok(Object::Array(ws)) = f.get(b"Widths").map(|o| deref(doc, o)) {
            for (k, x) in ws.iter().enumerate() { if let Some(v) = num(deref(doc, x)) { widths.insert(first + k as u32, v); } }
        }
        if let Ok(Object::Dictionary(fd)) = f.get(b"FontDescriptor").map(|o| deref(doc, o)) {
            if let Some(mw) = fd.get(b"MissingWidth").ok().and_then(num) { default_w = mw; }
        }
    }
    let mut from_uni = HashMap::new();
    for (c, s) in &to_uni { from_uni.entry(s.clone()).or_insert(*c); }
    if subtype != "Type0" && !has_tu {
        for b in 0x20u32..0x7f { from_uni.entry((b as u8 as char).to_string()).or_insert(b); }
    }
    FontInfo { res: res.to_vec(), subtype, base, two_byte, to_uni, from_uni, widths, default_w, has_to_unicode: has_tu }
}

// ---------------------------------------------------------------- 쪽 내용 훑기

#[derive(Debug, Clone)]
struct Show {
    op: usize,
    font: Vec<u8>,
    size: f64,
    y: f64,
    x: f64,
    chars: Vec<(u32, String)>,
    /// 쪽 좌표(아래가 0)의 글자 기준선 높이와 글자 크기
    py: f64,
    psize: f64,
}

fn mul(a: &[f64; 6], b: &[f64; 6]) -> [f64; 6] {
    [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
     a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]]
}

fn operand_f(op: &Operation, i: usize) -> f64 { op.operands.get(i).and_then(num).unwrap_or(0.0) }

fn scan(content: &Content<Vec<Operation>>, fonts: &HashMap<Vec<u8>, FontInfo>) -> Vec<Show> {
    let mut out = vec![];
    let mut font: Vec<u8> = vec![];
    let mut size = 0.0;
    let (mut tm, mut tlm) = ([1.0, 0.0, 0.0, 1.0, 0.0, 0.0f64], [1.0, 0.0, 0.0, 1.0, 0.0, 0.0f64]);
    let mut tl = 0.0;
    let mut ctm = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0f64];
    let mut stack: Vec<[f64; 6]> = vec![];
    let td = |tlm: &mut [f64; 6], tm: &mut [f64; 6], tx: f64, ty: f64| {
        tlm[4] += tx * tlm[0] + ty * tlm[2];
        tlm[5] += tx * tlm[1] + ty * tlm[3];
        *tm = *tlm;
    };
    for (i, op) in content.operations.iter().enumerate() {
        match op.operator.as_str() {
            "q" => stack.push(ctm),
            "Q" => { if let Some(c) = stack.pop() { ctm = c; } }
            "cm" => { let m = [operand_f(op, 0), operand_f(op, 1), operand_f(op, 2), operand_f(op, 3), operand_f(op, 4), operand_f(op, 5)]; ctm = mul(&m, &ctm); }
            "BT" => { tm = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0]; tlm = tm; }
            "Tf" => {
                font = op.operands.first().map(|o| if let Object::Name(n) = o { n.clone() } else { vec![] }).unwrap_or_default();
                size = operand_f(op, 1);
            }
            "TL" => tl = operand_f(op, 0),
            "Tm" => { for k in 0..6 { tm[k] = operand_f(op, k); } tlm = tm; }
            "Td" => td(&mut tlm, &mut tm, operand_f(op, 0), operand_f(op, 1)),
            "TD" => { tl = -operand_f(op, 1); td(&mut tlm, &mut tm, operand_f(op, 0), operand_f(op, 1)); }
            "T*" => td(&mut tlm, &mut tm, 0.0, -tl),
            "Tj" | "TJ" | "'" | "\"" => {
                if op.operator == "'" || op.operator == "\"" { td(&mut tlm, &mut tm, 0.0, -tl); }
                let Some(fi) = fonts.get(&font) else { continue };
                let mut chars = vec![];
                let mut push = |o: &Object| if let Object::String(s, _) = o { chars.extend(fi.decode(s)); };
                match op.operator.as_str() {
                    "TJ" => if let Some(Object::Array(a)) = op.operands.first() { for o in a { push(o); } },
                    "\"" => if let Some(o) = op.operands.get(2) { push(o) },
                    _ => if let Some(o) = op.operands.first() { push(o) },
                }
                let full = mul(&tm, &ctm);
                let psize = size * (full[2] * full[2] + full[3] * full[3]).sqrt();
                out.push(Show { op: i, font: font.clone(), size: size * (tm[3].abs().max(tm[0].abs())), y: tm[5], x: tm[4], chars, py: full[5], psize });
            }
            _ => {}
        }
    }
    out
}

/// 같은 높이(y)의 글자 그리기 명령을 한 줄로 묶는다
fn group_lines(shows: &[Show]) -> Vec<Vec<usize>> {
    let mut lines: Vec<Vec<usize>> = vec![];
    for (k, s) in shows.iter().enumerate() {
        let tol = (s.size * 0.3).max(1.0);
        if let Some(last) = lines.last_mut() {
            let prev = &shows[*last.last().unwrap()];
            if (prev.y - s.y).abs() <= tol { last.push(k); continue; }
        }
        lines.push(vec![k]);
    }
    lines
}

// ---------------------------------------------------------------- 새 글꼴(2·3단계)

struct NewFont { file: PathBuf, data: Vec<u8>, family: String, how: &'static str, matched: String }

fn norm(s: &str) -> String {
    let s = match s.find('+') { Some(p) if p == 6 => &s[7..], _ => s };
    let s = s.split(',').next().unwrap_or(s);
    let s = s.strip_suffix("-Regular").unwrap_or(s);
    s.chars().filter(|c| c.is_alphanumeric()).flat_map(|c| c.to_lowercase()).collect()
}

fn ttf_names(data: &[u8]) -> Vec<String> {
    let Ok(f) = FontRef::new(data) else { return vec![] };
    let mut v = vec![];
    for id in [skrifa::string::StringId::FAMILY_NAME, skrifa::string::StringId::POSTSCRIPT_NAME, skrifa::string::StringId::FULL_NAME, skrifa::string::StringId::TYPOGRAPHIC_FAMILY_NAME] {
        for s in f.localized_strings(id) { v.push(s.to_string()); }
    }
    v
}

/// 넣기 허용 여부(OS/2 fsType). 2 = 넣기 금지
fn embeddable(data: &[u8]) -> bool {
    FontRef::new(data).ok().and_then(|f| f.os2().ok()).map(|o| o.fs_type() & 0x000F != 0x0002).unwrap_or(true)
}

fn is_truetype(data: &[u8]) -> bool { FontRef::new(data).map(|f| f.glyf().is_ok()).unwrap_or(false) }

fn font_files(dirs: &[PathBuf]) -> Vec<PathBuf> {
    let mut v = vec![];
    for d in dirs {
        if let Ok(rd) = std::fs::read_dir(d) {
            for e in rd.flatten() {
                let p = e.path();
                let ext = p.extension().and_then(|s| s.to_str()).unwrap_or("").to_ascii_lowercase();
                if ext == "ttf" || ext == "otf" { v.push(p); }
            }
        }
    }
    v.sort();
    v
}

/// 2단계: 이 PC(--fonts) 글꼴 중 원래 글꼴과 이름이 같은 것
fn find_installed(dirs: &[PathBuf], base: &str) -> Option<NewFont> {
    let want = norm(base);
    if want.is_empty() { return None; }
    let want_bold = base.to_ascii_lowercase().contains("bold");
    for p in font_files(dirs) {
        let Ok(data) = std::fs::read(&p) else { continue };
        let names = ttf_names(&data);
        let is_bold = FontRef::new(&data).map(|f| f.attributes().weight.value() >= 600.0).unwrap_or(false);
        if is_bold != want_bold { continue; }
        if let Some(n) = names.iter().find(|n| norm(n) == want || norm(&format!("{n}bold")) == want) {
            let family = names.first().cloned().unwrap_or_default();
            return Some(NewFont { file: p, data, family, how: "installed", matched: n.clone() });
        }
    }
    None
}

/// 3단계: 짝 표(문서 글꼴 이름 → 오픈두루 대체 글꼴 가족 이름 또는 파일)
fn find_substitute(dirs: &[PathBuf], maps: &[BTreeMap<String, String>], base: &str) -> Option<NewFont> {
    let want = norm(base);
    let mut target: Option<(String, String)> = None;
    for m in maps {
        for (k, v) in m { if !k.starts_with('_') && norm(k) == want { target = Some((k.clone(), v.clone())); break; } }
        if target.is_some() { break; }
    }
    let (key, how) = match target {
        Some((k, v)) => ((k, v), "substitute"),
        None => {
            // 짝이 없으면 한글 기본 대체(모양이 더 다를 수 있어 따로 표시)
            let fb = maps.iter().find_map(|m| m.iter().find(|(k, _)| k.starts_with("_한글")).map(|(_, v)| v.clone()))?;
            (("(짝 없음)".into(), fb), "generic")
        }
    };
    let v = key.1.clone();
    let bold = base.to_ascii_lowercase().contains("bold");
    let file_hint = if v.ends_with(".ttf") { v.clone() } else { format!("{}-Regular.ttf", v.replace(' ', "")) };
    let bold_hint = file_hint.replace("-Regular.ttf", "-Bold.ttf");
    if bold {
        for p in font_files(dirs) {
            if p.file_name().and_then(|s| s.to_str()) == Some(bold_hint.as_str()) {
                let data = std::fs::read(&p).ok()?;
                let family = ttf_names(&data).first().cloned().unwrap_or(v.clone());
                return Some(NewFont { file: p, data, family, how, matched: key.0 });
            }
        }
    }
    for p in font_files(dirs) {
        if p.file_name().and_then(|s| s.to_str()) == Some(file_hint.as_str()) {
            let data = std::fs::read(&p).ok()?;
            let family = ttf_names(&data).first().cloned().unwrap_or(v.clone());
            return Some(NewFont { file: p, data, family, how, matched: key.0 });
        }
    }
    None
}

/// 새 글꼴로 쓸 글자들의 (글자, 원래 gid, 폭/1000)
fn glyphs_for(nf: &NewFont, text: &[String]) -> Result<Vec<(String, u32, f64)>, String> {
    let f = FontRef::new(&nf.data).map_err(|e| format!("글꼴을 읽지 못함: {e}"))?;
    let upem = f.head().map(|h| h.units_per_em()).unwrap_or(1000) as f64;
    let cm = f.charmap();
    let gm = f.glyph_metrics(skrifa::instance::Size::unscaled(), skrifa::instance::LocationRef::default());
    let mut out = vec![];
    for s in text {
        let ch = s.chars().next().unwrap_or(' ');
        let gid = cm.map(ch).ok_or_else(|| format!("'{ch}' 글자가 {}에도 없어요", nf.family))?;
        let w = gm.advance_width(gid).unwrap_or(0.0) as f64 * 1000.0 / upem;
        out.push((s.clone(), gid.to_u32(), w));
    }
    Ok(out)
}

/// 필요한 글자만 잘라 Type0(Identity-H) 글꼴로 넣고, (자원 이름, 글자→새 코드, 글자→폭)을 돌려준다
fn embed_font(doc: &mut Document, page: ObjectId, nf: &NewFont, glyphs: &[(String, u32, f64)])
    -> Result<(Vec<u8>, HashMap<String, u32>, HashMap<String, f64>), String> {
    let mut remap = subsetter::GlyphRemapper::new();
    remap.remap(0);
    let mut code_of = HashMap::new();
    let mut w_of = HashMap::new();
    let mut warr: BTreeMap<u16, f64> = BTreeMap::new();
    let mut tu = String::new();
    for (s, gid, w) in glyphs {
        let new = remap.remap(*gid as u16);
        code_of.insert(s.clone(), new as u32);
        w_of.insert(s.clone(), *w);
        if warr.insert(new, *w).is_none() {
            let hex: String = s.encode_utf16().map(|u| format!("{u:04X}")).collect();
            tu.push_str(&format!("<{new:04X}> <{hex}>\n"));
        }
    }
    let sub = subsetter::subset(&nf.data, 0, &remap).map_err(|e| format!("글꼴 자르기 실패: {e:?}"))?;
    let f = FontRef::new(&nf.data).map_err(|e| format!("{e}"))?;
    let m = f.metrics(skrifa::instance::Size::unscaled(), skrifa::instance::LocationRef::default());
    let k = 1000.0 / m.units_per_em as f64;
    let bb = m.bounds.map(|b| vec![b.x_min as f64 * k, b.y_min as f64 * k, b.x_max as f64 * k, b.y_max as f64 * k]).unwrap_or(vec![0.0, -200.0, 1000.0, 900.0]);
    let tag: String = { let mut h = 0u32; for b in sub.iter().take(4096) { h = h.wrapping_mul(31).wrapping_add(*b as u32); } (0..6).map(|i| (b'A' + ((h >> (i * 5)) % 26) as u8) as char).collect() };
    let ps: String = nf.family.chars().filter(|c| c.is_ascii_alphanumeric()).collect();
    let base = format!("{tag}+{}", if ps.is_empty() { "OpenDuruFont".into() } else { ps });

    let mut ff = Stream::new(dictionary! { "Length1" => sub.len() as i64 }, sub);
    let _ = ff.compress();
    let ff_id = doc.add_object(ff);
    let fd_id = doc.add_object(dictionary! {
        "Type" => "FontDescriptor", "FontName" => Object::Name(base.clone().into_bytes()), "Flags" => 4,
        "FontBBox" => bb.into_iter().map(Object::Real).collect::<Vec<_>>(), "ItalicAngle" => 0,
        "Ascent" => m.ascent as f64 * k, "Descent" => m.descent as f64 * k,
        "CapHeight" => m.cap_height.unwrap_or(m.ascent * 0.7) as f64 * k, "StemV" => 80, "FontFile2" => ff_id,
    });
    let mut w = vec![];
    for (g, v) in &warr { w.push(Object::Integer(*g as i64)); w.push(Object::Array(vec![Object::Real(*v)])); }
    let cid_id = doc.add_object(dictionary! {
        "Type" => "Font", "Subtype" => "CIDFontType2", "BaseFont" => Object::Name(base.clone().into_bytes()),
        "CIDSystemInfo" => dictionary! { "Registry" => Object::string_literal("Adobe"), "Ordering" => Object::string_literal("Identity"), "Supplement" => 0 },
        "FontDescriptor" => fd_id, "DW" => 1000, "W" => w, "CIDToGIDMap" => "Identity",
    });
    let cmap = format!("/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n{} beginbfchar\n{}endbfchar\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n", warr.len(), tu);
    let mut tus = Stream::new(dictionary! {}, cmap.into_bytes());
    let _ = tus.compress();
    let tu_id = doc.add_object(tus);
    let t0_id = doc.add_object(dictionary! {
        "Type" => "Font", "Subtype" => "Type0", "BaseFont" => Object::Name(base.into_bytes()),
        "Encoding" => "Identity-H", "DescendantFonts" => vec![Object::Reference(cid_id)], "ToUnicode" => tu_id,
    });
    // 쪽 자원에 /ODF1, /ODF2 … 로 넣는다
    let used: Vec<Vec<u8>> = doc.get_page_fonts(page).map(|m| m.keys().cloned().collect()).unwrap_or_default();
    let mut n = 1;
    let res_name = loop { let r = format!("ODF{n}").into_bytes(); if !used.contains(&r) { break r; } n += 1; };
    add_font_resource(doc, page, &res_name, t0_id)?;
    Ok((res_name, code_of, w_of))
}

fn add_font_resource(doc: &mut Document, page: ObjectId, name: &[u8], font: ObjectId) -> Result<(), String> {
    // 물려받은 자원도 있으므로 쪽 자신의 /Resources를 만들어(물려받은 /Font는 복사) 넣는다
    let inherited: Dictionary = doc.get_page_fonts(page).map_err(|e| e.to_string())?.into_iter().fold(Dictionary::new(), |mut d, (k, _)| { d.set(k, Object::Null); d });
    let _ = inherited;
    let res = doc.get_or_create_resources(page).map_err(|e| e.to_string())?;
    let res_dict_id = if let Object::Reference(id) = res { Some(*id) } else { None };
    let font_entry: Object = {
        let rd = match res_dict_id { Some(id) => doc.get_dictionary(id).map_err(|e| e.to_string())?.clone(), None => match doc.get_or_create_resources(page).map_err(|e| e.to_string())? { Object::Dictionary(d) => d.clone(), _ => Dictionary::new() } };
        rd.get(b"Font").cloned().unwrap_or(Object::Dictionary(Dictionary::new()))
    };
    match font_entry {
        Object::Reference(fid) => {
            let d = doc.get_object_mut(fid).map_err(|e| e.to_string())?;
            if let Object::Dictionary(d) = d { d.set(name.to_vec(), Object::Reference(font)); }
        }
        Object::Dictionary(mut d) => {
            d.set(name.to_vec(), Object::Reference(font));
            let target = match res_dict_id { Some(id) => doc.get_object_mut(id).map_err(|e| e.to_string())?, None => doc.get_or_create_resources(page).map_err(|e| e.to_string())? };
            if let Object::Dictionary(rd) = target { rd.set("Font", Object::Dictionary(d)); }
        }
        _ => return Err("쪽 글꼴 자원을 읽지 못함".into()),
    }
    Ok(())
}

// ---------------------------------------------------------------- 그려서 견주기(hayro)

fn render_page(pdf_bytes: &[u8], page_index: usize, scale: f32) -> Option<(u16, u16, Vec<u8>)> {
    use hayro::hayro_syntax::Pdf;
    let pdf = Pdf::new(std::sync::Arc::new(pdf_bytes.to_vec())).ok()?;
    let pages = pdf.pages();
    let page = pages.get(page_index)?;
    let cache = hayro::RenderCache::new();
    let settings = hayro::hayro_interpret::InterpreterSettings::default();
    let ps = hayro::PixmapSettings { x_scale: scale, y_scale: scale, bg_color: hayro::vello_cpu::color::palette::css::WHITE };
    let px = hayro::render(page, &cache, &settings, &hayro::RenderSettings::default(), &ps);
    Some((px.width(), px.height(), px.data_as_u8_slice().to_vec()))
}

fn render_png(pdf_bytes: &[u8], page_index: usize, scale: f32) -> Option<Vec<u8>> {
    use hayro::hayro_syntax::Pdf;
    let pdf = Pdf::new(std::sync::Arc::new(pdf_bytes.to_vec())).ok()?;
    let pages = pdf.pages();
    let page = pages.get(page_index)?;
    let cache = hayro::RenderCache::new();
    let ps = hayro::PixmapSettings { x_scale: scale, y_scale: scale, bg_color: hayro::vello_cpu::color::palette::css::WHITE };
    let px = hayro::render(page, &cache, &Default::default(), &hayro::RenderSettings::default(), &ps);
    px.into_png().ok()
}

/// 바뀐 픽셀이 든 상자(쪽 좌표, pt)와 바뀐 픽셀 수
fn changed_box(a: &(u16, u16, Vec<u8>), b: &(u16, u16, Vec<u8>), scale: f32, page_h: f64) -> Option<(f64, f64, f64, f64, usize)> {
    if a.0 != b.0 || a.1 != b.1 { return None; }
    let (w, h) = (a.0 as usize, a.1 as usize);
    let (mut x0, mut y0, mut x1, mut y1, mut n) = (usize::MAX, usize::MAX, 0, 0, 0);
    for y in 0..h {
        for x in 0..w {
            let i = (y * w + x) * 4;
            let d = (0..3).map(|c| (a.2[i + c] as i32 - b.2[i + c] as i32).abs()).max().unwrap_or(0);
            if d > 40 { n += 1; x0 = x0.min(x); y0 = y0.min(y); x1 = x1.max(x); y1 = y1.max(y); }
        }
    }
    if n == 0 { return Some((0.0, 0.0, 0.0, 0.0, 0)); }
    let s = scale as f64;
    Some((x0 as f64 / s, page_h - y1 as f64 / s, x1 as f64 / s, page_h - y0 as f64 / s, n))
}

// ---------------------------------------------------------------- 명령

struct Args { pos: Vec<String>, page: usize, find: String, replace: String, nth: usize, fonts: Vec<PathBuf>, subst: Vec<PathBuf>, accept: bool, wider: bool, preview: Option<PathBuf> }

fn parse_args(a: &[String]) -> Args {
    let mut r = Args { pos: vec![], page: 1, find: String::new(), replace: String::new(), nth: 1, fonts: vec![], subst: vec![], accept: false, wider: false, preview: None };
    let mut i = 0;
    while i < a.len() {
        let v = a.get(i + 1).cloned().unwrap_or_default();
        match a[i].as_str() {
            "--page" => { r.page = v.parse().unwrap_or(1); i += 2; }
            "--find" => { r.find = v; i += 2; }
            "--replace" => { r.replace = v; i += 2; }
            "--nth" => { r.nth = v.parse().unwrap_or(1); i += 2; }
            "--fonts" => { r.fonts.push(v.into()); i += 2; }
            "--subst" => { r.subst.push(v.into()); i += 2; }
            "--preview" => { r.preview = Some(v.into()); i += 2; }
            "--accept-look-change" => { r.accept = true; i += 1; }
            "--allow-wider" => { r.wider = true; i += 1; }
            _ => { r.pos.push(a[i].clone()); i += 1; }
        }
    }
    r
}

fn fail(code: i32, v: serde_json::Value) -> ! {
    println!("{}", v);
    std::process::exit(code)
}

fn load_page(path: &str, page_no: usize) -> (Document, ObjectId, Content<Vec<Operation>>, HashMap<Vec<u8>, FontInfo>, Vec<u8>) {
    let bytes = std::fs::read(path).unwrap_or_else(|e| fail(1, json!({"error": format!("읽기 실패: {e}")})));
    let doc = Document::load_mem(&bytes).unwrap_or_else(|e| fail(1, json!({"error": format!("PDF를 열지 못함: {e}")})));
    let pages = doc.get_pages();
    let page = *pages.get(&(page_no as u32)).unwrap_or_else(|| fail(1, json!({"error": format!("{page_no}쪽이 없어요(전체 {}쪽)", pages.len())})));
    let content = doc.get_and_decode_page_content(page).unwrap_or_else(|e| fail(1, json!({"error": format!("쪽 내용을 읽지 못함: {e}")})));
    let mut fonts = HashMap::new();
    if let Ok(fm) = doc.get_page_fonts(page) {
        for (k, d) in fm { fonts.insert(k.clone(), font_info(&doc, &k, d)); }
    }
    (doc, page, content, fonts, bytes)
}

fn cmd_lines(a: &Args) {
    let (_doc, _page, content, fonts, _) = load_page(&a.pos[0], a.page);
    let shows = scan(&content, &fonts);
    let mut out = vec![];
    for line in group_lines(&shows) {
        let s = &shows[line[0]];
        let text: String = line.iter().flat_map(|&k| shows[k].chars.iter().map(|c| c.1.clone())).collect();
        let mut fl: Vec<String> = line.iter().map(|&k| fonts.get(&shows[k].font).map(|f| f.base.clone()).unwrap_or_default()).collect();
        fl.dedup();
        let blocked: Vec<&str> = line.iter().filter_map(|&k| fonts.get(&shows[k].font).and_then(|f| f.not_editable_reason())).collect();
        out.push(json!({"y": (s.y * 10.0).round() / 10.0, "x": (s.x * 10.0).round() / 10.0, "size": (s.size * 10.0).round() / 10.0, "fonts": fl, "text": text, "not_editable": blocked.first()}));
    }
    let fl: Vec<_> = fonts.values().map(|f| json!({"res": String::from_utf8_lossy(&f.res), "base": f.base, "subtype": f.subtype, "to_unicode": f.has_to_unicode, "chars": f.from_uni.len(), "not_editable": f.not_editable_reason()})).collect();
    println!("{}", json!({"page": a.page, "fonts": fl, "lines": out}));
}

fn cmd_edit(a: &Args) {
    if a.pos.len() < 2 || a.find.is_empty() { fail(1, json!({"error": "odpdf edit <in.pdf> <out.pdf> --page N --find 옛글 --replace 새글"})); }
    let (mut doc, page, mut content, fonts, orig_bytes) = load_page(&a.pos[0], a.page);
    let shows = scan(&content, &fonts);
    let lines = group_lines(&shows);

    // 1) 찾기: 줄 안에서 (명령 번호, 글자 번호) 목록으로
    let find: Vec<String> = a.find.chars().map(|c| c.to_string()).collect();
    let mut hit: Option<(Vec<usize>, Vec<(usize, usize)>)> = None;
    let mut seen = 0;
    'outer: for line in &lines {
        let flat: Vec<(usize, usize, &String)> = line.iter().flat_map(|&k| shows[k].chars.iter().enumerate().map(move |(j, c)| (k, j, &c.1))).collect();
        let flat: Vec<(usize, usize, &String)> = flat.into_iter().filter(|(_, _, s)| !s.is_empty()).collect();
        // 글자 하나가 여러 글자로 풀리는 경우(합자)는 시제품에서 다루지 않음
        for st in 0..flat.len() {
            if st + find.len() > flat.len() { break; }
            if (0..find.len()).all(|t| *flat[st + t].2 == find[t]) {
                seen += 1;
                if seen == a.nth { hit = Some((line.clone(), (0..find.len()).map(|t| (flat[st + t].0, flat[st + t].1)).collect())); break 'outer; }
            }
        }
    }
    let Some((line, span)) = hit else {
        let any_blocked: Vec<String> = fonts.values().filter_map(|f| f.not_editable_reason().map(|r| format!("{}: {r}", f.base))).collect();
        fail(4, json!({"status": "not_found", "message": "그 글자를 이 쪽에서 찾지 못했어요", "fonts_not_editable": any_blocked}))
    };
    let ops: Vec<usize> = { let mut v: Vec<usize> = span.iter().map(|x| x.0).collect(); v.dedup(); v };
    let fres = shows[ops[0]].font.clone();
    if ops.iter().any(|&k| shows[k].font != fres) { fail(4, json!({"status": "blocked", "tier": 4, "message": "찾은 글자가 서로 다른 글꼴에 걸쳐 있어 시제품에서는 고치지 않아요"})); }
    let fi = fonts[&fres].clone();
    let fi_label = if fi.base.is_empty() { format!("{}(이름 없는 {} 글꼴)", String::from_utf8_lossy(&fi.res), fi.subtype) } else { fi.base.clone() };
    let _ = &fi_label;
    if let Some(r) = fi.not_editable_reason() {
        fail(4, json!({"status": "blocked", "tier": 4, "font": fi.base, "message": r, "next": "이 줄은 지우고 새로 쓰는 방식으로만 고칠 수 있어요(다음 단계)"}));
    }
    let new: Vec<String> = a.replace.chars().map(|c| c.to_string()).collect();

    // 2) 글꼴 단계 정하기
    let mut missing: Vec<String> = vec![];
    for s in &new { if !fi.from_uni.contains_key(s) && !missing.contains(s) { missing.push(s.clone()); } }
    let first = ops[0];
    // 폭은 쪽 좌표(pt)로 잰다. Tf 크기는 고칠 때 원래 명령에서 다시 읽는다
    let size = shows[first].psize;
    let op_index = shows[first].op;
    let old_w: f64 = span.iter().map(|&(k, j)| fi.width(shows[k].chars[j].0)).sum::<f64>() * size / 1000.0;
    let (tier, new_w, apply): (u8, f64, Box<dyn FnOnce(&mut Document, &mut Content<Vec<Operation>>) -> Result<serde_json::Value, String>>);

    // 고칠 명령들의 새 글자 목록(원래 글꼴 코드). 첫 명령에 새 글을 넣고, 찾은 글자들은 뺀다
    // 고칠 명령마다 남길 글자 목록. 첫 명령의 새 글 자리는 u32::MAX로 표시
    let rebuild: Vec<(usize, Vec<(u32, String)>, bool)> = ops.iter().map(|&k| {
        let s = &shows[k];
        let mut v = vec![];
        for (j, c) in s.chars.iter().enumerate() {
            let in_span = span.contains(&(k, j));
            if in_span && k == first && span.iter().position(|x| *x == (k, j)) == Some(0) { v.push((u32::MAX, String::new())); }
            if !in_span { v.push(c.clone()); }
        }
        (k, v, k == first)
    }).collect();

    if missing.is_empty() {
        tier = 1;
        new_w = new.iter().map(|s| fi.width(fi.from_uni[s])).sum::<f64>() * size / 1000.0;
        let fi2 = fi.clone();
        let new2 = new.clone();
        let shows2 = shows.clone();
        let rb = rebuild.clone();
        apply = Box::new(move |_doc, content| {
            for (k, v, _) in rb {
                let mut codes = vec![];
                for (c, _) in v { if c == u32::MAX { codes.extend(new2.iter().map(|s| fi2.from_uni[s])); } else { codes.push(c); } }
                set_show(&mut content.operations[shows2[k].op], fi2.encode(&codes));
            }
            Ok(json!({}))
        });
    } else {
        if fi.subtype == "Type3" {
            fail(4, json!({"status": "blocked", "tier": 4, "font": fi.base, "missing": missing,
                "message": "이 글꼴은 글자 모양을 그림처럼 넣은 Type3 글꼴(한글 프로그램의 HFT 글꼴 등)이라 이름이 없어 맞는 글꼴을 고를 수 없어요. 문서에 이미 있는 글자로만 고칠 수 있어요",
                "next": "이 줄은 지우고 새로 쓰는 방식으로만 고칠 수 있어요(다음 단계)"}));
        }
        // 2단계 → 3단계
        let nf = find_installed(&a.fonts, &fi.base).filter(|n| embeddable(&n.data) && is_truetype(&n.data));
        let maps: Vec<BTreeMap<String, String>> = a.subst.iter().map(|p| load_map(p)).collect();
        let nf = match nf { Some(n) => Some(n), None => find_substitute(&a.fonts, &maps, &fi.base).filter(|n| is_truetype(&n.data)) };
        let Some(nf) = nf else {
            fail(4, json!({"status": "blocked", "tier": 4, "font": fi.base, "missing": missing,
                "message": "문서 속 글꼴에 없는 글자가 있는데, 이 PC에도 같은 글꼴이 없고 대체 글꼴 짝도 없어요"}))
        };
        tier = if nf.how == "installed" { 2 } else { 3 };
        // 고칠 명령의 앞뒤 글자까지 새 글꼴로 다시 쓴다(한 명령 안에 두 글꼴을 섞을 수 없으므로)
        let first_chars: Vec<String> = {
            let mut v = vec![];
            for (j, c) in shows[first].chars.iter().enumerate() {
                if span.iter().position(|x| *x == (first, j)) == Some(0) { v.extend(new.iter().cloned()); }
                if !span.contains(&(first, j)) { v.push(c.1.clone()); }
            }
            v
        };
        let glyphs = glyphs_for(&nf, &first_chars).unwrap_or_else(|e| fail(4, json!({"status": "blocked", "tier": 4, "message": e})));
        let old_first_w: f64 = shows[first].chars.iter().map(|c| fi.width(c.0)).sum::<f64>() * size / 1000.0;
        let new_first_w: f64 = glyphs.iter().map(|g| g.2).sum::<f64>() * size / 1000.0;
        let _ = (old_first_w, new_first_w);
        new_w = glyphs_for(&nf, &new).map(|g| g.iter().map(|x| x.2).sum::<f64>()).unwrap_or(0.0) * size / 1000.0;
        let warn = if tier == 2 {
            format!("문서 속 글꼴에 없는 글자({})가 있어 이 PC의 같은 글꼴 '{}'로 이 줄 조각을 다시 써요", missing.join(""), nf.family)
        } else if nf.how == "generic" {
            format!("문서 속 글꼴 '{}'에 없는 글자({})가 있고 이 PC에 같은 글꼴도, 맞춘 대체 글꼴도 없어 한글 기본 대체 글꼴 '{}'로 다시 써요. 모양이 꽤 달라질 수 있어요", fi.base, missing.join(""), nf.family)
        } else {
            format!("문서 속 글꼴 '{}'에 없는 글자({})가 있어 폭을 맞춘 대체 글꼴 '{}'로 이 줄 조각을 다시 써요. 줄 길이는 거의 같고 모양은 조금 달라져요", fi.base, missing.join(""), nf.family)
        };
        if !a.accept {
            // 미리보기만 만들고 확인을 받는다
            fail(3, json!({"status": "needs_confirmation", "tier": tier, "font": fi.base, "use_font": nf.family, "font_file": nf.file.file_name().map(|s| s.to_string_lossy().to_string()), "match": nf.matched, "missing": missing, "warning": warn, "how_to_continue": "--accept-look-change"}));
        }
        let fi2 = fi.clone();
        let shows2 = shows.clone();
        let glyphs2 = glyphs.clone();
        let fres2 = fres.clone();
        let rb = rebuild.clone();
        apply = Box::new(move |doc, content| {
            let (res, code_of, _w) = embed_font(doc, page, &nf, &glyphs2)?;
            for (k, v, is_first) in rb {
                if !is_first {
                    let codes: Vec<u32> = v.into_iter().map(|x| x.0).collect();
                    set_show(&mut content.operations[shows2[k].op], fi2.encode(&codes));
                }
            }
            // 첫 명령: [새 글꼴 Tf] 새 글자 [원래 글꼴 Tf]
            let codes: Vec<u8> = glyphs2.iter().flat_map(|g| { let c = code_of[&g.0]; [(c >> 8) as u8, c as u8] }).collect();
            let op = shows2[first].op;
            let raw_size = find_tf_size(content, op).unwrap_or(size);
            set_show(&mut content.operations[op], codes);
            content.operations.insert(op + 1, Operation::new("Tf", vec![Object::Name(fres2.clone()), Object::Real(raw_size)]));
            content.operations.insert(op, Operation::new("Tf", vec![Object::Name(res.clone()), Object::Real(raw_size)]));
            Ok(json!({"font_resource": String::from_utf8_lossy(&res), "subset_glyphs": code_of.len()}))
        });
    }

    // 3) 폭 확인: 넓어지면 뒤 글자와 겹칠 수 있다
    let grow = if old_w > 0.0 { (new_w - old_w) / old_w } else { 0.0 };
    let line_end_gap = true;
    let _ = line_end_gap;
    if new_w > old_w + size * 0.05 && !a.wider {
        fail(3, json!({"status": "needs_confirmation", "tier": tier, "reason": "wider", "old_width_pt": (old_w * 10.0).round() / 10.0, "new_width_pt": (new_w * 10.0).round() / 10.0,
            "warning": format!("새 글이 원래 자리보다 {:.0}% 넓어 뒤 글자와 겹칠 수 있어요. 줄을 다시 흘리는 기능은 아직 없어요", grow * 100.0), "how_to_continue": "--allow-wider"}));
    }

    // 4) 고치고 저장
    let extra = apply(&mut doc, &mut content).unwrap_or_else(|e| fail(1, json!({"error": e})));
    let _ = op_index;
    let enc = content.encode().unwrap_or_else(|e| fail(1, json!({"error": format!("{e}")})));
    doc.change_page_content(page, enc).unwrap_or_else(|e| fail(1, json!({"error": format!("{e}")})));
    let mut out = vec![];
    doc.save_to(&mut out).unwrap_or_else(|e| fail(1, json!({"error": format!("저장 실패: {e}")})));

    // 5) 확인: 다시 열어 글자가 바뀌었는지, 그림에서 바뀐 곳이 그 줄뿐인지
    let doc2 = Document::load_mem(&out).unwrap_or_else(|e| fail(1, json!({"error": format!("저장한 PDF를 다시 열지 못함: {e}")})));
    let pid = doc2.get_pages()[&(a.page as u32)];
    let c2 = doc2.get_and_decode_page_content(pid).unwrap();
    let mut f2 = HashMap::new();
    if let Ok(fm) = doc2.get_page_fonts(pid) { for (k, d) in fm { f2.insert(k.clone(), font_info(&doc2, &k, d)); } }
    let s2 = scan(&c2, &f2);
    let line_y = shows[first].y;
    let new_line: String = s2.iter().filter(|s| (s.y - line_y).abs() <= (size * 0.3).max(1.0)).flat_map(|s| s.chars.iter().map(|c| c.1.clone())).collect();
    let old_line: String = line.iter().flat_map(|&k| shows[k].chars.iter().map(|c| c.1.clone())).collect();
    let scale = 2.0f32;
    let page_h = page_height(&doc, page);
    let ra = render_page(&orig_bytes, a.page - 1, scale);
    let rb = render_page(&out, a.page - 1, scale);
    let check = match (ra, rb) {
        (Some(x), Some(y)) => match changed_box(&x, &y, scale, page_h) {
            Some((x0, y0, x1, y1, n)) => {
                let (py, ps) = (shows[first].py, shows[first].psize);
                let inside = n == 0 || (y0 >= py - ps * 0.6 && y1 <= py + ps * 1.3);
                json!({"changed_pixels": n, "box_pt": [x0.round(), y0.round(), x1.round(), y1.round()], "only_this_line": inside})
            }
            None => json!({"error": "쪽 크기가 달라짐"}),
        },
        _ => json!({"error": "쪽을 그리지 못함"}),
    };
    if check.get("only_this_line") == Some(&json!(false)) {
        fail(1, json!({"status": "rejected", "message": "고친 줄 밖의 그림까지 바뀌어 저장하지 않았어요", "check": check}));
    }
    std::fs::write(&a.pos[1], &out).unwrap_or_else(|e| fail(1, json!({"error": format!("쓰기 실패: {e}")})));
    if let Some(dir) = &a.preview {
        let _ = std::fs::create_dir_all(dir);
        if let Some(p) = render_png(&orig_bytes, a.page - 1, 2.0) { let _ = std::fs::write(dir.join("before.png"), p); }
        if let Some(p) = render_png(&out, a.page - 1, 2.0) { let _ = std::fs::write(dir.join("after.png"), p); }
    }
    println!("{}", json!({"status": "edited", "tier": tier, "font": fi.base, "old_line": old_line, "new_line": new_line,
        "old_width_pt": (old_w * 10.0).round() / 10.0, "new_width_pt": (new_w * 10.0).round() / 10.0, "check": check, "detail": extra}));
}

fn page_height(doc: &Document, page: ObjectId) -> f64 {
    let mut id = Some(page);
    while let Some(i) = id {
        let Ok(d) = doc.get_dictionary(i) else { break };
        if let Ok(Object::Array(mb)) = d.get(b"MediaBox").map(|o| deref(doc, o)) {
            if mb.len() == 4 { return num(deref(doc, &mb[3])).unwrap_or(842.0) - num(deref(doc, &mb[1])).unwrap_or(0.0); }
        }
        id = d.get(b"Parent").ok().and_then(|o| if let Object::Reference(r) = o { Some(*r) } else { None });
    }
    842.0
}

fn find_tf_size(content: &Content<Vec<Operation>>, op: usize) -> Option<f64> {
    content.operations[..op].iter().rev().find(|o| o.operator == "Tf").and_then(|o| o.operands.get(1).and_then(num))
}

/// 글자 그리기 명령을 같은 위치의 Tj 하나로 바꾼다(TJ의 글자 사이 조정값은 빠진다)
fn set_show(op: &mut Operation, bytes: Vec<u8>) {
    let s = Object::String(bytes, StringFormat::Hexadecimal);
    match op.operator.as_str() {
        "\"" => { if op.operands.len() >= 3 { op.operands[2] = s; } }
        "'" => { op.operands = vec![s]; }
        _ => { op.operator = "Tj".into(); op.operands = vec![s]; }
    }
}

fn load_map(p: &PathBuf) -> BTreeMap<String, String> {
    let mut m = BTreeMap::new();
    if let Ok(t) = std::fs::read_to_string(p) {
        if let Ok(serde_json::Value::Object(o)) = serde_json::from_str::<serde_json::Value>(&t) {
            for (k, v) in o { if let Some(s) = v.as_str() { m.insert(k, s.to_string()); } }
        }
    }
    m
}

fn main() {
    let a: Vec<String> = std::env::args().collect();
    let args = parse_args(&a[2.min(a.len())..]);
    match a.get(1).map(|s| s.as_str()) {
        Some("lines") if !args.pos.is_empty() => cmd_lines(&args),
        Some("edit") => cmd_edit(&args),
        _ => {
            eprintln!("odpdf lines <in.pdf> --page N");
            eprintln!("odpdf edit <in.pdf> <out.pdf> --page N --find 옛글 --replace 새글 [--nth K] [--fonts DIR]... [--subst map.json]... [--accept-look-change] [--allow-wider] [--preview DIR]");
            std::process::exit(2)
        }
    }
}
