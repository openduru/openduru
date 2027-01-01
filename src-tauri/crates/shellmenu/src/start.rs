//! 레지스트리 읽기와 앱 부르기
use crate::menu::Menu;
use windows::core::{w, HSTRING, PCWSTR, PWSTR};
use windows::Win32::Foundation::{CloseHandle, ERROR_SUCCESS};
use windows::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_SZ};
use windows::Win32::System::Threading::*;
use windows::Win32::UI::WindowsAndMessaging::{AllowSetForegroundWindow, ASFW_ANY};

fn read(name: &str) -> Option<String> {
    let (key, name) = (w!(r"Software\OpenDuru\Menu"), HSTRING::from(name));
    let mut len = 0u32;
    unsafe {
        if RegGetValueW(HKEY_CURRENT_USER, key, &name, RRF_RT_REG_SZ, None, None, Some(&mut len)) != ERROR_SUCCESS || len > 1 << 16 {
            return None;
        }
        let mut buf = vec![0u16; len as usize / 2 + 1];
        len = buf.len() as u32 * 2;
        (RegGetValueW(HKEY_CURRENT_USER, key, &name, RRF_RT_REG_SZ, None, Some(buf.as_mut_ptr().cast()), Some(&mut len)) == ERROR_SUCCESS).then(|| String::from_utf16_lossy(&buf).split('\0').next().unwrap_or("").into())
    }
}
pub fn menu() -> Option<Menu> {
    Menu::load(read)
}

/// 앱을 꾸러미 밖에서 띄운다. 안에서 띄우면 앱이 적는 설정이 꾸러미만의 자리로 간다
pub fn run(line: &str) -> windows::core::Result<()> {
    unsafe {
        let _ = AllowSetForegroundWindow(ASFW_ANY);
        let mut size = 0;
        let _ = InitializeProcThreadAttributeList(None, 1, None, &mut size);
        let mut room = vec![0usize; size / 8 + 1];
        let list = LPPROC_THREAD_ATTRIBUTE_LIST(room.as_mut_ptr().cast());
        InitializeProcThreadAttributeList(Some(list), 1, None, &mut size)?;
        // PROC_THREAD_ATTRIBUTE_DESKTOP_APP_POLICY, PROCESS_CREATION_DESKTOP_APP_BREAKAWAY_OVERRIDE
        let out = 4u32;
        UpdateProcThreadAttribute(list, 0, 0x0002_0012, Some((&raw const out).cast()), 4, None, None)?;
        let mut si = STARTUPINFOEXW { lpAttributeList: list, ..Default::default() };
        si.StartupInfo.cb = size_of::<STARTUPINFOEXW>() as u32;
        let (mut pi, mut line) = (PROCESS_INFORMATION::default(), line.encode_utf16().chain([0]).collect::<Vec<u16>>());
        let r = CreateProcessW(PCWSTR::null(), Some(PWSTR(line.as_mut_ptr())), None, None, false, EXTENDED_STARTUPINFO_PRESENT, None, PCWSTR::null(), &si.StartupInfo, &mut pi);
        DeleteProcThreadAttributeList(list);
        r?;
        let _ = CloseHandle(pi.hThread);
        CloseHandle(pi.hProcess)
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn starts_a_program() {
        assert!(super::run("\"C:\\Windows\\System32\\where.exe\" /q where").is_ok());
        assert!(super::run("\"C:\\없는 파일.exe\"").is_err());
    }
}
