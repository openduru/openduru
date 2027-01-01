//! 종류별 창: 문서는 한 창에 탭으로, 압축은 파일마다 작은 창, 사진·영상·소리는 창 하나를 계속 쓴다(docs/WINDOWS.md).
//!
//! 어느 창에서 열지는 여기 한곳에서 정한다. 화면은 파일을 열기 전에 묻고(`window_route`), 다른 창의 것이면 그 창이 받아 연다.
use crate::snap::Dock;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{Mutex, MutexGuard};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};

#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Doc,
    Archive,
    Media,
}
impl Kind {
    /// 이름의 끝으로 정한다. 모르는 것은 문서 창이 맡는다
    pub fn of(name: &str) -> Kind {
        let ext = name.rsplit(['.', '/', '\\']).next().unwrap_or_default().to_lowercase();
        if crate::media::is_media(&ext) {
            Kind::Media
        } else if crate::shell::archive_exts().any(|e| e == ext) {
            Kind::Archive
        } else {
            Kind::Doc
        }
    }
    /// 처음 여는 크기와 가장 작은 크기(화면 배율을 곱하기 전)
    fn sizes(self) -> ((f64, f64), (f64, f64)) {
        match self {
            Kind::Doc => ((1280.0, 860.0), (720.0, 480.0)),
            Kind::Archive => ((960.0, 640.0), (560.0, 400.0)),
            Kind::Media => ((1120.0, 720.0), (420.0, 300.0)),
        }
    }
}

#[derive(Clone, Copy, Serialize, Deserialize, PartialEq, Debug)]
pub struct Size {
    w: f64,
    h: f64,
    max: bool,
}
/// 설정과 종류마다 마지막에 쓴 크기. 화면이 뜨기 전에 읽어야 하므로 파일로 둔다
#[derive(Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Saved {
    /// 여러 창 사용
    many: bool,
    /// 종류별로 창 나누기
    kinds: bool,
    size: HashMap<Kind, Size>,
    /// 음악을 듣는 작은 창의 크기: 목록을 접었을 때와 폈을 때
    music: [Option<Size>; 2],
    /// 마지막으로 음악을 들을 때 목록을 폈는지
    listed: bool,
    /// 떼어 낸 재생 목록 창이 붙은 자리. 떨어져 있으면 없다
    dock: Option<Dock>,
}
impl Default for Saved {
    fn default() -> Self {
        Saved { many: true, kinds: true, size: HashMap::new(), music: [None; 2], listed: false, dock: Some(crate::snap::FIRST) }
    }
}

/// 창에 건넬 것 하나: 디스크의 파일(path)이거나, 저장한 자리가 없는 내용(id로 찾아간다)
#[derive(Clone, Serialize)]
pub struct Item {
    name: String,
    path: Option<String>,
    id: Option<u32>,
    opts: serde_json::Value,
}
impl Item {
    /// act: 여는 것 말고 할 일. add(재생 목록에 추가)와 pdf(PDF로 변환)
    pub fn file(path: &str, act: Option<&str>) -> Item {
        Item { name: path.rsplit(['/', '\\']).next().unwrap_or(path).into(), path: Some(path.into()), id: None, opts: act.map_or(serde_json::Value::Null, |a| serde_json::json!({ "act": a })) }
    }
}

/// 보기 창의 모양. 음악을 들을 때는 작은 창이 된다
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Shape {
    #[default]
    Wide,
    Music,
    /// 음악과 그 아래의 목록
    Listed,
}
impl Saved {
    /// 그 모양의 (지난번 크기, 처음 크기, 가장 작은 크기)
    fn room(&self, kind: Kind, shape: Shape) -> (Option<Size>, (f64, f64), (f64, f64)) {
        let (first, least) = kind.sizes();
        match shape {
            Shape::Wide => (self.size.get(&kind).copied(), first, least),
            Shape::Music => (self.music[0], (460.0, 264.0), (380.0, 236.0)),
            Shape::Listed => (self.music[1], (460.0, 600.0), (380.0, 380.0)),
        }
    }
    /// 지금 크기를 적는다. 바뀌었으면 true
    fn keep(&mut self, kind: Kind, shape: Shape, s: Size) -> bool {
        let old = match shape {
            Shape::Wide => self.size.insert(kind, s),
            _ if s.max => return false,
            _ => self.music[(shape == Shape::Listed) as usize].replace(s),
        };
        old != Some(s)
    }
    /// 이 파일을 여는 보기 창의 첫 모양
    fn shape_for(&self, name: &str) -> Shape {
        match (crate::media::is_sound(name), self.listed) {
            (false, _) => Shape::Wide,
            (true, false) => Shape::Music,
            (true, true) => Shape::Listed,
        }
    }
}

