//! 떼어 낸 재생 목록 창이 영상 창에 자석처럼 붙는 일. 자리는 모두 눈에 보이는 테두리의 화소다
//! (윈도우는 창 둘레에 보이지 않는 여백을 둔다. 그대로 셈하면 붙어도 틈이 보인다).
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Rect {
    pub l: i32,
    pub t: i32,
    pub r: i32,
    pub b: i32,
}
#[derive(Clone, Copy, PartialEq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Side {
    Left,
    Top,
    Right,
    Bottom,
}
/// 붙은 모양. off: 그 변을 따라 영상 창의 처음에서 떨어진 만큼, full: 변의 길이를 똑같이 맞춘다
#[derive(Clone, Copy, PartialEq, Debug, Serialize, Deserialize)]
pub struct Dock {
    pub side: Side,
    pub off: i32,
    pub full: bool,
}
pub const FIRST: Dock = Dock { side: Side::Right, off: 0, full: true };

impl Rect {
    fn slide(self, x: i32, y: i32) -> Rect {
        Rect { l: self.l + x, t: self.t + y, r: self.r + x, b: self.b + y }
    }
    /// 화면 안으로 들인다
    pub fn inside(self, a: Rect) -> Rect {
        let to = |p: i32, q: i32, a: i32, b: i32| if p < a || q - p > b - a { a - p } else if q > b { b - q } else { 0 };
        self.slide(to(self.l, self.r, a.l, a.r), to(self.t, self.b, a.t, a.b))
    }
}

/// 목록 창을 list에 놓으면 어디에 붙는가. 멀면 그 자리 그대로다
pub fn snap(list: Rect, own: Rect, reach: i32) -> (Rect, Option<Dock>) {
    let beside = list.t < own.b && list.b > own.t;
    let over = list.l < own.r && list.r > own.l;
    let gaps = [(Side::Right, own.r - list.l, beside), (Side::Left, own.l - list.r, beside), (Side::Bottom, own.b - list.t, over), (Side::Top, own.t - list.b, over)];
    let Some((side, d, _)) = gaps.into_iter().filter(|g| g.2 && g.1.abs() <= reach).min_by_key(|g| g.1.abs()) else { return (list, None) };
    let tall = matches!(side, Side::Left | Side::Right);
    let at = if tall { list.slide(d, 0) } else { list.slide(0, d) };
    // 변을 따라서도 처음이나 끝을 맞춘다
    let (p, q, a, b) = if tall { (at.t, at.b, own.t, own.b) } else { (at.l, at.r, own.l, own.r) };
    let m = if (a - p).abs() <= reach { a - p } else if (b - q).abs() <= reach { b - q } else { 0 };
    let at = if tall { at.slide(0, m) } else { at.slide(m, 0) };
    (at, Some(Dock { side, off: p + m - a, full: (a - p).abs() <= reach && (b - q).abs() <= reach }))
}

/// 영상 창이 own으로 옮겨 가거나 커졌을 때 붙어 있는 목록 창의 자리
pub fn follow(d: Dock, list: Rect, own: Rect) -> Rect {
    let (w, h) = (list.r - list.l, list.b - list.t);
    let along = |len: i32, a: i32, b: i32| if d.full { (a, b) } else { let p = a + d.off.clamp(40 - len, (b - a - 40).max(40 - len)); (p, p + len) };
    match d.side {
        Side::Left | Side::Right => {
            let ((t, b), l) = (along(h, own.t, own.b), if d.side == Side::Right { own.r } else { own.l - w });
            Rect { l, t, r: l + w, b }
        }
        Side::Top | Side::Bottom => {
            let ((l, r), t) = (along(w, own.l, own.r), if d.side == Side::Bottom { own.b } else { own.t - h });
            Rect { l, t, r, b: t + h }
        }
    }
}

