//! 설치된 한컴오피스 한글을 자동화(COM)로 움직여 HWP·HWPX를 PDF로 저장한다. 윈도우 전용.
//!
//! 변환 순서와 옵션은 hwp2pdf-plus(MIT, © 2026 gomgom, https://github.com/gomgom/hwp2pdf-plus)의
//! `HwpAutomation` 클래스를 Rust로 옮긴 것이다.
//! - `HWPFrame.HwpObject`를 IDispatch 늦은 바인딩으로만 부른다. 타입 라이브러리에 묶이지 않아 한글 2010~2024가 모두 된다.
//! - 기본: 가상 인쇄(PrintToPDFEx) + 기본값(GetDefault) + 모아찍기 해제 → 한글에 남은 인쇄 범위와 상관없이 항상 문서 전체.
//! - "한글에 저장된 PDF 설정 사용"을 켜면 SaveAs(…, "PDF")로 저장해 한글 설정(범위 등)을 그대로 쓴다.
//! - PrintToPDFEx가 안 되면(예: "Hancom PDF" 프린터가 없음) SaveAs로라도 저장한다.
//! 한컴의 코드·타입 라이브러리는 넣지도 재배포하지도 않는다.

use crate::files::{is_hwpx, PlannedJob};
use crate::odt;
use serde::Serialize;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};

/// 한글이 이 PC에 있는지, 어떤 버전인지
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HangulStatus {
    /// 윈도우가 아니면 false
    pub supported_os: bool,
    /// HWPFrame.HwpObject가 등록돼 있다(= 한글 자동화를 쓸 수 있다)
    pub installed: bool,
    pub exe_path: Option<String>,
    /// Hwp.exe 파일 버전 (예: 12.0.0.3650)
    pub file_version: Option<String>,
    /// 파일 버전으로 추정한 제품 이름 (예: 한글 2022)
    pub product: Option<String>,
    /// HWPX를 열 수 있을 것으로 보이는지(한글 2020 이상). 버전을 모르면 true로 두고 시도한다.
    pub hwpx_likely: bool,
    /// "Hancom PDF" 프린터가 있다(없으면 SaveAs 방식으로 저장한다)
    pub hancom_pdf_printer: bool,
    /// 한글 자동화 보안 모듈(파일 접근 확인 창을 없애는 DLL)이 등록돼 있다
    pub security_module: bool,
    /// ODT도 한컴 방식으로 바꿀 수 있다(한컴 ODT 편집기와 도우미가 있다)
    pub odt: bool,
    /// 사용자에게 보여 줄 한 줄 설명
    pub summary: String,
}

/// Hwp.exe 주 버전 → 제품 이름 (한컴 배포 버전 번호 기준 추정)
pub fn product_name(major: u32, minor: u32) -> Option<&'static str> {
    Some(match (major, minor) {
        (8, _) => "한글 2010",
        (9, m) if m >= 5 => "한글 NEO",
        (9, _) => "한글 2014",
        (10, _) => "한글 2018",
        (11, _) => "한글 2020",
        (12, _) => "한글 2022",
        (13, _) => "한글 2024",
        (m, _) if m >= 14 => "한글 (2024보다 새 버전)",
        _ => return None,
    })
}

/// LocalServer32 값에서 실행 파일 경로만 꺼낸다. 예: `"C:\…\Hwp.exe" /Automation` → `C:\…\Hwp.exe`
pub fn exe_from_command(cmd: &str) -> Option<String> {
    let cmd = cmd.trim();
    if let Some(rest) = cmd.strip_prefix('"') {
        return rest.split('"').next().map(str::to_string).filter(|s| !s.is_empty());
    }
    let lower = cmd.to_lowercase();
    lower.find(".exe").map(|i| cmd[..i + 4].to_string())
}

pub fn summarize(s: &HangulStatus) -> String {
    let me = crate::app_name();
    if !s.supported_os {
        return format!("변환 방식: {me}");
    }
    if !s.installed {
        return format!("한글이 설치되어 있지 않습니다. {me}로 변환합니다.");
    }
    let name = s.product.clone().unwrap_or_else(|| "한글(버전 모름)".into());
    let mut t = format!("{name}(으)로 변환합니다.");
    if !s.hwpx_likely {
        t.push_str(&format!("  HWPX는 {me}로 변환합니다."));
    }
    if !s.security_module {
        t.push_str(" 파일마다 한글의 '접근 허용' 창이 뜰 수 있습니다.");
    }
    t
}

/// 파일 한 개 결과
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum JobState {
    Busy,
    Done,
    Fail,
    Skip,
    Cancel,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    pub index: usize,
    pub total: usize,
    pub state: JobState,
    pub message: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    pub ok: usize,
    pub fail: usize,
    pub skip: usize,
    pub cancelled: bool,
    /// 한글을 아예 띄우지 못했을 때
    pub fatal: Option<String>,
}

