//! 작업 표시줄의 그림을 오른쪽 단추로 눌렀을 때 나오는 최근 문서(윈도우). 목록은 윈도우가 만들고, 우리는 연 것을 알려 준다.
//! 앱의 최근 문서에서 지우면 여기서도 지운다.
use tauri::AppHandle;
use windows::core::{HSTRING, PCWSTR};
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED};
use windows::Win32::UI::Shell::{ApplicationDestinations, IApplicationDestinations, IShellItem, SHAddToRecentDocs, SHCreateItemFromParsingName, SetCurrentProcessExplicitAppUserModelID, SHARDAPPIDINFO, SHARD_APPIDINFO};

/// 창을 만들기 전에 한 번. app: tauri.conf.json의 identifier. 설치 프로그램이 바로 가기에도 같은 이름을 적는다
pub fn at_start(app: &str) {
    let _ = unsafe { SetCurrentProcessExplicitAppUserModelID(&HSTRING::from(app)) };
}
fn item(path: &str) -> Option<IShellItem> {
    unsafe { SHCreateItemFromParsingName(&HSTRING::from(path.replace('/', "\\")), None) }.ok()
}
/// 연 파일을 알린다
#[tauri::command]
pub async fn recent_add(app: AppHandle, path: String) {
    let me = HSTRING::from(app.config().identifier.as_str());
    std::thread::spawn(move || unsafe {
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        if let Some(i) = item(&path) {
            let info = SHARDAPPIDINFO { psi: std::mem::ManuallyDrop::new(Some(i)), pszAppID: PCWSTR(me.as_ptr()) };
            SHAddToRecentDocs(SHARD_APPIDINFO.0 as u32, Some(&info as *const _ as _));
            drop(std::mem::ManuallyDrop::into_inner(info.psi));
        }
    });
}
/// 목록에서 뺀다. path가 없으면 모두
#[tauri::command]
pub async fn recent_drop(app: AppHandle, path: Option<String>) {
    let me = HSTRING::from(app.config().identifier.as_str());
    std::thread::spawn(move || unsafe {
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let Ok(list) = CoCreateInstance::<_, IApplicationDestinations>(&ApplicationDestinations, None, CLSCTX_INPROC_SERVER) else { return };
        let _ = list.SetAppID(&me);
        let _ = match path {
            Some(p) => item(&p).map_or(Ok(()), |i| list.RemoveDestination(&i)),
            None => list.RemoveAllDestinations(),
        };
    });
}