struct Win {
    label: String,
    kind: Kind,
    shape: Shape,
    /// 열어 둔 파일
    files: Vec<String>,
    /// 연 것이 없다(홈이나 빈 새 탭만 있다)
    empty: bool,
    /// 화면이 준비되어 바로 알려도 된다. 그 전에 온 것은 queue에 둔다
    ready: bool,
    queue: Vec<Item>,
    /// 마지막으로 앞에 나온 차례
    front: u64,
}
#[derive(Default)]
struct Inner {
    saved: Saved,
    list: Vec<Win>,
    seq: u64,
    held: HashMap<u32, Vec<u8>>,
    asked: bool,
    /// 첫 창(main)이 할 일을 정했다. 그 전에 온 파일은 early에 모은다
    begun: bool,
    early: Vec<Item>,
}
#[derive(Default)]
pub struct Wins(Mutex<Inner>);
impl Wins {
    pub fn new() -> Self {
        let saved = file().and_then(|f| std::fs::read(f).ok()).and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
        Wins(Mutex::new(Inner { saved, ..Default::default() }))
    }
    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
}

#[derive(Debug, PartialEq)]
enum To {
    Here,
    Win(usize),
    New(Kind),
}
fn same(a: &str, b: &str) -> bool {
    let flat = |s: &str| if cfg!(windows) { s.replace('/', "\\").to_lowercase() } else { s.to_string() };
    flat(a) == flat(b)
}
impl Inner {
    fn at(&self, label: &str) -> Option<usize> {
        self.list.iter().position(|w| w.label == label)
    }
    /// 조건에 맞는 창 가운데 마지막에 쓴 것
    fn last(&self, ok: impl Fn(&Win) -> bool) -> Option<usize> {
        self.list.iter().enumerate().filter(|(_, w)| ok(w)).max_by_key(|(_, w)| w.front).map(|(i, _)| i)
    }
    /// 이 파일을 어느 창에서 여는가. from: 열라고 한 창(탐색기에서 왔으면 없다)
    fn route(&self, item: &Item, from: Option<&str>) -> To {
        let here = from.and_then(|l| self.at(l));
        let go = |i: usize| if Some(i) == here { To::Here } else { To::Win(i) };
        // 이미 열어 둔 창이 먼저다
        if let Some(p) = &item.path {
            if let Some(i) = self.last(|w| w.files.iter().any(|f| same(f, p))) {
                return go(i);
            }
        }
        if !self.saved.many {
            return here.or_else(|| self.last(|_| true)).map_or(To::New(Kind::Doc), go);
        }
        let kind = Kind::of(&item.name);
        // 압축은 늘 파일마다 창, 문서와 보기는 나누기를 껐을 때만 파일마다 창
        let one = self.saved.kinds && kind != Kind::Archive;
        let fits = |w: &Win| w.kind == kind && (one || w.empty);
        if here.is_some_and(|i| fits(&self.list[i])) {
            return To::Here;
        }
        self.last(fits).map_or(To::New(kind), To::Win)
    }
    fn add(&mut self, label: String, kind: Kind) -> usize {
        self.seq += 1;
        self.list.push(Win { label, kind, shape: Shape::Wide, files: vec![], empty: true, ready: false, queue: vec![], front: self.seq });
        self.list.len() - 1
    }
    fn give(&mut self, i: usize, item: Item) -> Option<Item> {
        let shape = self.saved.shape_for(&item.name);
        let w = &mut self.list[i];
        // 아직 보이지 않은 새 보기 창은 처음부터 그 모양으로 뜬다
        if w.kind == Kind::Media && !w.ready && w.files.is_empty() {
            w.shape = shape;
        }
        w.empty = false;
        if item.opts["act"].is_null() {
            w.files.extend(item.path.clone());
        }
        if w.ready {
            return Some(item);
        }
        w.queue.push(item);
        None
    }
}

fn file() -> Option<std::path::PathBuf> {
    crate::shell::config_dir().map(|d| d.join("windows.json"))
}
fn save(s: &Saved) {
    let Some(f) = file() else { return };
    let tmp = f.with_extension("json.tmp");
    let _ = f.parent().map(std::fs::create_dir_all);
    if serde_json::to_vec(s).is_ok_and(|b| std::fs::write(&tmp, b).is_ok()) {
        let _ = std::fs::rename(&tmp, &f);
    }
}

