//! 압축 파일을 읽고 만드는 엔진.
//!
//! 남이 만든 파일을 다루므로 세 가지를 지킨다.
//! - 파일이나 폴더에 손대지 않는다. 바이트를 받아 바이트를 돌려줄 뿐이고, 어디에 쓸지는 화면 쪽이 정한다.
//! - 적힌 크기를 믿지 않는다. 풀어서 나온 바이트를 세고 한도를 넘으면 멈춘다.
//! - wasm이라 메모리를 벗어나지 못한다. Worker 안에서 돌고, 멈추면 Worker를 끊는다.
mod cab;
mod fail;
mod names;
mod outer;
mod pack;
mod source;
mod sniff;
#[cfg(target_arch = "wasm32")]
mod web;

pub mod formats;

pub use fail::{Fail, Why};
pub use formats::{Archive, Entry, Limits};
pub use formats::Sink;
pub use names::{decode as decode_name, Charset};
pub use pack::{Kind, Level, Options, Packer, When};
pub use sniff::{sniff, Format};
pub use source::Source;
