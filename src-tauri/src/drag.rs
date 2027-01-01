//! 압축 탭의 파일을 탐색기로 끌어내기(윈도우).
//!
//! 끄는 동안에는 풀지 않는다. 받아 줄 자리에서 단추를 놓은 때에 임시 폴더에 풀고, 탐색기가 거기서 베껴 간다.
//! 임시 폴더는 압축 파일에서 꺼내 본 것과 같은 자리라 앱을 닫을 때 지운다(leftover.rs).
use crate::archive::{converse, Workers};
use std::cell::Cell;
use std::path::{Component, Path, PathBuf};
use std::sync::{mpsc, Arc};
use tauri::ipc::Response;
use tauri::WebviewWindow;
use windows::core::{implement, BOOL, HRESULT};
use windows::Win32::Foundation::{DRAGDROP_S_CANCEL, DRAGDROP_S_DROP, DRAGDROP_S_USEDEFAULTCURSORS, POINT, S_OK};
use windows::Win32::System::Com::{IDataObject, DVASPECT_CONTENT, FORMATETC, STGMEDIUM, STGMEDIUM_0, TYMED_HGLOBAL};
use windows::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE, GMEM_ZEROINIT};
use windows::Win32::System::Ole::{DoDragDrop, IDropSource, IDropSource_Impl, CF_HDROP, DROPEFFECT, DROPEFFECT_COPY, DROPEFFECT_NONE};
use windows::Win32::System::SystemServices::{MK_LBUTTON, MODIFIERKEYS_FLAGS};
use windows::Win32::UI::Shell::{SHCreateDataObject, DROPFILES};
use windows::Win32::UI::WindowsAndMessaging::{
    DispatchMessageW, GetCursorPos, GetWindowThreadProcessId, MsgWaitForMultipleObjects, PeekMessageW, TranslateMessage, WindowFromPoint, MSG, PM_REMOVE, QS_ALLINPUT,
};

type Done = Result<Vec<u8>, ()>;

#[implement(IDropSource)]
struct Source {
    /// 지금 자리가 받아 주는가
    takes: Cell<bool>,
    /// 놓았을 때 한 번 푼다
    lay: Box<dyn Fn() -> bool>,
}
impl IDropSource_Impl for Source_Impl {
    fn QueryContinueDrag(&self, esc: BOOL, keys: MODIFIERKEYS_FLAGS) -> HRESULT {
        if esc.as_bool() {
            return DRAGDROP_S_CANCEL;
        }
        if keys.0 & MK_LBUTTON.0 != 0 {
            return S_OK;
        }
        if !self.takes.get() {
            return DRAGDROP_S_DROP; // 받는 이가 없으니 아무 일도 없다
        }
        if over_us() || !(self.lay)() {
            return DRAGDROP_S_CANCEL;
        }
        DRAGDROP_S_DROP
    }
    fn GiveFeedback(&self, effect: DROPEFFECT) -> HRESULT {
        self.takes.set(effect != DROPEFFECT_NONE);
        DRAGDROP_S_USEDEFAULTCURSORS
    }
}
/// 놓은 자리가 두루두루의 창인가. 제 창에 놓으면 임시 파일을 여는 꼴이 되므로 받지 않는다
fn over_us() -> bool {
    let (mut p, mut pid) = (POINT::default(), 0);
    unsafe {
        if GetCursorPos(&mut p).is_err() {
            return true;
        }
        GetWindowThreadProcessId(WindowFromPoint(p), Some(&mut pid));
    }
    pid == std::process::id()
}
/// 다른 줄기의 일이 끝나기를 기다린다. 그동안 창이 멈추지 않게 온 알림을 나른다
fn wait(rx: mpsc::Receiver<Done>) -> Done {
    loop {
        match rx.try_recv() {
            Ok(r) => return r,
            Err(mpsc::TryRecvError::Disconnected) => return Err(()),
            Err(mpsc::TryRecvError::Empty) => {}
        }
        unsafe {
            MsgWaitForMultipleObjects(None, false, 30, QS_ALLINPUT);
            let mut m = MSG::default();
            while PeekMessageW(&mut m, None, 0, 0, PM_REMOVE).as_bool() {
                let _ = TranslateMessage(&m);
                DispatchMessageW(&m);
            }
        }
    }
}
/// 탐색기가 읽는 파일 목록(CF_HDROP)
fn files(paths: &[PathBuf]) -> windows::core::Result<IDataObject> {
    use std::os::windows::ffi::OsStrExt;
    let mut names: Vec<u16> = vec![];
    for p in paths {
        names.extend(p.as_os_str().encode_wide());
        names.push(0);
    }
    names.push(0);
    let head = size_of::<DROPFILES>();
    unsafe {
        let data: IDataObject = SHCreateDataObject(None, None, None)?;
        let h = GlobalAlloc(GMEM_MOVEABLE | GMEM_ZEROINIT, head + names.len() * 2)?;
        let at = GlobalLock(h) as *mut u8;
        (at as *mut DROPFILES).write_unaligned(DROPFILES { pFiles: head as u32, fWide: true.into(), ..Default::default() });
        std::ptr::copy_nonoverlapping(names.as_ptr() as *const u8, at.add(head), names.len() * 2);
        let _ = GlobalUnlock(h);
        let form = FORMATETC { cfFormat: CF_HDROP.0, ptd: std::ptr::null_mut(), dwAspect: DVASPECT_CONTENT.0, lindex: -1, tymed: TYMED_HGLOBAL.0 as u32 };
        let medium = STGMEDIUM { tymed: TYMED_HGLOBAL.0 as u32, u: STGMEDIUM_0 { hGlobal: h }, pUnkForRelease: std::mem::ManuallyDrop::new(None) };
        data.SetData(&form, &medium, true)?; // 이제 메모리는 저쪽 것이다
        Ok(data)
    }
}
/// 꺼내 두는 자리 바로 아래의 이름만
fn inside(dir: &Path, names: &[String]) -> Option<Vec<PathBuf>> {
    let plain = |p: &Path, n: usize| p.components().count() == n && p.components().all(|c| matches!(c, Component::Normal(_)));
    let own = dir.strip_prefix(crate::leftover::peek_dir()).ok()?;
    (plain(own, 1) && !names.is_empty() && names.len() <= 20_000 && names.iter().all(|n| plain(Path::new(n), 1))).then(|| names.iter().map(|n| dir.join(n)).collect())
}