/// 탐색기에서 온 파일을 연다. 파일이 없으면(앱 그림을 눌렀을 때) 떠 있는 문서 창을 앞으로 내거나 홈 창을 새로 띄운다
pub fn open(app: &AppHandle, files: Vec<Item>) {
    {
        // 탐색기에서 여럿을 한꺼번에 열면 앱이 켜지는 도중에 다음 파일이 온다. 그대로 열면 창이 겹쳐 생긴다
        let wins = app.state::<Wins>();
        let mut all = wins.lock();
        if !all.begun {
            all.early.extend(files);
            return;
        }
    }
    if files.is_empty() {
        home(app, None);
        return;
    }
    send(app, files, None, None);
}
fn home(app: &AppHandle, from: Option<&str>) -> bool {
    let wins = app.state::<Wins>();
    let mut all = wins.lock();
    let here = from.and_then(|l| all.at(l));
    if !all.saved.many && here.is_some() {
        return true;
    }
    let any = !all.saved.many;
    if let Some(i) = all.last(|w| any || w.kind == Kind::Doc) {
        let label = all.list[i].label.clone();
        drop(all);
        if Some(i) == here {
            return true;
        }
        if from.is_some() {
            let _ = app.emit_to(&label, "go-home", ());
        }
        front(app, &label);
        return false;
    }
    let i = { let label = format!("w{}", all.seq + 1); all.add(label, Kind::Doc) };
    let made = (all.list[i].label.clone(), Kind::Doc);
    drop(all);
    make(app, made);
    false
}
/// 저마다 맞는 창으로 보낸다. to를 주면 모두 그리로 보낸다
fn send(app: &AppHandle, items: Vec<Item>, from: Option<&str>, to: Option<To>) {
    let wins = app.state::<Wins>();
    let (mut made, mut say, mut last) = (vec![], Vec::<(String, Vec<Item>)>::new(), None);
    {
        let mut all = wins.lock();
        let mut fixed = to;
        for item in items {
            let i = match fixed.take().unwrap_or_else(|| all.route(&item, from)) {
                To::Win(i) => i,
                To::Here => match from.and_then(|l| all.at(l)) {
                    Some(i) => i,
                    None => continue,
                },
                To::New(kind) => {
                    let label = format!("w{}", all.seq + 1);
                    made.push((label.clone(), kind));
                    all.add(label, kind)
                }
            };
            let label = all.list[i].label.clone();
            if let Some(item) = all.give(i, item) {
                match say.iter_mut().find(|s| s.0 == label) {
                    Some(s) => s.1.push(item),
                    None => say.push((label.clone(), vec![item])),
                }
            }
            last = Some(label);
        }
    }
    let new = made.len();
    for m in made {
        make(app, m);
    }
    for (label, items) in say {
        let _ = app.emit_to(&label, "open-files", items);
    }
    if let (0, Some(l)) = (new, last) {
        front(app, &l);
    }
}
fn front(app: &AppHandle, label: &str) {
    if let Some(w) = app.get_webview_window(label) {
        show(&w);
        let _ = w.unminimize();
        let _ = w.set_focus();
        #[cfg(windows)]
        rise(&w);
    }
}
/// 다른 앱이 앞에 있으면 윈도우가 우리 창을 앞으로 내지 않고 작업 표시줄에서 깜빡이기만 할 때가 있다(탐색기의 새 메뉴에서 열 때 등).
/// 잠깐 '항상 위'로 올렸다 내리면 초점을 못 얻어도 맨 앞에 보인다
#[cfg(windows)]
fn rise(w: &WebviewWindow) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowLongPtrW, SetForegroundWindow, SetWindowPos, GWL_EXSTYLE, HWND_NOTOPMOST, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, WS_EX_TOPMOST};
    let win = w.clone();
    let _ = w.run_on_main_thread(move || {
        let Ok(h) = win.hwnd() else { return };
        let h = HWND(h.0 as _);
        unsafe {
            if GetForegroundWindow() == h || GetWindowLongPtrW(h, GWL_EXSTYLE) as u32 & WS_EX_TOPMOST.0 != 0 {
                return;
            }
            for at in [HWND_TOPMOST, HWND_NOTOPMOST] {
                let _ = SetWindowPos(h, Some(at), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
            }
            let _ = SetForegroundWindow(h);
        }
    });
}
/// 새 창. 윈도우에서는 창 만들기를 화면 줄기에서 기다리면 멈추므로 다른 줄기에서 부른다
fn make(app: &AppHandle, (label, kind): (String, Kind)) {
    let app = app.clone();
    std::thread::spawn(move || {
        let Some(mut conf) = app.config().app.windows.first().cloned() else { return };
        conf.label = label.clone();
        conf.visible = false;
        match tauri::WebviewWindowBuilder::from_config(&app, &conf).and_then(|b| b.build()) {
            Ok(w) => dress(&w, kind),
            Err(e) => {
                eprintln!("창: {e}");
                app.state::<Wins>().lock().list.retain(|w| w.label != label);
            }
        }
    });
}

