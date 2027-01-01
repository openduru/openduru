//! 소리 도구의 엔진. 파일을 열어 길이와 물결을 알려 주고, 자르고 이어서 WAV나 MP3로 만든다
pub mod mix;
pub mod read;

#[cfg(target_arch = "wasm32")]
mod web {
    use wasm_bindgen::prelude::*;

    #[wasm_bindgen]
    pub struct Clip(crate::read::Clip);
    #[wasm_bindgen]
    impl Clip {
        #[wasm_bindgen(constructor)]
        pub fn new(data: Vec<u8>) -> Result<Clip, JsError> { crate::read::Clip::open(data).map(Clip).map_err(JsError::new) }
        pub fn read(&mut self, most: usize) -> f64 { self.0.read(most) }
        #[wasm_bindgen(getter)]
        pub fn rate(&self) -> u32 { self.0.rate }
        #[wasm_bindgen(getter)]
        pub fn channels(&self) -> usize { self.0.channels }
        #[wasm_bindgen(getter)]
        pub fn codec(&self) -> String { self.0.codec.into() }
        #[wasm_bindgen(getter)]
        pub fn seconds(&self) -> f64 { self.0.frames as f64 / f64::from(self.0.rate) }
        #[wasm_bindgen(getter)]
        pub fn loud(&self) -> Option<f64> { self.0.loud }
        /// 읽지 못한 길이(초). 조용히 두거나 뒤에서 빠진 것
        #[wasm_bindgen(getter)]
        pub fn missing(&self) -> f64 { self.0.missing }
        /// 끝까지 읽지 못하고 오류로 멈췄는지
        #[wasm_bindgen(getter)]
        pub fn broken(&self) -> bool { self.0.broken }
        pub fn peaks(&self) -> Vec<u8> { self.0.peaks.clone() }
    }

    #[wasm_bindgen]
    pub struct Mix(crate::mix::Mix);
    #[wasm_bindgen]
    impl Mix {
        /// kbps 0: WAV · 1: 듣기(f32) · 나머지: MP3
        #[wasm_bindgen(constructor)]
        pub fn new(rate: u32, channels: usize, kbps: u32, gap: f64) -> Mix { Mix(crate::mix::Mix::new(rate, channels.clamp(1, 2), kbps, gap)) }
        pub fn add(&mut self, clip: &Clip, from: f64, to: f64, gain: f64, fade_in: f64, fade_out: f64) { self.0.add(&clip.0, from, to, gain, fade_in, fade_out); }
        pub fn start(&mut self, at: f64) { self.0.start(at); }
        pub fn step(&mut self) -> Option<Vec<u8>> { self.0.step() }
        pub fn head(&self) -> Vec<u8> { self.0.head() }
        pub fn progress(&self) -> f64 { self.0.progress() }
        /// 만들 소리의 길이(한 줄에 든 소리의 수)
        pub fn total(&self) -> f64 { self.0.total() as f64 }
    }
}
