//! 자바스크립트가 부르는 자리(src/archive/worker.js).
use crate::{Archive, Charset, Fail, Kind, Level, Limits, Options, Packer, Source, When};
use js_sys::{Array, Function, Object, Reflect, Uint8Array};
use wasm_bindgen::prelude::*;

fn js(f: Fail) -> JsValue {
    let e = js_sys::Error::new(&f.detail);
    let _ = Reflect::set(&e, &"code".into(), &f.why.code().into());
    e.into()
}

#[wasm_bindgen(js_name = Archive)]
pub struct WebArchive(Archive);

#[wasm_bindgen(js_class = Archive)]
impl WebArchive {
    /// parts: 압축 파일(나뉘었으면 차례대로) Uint8Array 목록
    #[wasm_bindgen(constructor)]
    pub fn new(parts: Vec<Uint8Array>, name: &str, password: Option<String>, one: f64, all: f64, charset: Option<String>) -> Result<WebArchive, JsValue> {
        let limits = Limits { one: one as u64, all: all as u64, charset: Charset::from_name(charset.as_deref().unwrap_or("")), ..Limits::default() };
        Archive::open(parts.into_iter().map(Source::js).collect(), name, password.as_deref(), limits).map(WebArchive).map_err(js)
    }
    #[wasm_bindgen(getter)]
    pub fn format(&self) -> String {
        match self.0.wrap {
            Some(w) if self.0.format != w => format!("{}.{}", self.0.format.name(), w.name()),
            _ => self.0.format.name().into(),
        }
    }
    #[wasm_bindgen(getter)]
    pub fn cut(&self) -> bool {
        self.0.cut
    }
    #[wasm_bindgen(getter)]
    pub fn solid(&self) -> bool {
        self.0.solid
    }
    pub fn list(&self) -> Array {
        self.0.entries.iter().map(|e| {
            let o = Object::new();
            let set = |k: &str, v: JsValue| { let _ = Reflect::set(&o, &k.into(), &v); };
            set("name", e.name.as_str().into());
            set("size", (e.size as f64).into());
            set("packed", (e.packed as f64).into());
            set("dir", e.dir.into());
            set("link", e.link.into());
            set("locked", e.encrypted.into());
            set("time", e.time.as_str().into());
            JsValue::from(o)
        }).collect()
    }
    /// 고른 것(자리 번호)을 꺼낼 때마다 to(번호, 바이트 | null, 오류 | null)를 부른다. false를 돌려주면 그만둔다
    pub fn each(&mut self, want: Vec<u32>, password: Option<String>, to: &Function) -> Result<(), JsValue> {
        let want: Vec<usize> = want.into_iter().map(|x| x as usize).collect();
        self.0.each(&want, password.as_deref(), &mut |i, r| {
            let (b, e) = match r {
                Ok(b) => (Uint8Array::from(&b[..]).into(), JsValue::NULL),
                Err(f) => (JsValue::NULL, js(f)),
            };
            to.call3(&JsValue::NULL, &(i as u32).into(), &b, &e).is_ok_and(|v| v != JsValue::FALSE)
        }).map_err(js)
    }
}

#[wasm_bindgen(js_name = Packer)]
pub struct WebPacker(Option<Packer>);

#[wasm_bindgen(js_class = Packer)]
impl WebPacker {
    #[wasm_bindgen(constructor)]
    pub fn new(kind: &str, level: &str, password: Option<String>, old_lock: bool) -> Result<WebPacker, JsValue> {
        let how = Options { kind: Kind::from_name(kind).unwrap_or_default(), level: Level::from_name(level), password, old_lock, threads: 1 };
        Packer::new(std::io::Cursor::new(Vec::new()), how).map(|p| WebPacker(Some(p))).map_err(js)
    }
    /// data가 없으면 폴더. when: [년, 월, 일, 시, 분, 초, 1970년부터 센 초]
    pub fn add(&mut self, name: &str, data: Option<Vec<u8>>, when: Vec<f64>) -> Result<(), JsValue> {
        let w = |i: usize| when.get(i).copied().unwrap_or(0.0);
        let when = When { y: w(0) as u16, mo: w(1) as u8, d: w(2) as u8, h: w(3) as u8, mi: w(4) as u8, s: w(5) as u8, unix: w(6) };
        let p = self.0.as_mut().ok_or_else(|| JsValue::from_str("finished"))?;
        let mut data = data.as_deref();
        let size = data.map_or(0, |d| d.len() as u64);
        p.add(name, data.as_mut().map(|d| (d as &mut dyn std::io::Read, size)), when).map_err(js)
    }
    pub fn finish(&mut self) -> Result<Uint8Array, JsValue> {
        let p = self.0.take().ok_or_else(|| JsValue::from_str("finished"))?;
        p.finish().map(|b| Uint8Array::from(&b.into_inner()[..])).map_err(js)
    }
}