/// 앱을 켤 때: 이미 만들어 둔 첫 창(main)이 첫 파일의 종류를 맡고, 다른 종류는 창을 더 띄운다
pub fn start(app: &AppHandle, mut files: Vec<Item>) {
    let kind = {
        let wins = app.state::<Wins>();
        let mut all = wins.lock();
        all.begun = true;
        files.append(&mut all.early);
        let kind = files.first().filter(|_| all.saved.many).map_or(Kind::Doc, |f| Kind::of(&f.name));
        let i = all.add("main".into(), kind);
        if let (Kind::Media, Some(f)) = (kind, files.first()) {
            all.list[i].shape = all.saved.shape_for(&f.name);
        }
        kind
    };
    if let Some(w) = app.get_webview_window("main") {
        dress(&w, kind);
    }
    if !files.is_empty() {
        open(app, files);
    }
}

/// 숨겨 둔 창의 크기와 자리, 아이콘을 종류에 맞춘다. 문서 창은 작업 영역 크기로 미리 맞춰 두어 WebView2가 처음부터 최대화 크기로 그리게 한다
/// (작은 크기로 그린 뒤 보일 때 최대화하면 첫 프레임에 절반만 그려지거나 검은 화면이 잠깐 비친다)
fn dress(w: &WebviewWindow, kind: Kind) {
    let app = w.app_handle();
    let _ = w.set_title(openduru_pdfconvert::app_name());
    crate::watch_alt_space(w);
    crate::taskbar::dress(w, kind);
    let ((size, (w0, h0), (mw, mh)), nth) = {
        let wins = app.state::<Wins>();
        let all = wins.lock();
        let shape = all.at(w.label()).map_or(Shape::Wide, |i| all.list[i].shape);
        (all.saved.room(kind, shape), all.list.iter().filter(|x| x.kind == kind).count().saturating_sub(1))
    };
    let _ = w.set_min_size(Some(tauri::LogicalSize::new(mw, mh)));
    let at = app.cursor_position().ok().and_then(|p| app.monitor_from_point(p.x, p.y).ok().flatten());
    if let Some(m) = at.or_else(|| w.current_monitor().ok().flatten()).or_else(|| w.primary_monitor().ok().flatten()) {
        let (wa, k) = (*m.work_area(), m.scale_factor());
        let full = size.map_or(kind == Kind::Doc, |s| s.max);
        let (ww, hh) = size.map_or((w0, h0), |s| (s.w, s.h));
        let (ww, hh) = if full { (wa.size.width, wa.size.height) } else { (((ww * k) as u32).min(wa.size.width), ((hh * k) as u32).min(wa.size.height)) };
        // 압축 창이 여럿이면 조금씩 비켜 놓는다
        let (rx, ry) = ((wa.size.width - ww) as i32, (wa.size.height - hh) as i32);
        let step = (nth % 8) as i32 * (28.0 * k) as i32;
        let _ = w.set_position(tauri::PhysicalPosition::new(wa.position.x + (rx / 2 + step).min(rx), wa.position.y + (ry / 2 + step).min(ry)));
        let _ = w.set_size(tauri::PhysicalSize::new(ww, hh));
    }
    // 앱 화면이 끝내 준비를 알리지 못해도(오류 등) 창은 몇 초 뒤 보이게 한다
    let w = w.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(4));
        show(&w);
    });
}
/// 첫 화면을 다 그린 뒤 보인다. 처음부터 보이면 작은 흰 창 → 늘리는 중 검은 칸 → 최대화가 잠깐 보였다(0.3.0 사용 의견)
pub fn show(w: &WebviewWindow) {
    if w.is_visible().unwrap_or(true) {
        return;
    }
    let (kind, size) = {
        let wins = w.state::<Wins>();
        let all = wins.lock();
        let (kind, shape) = all.at(w.label()).map_or((Kind::Doc, Shape::Wide), |i| (all.list[i].kind, all.list[i].shape));
        (kind, all.saved.room(kind, shape).0)
    };
    if size.map_or(kind == Kind::Doc, |s| s.max) {
        let _ = w.maximize();
        if !w.is_visible().unwrap_or(false) {
            let _ = w.show();
        }
        let (dw, dh) = kind.sizes().0;
        crate::set_normal_bounds(w, size.map_or((dw, dh), |s| (s.w, s.h)));
    } else {
        let _ = w.show();
    }
    let _ = w.set_focus();
    #[cfg(windows)]
    rise(w);
}