#[cfg(windows)]
pub mod win {
    use super::*;
    use core::ffi::c_void;
    use tauri::{Manager, WebviewWindow};
    type Proc = unsafe extern "system" fn(*mut c_void, u32, usize, isize, usize, usize) -> isize;
    #[link(name = "comctl32")]
    extern "system" {
        fn SetWindowSubclass(hwnd: *mut c_void, proc: Proc, id: usize, data: usize) -> i32;
        fn DefSubclassProc(hwnd: *mut c_void, msg: u32, w: usize, l: isize) -> isize;
    }
    #[link(name = "user32")]
    extern "system" {
        fn GetWindowRect(h: *mut c_void, r: *mut Rect4) -> i32;
        fn GetCursorPos(p: *mut [i32; 2]) -> i32;
        fn SetWindowPos(h: *mut c_void, after: *mut c_void, x: i32, y: i32, w: i32, hh: i32, flags: u32) -> i32;
    }
    #[link(name = "dwmapi")]
    extern "system" {
        fn DwmGetWindowAttribute(h: *mut c_void, what: u32, out: *mut c_void, size: u32) -> i32;
    }
    /// 윈도우의 RECT: 왼쪽, 위, 오른쪽, 아래
    type Rect4 = [i32; 4];

    /// (창의 자리, 보이지 않는 여백: 왼쪽·위·오른쪽·아래)
    fn edges(h: *mut c_void) -> Option<(Rect4, Rect4)> {
        let (mut a, mut v) = ([0; 4], [0; 4]);
        unsafe {
            if GetWindowRect(h, &mut a) == 0 {
                return None;
            }
            // DWMWA_EXTENDED_FRAME_BOUNDS
            if DwmGetWindowAttribute(h, 9, &mut v as *mut _ as *mut c_void, 16) != 0 || v[2] <= v[0] {
                v = a;
            }
        }
        Some((a, [v[0] - a[0], v[1] - a[1], a[2] - v[2], a[3] - v[3]]))
    }
    fn seen(a: Rect4, m: Rect4) -> Rect {
        Rect { l: a[0] + m[0], t: a[1] + m[1], r: a[2] - m[2], b: a[3] - m[3] }
    }
    fn whole(r: Rect, m: Rect4) -> Rect4 {
        [r.l - m[0], r.t - m[1], r.r + m[2], r.b + m[3]]
    }
    fn raw(w: &WebviewWindow) -> Option<*mut c_void> {
        w.hwnd().ok().map(|h| h.0 as *mut c_void)
    }
    pub fn rect(w: &WebviewWindow) -> Option<Rect> {
        edges(raw(w)?).map(|(a, m)| seen(a, m))
    }
    pub fn put(w: &WebviewWindow, to: Rect) {
        let Some(h) = raw(w) else { return };
        let Some((a, m)) = edges(h) else { return };
        let r = whole(to, m);
        if r != a {
            // NOZORDER | NOACTIVATE
            unsafe { SetWindowPos(h, std::ptr::null_mut(), r[0], r[1], r[2] - r[0], r[3] - r[1], 0x4 | 0x10) };
        }
    }

