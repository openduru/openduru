//! 탐색기가 따로 띄운 프로세스(dllhost) 안에서 돈다. 여기서 문제가 나도 탐색기는 멈추지 않는다.
pub mod menu;
#[cfg(windows)]
mod com;
#[cfg(windows)]
pub mod start;