pub fn on_event(w: &tauri::Window, event: &tauri::WindowEvent) {
    if let Some(owner) = w.label().strip_prefix("list-") {
        // 사용자가 목록 창을 닫았다. 우리가 닫을 때(destroy)는 오지 않는다
        if let tauri::WindowEvent::CloseRequested { .. } = event {
            let _ = w.app_handle().emit_to(owner, "media-list", serde_json::json!({ "do": "closed" }));
        }
        return;
    }
    let wins = w.state::<Wins>();
    match event {
        tauri::WindowEvent::Focused(true) => {
            let mut all = wins.lock();
            all.seq += 1;
            let n = all.seq;
            if let Some(i) = all.at(w.label()) {
                all.list[i].front = n;
            }
        }
        tauri::WindowEvent::CloseRequested { .. } => {
            if w.is_minimized().unwrap_or(false) || w.is_fullscreen().unwrap_or(false) || !w.is_visible().unwrap_or(false) {
                return;
            }
            let (Ok(max), Ok(s), Ok(k)) = (w.is_maximized(), w.inner_size(), w.scale_factor()) else { return };
            let mut all = wins.lock();
            let Some((kind, shape)) = all.at(w.label()).map(|i| (all.list[i].kind, all.list[i].shape)) else { return };
            let (old, (dw, dh), _) = all.saved.room(kind, shape);
            let (ww, hh) = if max { old.map_or((dw, dh), |o| (o.w, o.h)) } else { ((s.width as f64 / k).round(), (s.height as f64 / k).round()) };
            let now = Size { w: ww, h: hh, max };
            if all.saved.keep(kind, shape, now) {
                save(&all.saved);
            }
        }
        #[cfg(windows)]
        tauri::WindowEvent::Moved(_) | tauri::WindowEvent::Resized(_) => list_follow(w),
        tauri::WindowEvent::Destroyed => wins.lock().list.retain(|x| x.label != w.label()),
        _ => {}
    }
}

#[derive(Serialize)]
pub struct Start {
    kind: Kind,
    many: bool,
    kinds: bool,
    items: Vec<Item>,
    /// 저장하지 못한 문서를 되살릴지 이 창에서 묻는다(앱을 켠 뒤 첫 문서 창 하나만)
    recover: bool,
}
/// 화면이 시작하면서 한 번 묻는다: 무슨 창이고 무엇을 열 것인가
#[tauri::command]
pub fn window_start(window: WebviewWindow, wins: State<Wins>) -> Start {
    let mut all = wins.lock();
    let i = all.at(window.label()).unwrap_or_else(|| all.add(window.label().into(), Kind::Doc));
    let kind = all.list[i].kind;
    let recover = kind == Kind::Doc && !all.asked;
    all.asked |= recover;
    let (many, kinds) = (all.saved.many, all.saved.kinds);
    all.list[i].ready = true;
    Start { kind, many, kinds, items: std::mem::take(&mut all.list[i].queue), recover }
}
/// 이 창에서 열면 true. 다른 창의 것이면 그 창으로 보내고 false. names만 주면(저장한 자리가 없는 것) 보내지 않고 답만 한다
#[tauri::command]
pub async fn window_route(app: AppHandle, window: WebviewWindow, paths: Vec<String>, name: Option<String>) -> bool {
    let items: Vec<Item> = paths.iter().map(|p| Item::file(p, None)).collect();
    let only = name.map(|name| Item { name, path: None, id: None, opts: serde_json::Value::Null });
    let Some(first) = items.first().or(only.as_ref()) else { return true };
    let to = app.state::<Wins>().lock().route(first, Some(window.label()));
    if to == To::Here {
        return true;
    }
    if !items.is_empty() {
        send(&app, items, Some(window.label()), Some(to));
    }
    false
}
/// 저장한 자리가 없는 내용(압축 파일 안의 문서, 만들어 낸 문서)을 맞는 창으로 보낸다. 디스크에 쓰지 않는다
#[tauri::command]
pub async fn window_give(app: AppHandle, window: WebviewWindow, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else { return Err("bytes".into()) };
    let head = request.headers().get("x-what").and_then(|v| v.to_str().ok()).ok_or("x-what")?;
    #[derive(Deserialize)]
    struct What {
        name: String,
        /// 내용 없이 여는 새 문서
        none: bool,
        opts: serde_json::Value,
    }
    let what: What = serde_json::from_str(head).map_err(|e| e.to_string())?;
    let id = {
        let wins = app.state::<Wins>();
        let mut all = wins.lock();
        all.seq += 1;
        let id = all.seq as u32;
        if !what.none {
            all.held.insert(id, bytes.clone());
        }
        id
    };
    send(&app, vec![Item { name: what.name, path: None, id: (!what.none).then_some(id), opts: what.opts }], Some(window.label()), None);
    Ok(())
}
#[tauri::command]
pub fn window_take(wins: State<Wins>, id: u32) -> Result<tauri::ipc::Response, String> {
    wins.lock().held.remove(&id).map(tauri::ipc::Response::new).ok_or_else(|| "none".into())
}
/// 열어 둔 파일이 바뀌었다
#[tauri::command]
pub fn window_tabs(window: WebviewWindow, wins: State<Wins>, files: Vec<String>, empty: bool) {
    let mut all = wins.lock();
    if let Some(i) = all.at(window.label()) {
        let w = &mut all.list[i];
        (w.files, w.empty) = (files, empty && w.queue.is_empty());
    }
}
/// 홈과 새 탭은 문서 창에서 연다. 이 창에서 열면 true
#[tauri::command]
pub async fn window_home(app: AppHandle, window: WebviewWindow) -> bool {
    home(&app, Some(window.label()))
}
#[tauri::command]
pub fn window_rules(wins: State<Wins>, many: bool, kinds: bool) {
    let mut all = wins.lock();
    if (all.saved.many, all.saved.kinds) != (many, kinds) {
        (all.saved.many, all.saved.kinds) = (many, kinds);
        save(&all.saved);
    }
}

