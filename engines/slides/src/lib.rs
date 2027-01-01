//! 파워포인트 문서 하나를 열어 두고, 화면이 JSON으로 묻는 일을 한다. 읽기·배치·고치기·저장은 betteroffice-pptx가 하고
//! 여기서는 이름을 맞춰 넘기기만 한다. 고친 슬라이드의 XML만 바뀌고 나머지 부분은 원본 바이트 그대로 저장된다.

use betteroffice_pptx::{Bullet, EditCtx, Presentation, StorySnapshot, TableInsertPosition, TextStyle, TextStylePatch, UndoCaptureMode};
use serde::de::DeserializeOwned;
use serde_json::{json, Value};

pub struct Deck(Presentation);

/// 왜 안 됐는지: password | unknown | damaged | refused | bad-call
#[derive(Debug, PartialEq, Clone)]
pub struct Fail(pub &'static str, pub String);
impl<E: std::fmt::Display> From<E> for Fail {
    fn from(e: E) -> Self {
        Fail("refused", e.to_string())
    }
}
type Out = Result<Value, Fail>;

/// 화면에 넘길 때 쓰지 않는 것을 뺀다: 글자마다 커서 자리가 있으면 글리프 자리는 같은 말을 두 번 하는 셈이다
fn slim(v: &mut Value) {
    match v {
        Value::Array(list) => list.iter_mut().for_each(slim),
        Value::Object(map) => {
            map.remove("paragraphs");
            if map.get("caretStops").and_then(Value::as_array).is_some_and(|a| !a.is_empty()) {
                if let Some(Value::Array(runs)) = map.get_mut("runs") {
                    runs.iter_mut().for_each(|r| { r.as_object_mut().map(|r| r.remove("glyphs")); });
                }
                return;
            }
            map.values_mut().for_each(slim);
        }
        _ => {}
    }
}

/// 글 하나의 문단마다 [시작, 끝)과 그 안의 조각. 자리는 자바스크립트와 같은 UTF-16이고, 문단 끝이 한 자리를 차지한다
struct Span { start: u32, end: u32, runs: Vec<(u32, u32, TextStyle)> }
fn spans(story: &StorySnapshot) -> Vec<Span> {
    let mut at = 0;
    story.paragraphs.iter().map(|p| {
        let start = at;
        let runs = p.runs.iter().map(|r| { let from = at; at += r.text.encode_utf16().count() as u32; (from, at, r.style.clone()) }).collect();
        at += 1;
        Span { start, end: at - 1, runs }
    }).collect()
}

const OLE: [u8; 8] = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

impl Deck {
    pub fn open(bytes: &[u8]) -> Result<Deck, Fail> {
        // 암호 걸린 PPTX와 옛 PPT는 같은 껍데기(OLE)를 쓴다. 암호 껍데기에는 EncryptedPackage라는 이름이 UTF-16으로 적혀 있다
        if bytes.starts_with(&OLE) {
            let name: Vec<u8> = "EncryptedPackage".encode_utf16().flat_map(u16::to_le_bytes).collect();
            return Err(Fail(if bytes.windows(name.len()).any(|w| w == name) { "password" } else { "old" }, String::new()));
        }
        if !bytes.starts_with(b"PK") {
            return Err(Fail("unknown", String::new()));
        }
        let deck = Presentation::open(bytes).map_err(|e| Fail("damaged", e.to_string()))?;
        deck.set_undo_capture_mode(UndoCaptureMode::Manual); // 되돌리기를 어디서 끊을지는 여기서 정한다(edit)
        Ok(Deck(deck))
    }

    /// 문서에 적힌 글꼴 이름들
    pub fn fonts(&self) -> Out {
        Ok(json!(self.0.fonts_used()?.iter().map(|f| f.family.clone()).collect::<Vec<_>>()))
    }
    pub fn add_font(&mut self, family: &str, bold: bool, italic: bool, bytes: &[u8], fallback: bool) -> Result<(), Fail> {
        if fallback { self.0.register_fallback_font(family, bold, italic, bytes)?; } else { self.0.register_font(family, bold, italic, bytes)?; }
        Ok(())
    }
    pub fn media(&self, path: &str) -> Result<Vec<u8>, Fail> {
        let bytes = self.0.media_bytes(path)?;
        // 화면은 EMF·WMF를 그리지 못하므로 SVG로 바꿔 준다(파일 안의 것은 그대로)
        if ooxml_metafile::is_metafile(&bytes) {
            if let Ok(svg) = ooxml_metafile::to_svg(&bytes) {
                return Ok(svg.markup.into_bytes());
            }
        }
        Ok(bytes)
    }
    pub fn save(&self) -> Result<Vec<u8>, Fail> {
        Ok(self.0.save()?)
    }
    /// 슬라이드 하나를 그릴 목록(1/96인치 단위)
    pub fn draw(&self, at: usize) -> Out {
        let mut list = serde_json::to_value(&self.0.render_slide(at)?.display_list)?;
        slim(&mut list);
        Ok(list)
    }

    /// 고치기 여럿을 한 번에: { list: [[이름, { … }], …], join }. 모두가 되돌리기 한 번이고, join이 참이면 바로 앞의 고치기에 이어진다(글 치기).
    /// 하나가 안 되면 그 묶음을 하지 않은 것으로 하고 까닭을 { error }로 돌려준다
    fn edit(&mut self, args: &Value) -> Out {
        let join = args.get("join").and_then(Value::as_bool) == Some(true);
        if !join { self.0.add_undo_boundary(); }
        let mut out = Vec::new();
        for one in args.get("list").and_then(Value::as_array).into_iter().flatten() {
            let name = one.get(0).and_then(Value::as_str).unwrap_or_default();
            match self.call(name, one.get(1).unwrap_or(&Value::Null)) {
                Ok(v) => out.push(v),
                Err(e) => {
                    if !join && !out.is_empty() { self.0.history_step(false)?; }
                    return Ok(json!({ "error": e.1, "code": e.0 }));
                }
            }
        }
        Ok(json!({ "out": out }))
    }

    /// 글 갈아 넣기: from~to(문단을 넘어도 된다)를 지우고 text를 넣는다. \n은 새 문단, \u{b}는 문단 안 줄 바꿈.
    /// 모양은 지운 첫 글자나 앞 글자를 따르고, 빈 문단이면 like를 따른다. style은 그 위에 덧입힐 모양 → { at: 커서 자리, style: 넣은 모양 }
    fn retype(&self, story: &str, from: u32, to: u32, text: &str, style: &TextStylePatch, like: Option<TextStyle>) -> Out {
        let (me, cx) = (&self.0, EditCtx::local("openduru"));
        let paras = spans(&me.story(story)?);
        let here = paras.iter().find(|p| from >= p.start && from <= p.end).ok_or_else(|| Fail("bad-call", format!("type: {from}")))?;
        let seen = if from < to && from < here.end { from + 1 } else { from.max(here.start + 1) };
        let own = here.runs.iter().find(|r| seen > r.0 && seen <= r.1).map(|r| r.2.clone());
        let mut look = own.or(like).unwrap_or_default();
        macro_rules! over { ($($f:ident),*) => { $( if style.$f.is_some() { look.$f = style.$f.clone(); } )* }; }
        over!(bold, italic, font_size_pt, color, font_family, underline, strike, spacing_pt, baseline_pct);
        for p in paras.iter().rev().filter(|p| p.end >= from && p.start <= to) {
            let (a, b) = (from.max(p.start), to.min(p.end));
            if a < b { me.delete_text(&cx, story, a, b)?; }
            if from < p.start { me.delete_paragraph_break(&cx, story, p.start - 1)?; }
        }
        let mut at = from;
        for (i, line) in text.split('\n').enumerate() {
            if i > 0 { me.insert_paragraph_break(&cx, story, at)?; at += 1; }
            let line: String = line.chars().filter(|c| *c >= ' ' || matches!(c, '\t' | '\u{b}')).map(|c| if c == '\u{b}' { '\n' } else { c }).collect();
            if !line.is_empty() { me.insert_text(&cx, story, at, &line, &look)?; at += line.encode_utf16().count() as u32; }
        }
        Ok(json!({ "at": at, "style": look }))
    }

    /// 이름으로 부르는 일. 고치기는 edit으로 묶어 부른다
    pub fn call(&mut self, op: &str, args: &Value) -> Out {
        if op == "edit" { return self.edit(args); }
        let me = &self.0;
        let cx = EditCtx::local("openduru");
        let word = |k: &str| args.get(k).and_then(Value::as_str).ok_or_else(|| Fail("bad-call", format!("{op}: {k}")));
        let num = |k: &str| args.get(k).and_then(Value::as_u64).map(|n| n as u32).ok_or_else(|| Fail("bad-call", format!("{op}: {k}")));
        let real = |k: &str| args.get(k).and_then(Value::as_f64).ok_or_else(|| Fail("bad-call", format!("{op}: {k}")));
        fn part<T: DeserializeOwned>(args: &Value, k: &str) -> Result<T, Fail> {
            serde_json::from_value(args.get(k).cloned().unwrap_or(Value::Null)).map_err(|e| Fail("bad-call", format!("{k}: {e}")))
        }
        macro_rules! done { ($e:expr) => { serde_json::to_value($e?).map_err(Fail::from) }; }
        match op {
            "snapshot" => done!(me.snapshot()),
            "layouts" => Ok(json!(me.layouts().iter().map(|l| serde_json::to_value(l).unwrap_or(Value::Null)).collect::<Vec<_>>())),
            // 새 도형을 칠할 색(테마 강조 1)
            "accent" => Ok(json!(me.themes().first().and_then(|t| serde_json::to_value(&t.theme.color_scheme).ok()).and_then(|c| c.get("accent1").cloned()))),
            "story" => done!(me.story(word("story")?)),
            "hit" => done!(me.hit_test(num("at")? as usize, real("x")? as f32, real("y")? as f32)),
            "canUndo" => Ok(json!([me.can_undo(), me.can_redo()])),
            "undo" | "redo" => { me.add_undo_boundary(); done!(me.history_step(op == "redo")) }
            "type" => self.retype(word("story")?, num("from")?, num("to")?, word("text")?, &part::<Option<_>>(args, "style")?.unwrap_or_default(), part(args, "like")?),
            // 문단을 넘는 곳은 문단마다 나누어 한다
            "formatText" => {
                let (story, from, to, style) = (word("story")?, num("from")?, num("to")?, part::<TextStylePatch>(args, "style")?);
                for p in spans(&me.story(story)?) {
                    let (a, b) = (from.max(p.start), to.min(p.end));
                    if a < b { me.format_text(&cx, story, a, b, &style)?; }
                }
                Ok(Value::Null)
            }
            "align" => done!(me.set_paragraph_alignment(&cx, word("story")?, num("from")?, num("to")?, args.get("align").and_then(Value::as_str))),
            // 글머리표와 단계: 문단마다 { level, bullet, hang: 글과 글머리표의 자리 }를 보고, 고른 문단의 글머리표(list가 없으면 그대로)와 단계(step만큼)를 바꾼다.
            // putList는 본 것을 그대로 입힌다(도형 복사)
            "lists" => done!(me.paragraph_lists(word("slide")?, word("shape")?, word("story")?)),
            "putList" => done!(me.put_paragraph_list(&cx, word("story")?, num("from")?, num("to")?, &part(args, "look")?)),
            "list" => {
                let step = args.get("step").and_then(Value::as_i64).unwrap_or(0) as i32;
                done!(me.set_paragraph_list(&cx, word("slide")?, word("shape")?, word("story")?, num("from")?, num("to")?, part::<Option<Bullet>>(args, "list")?.as_ref(), step))
            }
            "spacing" => done!(me.set_line_spacing(&cx, word("story")?, num("from")?, num("to")?, real("share")?)),
            "anchor" => done!(me.set_shape_text_anchor(&cx, word("slide")?, word("shape")?, part(args, "to")?)),
            "addSlide" => done!(me.insert_slide_with_placeholders(&cx, num("at")?, args.get("layout").and_then(Value::as_str))),
            "copySlide" => done!(me.duplicate_slide(&cx, word("slide")?, num("at")?)),
            "deleteSlide" => done!(me.delete_slide(&cx, word("slide")?)),
            "moveSlide" => done!(me.move_slide(&cx, word("slide")?, num("at")?)),
            "notes" => { me.set_slide_notes(&cx, word("slide")?, word("text")?)?; Ok(Value::Null) }
            "background" => done!(me.set_slide_background(&cx, word("slide")?, part::<Option<_>>(args, "fill")?.as_ref())),
            "addText" => done!(me.add_text_box(&cx, word("slide")?, &part(args, "draft")?)),
            "addShape" => done!(me.add_shape(&cx, word("slide")?, &part(args, "draft")?)),
            "addLine" => done!(me.add_line(&cx, word("slide")?, &part(args, "draft")?)),
            "addPicture" => done!(me.add_picture(&cx, word("slide")?, &part(args, "draft")?)),
            "removeShape" => done!(me.remove_shape(&cx, word("slide")?, word("shape")?)),
            "rect" => done!(me.set_shape_rect(&cx, word("slide")?, word("shape")?, part(args, "rect")?)),
            "rotate" => done!(me.set_shape_rotation(&cx, word("slide")?, word("shape")?, real("degrees")?)),
            "fill" => done!(me.set_shape_fill(&cx, word("slide")?, word("shape")?, args.get("color").and_then(Value::as_str))),
            "stroke" => done!(me.set_shape_stroke(&cx, word("slide")?, word("shape")?, &part(args, "stroke")?)),
            "order" => {
                let (s, h) = (word("slide")?, word("shape")?);
                match word("to")? { "front" => done!(me.bring_shape_to_front(&cx, s, h)), "back" => done!(me.send_shape_to_back(&cx, s, h)), "forward" => done!(me.bring_shape_forward(&cx, s, h)), _ => done!(me.send_shape_backward(&cx, s, h)) }
            }
            "addRow" | "addColumn" => {
                let side = if args.get("before").and_then(Value::as_bool) == Some(true) { TableInsertPosition::Before } else { TableInsertPosition::After };
                let (s, h, i) = (word("slide")?, word("shape")?, num("at")?);
                if op == "addRow" { done!(me.insert_table_row(&cx, s, h, i, side, &[])) } else { done!(me.insert_table_column(&cx, s, h, i, side, &[])) }
            }
            "deleteRow" => done!(me.delete_table_row(&cx, word("slide")?, word("shape")?, num("at")?)),
            "deleteColumn" => done!(me.delete_table_column(&cx, word("slide")?, word("shape")?, num("at")?)),
            _ => Err(Fail("bad-call", op.into())),
        }
    }
}

#[cfg(target_arch = "wasm32")]
mod web {
    use super::{Deck, Fail};
    use wasm_bindgen::prelude::*;

    /// 자바스크립트로는 { code, message } 글로 넘긴다
    fn js(f: Fail) -> JsValue {
        serde_json::json!({ "code": f.0, "message": f.1 }).to_string().into()
    }
    #[wasm_bindgen(js_name = Deck)]
    pub struct WebDeck(Deck);
    #[wasm_bindgen(js_class = Deck)]
    impl WebDeck {
        #[wasm_bindgen(constructor)]
        pub fn new(bytes: &[u8]) -> Result<WebDeck, JsValue> {
            Deck::open(bytes).map(WebDeck).map_err(js)
        }
        pub fn fonts(&self) -> Result<String, JsValue> {
            self.0.fonts().map(|v| v.to_string()).map_err(js)
        }
        #[wasm_bindgen(js_name = addFont)]
        pub fn add_font(&mut self, family: &str, bold: bool, italic: bool, bytes: &[u8], fallback: bool) -> Result<(), JsValue> {
            self.0.add_font(family, bold, italic, bytes, fallback).map_err(js)
        }
        pub fn draw(&self, at: usize) -> Result<String, JsValue> {
            self.0.draw(at).map(|v| v.to_string()).map_err(js)
        }
        pub fn call(&mut self, op: &str, args: &str) -> Result<String, JsValue> {
            let args = serde_json::from_str(args).map_err(|e| js(Fail("bad-call", e.to_string())))?;
            self.0.call(op, &args).map(|v| v.to_string()).map_err(js)
        }
        pub fn media(&self, path: &str) -> Result<Vec<u8>, JsValue> {
            self.0.media(path).map_err(js)
        }
        pub fn save(&self) -> Result<Vec<u8>, JsValue> {
            self.0.save().map_err(js)
        }
    }
}
