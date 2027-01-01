//! 윈도우의 영상 재생(mpv). 앱 창 안의 맨 아래에 영상 창을 두고, 비치게 만든 웹 화면이 그 위에 단추와 자막을 그린다.
//! mpv(LGPL)는 따로 둔 `mpv/libmpv-2.dll`이다. 켤 때가 아니라 처음 영상을 열 때 읽고, 없거나 읽지 못하면 화면은 브라우저의 재생기를 쓴다.
//! 화면은 아래 명령만 부를 수 있고, mpv의 명령이나 설정을 그대로 넘기지 못한다. 설명은 docs/MEDIA.md

use serde_json::{json, Value};
use std::collections::HashMap;
use std::ffi::{c_char, c_int, c_void, CStr, CString};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex, OnceLock, RwLock};
use std::time::{Duration, Instant};
use tauri::ipc::Channel;
use tauri::{Manager, WebviewWindow};

#[link(name = "user32")]
extern "system" {
    fn CreateWindowExW(ex: u32, class: *const u16, name: *const u16, style: u32, x: i32, y: i32, w: i32, h: i32, parent: isize, menu: isize, inst: isize, p: *const c_void) -> isize;
    fn SetWindowPos(h: isize, after: isize, x: i32, y: i32, w: i32, hh: i32, flags: u32) -> i32;
    fn GetWindow(h: isize, which: u32) -> isize;
    fn GetClientRect(h: isize, r: *mut [i32; 4]) -> i32;
    fn DestroyWindow(h: isize) -> i32;
}

type H = *mut c_void;
#[repr(C)]
struct Event {
    id: c_int,
    error: c_int,
    user: u64,
    data: *mut c_void,
}
#[repr(C)]
struct Prop {
    name: *const c_char,
    format: c_int,
    data: *mut c_void,
}
#[repr(C)]
struct Hook {
    name: *const c_char,
    id: u64,
}
/// libmpv에서 쓰는 함수들. 이름과 모양은 mpv/client.h
struct Lib {
    create: unsafe extern "C" fn() -> H,
    option: unsafe extern "C" fn(H, *const c_char, *const c_char) -> c_int,
    init: unsafe extern "C" fn(H) -> c_int,
    command: unsafe extern "C" fn(H, *const *const c_char) -> c_int,
    set: unsafe extern "C" fn(H, *const c_char, *const c_char) -> c_int,
    get: unsafe extern "C" fn(H, *const c_char) -> *mut c_char,
    free: unsafe extern "C" fn(*mut c_void),
    observe: unsafe extern "C" fn(H, u64, *const c_char, c_int) -> c_int,
    wait: unsafe extern "C" fn(H, f64) -> *mut Event,
    hook: unsafe extern "C" fn(H, u64, *const c_char, c_int) -> c_int,
    go_on: unsafe extern "C" fn(H, u64) -> c_int,
    end: unsafe extern "C" fn(H),
}
static LIB: OnceLock<Option<Lib>> = OnceLock::new();
/// 설치 폴더에 함께 깔린 것만 읽는다. 다른 자리(PATH, 지금 폴더)에서 찾지 않는다
fn lib(app: &tauri::AppHandle) -> Option<&'static Lib> {
    LIB.get_or_init(|| {
        let dll = app.path().resource_dir().ok()?.join("mpv").join("libmpv-2.dll");
        if !dll.is_absolute() || !dll.is_file() {
            return None;
        }
        let l = Box::leak(Box::new(unsafe { libloading::Library::new(&dll) }.ok()?));
        macro_rules! f {
            ($n:literal) => {
                *unsafe { l.get($n) }.ok()?
            };
        }
        Some(Lib {
            create: f!(b"mpv_create\0"),
            option: f!(b"mpv_set_option_string\0"),
            init: f!(b"mpv_initialize\0"),
            command: f!(b"mpv_command\0"),
            set: f!(b"mpv_set_property_string\0"),
            get: f!(b"mpv_get_property_string\0"),
            free: f!(b"mpv_free\0"),
            observe: f!(b"mpv_observe_property\0"),
            wait: f!(b"mpv_wait_event\0"),
            hook: f!(b"mpv_hook_add\0"),
            go_on: f!(b"mpv_hook_continue\0"),
            end: f!(b"mpv_terminate_destroy\0"),
        })
    })
    .as_ref()
}
fn c(s: &str) -> CString {
    CString::new(s).unwrap_or_default()
}