/// 끌기를 시작한다. 놓아서 풀었으면 일꾼의 답, 그만뒀으면 빈 답. ask: 일꾼에게 시킬 풀기, names: dir에 풀면 맨 위에 생기는 이름
#[tauri::command]
pub async fn arc_drag(window: WebviewWindow, state: tauri::State<'_, Workers>, id: u32, ask: String, dir: String, names: Vec<String>) -> Result<Response, String> {
    let paths = inside(Path::new(&dir), &names).ok_or("path")?;
    let worker = state.get(id)?;
    let (tx, rx) = mpsc::channel::<Result<Vec<u8>, String>>();
    window
        .run_on_main_thread(move || {
            let (worker, ask) = (worker, Arc::new(ask));
            let got = std::rc::Rc::new(std::cell::RefCell::new(Vec::new()));
            let keep = got.clone();
            let lay = Box::new(move || {
                let (w, ask) = (worker.clone(), ask.clone());
                let (t, r) = mpsc::channel();
                std::thread::spawn(move || {
                    let _ = t.send(converse(&w, &ask, |_| {}));
                });
                match wait(r) {
                    Ok(all) => {
                        // 답이 오류면 아무것도 놓지 않고, 까닭은 화면이 알린다
                        let n = u32::from_le_bytes(all[..4].try_into().unwrap()) as usize;
                        let ok = all.get(4..4 + n).is_some_and(|t| t.starts_with(b"{\"ok\""));
                        *keep.borrow_mut() = all;
                        ok
                    }
                    Err(()) => false,
                }
            });
            let r = files(&paths).map(|data| {
                let source: IDropSource = Source { takes: Cell::new(false), lay }.into();
                let mut effect = DROPEFFECT::default();
                unsafe { DoDragDrop(&data, &source, DROPEFFECT_COPY, &mut effect) }
            });
            let _ = tx.send(r.map(|_| got.take()).map_err(|e| e.to_string()));
        })
        .map_err(|e| e.to_string())?;
    let all = tauri::async_runtime::spawn_blocking(move || rx.recv().map_err(|e| e.to_string())?).await.map_err(|e| e.to_string())??;
    Ok(Response::new(all))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_from_our_folder() {
        let d = crate::leftover::peek_dir().join("1-2");
        let of = |d: &Path, n: &str| inside(d, &[n.into()]).is_some();
        assert!(of(&d, "가.hwp") && of(&d, "폴더 (1)"));
        assert!(!of(&d, "../가.hwp") && !of(&d, "a/b") && !of(&d, "C:\\a") && !of(&d, "") && !inside(&d, &[]).is_some());
        assert!(!of(&d.join("../.."), "가.hwp") && !of(Path::new("C:\\Windows"), "a.txt") && !of(&crate::leftover::peek_dir(), "a.txt"));
    }
}
