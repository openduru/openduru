//! 자판의 재생·이전·다음 단추와 윈도우의 소리 조절 창(SMTC). 창마다 하나이고, 마지막에 연 재생기가 쓴다.
//! 누른 것은 화면에 ["key", 이름]으로 알린다. 재생 목록은 화면이 알기 때문이다
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::Mutex;
use tauri::ipc::Channel;
use windows::core::{factory, Result, HSTRING};
use windows::Foundation::TypedEventHandler;
use windows::Media::{MediaPlaybackStatus, MediaPlaybackType, SystemMediaTransportControls as Smtc, SystemMediaTransportControlsButton as Button, SystemMediaTransportControlsButtonPressedEventArgs as Pressed};
use windows::Win32::Foundation::HWND;
use windows::Win32::System::WinRT::ISystemMediaTransportControlsInterop;

struct Held {
    player: u32,
    smtc: Smtc,
    token: i64,
}
static HELD: Mutex<Option<HashMap<isize, Held>>> = Mutex::new(None);
fn held<T>(f: impl FnOnce(&mut HashMap<isize, Held>) -> T) -> T {
    f(HELD.lock().unwrap_or_else(|e| e.into_inner()).get_or_insert_with(HashMap::new))
}
fn status(paused: bool) -> MediaPlaybackStatus {
    if paused { MediaPlaybackStatus::Paused } else { MediaPlaybackStatus::Playing }
}

/// 재생기가 파일을 열었다. title이 비면 파일 이름을 준다
pub fn show(window: isize, player: u32, title: &str, artist: &str, paused: bool, out: Channel<Value>) {
    let made = || -> Result<Held> {
        let smtc: Smtc = unsafe { factory::<Smtc, ISystemMediaTransportControlsInterop>()?.GetForWindow(HWND(window as _))? };
        let token = smtc.ButtonPressed(&TypedEventHandler::new(move |_, e: windows::core::Ref<Pressed>| {
            let name = match e.ok()?.Button()? {
                Button::Play => "play",
                Button::Pause => "pause",
                Button::Stop => "stop",
                Button::Next => "next",
                Button::Previous => "prev",
                _ => return Ok(()),
            };
            let _ = out.send(json!(["key", name]));
            Ok(())
        }))?;
        for set in [Smtc::SetIsPlayEnabled, Smtc::SetIsPauseEnabled, Smtc::SetIsStopEnabled, Smtc::SetIsNextEnabled, Smtc::SetIsPreviousEnabled, Smtc::SetIsEnabled] {
            set(&smtc, true)?;
        }
        let d = smtc.DisplayUpdater()?;
        d.ClearAll()?;
        d.SetType(MediaPlaybackType::Music)?;
        let m = d.MusicProperties()?;
        m.SetTitle(&HSTRING::from(title))?;
        m.SetArtist(&HSTRING::from(artist))?;
        d.Update()?;
        smtc.SetPlaybackStatus(status(paused))?;
        Ok(Held { player, smtc, token })
    };
    // 안 되어도 재생에는 지장이 없다
    match made() {
        Ok(h) => {
            if let Some(old) = held(|m| m.insert(window, h)) {
                let _ = old.smtc.RemoveButtonPressed(old.token);
            }
        }
        Err(e) => eprintln!("재생 단추 {e}"),
    }
}
pub fn paused(window: isize, player: u32, paused: bool) {
    held(|m| m.get(&window).filter(|h| h.player == player).map(|h| h.smtc.SetPlaybackStatus(status(paused))));
}
/// 그 재생기가 아직 쓰고 있을 때만 치운다(다음 곡이 먼저 열렸을 수 있다)
pub fn hide(window: isize, player: u32) {
    let old = held(|m| if m.get(&window).is_some_and(|h| h.player == player) { m.remove(&window) } else { None });
    if let Some(h) = old {
        let _ = h.smtc.RemoveButtonPressed(h.token);
        let _ = h.smtc.SetPlaybackStatus(MediaPlaybackStatus::Closed);
        let _ = h.smtc.SetIsEnabled(false);
    }
}