/// 반드시 들어야 하는 설정. 하나라도 안 들으면 재생하지 않는다. 바깥 설정·스크립트·주소·딸린 파일을 모두 끈다
const MUST: &[(&str, &str)] = &[
    ("config", "no"),
    ("load-scripts", "no"),
    ("access-references", "no"),
    ("load-unsafe-playlists", "no"),
    ("ordered-chapters", "no"),
    ("demuxer-lavf-o", "protocol_whitelist=file"),
    ("stream-lavf-o", "protocol_whitelist=file"),
    ("sub-auto", "no"),
    ("audio-file-auto", "no"),
    ("cover-art-auto", "no"),
    ("input-default-bindings", "no"),
    ("input-vo-keyboard", "no"),
    ("input-cursor", "no"),
    ("input-media-keys", "no"),
    ("osd-level", "0"),
    ("force-window", "yes"),
    ("keep-open", "yes"),
    ("sid", "no"),
];
/// 판에 따라 없을 수도 있는 설정
const MAY: &[(&str, &str)] = &[
    ("ytdl", "no"),
    ("osc", "no"),
    ("load-stats-overlay", "no"),
    ("load-console", "no"),
    ("load-auto-profiles", "no"),
    ("load-select", "no"),
    ("load-positioning", "no"),
    ("load-commands", "no"),
    ("load-context-menu", "no"),
    ("hwdec", "auto-safe"),
    ("vo", "gpu-next,gpu"),
    ("audio-client-name", "OpenDuru"),
    ("media-controls", "no"), // 자판의 재생 단추는 keys.rs가 맡는다. mpv의 것은 '다음'을 알려 주지 않는다
    ("sub-font", "Malgun Gothic"),
];

#[derive(Clone, Copy, Default)]
struct Spot {
    /// 창 안쪽 네 변에서 떨어진 화소: 왼쪽, 위, 오른쪽, 아래
    inset: [i32; 4],
    shown: bool,
}
struct Player {
    label: String,
    parent: isize,
    video: isize,
    spot: Mutex<Spot>,
    /// 0이면 끝난 것. 끝내는 줄기만 바꾼다
    h: RwLock<usize>,
    path: String,
}
static ALL: Mutex<Option<HashMap<u32, Arc<Player>>>> = Mutex::new(None);
static NEXT: AtomicU32 = AtomicU32::new(1);
fn all<T>(f: impl FnOnce(&mut HashMap<u32, Arc<Player>>) -> T) -> T {
    f(ALL.lock().unwrap_or_else(|e| e.into_inner()).get_or_insert_with(HashMap::new))
}
/// 그 창이 연 재생기만
fn mine(window: &WebviewWindow, id: u32) -> Option<Arc<Player>> {
    all(|m| m.get(&id).filter(|p| p.label == window.label()).cloned())
}