/// 여러 파일을 차례로 변환한다. 이 함수가 도는 스레드에서 COM을 시작하고 끝낸다(따로 스레드를 만들어 부를 것).
pub fn convert_batch(
    jobs: &[PlannedJob],
    use_saved_settings: bool,
    cancel: &AtomicBool,
    mut on_progress: impl FnMut(Progress),
) -> Summary {
    let total = jobs.len();
    let mut sum = Summary::default();
    let mut report = |index: usize, state: JobState, message: Option<String>, sum: &mut Summary| {
        match state {
            JobState::Done => sum.ok += 1,
            JobState::Fail => sum.fail += 1,
            JobState::Skip => sum.skip += 1,
            _ => {}
        }
        on_progress(Progress { index, total, state, message });
    };

    // 건너뛸 것만 있으면 한글을 띄우지 않는다
    if jobs.iter().all(|j| j.skip) {
        for (i, _) in jobs.iter().enumerate() {
            report(i, JobState::Skip, None, &mut sum);
        }
        return sum;
    }

    let hwpx_ok = imp::detect().hwpx_likely;
    let _com = imp::ComScope::enter();
    // ODT는 한글이 아니라 한컴 ODT 편집기가 바꾼다. ODT뿐이면 한글을 띄우지 않는다
    let mut hwp = match jobs.iter().any(|j| !j.skip && !odt::is_odt(&j.src)).then(imp::Hwp::start) {
        None => None,
        Some(Ok(h)) => Some(h),
        Some(Err(e)) => {
            sum.fatal = Some(format!("한글을 시작하지 못했습니다: {e}"));
            return sum;
        }
    };

    for (i, job) in jobs.iter().enumerate() {
        if cancel.load(Ordering::SeqCst) {
            sum.cancelled = true;
            for k in i..total {
                report(k, JobState::Cancel, None, &mut sum);
            }
            break;
        }
        if job.skip {
            report(i, JobState::Skip, Some("같은 이름의 PDF가 있어 건너뜀".into()), &mut sum);
            continue;
        }
        report(i, JobState::Busy, None, &mut sum);
        // 웹페이지 등을 .hwp로 받은 파일은 한글에 넘기지 않는다
        if let Err(e) = crate::files::sniff_doc(&job.src) {
            report(i, JobState::Fail, Some(e), &mut sum);
            continue;
        }
        if odt::is_odt(&job.src) {
            let stop = || cancel.load(Ordering::SeqCst);
            match convert_odt(&job.src, &job.pdf, &stop) {
                Ok(()) => report(i, JobState::Done, None, &mut sum),
                Err(_) if stop() => {
                    sum.cancelled = true;
                    report(i, JobState::Cancel, None, &mut sum)
                }
                Err(e) => report(i, JobState::Fail, Some(e), &mut sum),
            }
            continue;
        }
        let flags = crate::files::hwp_flags(&job.src).unwrap_or_default();
        if let Some(dir) = job.pdf.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        let mut attempt = 0;
        let result = loop {
            // 한글이 중간에 죽었으면 다시 띄운다
            if hwp.is_none() {
                hwp = imp::Hwp::start().ok();
            }
            let r = match &hwp {
                Some(h) => convert_whole(h, &job.src, &job.pdf, use_saved_settings),
                None => Err::<Option<String>, String>("한글을 다시 시작하지 못했습니다".into()),
            };
            match r {
                Err(e) if imp::looks_disconnected(&e) => {
                    // 한글(COM 서버)이 예외로 쓰러졌다: 새로 띄워 한 번만 다시 해 본다. 배포용 문서는 다시 해도 같다.
                    hwp = None;
                    attempt += 1;
                    if attempt >= 2 || flags.distributed {
                        break Err(e);
                    }
                }
                other => break other,
            }
        };
        match result {
            Ok(note) => {
                let mut notes: Vec<String> = note.into_iter().collect();
                if flags.track_changes {
                    notes.push("변경 추적 문서".to_string());
                }
                report(i, JobState::Done, (!notes.is_empty()).then(|| notes.join(" · ")), &mut sum)
            }
            Err(e) => {
                let hint = if flags.distributed {
                    format!("  (배포용 문서. {}로 변환할 수 있습니다)", crate::app_name())
                } else if is_hwpx(&job.src) && !hwpx_ok {
                    "  (HWPX는 한글 2020 이상 필요)".to_string()
                } else {
                    String::new()
                };
                report(i, JobState::Fail, Some(format!("{e}{hint}")), &mut sum);
            }
        }
    }
    drop(hwp);
    sum
}

/// 한글 설치 점검
pub fn status() -> HangulStatus {
    let mut s = imp::detect();
    s.odt = odt::ready();
    s.summary = summarize(&s);
    s
}

/// 한 파일 변환(시험용). 호출한 스레드에서 COM을 시작한다.
pub fn convert_one(src: &Path, pdf: &Path, use_saved_settings: bool) -> Result<Option<String>, String> {
    let _com = imp::ComScope::enter();
    let h = imp::Hwp::start()?;
    convert_whole(&h, src, pdf, use_saved_settings)
}

/// 임시 자리에 만들어 확인한 뒤 있던 PDF와 바꾼다. 실패하면 있던 PDF가 그대로 남는다
fn convert_whole(h: &imp::Hwp, src: &Path, pdf: &Path, use_saved_settings: bool) -> Result<Option<String>, String> {
    let draft = crate::files::Draft::new(pdf)?;
    let note = h.convert(src, draft.path(), use_saved_settings)?;
    draft.finish()?;
    Ok(note)
}

fn convert_odt(src: &Path, pdf: &Path, stop: &dyn Fn() -> bool) -> Result<(), String> {
    if let Some(dir) = pdf.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    let draft = crate::files::Draft::new(pdf)?;
    odt::convert(&crate::files::absolute(src), draft.path(), stop)?;
    draft.finish()
}

/// 지금 앞 창의 주인: "self"(오픈두루) · "hangul"(한컴 프로그램) · "other"(다른 프로그램) · "none".
/// 변환이 끝났을 때 오픈두루를 앞으로 데려올지 정하는 데 쓴다(다른 프로그램을 보고 있으면 데려오지 않음).
pub fn foreground_owner() -> &'static str {
    #[cfg(windows)]
    { imp::foreground_owner() }
    #[cfg(not(windows))]
    { "none" }
}

#[cfg(not(windows))]
mod imp {
    use super::HangulStatus;
    use std::path::Path;