    struct Hold {
        list: WebviewWindow,
        owner: String,
        /// 잡은 자리: 창의 왼쪽 위에서 떨어진 만큼
        grab: [i32; 2],
        done: fn(&WebviewWindow, Option<Dock>),
    }
    impl Hold {
        fn own(&self) -> Option<(Rect, i32)> {
            let w = self.list.get_webview_window(&self.owner)?;
            Some((rect(&w)?, (12.0 * w.scale_factor().unwrap_or(1.0)) as i32))
        }
    }
    /// 목록 창을 끄는 동안 영상 창 가까이에서 붙인다. done은 놓을 때마다 불린다
    pub fn watch(list: &WebviewWindow, owner: String, done: fn(&WebviewWindow, Option<Dock>)) {
        unsafe extern "system" fn proc(h: *mut c_void, msg: u32, w: usize, l: isize, _id: usize, data: usize) -> isize {
            match msg {
                // WM_NCDESTROY
                0x0082 => {
                    let r = DefSubclassProc(h, msg, w, l);
                    drop(Box::from_raw(data as *mut Hold));
                    return r;
                }
                // WM_ENTERSIZEMOVE
                0x0231 => {
                    let (mut p, mut a) = ([0; 2], [0; 4]);
                    if GetCursorPos(&mut p) != 0 && GetWindowRect(h, &mut a) != 0 {
                        (*(data as *mut Hold)).grab = [p[0] - a[0], p[1] - a[1]];
                    }
                }
                // WM_MOVING. 윈도우가 주는 자리는 앞서 붙인 자리에서 이어지므로, 떨어지지 않게 마우스에서 다시 셈한다
                0x0216 => {
                    let hold = &*(data as *const Hold);
                    let mut p = [0; 2];
                    if let (Some((own, reach)), Some((_, m)), true) = (hold.own(), edges(h), GetCursorPos(&mut p) != 0) {
                        let r = &mut *(l as *mut Rect4);
                        let (ww, hh) = (r[2] - r[0], r[3] - r[1]);
                        let (x, y) = (p[0] - hold.grab[0], p[1] - hold.grab[1]);
                        *r = whole(snap(seen([x, y, x + ww, y + hh], m), own, reach).0, m);
                        return 1;
                    }
                }
                // WM_EXITSIZEMOVE
                0x0232 => {
                    let hold = &*(data as *const Hold);
                    if let (Some((own, reach)), Some(r)) = (hold.own(), rect(&hold.list)) {
                        let (to, dock) = snap(r, own, reach);
                        put(&hold.list, dock.map_or(to, |d| follow(d, to, own)));
                        (hold.done)(&hold.list, dock);
                    }
                }
                _ => {}
            }
            DefSubclassProc(h, msg, w, l)
        }
        let win = list.clone();
        // 창에 끼워 넣는 일은 그 창을 만든 줄기에서만 된다
        let _ = list.run_on_main_thread(move || {
            let Some(h) = raw(&win) else { return };
            let data = Box::into_raw(Box::new(Hold { list: win, owner, grab: [0; 2], done }));
            unsafe {
                if SetWindowSubclass(h, proc, 2, data as usize) == 0 {
                    drop(Box::from_raw(data));
                }
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const OWN: Rect = Rect { l: 100, t: 100, r: 900, b: 600 };
    fn at(l: i32, t: i32, w: i32, h: i32) -> Rect {
        Rect { l, t, r: l + w, b: t + h }
    }

    #[test]
    fn sticks_to_the_near_side() {
        assert_eq!(snap(at(908, 200, 300, 300), OWN, 12), (at(900, 200, 300, 300), Some(Dock { side: Side::Right, off: 100, full: false })));
        assert_eq!(snap(at(-205, 93, 300, 300), OWN, 12), (at(-200, 100, 300, 300), Some(Dock { side: Side::Left, off: 0, full: false })), "위 끝도 맞춘다");
        assert_eq!(snap(at(300, 592, 300, 300), OWN, 12), (at(300, 600, 300, 300), Some(Dock { side: Side::Bottom, off: 200, full: false })));
        assert_eq!(snap(at(595, -204, 300, 300), OWN, 12), (at(600, -200, 300, 300), Some(Dock { side: Side::Top, off: 500, full: false })), "오른쪽 끝을 맞춘다");
        for far in [at(913, 200, 300, 300), at(905, 700, 300, 300), at(300, 200, 300, 300)] {
            assert_eq!(snap(far, OWN, 12), (far, None));
        }
    }
    #[test]
    fn follows_its_owner() {
        let (list, d) = snap(at(905, 104, 300, 495), OWN, 12);
        let d = d.unwrap();
        assert!(d.full);
        let to = Rect { l: 50, t: 40, r: 1050, b: 940 };
        assert_eq!(follow(d, list, to), at(1050, 40, 300, 900), "길이가 같았으면 함께 늘어난다");
        let part = Dock { side: Side::Left, off: 100, full: false };
        assert_eq!(follow(part, at(-200, 200, 300, 300), to), at(-250, 140, 300, 300));
        assert_eq!(follow(part, at(0, 0, 300, 300), at(500, 0, 400, 120)), at(200, 80, 300, 300), "영상 창이 작아져도 맞닿아 있다");
        assert_eq!(follow(Dock { side: Side::Bottom, off: 0, full: true }, at(0, 0, 10, 200), OWN), at(100, 600, 800, 200));
    }
    #[test]
    fn stays_on_the_screen() {
        let screen = at(0, 0, 1000, 800);
        assert_eq!(at(900, 100, 300, 300).inside(screen), at(700, 100, 300, 300));
        assert_eq!(at(-20, 700, 300, 300).inside(screen), at(0, 500, 300, 300));
        assert_eq!(at(10, 10, 300, 900).inside(screen), at(10, 0, 300, 900), "화면보다 크면 위를 맞춘다");
    }
}
