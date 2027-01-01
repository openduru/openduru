//! 워드 엔진을 화면의 일꾼(Worker) 안에서 돌린다. 주고받는 말은 윈도우 앱의 엔진 프로세스와 같다(engines/docx/src/session.rs).
//! 엔진이 멈추면 wasm이 통째로 못 쓰게 되므로, 일꾼을 버리고 새로 띄운다(src/word/session.js).
#![cfg(target_arch = "wasm32")]

use openduru_docx::{session, Fonts, FONT_MAP, WORD_WIDTHS};
use wasm_bindgen::prelude::*;

const SUBST: &str = include_str!("../../../src/font-subst-map.json");

#[wasm_bindgen]
extern "C" {
    /// 대체 글꼴(woff2)을 이름으로 읽는다: 'OpenDuruGothic09-Regular'. 없으면 undefined
    #[wasm_bindgen(js_namespace = globalThis, js_name = duruFont)]
    fn duru_font(name: &str) -> Option<Vec<u8>>;
}

/// 엔진은 같은 글꼴을 이름마다(바탕, Batang, 한글 대체) 다시 읽으므로 받은 것을 들고 있는다
fn font(file: &str) -> Option<Vec<u8>> {
    thread_local! { static GOT: std::cell::RefCell<std::collections::HashMap<String, Vec<u8>>> = Default::default(); }
    if let Some(old) = GOT.with(|g| g.borrow().get(file).cloned()) { return Some(old); }
    let ttf = wuff::decompress_woff2(&duru_font(file.strip_suffix(".ttf")?)?).ok()?;
    GOT.with(|g| g.borrow_mut().insert(file.to_string(), ttf.clone()));
    Some(ttf)
}

#[wasm_bindgen]
pub struct Word(session::Server);

#[wasm_bindgen]
impl Word {
    /// name: 열 때마다 다른 이름(이 문서에서 복사한 것인지 알아보는 표)
    #[wasm_bindgen(constructor)]
    pub fn new(name: String) -> Word {
        session::name_session(name);
        Word(session::Server::new(Fonts { map: FONT_MAP.into(), subst: SUBST.into(), widths: WORD_WIDTHS.into(), fetch: Some(font), ..Default::default() }))
    }
    /// [글 길이 u32][붙임 길이 u32][JSON 글][붙임] → 같은 꼴
    pub fn ask(&mut self, bytes: &[u8]) -> Vec<u8> {
        let len = |k: usize| bytes.get(k..k + 4).map_or(0, |b| u32::from_le_bytes(b.try_into().unwrap()) as usize);
        let cut = (8 + len(0)).min(bytes.len());
        let (text, bin) = self.0.ask(bytes.get(8..cut).unwrap_or_default(), bytes[cut..].to_vec());
        let mut out = Vec::with_capacity(8 + text.len() + bin.len());
        out.extend((text.len() as u32).to_le_bytes());
        out.extend((bin.len() as u32).to_le_bytes());
        out.extend(text);
        out.extend(bin);
        out
    }
}
