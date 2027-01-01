//! 탐색기가 부르는 쪽. 맨 위에는 '두루두루' 하나를 두고 그 안에 항목을 둔다. 항목이 하나면 바로 그것을 보인다.
use crate::{menu, start};
use std::ffi::c_void;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;
use windows::core::{implement, Error, IUnknown, Interface, Ref, Result, BOOL, GUID, HRESULT, PWSTR};
use windows::Win32::Foundation::{CLASS_E_CLASSNOTAVAILABLE, CLASS_E_NOAGGREGATION, E_NOTIMPL, E_POINTER, S_FALSE, S_OK};
use windows::Win32::System::Com::{CoTaskMemFree, IBindCtx, IClassFactory, IClassFactory_Impl};
use windows::Win32::System::SystemServices::{SFGAO_FOLDER, SFGAO_STREAM};
use windows::Win32::UI::Shell::*;

/// pack/AppxManifest.xml의 것과 같다
pub const ID: GUID = GUID::from_u128(0x6d0f2c1e_58a7_4b0b_9a53_1e7c0d5b7a41);
/// 이보다 많이 고르면 앞의 것만 보고 메뉴를 정한다(누르면 모두 넘긴다)
const LOOK: u32 = 300;

fn text(s: &str) -> Result<PWSTR> {
    unsafe { SHStrDupW(&windows::core::HSTRING::from(s)) }
}
fn picked(items: &Ref<IShellItemArray>, most: u32) -> Vec<(String, bool)> {
    let Some(a) = items.as_ref() else { return vec![] };
    let n = unsafe { a.GetCount() }.unwrap_or(0).min(most);
    (0..n)
        .filter_map(|i| unsafe {
            let x = a.GetItemAt(i).ok()?;
            let p = x.GetDisplayName(SIGDN_FILESYSPATH).ok()?;
            let path = p.to_string().ok();
            CoTaskMemFree(Some(p.0 as *const c_void));
            // ZIP도 탐색기에서는 폴더다. 파일 줄기(STREAM)가 있으면 파일로 본다
            let a = x.GetAttributes(SFGAO_FOLDER | SFGAO_STREAM).unwrap_or_default();
            Some((path?, a.0 & SFGAO_FOLDER.0 != 0 && a.0 & SFGAO_STREAM.0 == 0))
        })
        .collect()
}
fn go(id: &str, items: &Ref<IShellItemArray>) -> Result<()> {
    let Some(m) = start::menu() else { return Ok(()) };
    let paths: Vec<String> = picked(items, u32::MAX).into_iter().map(|p| p.0).collect();
    for l in menu::lines(&m.exe, id, &paths) {
        start::run(&l)?;
    }
    Ok(())
}