/// 보기 창을 음악을 듣는 작은 창으로 바꾸거나 되돌린다. 크기는 모양마다 따로 기억한다
#[tauri::command]
pub async fn media_shape(window: WebviewWindow, shape: Shape) {
    let wins = window.state::<Wins>();
    // 가득 채운 창은 그대로 둔다
    if window.is_maximized().unwrap_or(true) || window.is_fullscreen().unwrap_or(true) || window.is_minimized().unwrap_or(true) {
        return;
    }
    let (Ok(s), Ok(k), Ok(p), Ok(m)) = (window.inner_size(), window.scale_factor(), window.outer_position(), window.current_monitor()) else { return };
    let ((size, first, least), stored) = {
        let mut all = wins.lock();
        let Some(i) = all.at(window.label()).filter(|i| all.list[*i].kind == Kind::Media && all.list[*i].shape != shape) else { return };
        let old = std::mem::replace(&mut all.list[i].shape, shape);
        all.saved.keep(Kind::Media, old, Size { w: (s.width as f64 / k).round(), h: (s.height as f64 / k).round(), max: false });
        if shape != Shape::Wide {
            all.saved.listed = shape == Shape::Listed;
        }
        (all.saved.room(Kind::Media, shape), all.saved.clone())
    };
    save(&stored);
    // 맥의 목록 창은 자식 창이라 재생 창이 옮겨지면 함께 옮겨진다. 영상 창 옆(자리가 없으면 화면 끝)에 붙어 있었으면 크기가 바뀐 뒤에도 옆에 두고,
    // 사용자가 딴 데 둔 것이면 화면의 그 자리에 그대로 둔다(윈도우와 같다)
    #[cfg(target_os = "macos")]
    let right = m.as_ref().map(|m| m.work_area().position.x + m.work_area().size.width as i32);
    #[cfg(target_os = "macos")]
    let list = window.app_handle().get_webview_window(&format!("list-{}", window.label())).and_then(|l| {
        let (Ok(lp), Ok(os)) = (l.outer_position(), window.outer_size()) else { return None };
        let near = (8.0 * k) as i32;
        let beside = (lp.x - beside_x(p.x, os.width, (330.0 * k) as u32, right)).abs() <= near && (lp.y - p.y).abs() <= near;
        Some((l, lp, beside))
    });
    let (w, h) = size.map_or(first, |s| (s.w, s.h));
    let _ = window.set_min_size(Some(tauri::LogicalSize::new(least.0, least.1)));
    let _ = window.set_size(tauri::LogicalSize::new(w, h));
    // 커지면서 화면 밖으로 나가지 않게
    if let Some(m) = m {
        let wa = *m.work_area();
        let edge = |at: i32, len: f64, a: i32, b: u32| at.min(a + b as i32 - (len * k) as i32).max(a);
        let (x, y) = (edge(p.x, w + 16.0, wa.position.x, wa.size.width), edge(p.y, h + 40.0, wa.position.y, wa.size.height));
        if (x < p.x || y < p.y) && p.x >= wa.position.x && p.y >= wa.position.y {
            let _ = window.set_position(tauri::PhysicalPosition::new(x, y));
        }
    }
    #[cfg(target_os = "macos")]
    if let (Some((list, was, beside)), Ok(np), Ok(ns)) = (list, window.outer_position(), window.outer_size()) {
        let to = if beside { tauri::PhysicalPosition::new(beside_x(np.x, ns.width, (330.0 * k) as u32, right), np.y) } else { was };
        let _ = list.set_position(to);
    }
}