    pub struct ComScope;
    impl ComScope {
        pub fn enter() -> Self {
            ComScope
        }
    }
    pub struct Hwp;
    impl Hwp {
        pub fn start() -> Result<Self, String> {
            Err("한글로 변환은 윈도우에서만 할 수 있습니다".into())
        }
        pub fn convert(&self, _: &Path, _: &Path, _: bool) -> Result<Option<String>, String> {
            Err("한글로 변환은 윈도우에서만 할 수 있습니다".into())
        }
    }
    pub fn looks_disconnected(_: &str) -> bool {
        false
    }
    pub fn detect() -> HangulStatus {
        HangulStatus::default()
    }
}

#[cfg(windows)]
pub(crate) use imp::{has_printer, reg_string};

#[cfg(windows)]
mod imp {
    use super::{exe_from_command, product_name, HangulStatus};
    use std::mem::ManuallyDrop;
    use std::path::Path;
    use windows::core::{BSTR, GUID, HSTRING, PCWSTR};
    use windows::Win32::Foundation::{ERROR_SUCCESS, VARIANT_BOOL};
    use windows::Win32::Graphics::Printing::{EnumPrintersW, PRINTER_ENUM_CONNECTIONS, PRINTER_ENUM_LOCAL, PRINTER_INFO_4W};
    use windows::Win32::Storage::FileSystem::{GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW, VS_FIXEDFILEINFO};
    use windows::Win32::System::Com::{
        CLSIDFromProgID, CoCreateInstance, CoInitializeEx, CoUninitialize, IDispatch, CLSCTX_LOCAL_SERVER, CLSCTX_INPROC_SERVER,
        COINIT_APARTMENTTHREADED, DISPATCH_FLAGS, DISPATCH_METHOD, DISPATCH_PROPERTYGET, DISPATCH_PROPERTYPUT, DISPPARAMS, EXCEPINFO,
    };
    use windows::Win32::System::Registry::{RegGetValueW, HKEY, HKEY_CLASSES_ROOT, HKEY_CURRENT_USER, RRF_RT_ANY, RRF_RT_REG_SZ};
    use windows::Win32::System::Variant::{
        VariantClear, VARIANT, VT_BOOL, VT_BSTR, VT_DISPATCH, VT_I1, VT_I2, VT_I4, VT_INT, VT_UI1, VT_UI2, VT_UI4, VT_UINT,
    };

    const PROG_ID: &str = "HWPFrame.HwpObject";
    const LOCALE_USER_DEFAULT: u32 = 0x0400;