/// id가 비면 맨 위의 것
#[implement(IExplorerCommand)]
struct Cmd {
    id: String,
    title: String,
    /// 맨 위: 지금 고른 것에 맞는 항목. 탐색기가 GetTitle이나 GetState를 부를 때 채운다
    subs: Mutex<Vec<(String, String)>>,
    _live: Live,
}
struct Live;
static LIVE: AtomicUsize = AtomicUsize::new(0);
impl Live {
    fn new() -> Live {
        LIVE.fetch_add(1, Ordering::SeqCst);
        Live
    }
}
impl Drop for Live {
    fn drop(&mut self) {
        LIVE.fetch_sub(1, Ordering::SeqCst);
    }
}
impl Cmd {
    fn new(id: &str, title: &str) -> Cmd {
        Cmd { id: id.into(), title: title.into(), subs: Mutex::default(), _live: Live::new() }
    }
    fn look(&self, items: &Ref<IShellItemArray>) -> Vec<(String, String)> {
        let mut subs = self.subs.lock().unwrap_or_else(|e| e.into_inner());
        if items.is_some() {
            *subs = start::menu().map(|m| m.of(&picked(items, LOOK)).to_vec()).unwrap_or_default();
        }
        subs.clone()
    }
}
impl IExplorerCommand_Impl for Cmd_Impl {
    fn GetTitle(&self, items: Ref<IShellItemArray>) -> Result<PWSTR> {
        if !self.id.is_empty() {
            return text(&self.title);
        }
        match self.look(&items).as_slice() {
            [one] => text(&one.1),
            _ => text(&start::menu().map_or("OpenDuru".into(), |m| m.name)),
        }
    }
    fn GetIcon(&self, _: Ref<IShellItemArray>) -> Result<PWSTR> {
        match start::menu() {
            Some(m) if self.id.is_empty() => text(&format!("{},0", m.exe)),
            _ => Err(E_NOTIMPL.into()),
        }
    }
    fn GetToolTip(&self, _: Ref<IShellItemArray>) -> Result<PWSTR> {
        Err(E_NOTIMPL.into())
    }
    fn GetCanonicalName(&self) -> Result<GUID> {
        Ok(GUID::zeroed())
    }
    fn GetState(&self, items: Ref<IShellItemArray>, _: BOOL) -> Result<u32> {
        let hide = self.id.is_empty() && self.look(&items).is_empty();
        Ok(if hide { ECS_HIDDEN.0 } else { ECS_ENABLED.0 } as u32)
    }
    fn Invoke(&self, items: Ref<IShellItemArray>, _: Ref<IBindCtx>) -> Result<()> {
        if !self.id.is_empty() {
            return go(&self.id, &items);
        }
        match self.look(&items).as_slice() {
            [one] => go(&one.0, &items),
            _ => Ok(()),
        }
    }
    fn GetFlags(&self) -> Result<u32> {
        let many = self.id.is_empty() && self.subs.lock().unwrap_or_else(|e| e.into_inner()).len() != 1;
        Ok(if many { ECF_HASSUBCOMMANDS.0 } else { ECF_DEFAULT.0 } as u32)
    }
    fn EnumSubCommands(&self) -> Result<IEnumExplorerCommand> {
        if !self.id.is_empty() {
            return Err(E_NOTIMPL.into());
        }
        Ok(List { all: self.subs.lock().unwrap_or_else(|e| e.into_inner()).clone(), at: AtomicUsize::new(0) }.into())
    }
}

#[implement(IEnumExplorerCommand)]
struct List {
    all: Vec<(String, String)>,
    at: AtomicUsize,
}
impl IEnumExplorerCommand_Impl for List_Impl {
    fn Next(&self, n: u32, out: *mut Option<IExplorerCommand>, got: *mut u32) -> HRESULT {
        let mut k = 0;
        while k < n {
            let Some((id, title)) = self.all.get(self.at.load(Ordering::SeqCst)) else { break };
            self.at.fetch_add(1, Ordering::SeqCst);
            unsafe { out.add(k as usize).write(Some(Cmd::new(id, title).into())) };
            k += 1;
        }
        if !got.is_null() {
            unsafe { got.write(k) };
        }
        if k == n { S_OK } else { S_FALSE }
    }
    fn Skip(&self, n: u32) -> Result<()> {
        self.at.fetch_add(n as usize, Ordering::SeqCst);
        Ok(())
    }
    fn Reset(&self) -> Result<()> {
        self.at.store(0, Ordering::SeqCst);
        Ok(())
    }
    fn Clone(&self) -> Result<IEnumExplorerCommand> {
        Ok(List { all: self.all.clone(), at: AtomicUsize::new(self.at.load(Ordering::SeqCst)) }.into())
    }
}

#[implement(IClassFactory)]
struct Factory;
impl IClassFactory_Impl for Factory_Impl {
    fn CreateInstance(&self, outer: Ref<IUnknown>, iid: *const GUID, out: *mut *mut c_void) -> Result<()> {
        if out.is_null() {
            return Err(E_POINTER.into());
        }
        unsafe { *out = std::ptr::null_mut() };
        if outer.is_some() {
            return Err(Error::from(CLASS_E_NOAGGREGATION));
        }
        let c: IExplorerCommand = Cmd::new("", "").into();
        unsafe { c.query(iid, out).ok() }
    }
    fn LockServer(&self, lock: BOOL) -> Result<()> {
        if lock.as_bool() {
            LIVE.fetch_add(1, Ordering::SeqCst);
        } else {
            LIVE.fetch_sub(1, Ordering::SeqCst);
        }
        Ok(())
    }
}