impl Player {
    fn place(&self) {
        let s = *self.spot.lock().unwrap_or_else(|e| e.into_inner());
        let mut r = [0; 4];
        if unsafe { GetClientRect(self.parent, &mut r) } == 0 {
            return;
        }
        let (w, h) = (r[2] - s.inset[0] - s.inset[2], r[3] - s.inset[1] - s.inset[3]);
        // 창을 작게 내려놓았을 때는 그대로 둔다
        if s.shown && (w <= 0 || h <= 0) {
            return;
        }
        // 맨 아래(HWND_BOTTOM), NOACTIVATE, SHOW 또는 HIDE. 숨길 때는 크기를 바꾸지 않는다
        let flags = if s.shown { 0x10 | 0x40 } else { 0x10 | 0x80 | 0x1 | 0x2 };
        unsafe { SetWindowPos(self.video, 1, s.inset[0], s.inset[1], w, h, flags) };
        // mpv가 이 창 안에 만든 창(GW_CHILD). 숨어 있는 동안 바뀐 크기는 mpv가 모르므로 직접 맞춘다. NOZORDER | NOACTIVATE | ASYNCWINDOWPOS
        let inner = unsafe { GetWindow(self.video, 5) };
        if s.shown && inner != 0 {
            unsafe { SetWindowPos(inner, 0, 0, 0, w, h, 0x4 | 0x10 | 0x4000) };
        }
    }
    fn with<T>(&self, f: impl FnOnce(&'static Lib, H) -> T) -> Option<T> {
        let h = self.h.read().unwrap_or_else(|e| e.into_inner());
        let l = LIB.get()?.as_ref()?;
        (*h != 0).then(|| f(l, *h as H))
    }
    fn command(&self, args: &[&str]) -> bool {
        self.with(|l, h| {
            let v: Vec<CString> = args.iter().map(|a| c(a)).collect();
            let mut p: Vec<*const c_char> = v.iter().map(|a| a.as_ptr()).collect();
            p.push(std::ptr::null());
            unsafe { (l.command)(h, p.as_ptr()) >= 0 }
        })
        .unwrap_or(false)
    }
    fn set(&self, name: &str, value: &str) -> bool {
        self.with(|l, h| unsafe { (l.set)(h, c(name).as_ptr(), c(value).as_ptr()) >= 0 }).unwrap_or(false)
    }
    fn get(&self, name: &str) -> Option<String> {
        self.with(|l, h| unsafe {
            let s = (l.get)(h, c(name).as_ptr());
            if s.is_null() {
                return None;
            }
            let out = CStr::from_ptr(s).to_string_lossy().into_owned();
            (l.free)(s as _);
            Some(out)
        })
        .flatten()
    }
    fn number(&self, name: &str) -> f64 {
        self.get(name).and_then(|s| s.parse().ok()).unwrap_or(0.0)
    }
    fn tracks(&self) -> Value {
        self.get("track-list").and_then(|s| serde_json::from_str(&s).ok()).unwrap_or(Value::Null)
    }

    /// 노래의 제목·가수·앨범. 담은 프로그램마다 대소문자가 다르다
    fn tags(&self) -> Value {
        let all: HashMap<String, Value> = self.get("metadata").and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
        let find = |k: &str| all.iter().find(|(n, _)| n.eq_ignore_ascii_case(k)).and_then(|(_, v)| v.as_str()).map(|s| s.trim().chars().take(300).collect::<String>()).filter(|s| !s.is_empty());
        json!({ "title": find("title"), "artist": find("artist").or_else(|| find("album_artist")), "album": find("album") })
    }
    /// 소리의 높낮이를 작은 막대 16개로 그린다. 색은 #rrggbb만 받는다
    fn bars(&self, v: &Value) -> bool {
        let color = |k: &str| v[k].as_str().filter(|s| s.len() == 7 && s.starts_with('#') && s[1..].bytes().all(|b| b.is_ascii_hexdigit()));
        let (Some(bar), Some(back)) = (color("bar"), color("back")) else { return self.set("lavfi-complex", "") && self.set("aid", "auto") };
        let tracks = self.tracks();
        let Some(id) = tracks.as_array().and_then(|t| t.iter().find(|t| t["type"] == "audio")).and_then(|t| t["id"].as_u64()) else { return false };
        self.set("background", "color");
        self.set("background-color", back);
        // 색은 채널마다 하나씩 적는다. 모자라면 흰색으로 그린다
        let (bar, back) = (vec![format!("0x{}", &bar[1..]); 8].join("|"), &back[1..]);
        // 그림틀이 거절되어도 설정은 됐다고 돌아온다. 켜지면 소리 줄기의 고름이 풀리는 것으로 안다
        let on = self.set(
            "lavfi-complex",
            &format!("[aid{id}]asplit[ao][a];[a]showfreqs=s=16x36:r=30:mode=bar:fscale=log:ascale=log:win_size=2048:averaging=3:colors={bar},scale=192x72:flags=neighbor,setsar=1,drawgrid=w=12:h=0:t=4:c=0x{back}[vo]"),
        ) && self.get("aid").as_deref() == Some("no");
        if on {
            self.set("keepaspect", "no");
        } else {
            self.set("lavfi-complex", "");
        }
        on
    }

    /// mpv가 알리는 것을 화면으로 보낸다. 끝나면 스스로 치운다
    fn listen(self: Arc<Self>, id: u32, app: tauri::AppHandle, out: Channel<Value>) {
        let Some(l) = LIB.get().and_then(|l| l.as_ref()) else { return };
        let h = *self.h.read().unwrap_or_else(|e| e.into_inner()) as H;
        let mut told = Instant::now() - Duration::from_secs(1);
        loop {
            let e = unsafe { &*(l.wait)(h, -1.0) };
            let say = |k: &str, v: Value| {
                let _ = out.send(json!([k, v]));
            };
            match e.id {
                1 => break,
                // 파일이 다른 파일이나 주소로 넘어가려 하면 막는다(재생 목록을 영상 이름으로 둔 것)
                25 => {
                    let hook = unsafe { &*(e.data as *const Hook) };
                    if self.get("path").as_deref() != Some(self.path.as_str()) {
                        self.set("stream-open-filename", "");
                        say("fail", Value::Null);
                        self.command(&["stop"]);
                    }
                    unsafe { (l.go_on)(h, hook.id) };
                }
                // 끝난 까닭 4는 오류, 5는 다른 파일로 넘어감
                7 if !e.data.is_null() && matches!(unsafe { *(e.data as *const c_int) }, 4 | 5) => {
                    say("fail", Value::Null);
                    self.command(&["stop"]);
                }
                8 => {
                    let tags = self.tags();
                    let name = Path::new(&self.path).file_stem().unwrap_or_default().to_string_lossy();
                    crate::keys::show(self.parent, id, tags["title"].as_str().unwrap_or(&name), tags["artist"].as_str().unwrap_or(""), self.get("pause").as_deref() == Some("yes"), out.clone());
                    say("loaded", json!({ "duration": self.number("duration"), "tracks": self.tracks(), "tags": tags }));
                }
                17 => self.place(), // 그릴 창을 이제 만들었을 수 있다
                21 => say("seeked", json!(self.number("time-pos"))),
                22 => {
                    let p = unsafe { &*(e.data as *const Prop) };
                    let name = unsafe { CStr::from_ptr(p.name) }.to_string_lossy();
                    let v = match p.format {
                        3 => json!(unsafe { *(p.data as *const c_int) } != 0),
                        5 => json!(unsafe { *(p.data as *const f64) }),
                        _ => continue,
                    };
                    // 자리는 그림마다 온다. 화면에는 0.1초마다만 알린다
                    if name == "time-pos" {
                        if told.elapsed() < Duration::from_millis(100) {
                            continue;
                        }
                        told = Instant::now();
                    }
                    if name == "pause" {
                        crate::keys::paused(self.parent, id, v == true);
                    }
                    say(&name, v);
                }
                _ => {}
            }
        }
        crate::keys::hide(self.parent, id);
        all(|m| m.remove(&id));
        *self.h.write().unwrap_or_else(|e| e.into_inner()) = 0;
        unsafe { (l.end)(h) };
        let video = self.video;
        let _ = app.run_on_main_thread(move || {
            unsafe { DestroyWindow(video) };
        });
    }
    fn quit(&self) {
        self.spot.lock().unwrap_or_else(|e| e.into_inner()).shown = false;
        self.place();
        self.command(&["quit"]);
    }
}

fn start(window: &WebviewWindow, path: &Path, volume: f64, muted: bool, out: Channel<Value>) -> Result<u32, String> {
    let app = window.app_handle().clone();
    let l = lib(&app).ok_or("mpv")?;
    let parent = window.hwnd().map_err(|e| e.to_string())?.0 as isize;
    // 창은 앱 창을 만든 줄기에서 만든다. 작게 숨겨 두고, 화면이 자리를 알려 주면 보인다
    let (tx, rx) = std::sync::mpsc::channel();
    let win = window.clone();
    window
        .run_on_main_thread(move || {
            let class: Vec<u16> = "Static\0".encode_utf16().collect();
            // WS_CHILD | WS_DISABLED. WS_CLIPSIBLINGS를 주면 위에 얹힌 웹 화면 자리가 비어 그림이 보이지 않는다
            let v = unsafe { CreateWindowExW(0, class.as_ptr(), std::ptr::null(), 0x4000_0000 | 0x0800_0000, 0, 0, 64, 64, parent, 0, 0, std::ptr::null()) };
            if v != 0 {
                unsafe { SetWindowPos(v, 1, 0, 0, 64, 64, 0x10) };
                // 비치는 곳은 화면이 정한다(view.css의 .glass). 나머지는 화면이 제 바탕을 칠하므로 달라 보이지 않는다
                let _ = win.set_background_color(Some(tauri::window::Color(0, 0, 0, 0)));
            }
            let _ = tx.send(v);
        })
        .map_err(|e| e.to_string())?;
    let video = rx.recv().map_err(|e| e.to_string())?;
    if video == 0 {
        return Err("mpv".into());
    }
    let drop_window = move || {
        let _ = app.run_on_main_thread(move || {
            unsafe { DestroyWindow(video) };
        });
    };
    let h = unsafe { (l.create)() };
    if h.is_null() {
        drop_window();
        return Err("mpv".into());
    }
    let opt = |k: &str, v: &str| unsafe { (l.option)(h, c(k).as_ptr(), c(v).as_ptr()) >= 0 };
    let ok = opt("wid", &video.to_string()) && MUST.iter().all(|(k, v)| opt(k, v));
    MAY.iter().for_each(|(k, v)| {
        opt(k, v);
    });
    opt("pause", "yes");
    opt("volume", &(volume.clamp(0.0, 1.0) * 100.0).to_string());
    opt("mute", if muted { "yes" } else { "no" });
    let ok = ok
        && unsafe {
            // 1은 우리가 고른 번호, 0은 차례
            (l.hook)(h, 1, c("on_load").as_ptr(), 0) >= 0 && (l.init)(h) >= 0
        };
    if !ok {
        unsafe { (l.end)(h) };
        drop_window();
        return Err("mpv".into());
    }
    for (name, format) in [("time-pos", 5), ("duration", 5), ("pause", 3), ("eof-reached", 3)] {
        unsafe { (l.observe)(h, 0, c(name).as_ptr(), format) };
    }
    let p = Arc::new(Player { label: window.label().into(), parent, video, spot: Mutex::default(), h: RwLock::new(h as usize), path: path.to_string_lossy().into_owned() });
    let id = NEXT.fetch_add(1, Ordering::Relaxed);
    all(|m| m.insert(id, p.clone()));
    p.command(&["loadfile", &p.path]);
    let app = window.app_handle().clone();
    std::thread::spawn(move || p.listen(id, app, out));
    Ok(id)
}

/// 영상을 멈춘 채로 연다 → 번호. 파일이 없거나 영상·소리가 아니면 'none', mpv를 쓰지 못하면 'mpv'
#[tauri::command]
pub async fn mpv_open(window: WebviewWindow, path: String, volume: f64, muted: bool, on: Channel<Value>) -> Result<u32, String> {
    let p: PathBuf = crate::media::playable(&path).ok_or("none")?;
    tauri::async_runtime::spawn_blocking(move || start(&window, &p, volume, muted, on)).await.map_err(|e| e.to_string())?
}
/// 영상 창의 자리. inset은 창 안쪽 네 변에서 떨어진 화소(왼쪽, 위, 오른쪽, 아래)
#[tauri::command]
pub async fn mpv_place(window: WebviewWindow, id: u32, inset: [i32; 4], shown: bool) {
    if let Some(p) = mine(&window, id) {
        *p.spot.lock().unwrap_or_else(|e| e.into_inner()) = Spot { inset: inset.map(|n| n.clamp(0, 100_000)), shown };
        p.place();
    }
}
/// 화면이 바꿀 수 있는 것은 여기 적은 것뿐이다
#[tauri::command]
pub async fn mpv_set(window: WebviewWindow, id: u32, what: String, value: Value) -> bool {
    let Some(p) = mine(&window, id) else { return false };
    let yes = if value.as_bool().unwrap_or(false) { "yes" } else { "no" };
    let num = value.as_f64().filter(|n| n.is_finite());
    let between = |a: f64, b: f64| num.map(|n| n.clamp(a, b).to_string());
    let track = value.as_u64().map_or("no".to_string(), |n| n.to_string());
    let one = |name: &str, v: Option<String>| v.is_some_and(|v| p.set(name, &v));
    match what.as_str() {
        "pause" | "mute" => p.set(&what, yes),
        "loop" => p.set("loop-file", if yes == "yes" { "inf" } else { "no" }),
        "seek" => between(0.0, 1e7).is_some_and(|t| p.command(&["seek", &t, "absolute+exact"])),
        "volume" => one("volume", between(0.0, 100.0)),
        "speed" => one("speed", between(0.25, 4.0)),
        "aspect" => p.set("video-aspect-override", &between(0.1, 10.0).unwrap_or("no".into())),
        "cover" => p.set("panscan", if yes == "yes" { "1" } else { "0" }),
        "fill" => p.set("keepaspect", if yes == "yes" { "no" } else { "yes" }),
        "bars" => p.bars(&value),
        "sub" => p.set("sid", &track),
        "audio" => p.set("aid", &track),
        "sub-delay" => one("sub-delay", between(-3600.0, 3600.0)),
        "sub-pos" => one("sub-pos", between(0.0, 100.0)),
        "sub-scale" => one("sub-scale", between(0.1, 5.0)),
        _ => false,
    }
}
/// 지금 그림을 PNG로. 자막은 넣지 않는다
#[tauri::command]
pub async fn mpv_shot(window: WebviewWindow, id: u32) -> Result<tauri::ipc::Response, String> {
    let p = mine(&window, id).ok_or("none")?;
    tauri::async_runtime::spawn_blocking(move || {
        let f = std::env::temp_dir().join(format!("openduru-shot-{}-{id}.png", std::process::id()));
        let ok = p.command(&["screenshot-to-file", &f.to_string_lossy(), "video"]);
        let b = std::fs::read(&f).map_err(|e| e.to_string());
        let _ = std::fs::remove_file(&f);
        if ok { b } else { Err("shot".into()) }
    })
    .await
    .map_err(|e| e.to_string())?
    .map(tauri::ipc::Response::new)
}
/// 재생 정보에 보이는 것. 화면이 이름을 고르지 못한다
const INFO: &[&str] = &[
    "video-format",
    "video-params/w",
    "video-params/h",
    "video-params/pixelformat",
    "video-params/hw-pixelformat",
    "video-params/primaries",
    "video-params/gamma",
    "video-target-params/gamma",
    "container-fps",
    "estimated-vf-fps",
    "display-fps",
    "estimated-display-fps",
    "estimated-frame-number",
    "estimated-frame-count",
    "osd-width",
    "osd-height",
    "hwdec-current",
    "frame-drop-count",
    "decoder-frame-drop-count",
    "avsync",
    "video-bitrate",
    "audio-bitrate",
    "audio-codec-name",
    "audio-params/samplerate",
    "audio-params/channel-count",
];
#[tauri::command]
pub async fn mpv_info(window: WebviewWindow, id: u32) -> HashMap<&'static str, String> {
    let Some(p) = mine(&window, id) else { return HashMap::new() };
    tauri::async_runtime::spawn_blocking(move || INFO.iter().filter_map(|n| p.get(n).map(|v| (*n, v))).collect()).await.unwrap_or_default()
}
#[tauri::command]
pub async fn mpv_close(window: WebviewWindow, id: u32) {
    if let Some(p) = mine(&window, id) {
        p.quit();
    }
}

/// 창의 크기가 바뀌면 화면이 알려 주기를 기다리지 않고 따라가고, 창이 닫히면 끝낸다
pub fn on_event(w: &tauri::Window, event: &tauri::WindowEvent) {
    let list = || all(|m| m.values().filter(|p| p.label == w.label()).cloned().collect::<Vec<_>>());
    match event {
        tauri::WindowEvent::Resized(_) => list().iter().for_each(|p| p.place()),
        // 끝내는 일이 창의 줄기를 기다리게 하지 않는다
        tauri::WindowEvent::Destroyed => {
            let l = list();
            if !l.is_empty() {
                std::thread::spawn(move || l.iter().for_each(|p| p.quit()));
            }
        }
        _ => {}
    }
}