    pub struct ComScope(bool);
    impl ComScope {
        pub fn enter() -> Self {
            let hr = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) };
            ComScope(hr.is_ok())
        }
    }
    impl Drop for ComScope {
        fn drop(&mut self) {
            if self.0 {
                unsafe { CoUninitialize() };
            }
        }
    }

    pub enum Arg<'a> {
        Str(&'a str),
        Int(i32),
        Bool(bool),
        Obj(&'a IDispatch),
    }

    pub enum Ret {
        Empty,
        Bool(bool),
        Int(i32),
        Obj(IDispatch),
        Str(String),
        Other,
    }

    fn to_variant(a: &Arg) -> VARIANT {
        let mut v = VARIANT::default();
        unsafe {
            let inner = &mut *v.Anonymous.Anonymous;
            match a {
                Arg::Str(s) => {
                    inner.vt = VT_BSTR;
                    inner.Anonymous.bstrVal = ManuallyDrop::new(BSTR::from(*s));
                }
                Arg::Int(n) => {
                    inner.vt = VT_I4;
                    inner.Anonymous.lVal = *n;
                }
                Arg::Bool(b) => {
                    inner.vt = VT_BOOL;
                    inner.Anonymous.boolVal = VARIANT_BOOL(if *b { -1 } else { 0 });
                }
                Arg::Obj(d) => {
                    inner.vt = VT_DISPATCH;
                    inner.Anonymous.pdispVal = ManuallyDrop::new(Some((*d).clone()));
                }
            }
        }
        v
    }

    fn from_variant(v: &VARIANT) -> Ret {
        unsafe {
            let inner = &*v.Anonymous.Anonymous;
            match inner.vt {
                VT_BOOL => Ret::Bool(inner.Anonymous.boolVal != VARIANT_BOOL(0)),
                VT_I1 => Ret::Int(inner.Anonymous.cVal as i32),
                VT_UI1 => Ret::Int(inner.Anonymous.bVal as i32),
                VT_I2 => Ret::Int(inner.Anonymous.iVal as i32),
                VT_UI2 => Ret::Int(inner.Anonymous.uiVal as i32),
                VT_I4 => Ret::Int(inner.Anonymous.lVal),
                VT_UI4 => Ret::Int(inner.Anonymous.ulVal as i32),
                VT_INT => Ret::Int(inner.Anonymous.intVal),
                VT_UINT => Ret::Int(inner.Anonymous.uintVal as i32),
                VT_DISPATCH => match &*inner.Anonymous.pdispVal {
                    Some(d) => Ret::Obj(d.clone()),
                    None => Ret::Empty,
                },
                VT_BSTR => Ret::Str(inner.Anonymous.bstrVal.to_string()),
                t if t.0 == 0 => Ret::Empty,
                _ => Ret::Other,
            }
        }
    }

    /// IDispatch에 이름으로 메서드를 부른다(늦은 바인딩)
    pub fn call(obj: &IDispatch, name: &str, args: &[Arg]) -> Result<Ret, String> {
        invoke(obj, name, DISPATCH_METHOD, args)
    }

    /// 속성 읽기(인자가 있으면 인자 있는 속성, 예: Item(0))
    pub fn get(obj: &IDispatch, name: &str, args: &[Arg]) -> Result<Ret, String> {
        invoke(obj, name, DISPATCH_METHOD | DISPATCH_PROPERTYGET, args)
    }

    /// 속성 쓰기(예: Visible = false)
    pub fn put(obj: &IDispatch, name: &str, value: Arg) -> Result<(), String> {
        invoke(obj, name, DISPATCH_PROPERTYPUT, &[value]).map(|_| ())
    }

    fn invoke(obj: &IDispatch, name: &str, flags: DISPATCH_FLAGS, args: &[Arg]) -> Result<Ret, String> {
        unsafe {
            let wname = HSTRING::from(name);
            let names = [PCWSTR(wname.as_ptr())];
            let mut id = 0i32;
            obj.GetIDsOfNames(&GUID::zeroed(), names.as_ptr(), 1, LOCALE_USER_DEFAULT, &mut id)
                .map_err(|e| format!("{name}: 설치된 한글에 없는 기능입니다 ({e})"))?;
            // DISPPARAMS는 인자를 거꾸로 받는다
            let mut vars: Vec<VARIANT> = args.iter().rev().map(to_variant).collect();
            // 속성 쓰기는 값 인자에 DISPID_PROPERTYPUT(-3) 이름을 붙여야 한다
            let mut put_id: i32 = -3;
            let is_put = flags == DISPATCH_PROPERTYPUT;
            let params = DISPPARAMS {
                rgvarg: if vars.is_empty() { std::ptr::null_mut() } else { vars.as_mut_ptr() },
                rgdispidNamedArgs: if is_put { &mut put_id } else { std::ptr::null_mut() },
                cArgs: vars.len() as u32,
                cNamedArgs: if is_put { 1 } else { 0 },
            };
            let mut result = VARIANT::default();
            let mut excep = EXCEPINFO::default();
            let r = obj.Invoke(id, &GUID::zeroed(), LOCALE_USER_DEFAULT, flags, &params, if is_put { None } else { Some(&mut result) }, Some(&mut excep), None);
            for v in vars.iter_mut() {
                let _ = VariantClear(v);
            }
            let ret = from_variant(&result);
            let _ = VariantClear(&mut result);
            r.map_err(|e| {
                let desc = excep.bstrDescription.to_string();
                if desc.is_empty() { format!("{name} 실패 ({e})") } else { format!("{name} 실패: {desc}") }
            })?;
            Ok(ret)
        }
    }

    fn as_bool(r: &Ret) -> bool {
        match r {
            Ret::Bool(b) => *b,
            Ret::Int(n) => *n != 0,
            _ => false,
        }
    }

    fn as_obj(r: Ret, what: &str) -> Result<IDispatch, String> {
        match r {
            Ret::Obj(d) => Ok(d),
            _ => Err(format!("{what}: 한글이 객체를 돌려주지 않았습니다")),
        }
    }

    #[link(name = "user32")]
    extern "system" {
        fn GetForegroundWindow() -> *mut core::ffi::c_void;
        fn GetWindowThreadProcessId(hwnd: *mut core::ffi::c_void, process_id: *mut u32) -> u32;
        fn IsWindow(hwnd: *mut core::ffi::c_void) -> i32;
        fn IsWindowVisible(hwnd: *mut core::ffi::c_void) -> i32;
        fn IsIconic(hwnd: *mut core::ffi::c_void) -> i32;
        fn SetWindowPos(
            hwnd: *mut core::ffi::c_void,
            insert_after: *mut core::ffi::c_void,
            x: i32,
            y: i32,
            cx: i32,
            cy: i32,
            flags: u32,
        ) -> i32;
        fn SetForegroundWindow(hwnd: *mut core::ffi::c_void) -> i32;
        fn AttachThreadInput(attach: u32, attach_to: u32, on: i32) -> i32;
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentThreadId() -> u32;
        fn OpenProcess(access: u32, inherit: i32, pid: u32) -> *mut core::ffi::c_void;
        fn CloseHandle(h: *mut core::ffi::c_void) -> i32;
        fn QueryFullProcessImageNameW(h: *mut core::ffi::c_void, flags: u32, buf: *mut u16, size: *mut u32) -> i32;
    }

    fn window_pid(hwnd: *mut core::ffi::c_void) -> u32 {
        let mut pid = 0u32;
        unsafe { GetWindowThreadProcessId(hwnd, &mut pid) };
        pid
    }

    /// 앞 창의 프로그램이 한글(Hwp.exe 등 한컴 프로그램)인지. 실행 파일 이름으로 본다.
    pub(crate) fn is_hancom_window(hwnd: *mut core::ffi::c_void) -> bool {
        let pid = window_pid(hwnd);
        if pid == 0 { return false; }
        unsafe {
            // PROCESS_QUERY_LIMITED_INFORMATION
            let h = OpenProcess(0x1000, 0, pid);
            if h.is_null() { return false; }
            let mut buf = [0u16; 520];
            let mut n = buf.len() as u32;
            let ok = QueryFullProcessImageNameW(h, 0, buf.as_mut_ptr(), &mut n) != 0;
            CloseHandle(h);
            if !ok { return false; }
            let path = String::from_utf16_lossy(&buf[..n as usize]).to_lowercase();
            let exe = path.rsplit(['\\', '/']).next().unwrap_or("");
            exe.starts_with("hwp") || exe.starts_with("hnc") || exe.contains("hancom")
        }
    }

    /// 지금 앞 창이 누구 것인지: 오픈두루 "self", 한글 "hangul", 앞 창 없음 "none", 그 밖의 프로그램 "other".
    pub fn foreground_owner() -> &'static str {
        unsafe {
            let hwnd = GetForegroundWindow();
            if hwnd.is_null() { return "none"; }
            if window_pid(hwnd) == std::process::id() { return "self"; }
            if is_hancom_window(hwnd) { "hangul" } else { "other" }
        }
    }

    /// 한글을 시작하기 직전의 앞 창(오픈두루든 다른 프로그램이든)을 기억했다가,
    /// 한글 시작(CoCreateInstance + hide_window)으로 한글 창이 앞 창을 가져갔을 때만 그 창으로 되돌린다.
    /// 사용자가 그 사이 다른 프로그램으로 옮겨 갔으면(앞 창이 한글이 아님) 아무것도 건드리지 않는다.
    struct FrontGuard(Option<*mut core::ffi::c_void>);

    impl FrontGuard {
        fn capture() -> Self {
            unsafe {
                let hwnd = GetForegroundWindow();
                Self((!hwnd.is_null() && !is_hancom_window(hwnd)).then_some(hwnd))
            }
        }
    }

    impl Drop for FrontGuard {
        fn drop(&mut self) {
            let Some(hwnd) = self.0 else { return };
            unsafe {
                if IsWindow(hwnd) == 0 || IsWindowVisible(hwnd) == 0 || IsIconic(hwnd) != 0 {
                    return;
                }
                let now = GetForegroundWindow();
                let ours = window_pid(hwnd) == std::process::id();
                if now == hwnd {
                    // 포커스가 유지됐더라도 Z-order가 밀렸을 수 있어 활성화 없이 앞자리만 정리한다(SWP_NOACTIVATE = 0x0010)
                    if ours { let _ = SetWindowPos(hwnd, core::ptr::null_mut(), 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010); }
                    return;
                }
                // 한글이 가져간 경우에만 되돌린다(앞 창이 비었거나 한글 창)
                if !now.is_null() && !is_hancom_window(now) { return; }
                if ours {
                    // HWND_TOP = 0, SWP_NOSIZE (0x0001) | SWP_NOMOVE (0x0002)
                    let _ = SetWindowPos(hwnd, core::ptr::null_mut(), 0, 0, 0, 0, 0x0001 | 0x0002);
                }
                if SetForegroundWindow(hwnd) != 0 && GetForegroundWindow() == hwnd { return; }
                // 다른 프로그램 창으로는 윈도우가 막을 수 있어, 지금 앞 창(한글)의 입력 줄에 잠깐 붙어 되돌린다
                if !now.is_null() {
                    let me = GetCurrentThreadId();
                    let fg = GetWindowThreadProcessId(now, core::ptr::null_mut());
                    if fg != 0 && fg != me && AttachThreadInput(me, fg, 1) != 0 {
                        let _ = SetForegroundWindow(hwnd);
                        let _ = AttachThreadInput(me, fg, 0);
                    }
                }
            }
        }
    }

    pub struct Hwp {
        obj: IDispatch,
    }

    impl Hwp {
        pub fn start() -> Result<Self, String> {
            unsafe {
                let _front = FrontGuard::capture();
                let clsid = CLSIDFromProgID(&HSTRING::from(PROG_ID)).map_err(|_| "한글이 설치되어 있지 않습니다".to_string())?;
                let obj: IDispatch = CoCreateInstance(&clsid, None, CLSCTX_LOCAL_SERVER | CLSCTX_INPROC_SERVER)
                    .map_err(|e| format!("한글 자동화 개체를 만들지 못했습니다 ({e})"))?;
                // 보안 모듈이 등록돼 있으면 파일마다 뜨는 '접근 허용' 창이 사라진다. 없으면 무시된다.
                let _ = call(&obj, "RegisterModule", &[Arg::Str("FilePathCheckDLL"), Arg::Str("FilePathCheckerModuleExample")]);
                let hwp = Hwp { obj };
                hwp.hide_window();
                Ok(hwp)
            }
        }

        /// 한글 창을 숨긴다(XHwpWindows.Item(0).Visible = false). 창이 잠깐 떠서 포커스를 가져가는 것을 줄인다.
        /// 오래된 한글에 이 기능이 없으면 그냥 넘어간다.
        fn hide_window(&self) {
            let w = get(&self.obj, "XHwpWindows", &[]).and_then(|r| as_obj(r, "XHwpWindows"));
            if let Ok(ws) = w {
                if let Ok(win) = get(&ws, "Item", &[Arg::Int(0)]).and_then(|r| as_obj(r, "Item")) {
                    let _ = put(&win, "Visible", Arg::Bool(false));
                }
            }
        }

        /// 문서를 연다. 형식을 비워 두면 한글이 알아서 고르고, 안 되면 확장자에 맞는 형식("HWPX"/"HWP")을 적어 다시 연다.
        /// 암호 문서에서 입력 창을 띄우지 않도록 suspendpassword를 먼저 쓰고, 한글이 모르면 hwp2pdf-plus와 같은 옵션으로 연다.
        fn open(&self, src: &str, hwpx: bool) -> Result<(), String> {
            let fmt = if hwpx { "HWPX" } else { "HWP" };
            let tries: [(&str, &str); 4] = [
                ("", "forceopen:true;suspendpassword:true;versionwarning:false"),
                ("", "forceopen:true"),
                (fmt, "forceopen:true;suspendpassword:true;versionwarning:false"),
                (fmt, "forceopen:true"),
            ];
            let mut errors: Vec<String> = Vec::new();
            for (f, a) in tries {
                match call(&self.obj, "Open", &[Arg::Str(src), Arg::Str(f), Arg::Str(a)]) {
                    Ok(v) if as_bool(&v) => return Ok(()),
                    Ok(_) => {}
                    Err(e) => {
                        if !errors.contains(&e) {
                            errors.push(e)
                        }
                    }
                }
            }
            let detail = if errors.is_empty() { String::new() } else { format!(" [{}]", errors.join(" / ")) };
            Err(format!("한글이 문서를 열지 못했습니다{detail}"))
        }

        /// 변환하고, 알릴 것이 있으면 Some(참고 문구)을 돌려준다. pdf는 아직 없는 자리여야 한다(있으면 PrintToPDFEx가 덮어쓰기를 묻는다).
        pub fn convert(&self, src: &Path, pdf: &Path, use_saved: bool) -> Result<Option<String>, String> {
            let src = crate::files::absolute(src);
            let pdf = crate::files::absolute(pdf);
            let (src, pdf) = (src.as_path(), pdf.as_path());
            // 한글에 넘기기 전에 오픈두루가 먼저 열어 본다: 경로·권한 문제를 한글 탓으로 돌리지 않으려고
            if let Err(e) = std::fs::File::open(src) {
                return Err(format!("파일을 읽을 수 없습니다: {} ({e})", src.display()));
            }
            let src_s = src.to_string_lossy();
            let pdf_s = pdf.to_string_lossy();
            self.open(&src_s, crate::files::is_hwpx(src))?;
            let doc_pages = get(&self.obj, "PageCount", &[]).ok().and_then(|r| match r {
                Ret::Int(n) if n > 0 => Some(n as usize),
                _ => None,
            });
            let result = (|| -> Result<Option<String>, String> {
                // 1) 가상 인쇄 2) 같은 설정의 PrintToPDF 3) 다른 이름으로 저장(문서에 저장된 인쇄 설정이 적용됨).
                // '최근 인쇄 설정'을 켜면 가상 인쇄에 한글이 기억한 설정(GetDefault)을 그대로 쓰고,
                // 끄면 문서 전체·모아 찍기 해제로 되돌려 찍는다. SaveAs(PDF)는 한글 2024에서 일부 문서가
                // 0x80010105(서버 예외)로 실패해 마지막 수단으로만 쓴다.
                let mut why: Vec<String> = Vec::new();
                for action in ["PrintToPDFEx", "PrintToPDF"] {
                    match self.print_to_pdf_full(action, &pdf_s, pdf, !use_saved) {
                        Ok((true, reset)) => {
                            let pages = if use_saved { None } else { self.page_note(pdf, doc_pages) };
                            let notes: Vec<String> = reset.into_iter().chain(pages).collect();
                            return Ok((!notes.is_empty()).then(|| notes.join(" · ")));
                        }
                        Ok((false, _)) => why.push(format!("{action}: PDF가 생기지 않음")),
                        Err(e) => why.push(e),
                    }
                    if pdf.exists() {
                        let _ = std::fs::remove_file(pdf);
                    }
                }
                if let Err(e) = self.save_as_pdf(&pdf_s, pdf) {
                    return Err(format!("{e} [가상 인쇄: {}]", why.join(" / ")));
                }
                let mut note = format!(
                    "'다른 이름으로 저장'으로 만든 PDF입니다. 모아 찍기 같은 인쇄 설정이 적용됐을 수 있습니다 [{}]",
                    why.join(" / ")
                );
                if let Some(n) = self.page_note(pdf, doc_pages) {
                    note.push_str(" · ");
                    note.push_str(&n);
                }
                Ok(Some(note))
            })();
            let _ = call(&self.obj, "Run", &[Arg::Str("FileClose")]);
            result
        }

        fn save_as_pdf(&self, pdf_s: &str, pdf: &Path) -> Result<(), String> {
            let ok = as_bool(&call(&self.obj, "SaveAs", &[Arg::Str(pdf_s), Arg::Str("PDF"), Arg::Str("")])?);
            if ok && pdf.exists() {
                Ok(())
            } else {
                Err("한글이 PDF를 저장하지 못했습니다".into())
            }
        }

        /// 만든 PDF 쪽 수가 문서 쪽 수보다 적으면(모아 찍기 등이 남아 있음) 알린다
        fn page_note(&self, pdf: &Path, doc_pages: Option<usize>) -> Option<String> {
            let doc = doc_pages?;
            let got = crate::files::pdf_page_count(pdf)?;
            (got < doc).then(|| format!("PDF가 {got}쪽으로 문서({doc}쪽)보다 적습니다. 모아 찍기 같은 인쇄 설정이 적용됐을 수 있습니다"))
        }

        /// 가상 인쇄 + 기본값: 남아 있는 인쇄 범위·모아찍기를 무시하고 문서 전체를 출력
        /// 돌려주는 값: (PDF가 생겼나, 문서에 남아 있어 기본으로 되돌린 인쇄 설정 — 있으면 알림 문구)
        fn print_to_pdf_full(&self, action: &str, pdf_s: &str, pdf: &Path, reset: bool) -> Result<(bool, Option<String>), String> {
            // 배포용 문서처럼 이 기능을 막은 문서에서는 한글이 빈 객체(null)를 돌려준다
            let act = as_obj(call(&self.obj, "CreateAction", &[Arg::Str(action)])?, "CreateAction")
                .map_err(|_| format!("{action}: 이 문서에서는 쓸 수 없습니다"))?;
            let set = as_obj(call(&act, "CreateSet", &[])?, "CreateSet")?;
            call(&act, "GetDefault", &[Arg::Obj(&set)])?;
            call(&set, "SetItem", &[Arg::Str("PrinterName"), Arg::Str("Hancom PDF")])?;
            call(&set, "SetItem", &[Arg::Str("FileName"), Arg::Str(pdf_s)])?;
            // 문서에 남은 인쇄 설정을 읽어 둔다(모아 찍기·확대 비율 등). 한글 판마다 항목이 달라
            // 있는 것만 읽고, 바꾼 것은 알림으로 남겨 정답 PDF가 왜 달라졌는지 볼 수 있게 한다.
            let read = |name: &str| -> Option<String> {
                if !as_bool(&call(&set, "ItemExist", &[Arg::Str(name)]).ok()?) {
                    return None;
                }
                match call(&set, "Item", &[Arg::Str(name)]).ok()? {
                    Ret::Int(n) => Some(n.to_string()),
                    Ret::Bool(b) => Some(b.to_string()),
                    Ret::Str(t) => Some(t),
                    _ => Some("?".into()),
                }
            };
            let mut changed: Vec<String> = Vec::new();
            if !reset {
                // 한글이 기억한 인쇄 설정(모아 찍기·범위·배율)을 그대로 쓴다
                let r = call(&act, "Execute", &[Arg::Obj(&set)])?;
                let ok = as_bool(&r) && wait_for_pdf_ready(pdf, std::time::Duration::from_secs(15));
                return Ok((ok, None));
            }
            if let Some(v) = read("PrintMethod") {
                if v != "0" {
                    changed.push(format!("인쇄 방식 {v}→0"));
                }
            }
            call(&set, "SetItem", &[Arg::Str("PrintMethod"), Arg::Int(0)])?; // 기본 인쇄(모아 찍기·나눠 찍기·소책자 해제)
            let _ = call(&set, "SetItem", &[Arg::Str("Range"), Arg::Int(0)]); // 문서 전체
            // 확대·축소 비율이 남아 있으면 100%로(문서를 줄여 찍는 설정)
            for zoom in ["ZoomX", "ZoomY"] {
                if let Some(v) = read(zoom) {
                    if v != "100" {
                        changed.push(format!("{zoom} {v}→100"));
                        let _ = call(&set, "SetItem", &[Arg::Str(zoom), Arg::Int(100)]);
                    }
                }
            }
            // 한 장에 여러 쪽(모아 찍기) 쪽 수 항목이 있으면 1쪽으로. 이름은 판마다 다를 수 있어 있는 것만.
            for pages in ["Pages", "PagesPerSheet", "PrintPagesPerSheet", "NUp"] {
                if let Some(v) = read(pages) {
                    if v != "1" && v != "0" {
                        changed.push(format!("{pages} {v}→1"));
                        let _ = call(&set, "SetItem", &[Arg::Str(pages), Arg::Int(1)]);
                    }
                }
            }
            let r = call(&act, "Execute", &[Arg::Obj(&set)])?;
            // 가상 프린터(Hancom PDF)는 인쇄 스풀러를 거쳐 나중에 파일을 쓴다. Execute가 참이면
            // 파일이 다 써질 때까지 기다린다(배포용 문서 160: Execute 뒤 약 2초 지나 생김).
            let ok = as_bool(&r) && wait_for_pdf_ready(pdf, std::time::Duration::from_secs(15));
            let note = (!changed.is_empty()).then(|| format!("{action}: 문서에 남은 인쇄 설정을 기본으로 바꿔 찍음({})", changed.join(", ")));
            Ok((ok, note))
        }
    }

    /// PDF가 생기고, 크기가 0보다 크고, 다른 프로그램이 쓰고 있지 않으며(배타적으로 열림),
    /// 끝에 `%%EOF`가 있을 때까지 기다린다. 제한 시간을 넘기면 false.
    fn wait_for_pdf_ready(pdf: &Path, limit: std::time::Duration) -> bool {
        let start = std::time::Instant::now();
        loop {
            if pdf_ready(pdf) {
                return true;
            }
            if start.elapsed() >= limit {
                return false;
            }
            std::thread::sleep(std::time::Duration::from_millis(250));
        }
    }

    fn pdf_ready(pdf: &Path) -> bool {
        use std::io::{Read, Seek, SeekFrom};
        use std::os::windows::fs::OpenOptionsExt;
        (|| {
                let mut f = std::fs::OpenOptions::new().read(true).share_mode(0).open(pdf).ok()?;
                let len = f.metadata().ok()?.len();
                if len == 0 {
                    return None;
                }
                let tail = len.min(1024);
                f.seek(SeekFrom::End(-(tail as i64))).ok()?;
                let mut buf = vec![0u8; tail as usize];
                f.read_exact(&mut buf).ok()?;
                buf.windows(5).any(|w| w == b"%%EOF").then_some(())
        })()
        .is_some()
    }

    impl Drop for Hwp {
        fn drop(&mut self) {
            let _ = call(&self.obj, "Quit", &[]);
        }
    }

    /// 한글 프로세스가 사라졌을 때 나는 오류(RPC 서버 없음, 연결 끊김)
    pub fn looks_disconnected(msg: &str) -> bool {
        let m = msg.to_lowercase();
        m.contains("0x800706ba") || m.contains("0x80010108") || m.contains("0x800706be") || m.contains("0x80010105") || m.contains("rpc")
    }

    pub(crate) fn reg_string(root: HKEY, sub: &str, value: Option<&str>) -> Option<String> {
        unsafe {
            let sub_w = HSTRING::from(sub);
            let val_w = value.map(HSTRING::from);
            let val_p = val_w.as_ref().map(|v| PCWSTR(v.as_ptr())).unwrap_or(PCWSTR::null());
            let mut size = 0u32;
            if RegGetValueW(root, &sub_w, val_p, RRF_RT_REG_SZ, None, None, Some(&mut size)) != ERROR_SUCCESS || size == 0 {
                return None;
            }
            let mut buf = vec![0u16; (size as usize).div_ceil(2)];
            if RegGetValueW(root, &sub_w, val_p, RRF_RT_REG_SZ, None, Some(buf.as_mut_ptr() as *mut _), Some(&mut size)) != ERROR_SUCCESS {
                return None;
            }
            let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
            Some(String::from_utf16_lossy(&buf[..end]))
        }
    }

    fn reg_exists(root: HKEY, sub: &str, value: &str) -> bool {
        unsafe {
            let mut size = 0u32;
            RegGetValueW(root, &HSTRING::from(sub), &HSTRING::from(value), RRF_RT_ANY, None, None, Some(&mut size)) == ERROR_SUCCESS
        }
    }

    fn file_version(path: &str) -> Option<(u32, u32, u32, u32)> {
        unsafe {
            let p = HSTRING::from(path);
            let size = GetFileVersionInfoSizeW(&p, None);
            if size == 0 {
                return None;
            }
            let mut data = vec![0u8; size as usize];
            GetFileVersionInfoW(&p, None, size, data.as_mut_ptr() as *mut _).ok()?;
            let mut ptr: *mut core::ffi::c_void = std::ptr::null_mut();
            let mut len = 0u32;
            if !VerQueryValueW(data.as_ptr() as *const _, &HSTRING::from("\\"), &mut ptr, &mut len).as_bool() || ptr.is_null() {
                return None;
            }
            let info = &*(ptr as *const VS_FIXEDFILEINFO);
            Some((info.dwFileVersionMS >> 16, info.dwFileVersionMS & 0xffff, info.dwFileVersionLS >> 16, info.dwFileVersionLS & 0xffff))
        }
    }

    pub(crate) fn has_printer(name: &str) -> bool {
        unsafe {
            let flags = PRINTER_ENUM_LOCAL | PRINTER_ENUM_CONNECTIONS;
            let (mut needed, mut count) = (0u32, 0u32);
            let _ = EnumPrintersW(flags, PCWSTR::null(), 4, None, &mut needed, &mut count);
            if needed == 0 {
                return false;
            }
            let mut buf = vec![0u8; needed as usize];
            if EnumPrintersW(flags, PCWSTR::null(), 4, Some(&mut buf), &mut needed, &mut count).is_err() {
                return false;
            }
            let items = std::slice::from_raw_parts(buf.as_ptr() as *const PRINTER_INFO_4W, count as usize);
            items.iter().any(|p| !p.pPrinterName.is_null() && p.pPrinterName.to_string().map(|n| n.eq_ignore_ascii_case(name)).unwrap_or(false))
        }
    }

    pub fn detect() -> HangulStatus {
        let mut s = HangulStatus { supported_os: true, hwpx_likely: true, ..Default::default() };
        let clsid = reg_string(HKEY_CLASSES_ROOT, &format!("{PROG_ID}\\CLSID"), None)
            .or_else(|| reg_string(HKEY_CLASSES_ROOT, &format!("{PROG_ID}.1\\CLSID"), None));
        let Some(clsid) = clsid else { return s };
        s.installed = true;
        let server = reg_string(HKEY_CLASSES_ROOT, &format!("CLSID\\{clsid}\\LocalServer32"), None)
            .or_else(|| reg_string(HKEY_CLASSES_ROOT, &format!("WOW6432Node\\CLSID\\{clsid}\\LocalServer32"), None));
        s.exe_path = server.as_deref().and_then(exe_from_command);
        if let Some(exe) = &s.exe_path {
            if let Some((a, b, c, d)) = file_version(exe) {
                s.file_version = Some(format!("{a}.{b}.{c}.{d}"));
                s.product = product_name(a, b).map(str::to_string);
                s.hwpx_likely = a >= 11;
            }
        }
        s.hancom_pdf_printer = has_printer("Hancom PDF");
        s.security_module = reg_exists(HKEY_CURRENT_USER, "Software\\HNC\\HwpAutomation\\Modules", "FilePathCheckerModuleExample");
        s
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exe_parsing() {
        assert_eq!(
            exe_from_command(r#""C:\Program Files (x86)\HNC\Office 2022\HOffice120\Bin\Hwp.exe" /Automation"#).as_deref(),
            Some(r"C:\Program Files (x86)\HNC\Office 2022\HOffice120\Bin\Hwp.exe")
        );
        assert_eq!(
            exe_from_command(r"C:\HNC\Hwp80\Hwp.EXE /Automation").as_deref(),
            Some(r"C:\HNC\Hwp80\Hwp.EXE")
        );
        assert_eq!(exe_from_command("  "), None);
    }

    #[test]
    fn product_names() {
        assert_eq!(product_name(12, 0), Some("한글 2022"));
        assert_eq!(product_name(9, 7), Some("한글 NEO"));
        assert_eq!(product_name(7, 0), None);
    }

    #[test]
    fn summary_text() {
        let s = HangulStatus::default();
        assert!(summarize(&s).contains(crate::app_name()));
        let s = HangulStatus { supported_os: true, ..Default::default() };
        assert!(summarize(&s).contains("설치되어 있지 않습니다"));
        let s = HangulStatus { supported_os: true, installed: true, product: Some("한글 2018".into()), hwpx_likely: false, security_module: true, ..Default::default() };
        let t = summarize(&s);
        assert!(t.contains("한글 2018") && t.contains("HWPX"));
    }

    #[test]
    fn batch_of_skips_does_not_start_hangul() {
        let jobs = vec![PlannedJob { src: "a.hwp".into(), pdf: "a.pdf".into(), skip: true }];
        let cancel = AtomicBool::new(false);
        let mut seen = vec![];
        let sum = convert_batch(&jobs, false, &cancel, |p| seen.push(p.state));
        assert_eq!(sum.skip, 1);
        assert_eq!(seen, vec![JobState::Skip]);
        assert!(sum.fatal.is_none());
    }

    #[cfg(not(windows))]
    #[test]
    fn non_windows_reports_fatal() {
        let jobs = vec![PlannedJob { src: "a.hwp".into(), pdf: "/tmp/a.pdf".into(), skip: false }];
        let sum = convert_batch(&jobs, false, &AtomicBool::new(false), |_| {});
        assert!(sum.fatal.unwrap().contains("윈도우"));
    }
}