/// 목록 창이 붙는 왼쪽 끝: 영상 창의 오른쪽 옆. 화면 오른쪽에 자리가 없으면 화면 끝에서 room만큼 안(list_window가 처음 열 때와 같다)
#[cfg(any(target_os = "macos", test))]
fn beside_x(own_x: i32, own_w: u32, room: u32, right: Option<i32>) -> i32 {
    let x = own_x + own_w as i32;
    right.map_or(x, |r| x.min(r - room as i32))
}

/// 붙어 있는 목록 창을 영상 창에 맞춰 옮긴다
#[cfg(windows)]
fn list_follow(w: &tauri::Window) {
    let app = w.app_handle();
    let (Some(list), Some(own)) = (app.get_webview_window(&format!("list-{}", w.label())), app.get_webview_window(w.label())) else { return };
    let Some(dock) = app.state::<Wins>().lock().saved.dock else { return };
    if own.is_minimized().unwrap_or(true) {
        return;
    }
    dock_to(&list, &own, dock, own.is_maximized().unwrap_or(false) || own.is_fullscreen().unwrap_or(false));
}
/// inside: 화면 밖으로 나가면 영상 창 위로 들인다
#[cfg(windows)]
fn dock_to(list: &WebviewWindow, own: &WebviewWindow, dock: Dock, inside: bool) {
    use crate::snap::{follow, win, Rect};
    let (Some(a), Some(b)) = (win::rect(list), win::rect(own)) else { return };
    let mut to = follow(dock, a, b);
    if let (true, Ok(Some(m))) = (inside, own.current_monitor()) {
        let wa = *m.work_area();
        to = to.inside(Rect { l: wa.position.x, t: wa.position.y, r: wa.position.x + wa.size.width as i32, b: wa.position.y + wa.size.height as i32 });
    }
    win::put(list, to);
}