/// # Safety
/// 윈도우가 부른다
#[no_mangle]
pub unsafe extern "system" fn DllGetClassObject(id: *const GUID, iid: *const GUID, out: *mut *mut c_void) -> HRESULT {
    if id.is_null() || iid.is_null() || out.is_null() {
        return E_POINTER;
    }
    *out = std::ptr::null_mut();
    if *id != ID {
        return CLASS_E_CLASSNOTAVAILABLE;
    }
    let f: IClassFactory = Factory.into();
    f.query(iid, out)
}
#[no_mangle]
pub extern "system" fn DllCanUnloadNow() -> HRESULT {
    if LIVE.load(Ordering::SeqCst) == 0 { S_OK } else { S_FALSE }
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows::core::{w, HSTRING};
    use windows::Win32::System::Com::{CoInitializeEx, COINIT_APARTMENTTHREADED};
    use windows::Win32::System::Registry::*;

    /// 탐색기가 하는 차례대로 불러 본다. 레지스트리는 이 시험만의 자리로 바꿔 둔다
    #[test]
    fn answers_like_explorer_asks() {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            let (place, mut root, mut key) = (w!(r"Software\OpenDuruMenuTest"), HKEY::default(), HKEY::default());
            assert!(RegCreateKeyW(HKEY_CURRENT_USER, place, &mut root).is_ok() && RegCreateKeyW(root, w!(r"Software\OpenDuru\Menu"), &mut key).is_ok());
            for (n, v) in [("exe", "C:\\x\\openduru.exe"), ("name", "두루두루"), ("e.archive", "zip"), ("m.archive", "here=여기에 풀기|hash=체크섬 보기"), ("m.file", "zip=ZIP으로 압축하기"), ("m.folder", "")] {
                let v: Vec<u8> = v.encode_utf16().chain([0]).flat_map(u16::to_le_bytes).collect();
                assert!(RegSetValueExW(key, &HSTRING::from(n), None, REG_SZ, Some(&v)).is_ok());
            }
            let dir = std::env::temp_dir().join("openduru-menu-test");
            std::fs::create_dir_all(dir.join("폴더")).unwrap();
            std::fs::write(dir.join("가.zip"), b"PK").unwrap();
            std::fs::write(dir.join("나.txt"), b"").unwrap();
            let pick = |n: &str| -> IShellItemArray {
                let i: IShellItem = SHCreateItemFromParsingName(&HSTRING::from(dir.join(n).as_os_str()), None).unwrap();
                SHCreateShellItemArrayFromShellItem(&i).unwrap()
            };
            let picks = ["가.zip", "나.txt", "폴더"].map(pick);
            assert!(RegOverridePredefKey(HKEY_CURRENT_USER, Some(root)).is_ok());
            let make = || {
                let mut f = std::ptr::null_mut();
                DllGetClassObject(&ID, &IClassFactory::IID, &mut f).unwrap();
                IClassFactory::from_raw(f).CreateInstance::<_, IExplorerCommand>(None).unwrap()
            };
            let say = |p: PWSTR| p.to_string().unwrap();
            let c = make();
            assert_eq!((c.GetState(&picks[0], true).unwrap(), say(c.GetTitle(&picks[0]).unwrap()).as_str(), c.GetFlags().unwrap()), (ECS_ENABLED.0 as u32, "두루두루", ECF_HASSUBCOMMANDS.0 as u32));
            let (list, mut got, mut n) = (c.EnumSubCommands().unwrap(), [None, None, None], 0);
            assert_eq!(list.Next(&mut got, Some(&mut n)), S_FALSE);
            assert_eq!((n, say(got[1].as_ref().unwrap().GetTitle(&picks[0]).unwrap())), (2, "체크섬 보기".into()));
            let c = make();
            assert_eq!((say(c.GetTitle(&picks[1]).unwrap()).as_str(), c.GetFlags().unwrap()), ("ZIP으로 압축하기", ECF_DEFAULT.0 as u32), "하나뿐이면 바로 보인다");
            assert_eq!(make().GetState(&picks[2], true).unwrap(), ECS_HIDDEN.0 as u32, "보일 것이 없으면 숨는다");
            assert!(say(c.GetIcon(&picks[1]).unwrap()).ends_with("openduru.exe,0"));
            let mut out = std::ptr::null_mut();
            assert_eq!(DllGetClassObject(&GUID::zeroed(), &IClassFactory::IID, &mut out), CLASS_E_CLASSNOTAVAILABLE);
            let _ = RegOverridePredefKey(HKEY_CURRENT_USER, None);
            let _ = RegDeleteTreeW(HKEY_CURRENT_USER, place);
            let _ = std::fs::remove_dir_all(&dir);
        }
    }
}