/// 영상 창에서 떼어 낸 재생 목록 창. 영상 창에 딸려 있어 함께 작아지고 닫히며, 늘 영상 창보다 위에 있다. at: 지난번의 자리(화소)와 크기
#[tauri::command]
pub async fn list_window(app: AppHandle, window: WebviewWindow, on: bool, at: Option<[i32; 4]>) -> Result<(), String> {
    let e = |e: tauri::Error| e.to_string();
    let label = format!("list-{}", window.label());
    let old = app.get_webview_window(&label);
    if !on {
        return old.map_or(Ok(()), |w| w.destroy().map_err(e));
    }
    if let Some(w) = old {
        return w.show().map_err(e);
    }
    let made = tauri::WebviewWindowBuilder::new(&app, &label, tauri::WebviewUrl::App("playlist.html".into()));
    // 제목은 목록의 윗줄이 맡는다
    #[cfg(windows)]
    let made = made.decorations(false).shadow(true);
    let w = made
        .title("재생 목록")
        .min_inner_size(240.0, 200.0)
        .maximizable(false)
        .minimizable(false)
        .skip_taskbar(true)
        .focused(false)
        .visible(false)
        .parent(&window)
        .map_err(e)?
        .build()
        .map_err(e)?;
    let k = window.scale_factor().map_err(e)?;
    let (p, s) = (window.outer_position().map_err(e)?, window.outer_size().map_err(e)?);
    // 지난번 자리의 제목 줄이 지금 있는 화면 안이면 거기에
    let seen = at.filter(|a| app.monitor_from_point(a[0] as f64 + 60.0, a[1] as f64 + 10.0).ok().flatten().is_some());
    let (x, y, ww, hh) = match (seen, window.current_monitor().map_err(e)?) {
        (Some(a), _) => (a[0], a[1], a[2].clamp(240, 4000) as f64, a[3].clamp(200, 4000) as f64),
        (None, Some(m)) => {
            // 처음에는 영상 창의 오른쪽 옆. 자리가 없으면 화면 오른쪽 끝
            let (wa, mine) = (*m.work_area(), (330.0 * k) as i32);
            let right = wa.position.x + wa.size.width as i32;
            let high = (s.height as f64 / k - 40.0).clamp(240.0, 720.0);
            ((p.x + s.width as i32).min(right - mine).max(wa.position.x), p.y.max(wa.position.y), 320.0, high)
        }
        _ => (p.x + 40, p.y + 40, 320.0, 480.0),
    };
    let _ = w.set_position(tauri::PhysicalPosition::new(x, y));
    let _ = w.set_size(tauri::LogicalSize::new(ww, hh));
    #[cfg(windows)]
    {
        crate::snap::win::watch(&w, window.label().into(), |list, dock| {
            let wins = list.state::<Wins>();
            let mut all = wins.lock();
            if all.saved.dock != dock {
                all.saved.dock = dock;
                save(&all.saved);
            }
        });
        let dock = app.state::<Wins>().lock().saved.dock;
        if let Some(d) = dock {
            dock_to(&w, &window, d, true);
        }
    }
    w.show().map_err(e)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn list_beside_or_at_screen_edge() {
        assert_eq!(beside_x(100, 460, 330, Some(1512)), 560);
        assert_eq!(beside_x(376, 1120, 330, Some(1512)), 1182);
        assert_eq!(beside_x(376, 1120, 330, None), 1496);
    }

    fn with(many: bool, kinds: bool, wins: &[(&str, Kind, &[&str])]) -> Inner {
        let mut a = Inner { saved: Saved { many, kinds, ..Default::default() }, ..Default::default() };
        for (l, k, f) in wins {
            let i = a.add((*l).into(), *k);
            a.list[i].files = f.iter().map(|s| s.to_string()).collect();
            a.list[i].empty = f.is_empty();
        }
        a
    }
    fn go(a: &Inner, f: &str, from: Option<&str>) -> To {
        a.route(&Item::file(f, None), from)
    }
    #[test]
    fn kinds() {
        for (n, k) in [("가.hwp", Kind::Doc), ("a.MD", Kind::Doc), ("a.tar.gz", Kind::Archive), ("a.7Z", Kind::Archive), ("a.Mp4", Kind::Media), ("a.mp3", Kind::Media), ("a.png", Kind::Media), ("이름만", Kind::Doc)] {
            assert_eq!(Kind::of(n), k, "{n}");
        }
    }
    #[test]
    fn each_kind_has_its_window() {
        let a = with(true, true, &[("d", Kind::Doc, &["C:\\가.hwp"]), ("z", Kind::Archive, &["C:\\가.zip"])]);
        assert_eq!(go(&a, "C:\\나.xlsx", None), To::Win(0), "문서는 문서 창의 탭으로");
        assert_eq!(go(&a, "C:\\나.xlsx", Some("d")), To::Here);
        assert_eq!(go(&a, "C:\\나.zip", Some("d")), To::New(Kind::Archive), "압축은 파일마다 창");
        assert_eq!(go(&a, "C:\\나.zip", Some("z")), To::New(Kind::Archive));
        assert_eq!(go(&a, "C:\\가.zip", None), To::Win(1), "이미 연 것은 그 창으로");
        assert_eq!(go(&a, "C:\\가.mp4", Some("d")), To::New(Kind::Media));
        let a = with(true, true, &[("z", Kind::Archive, &["C:\\가.zip"]), ("m", Kind::Media, &["C:\\가.mp4"])]);
        assert_eq!(go(&a, "C:\\가.hwp", None), To::New(Kind::Doc), "압축 창은 그대로 두고 문서 창을 새로");
        assert_eq!(go(&a, "C:\\나.mp4", None), To::Win(1), "보기 창은 하나를 계속");
    }
    #[test]
    fn a_window_for_each_file() {
        let a = with(true, false, &[("d", Kind::Doc, &["C:\\가.hwp"]), ("h", Kind::Doc, &[])]);
        assert_eq!(go(&a, "C:\\나.hwp", Some("d")), To::Win(1), "빈 홈 창이 있으면 거기에");
        assert_eq!(go(&a, "C:\\나.hwp", Some("h")), To::Here);
        assert_eq!(go(&a, "C:\\가.hwp", Some("h")), To::Win(0));
        let a = with(true, false, &[("d", Kind::Doc, &["C:\\가.hwp"])]);
        assert_eq!(go(&a, "C:\\나.hwp", Some("d")), To::New(Kind::Doc));
    }
    #[test]
    fn one_window() {
        let a = with(false, true, &[("d", Kind::Doc, &["C:\\가.hwp"])]);
        for f in ["C:\\가.zip", "C:\\가.mp4", "C:\\나.hwp"] {
            assert_eq!((go(&a, f, None), go(&a, f, Some("d"))), (To::Win(0), To::Here), "{f}");
        }
        assert_eq!(go(&with(false, true, &[]), "C:\\가.zip", None), To::New(Kind::Doc));
    }
    #[test]
    fn waits_until_the_page_is_ready() {
        let mut a = with(true, true, &[("d", Kind::Doc, &[])]);
        assert!(a.give(0, Item::file("C:\\가.hwp", None)).is_none() && a.list[0].queue.len() == 1 && !a.list[0].empty);
        a.list[0].ready = true;
        assert!(a.give(0, Item::file("C:\\나.hwp", None)).is_some() && a.list[0].queue.len() == 1);
    }
}
