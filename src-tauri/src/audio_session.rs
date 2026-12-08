//! Brands Larpify's Windows WASAPI audio sessions (including child `msedgewebview2.exe`
//! audio processes) with the display name `"Larpify"`, Larpify's executable icon, and a
//! shared session grouping GUID so Windows Volume Mixer and EarTrumpet show "Larpify"
//! instead of "msedgewebview2".

#[cfg(any(windows, test))]
use std::collections::HashMap;

/// Returns `true` if `pid` equals `root_pid` or descends from `root_pid` via `parents`.
#[cfg(any(windows, test))]
fn is_descendant_or_self(pid: u32, root_pid: u32, parents: &HashMap<u32, u32>) -> bool {
    if pid == 0 {
        return false;
    }
    let mut cur = pid;
    // Guard against PID reuse cycles in process snapshots.
    for _ in 0..32 {
        if cur == root_pid {
            return true;
        }
        match parents.get(&cur).copied() {
            Some(parent) if parent != 0 && parent != cur => cur = parent,
            _ => return false,
        }
    }
    false
}

#[cfg(windows)]
mod win {
    use super::is_descendant_or_self;
    use std::collections::{HashMap, HashSet};
    use std::sync::mpsc::{sync_channel, SyncSender};
    use std::sync::OnceLock;
    use std::time::Duration;
    use windows::core::{implement, Interface, GUID, HSTRING, PCWSTR, PWSTR};
    use windows::Win32::Foundation::{CloseHandle, PROPERTYKEY};
    use windows::Win32::Media::Audio::{
        eRender, IAudioSessionControl, IAudioSessionControl2, IAudioSessionManager2,
        IAudioSessionNotification, IAudioSessionNotification_Impl, IMMDeviceEnumerator,
        IMMNotificationClient, IMMNotificationClient_Impl, MMDeviceEnumerator, DEVICE_STATE,
        DEVICE_STATE_ACTIVE, EDataFlow, ERole,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoTaskMemFree, CLSCTX_ALL, COINIT_MULTITHREADED,
    };
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
        TH32CS_SNAPPROCESS,
    };

    const DISPLAY_NAME: &str = "Larpify";
    const APP_USER_MODEL_ID: &str = "app.larpify.desktop";
    /// Stable grouping GUID so all Larpify/WebView2 audio streams merge into one mixer slider.
    const LARPIFY_GROUP_GUID: GUID = GUID::from_u128(0x9a4f7c12_3b8e_4d5a_a1c6_7e2b8f0d4c31);
    const LARPIFY_ICON_ICO: &[u8] = include_bytes!("../icons/icon.ico");

    /// Registers `HKCU\Software\Classes\AppUserModelId\app.larpify.desktop` with DisplayName
    /// and IconUri so Windows 10/11 SMTC, Media Flyout, ModernFlyouts, and EarTrumpet show
    /// "Larpify" + Larpify's icon instead of "Msedgewebview2".
    fn register_aumid_metadata(icon_path: &str) {
        const HKEY_CURRENT_USER: isize = -2147483647; // 0x80000001
        const KEY_SET_VALUE: u32 = 0x0002;
        const REG_SZ: u32 = 1;

        #[link(name = "advapi32")]
        extern "system" {
            fn RegCreateKeyExW(
                hkey: isize,
                sub_key: *const u16,
                reserved: u32,
                class: *const u16,
                options: u32,
                sam: u32,
                sec: *const core::ffi::c_void,
                result: *mut isize,
                disposition: *mut u32,
            ) -> i32;
            fn RegSetValueExW(
                hkey: isize,
                name: *const u16,
                reserved: u32,
                ty: u32,
                data: *const u8,
                len: u32,
            ) -> i32;
            fn RegCloseKey(hkey: isize) -> i32;
        }

        let wide = |s: &str| -> Vec<u16> { s.encode_utf16().chain(std::iter::once(0)).collect() };
        let sub = wide(&format!("Software\\Classes\\AppUserModelId\\{APP_USER_MODEL_ID}"));
        unsafe {
            let mut hkey: isize = 0;
            if RegCreateKeyExW(
                HKEY_CURRENT_USER,
                sub.as_ptr(),
                0,
                std::ptr::null(),
                0,
                KEY_SET_VALUE,
                std::ptr::null(),
                &mut hkey,
                std::ptr::null_mut(),
            ) == 0
            {
                let set_str = |k: &str, v: &str| {
                    let kw = wide(k);
                    let vw = wide(v);
                    let _ = RegSetValueExW(
                        hkey,
                        kw.as_ptr(),
                        0,
                        REG_SZ,
                        vw.as_ptr() as *const u8,
                        (vw.len() * 2) as u32,
                    );
                };
                set_str("DisplayName", DISPLAY_NAME);
                if !icon_path.is_empty() {
                    set_str("IconUri", icon_path);
                }
                set_str("IconBackgroundColor", "0");
                let _ = RegCloseKey(hkey);
            }
        }
    }

    /// Writes the embedded Larpify `.ico` to LocalAppData once and returns its direct path.
    /// Direct `.ico` paths are loaded reliably by EarTrumpet and Windows 10/11 Volume Mixer
    /// (unlike `exe,0` which EarTrumpet rejects and replaces with a grey letter fallback).
    fn resolve_icon_path() -> String {
        let base_dir = std::env::var_os("LOCALAPPDATA")
            .map(|d| std::path::PathBuf::from(d).join("app.larpify.desktop"))
            .unwrap_or_else(std::env::temp_dir);
        let ico_path = base_dir.join("larpify-session.ico");
        let needs_write = std::fs::metadata(&ico_path)
            .map(|m| m.len() != LARPIFY_ICON_ICO.len() as u64)
            .unwrap_or(true);
        if needs_write {
            let _ = std::fs::create_dir_all(&base_dir);
            if std::fs::write(&ico_path, LARPIFY_ICON_ICO).is_ok() {
                return ico_path.to_string_lossy().into_owned();
            }
        } else {
            return ico_path.to_string_lossy().into_owned();
        }
        // Fallback: Win32 `@exe,-32512` resource syntax if disk write fails.
        std::env::current_exe()
            .map(|p| format!("@{},-32512", p.to_string_lossy()))
            .unwrap_or_default()
    }

    static WAKE_TX: OnceLock<SyncSender<()>> = OnceLock::new();

    #[implement(IAudioSessionNotification)]
    struct SessionNotify {
        tx: SyncSender<()>,
        self_pid: u32,
        display_name: HSTRING,
        icon_path: HSTRING,
        icon_path_str: String,
    }

    impl IAudioSessionNotification_Impl for SessionNotify_Impl {
        fn OnSessionCreated(
            &self,
            newsession: windows::core::Ref<'_, IAudioSessionControl>,
        ) -> windows::core::Result<()> {
            if let Some(ctl) = newsession.as_ref() {
                let parents = snapshot_parent_pids();
                unsafe {
                    if let Ok(ctl2) = ctl.cast::<IAudioSessionControl2>() {
                        if let Ok(pid) = ctl2.GetProcessId() {
                            if is_descendant_or_self(pid, self.self_pid, &parents) {
                                let cur_name = ctl.GetDisplayName().map(|p| take_pwstr(p)).unwrap_or_default();
                                if cur_name != DISPLAY_NAME {
                                    let _ = ctl.SetDisplayName(&self.display_name, std::ptr::null());
                                }
                                let cur_icon = ctl.GetIconPath().map(|p| take_pwstr(p)).unwrap_or_default();
                                if cur_icon != self.icon_path_str {
                                    let _ = ctl.SetIconPath(&self.icon_path, std::ptr::null());
                                }
                                if ctl.GetGroupingParam().ok() != Some(LARPIFY_GROUP_GUID) {
                                    let _ = ctl.SetGroupingParam(&LARPIFY_GROUP_GUID, std::ptr::null());
                                }
                            }
                        }
                    }
                }
            }
            let _ = self.tx.try_send(());
            Ok(())
        }
    }

    #[implement(IMMNotificationClient)]
    struct DeviceNotify {
        tx: SyncSender<()>,
    }

    impl IMMNotificationClient_Impl for DeviceNotify_Impl {
        fn OnDeviceStateChanged(
            &self,
            _pwstrdeviceid: &PCWSTR,
            _dwnewstate: DEVICE_STATE,
        ) -> windows::core::Result<()> {
            let _ = self.tx.try_send(());
            Ok(())
        }

        fn OnDeviceAdded(&self, _pwstrdeviceid: &PCWSTR) -> windows::core::Result<()> {
            let _ = self.tx.try_send(());
            Ok(())
        }

        fn OnDeviceRemoved(&self, _pwstrdeviceid: &PCWSTR) -> windows::core::Result<()> {
            let _ = self.tx.try_send(());
            Ok(())
        }

        fn OnDefaultDeviceChanged(
            &self,
            _flow: EDataFlow,
            _role: ERole,
            _pwstrdefaultdeviceid: &PCWSTR,
        ) -> windows::core::Result<()> {
            let _ = self.tx.try_send(());
            Ok(())
        }

        fn OnPropertyValueChanged(
            &self,
            _pwstrdeviceid: &PCWSTR,
            _key: &PROPERTYKEY,
        ) -> windows::core::Result<()> {
            Ok(())
        }
    }

    unsafe fn take_pwstr(ptr: PWSTR) -> String {
        if ptr.is_null() {
            return String::new();
        }
        let s = ptr.to_string().unwrap_or_default();
        CoTaskMemFree(Some(ptr.as_ptr() as *const _));
        s
    }

    fn snapshot_parent_pids() -> HashMap<u32, u32> {
        let mut map = HashMap::new();
        unsafe {
            let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
                return map;
            };
            let mut entry = PROCESSENTRY32W {
                dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
                ..Default::default()
            };
            if Process32FirstW(snap, &mut entry).is_ok() {
                loop {
                    map.insert(entry.th32ProcessID, entry.th32ParentProcessID);
                    if Process32NextW(snap, &mut entry).is_err() {
                        break;
                    }
                }
            }
            let _ = CloseHandle(snap);
        }
        map
    }

    fn brand_all_endpoints(
        enumerator: &IMMDeviceEnumerator,
        session_cb: &IAudioSessionNotification,
        registered_managers: &mut HashMap<String, IAudioSessionManager2>,
        self_pid: u32,
        display_name: &HSTRING,
        icon_path: &HSTRING,
        icon_path_str: &str,
    ) {
        let parents = snapshot_parent_pids();
        let mut active_ids = HashSet::new();

        unsafe {
            let Ok(collection) = enumerator.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE) else {
                return;
            };
            let count = collection.GetCount().unwrap_or(0);
            for i in 0..count {
                let Ok(device) = collection.Item(i) else {
                    continue;
                };
                let dev_id = device.GetId().map(|p| take_pwstr(p)).unwrap_or_default();
                if !dev_id.is_empty() {
                    active_ids.insert(dev_id.clone());
                }

                let manager = if let Some(existing) = registered_managers.get(&dev_id) {
                    existing.clone()
                } else {
                    let Ok(mgr) = device.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None) else {
                        continue;
                    };
                    let _ = mgr.RegisterSessionNotification(session_cb);
                    if !dev_id.is_empty() {
                        registered_managers.insert(dev_id, mgr.clone());
                    }
                    mgr
                };

                let Ok(sessions) = manager.GetSessionEnumerator() else {
                    continue;
                };
                let scount = sessions.GetCount().unwrap_or(0);
                for j in 0..scount {
                    let Ok(ctl) = sessions.GetSession(j) else {
                        continue;
                    };
                    let Ok(ctl2) = ctl.cast::<IAudioSessionControl2>() else {
                        continue;
                    };
                    let Ok(pid) = ctl2.GetProcessId() else {
                        continue;
                    };
                    if !is_descendant_or_self(pid, self_pid, &parents) {
                        continue;
                    }

                    let cur_name = ctl.GetDisplayName().map(|p| take_pwstr(p)).unwrap_or_default();
                    if cur_name != DISPLAY_NAME {
                        let _ = ctl.SetDisplayName(display_name, std::ptr::null());
                    }
                    let cur_icon = ctl.GetIconPath().map(|p| take_pwstr(p)).unwrap_or_default();
                    if cur_icon != icon_path_str {
                        let _ = ctl.SetIconPath(icon_path, std::ptr::null());
                    }
                    if ctl.GetGroupingParam().ok() != Some(LARPIFY_GROUP_GUID) {
                        let _ = ctl.SetGroupingParam(&LARPIFY_GROUP_GUID, std::ptr::null());
                    }
                }
            }
        }

        registered_managers.retain(|id, _| active_ids.contains(id));
    }

    pub fn start() {
        if WAKE_TX.get().is_some() {
            return;
        }
        let (tx, rx) = sync_channel::<()>(1);
        if WAKE_TX.set(tx.clone()).is_err() {
            return;
        }

        std::thread::Builder::new()
            .name("larpify-audio-session".into())
            .spawn(move || {
                unsafe {
                    if CoInitializeEx(None, COINIT_MULTITHREADED).is_err() {
                        return;
                    }
                }

                let enumerator: IMMDeviceEnumerator = match unsafe {
                    CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
                } {
                    Ok(e) => e,
                    Err(err) => {
                        log::warn!("audio_session: IMMDeviceEnumerator failed: {err}");
                        return;
                    }
                };

                let self_pid = std::process::id();
                let icon_path_str = resolve_icon_path();
                register_aumid_metadata(&icon_path_str);
                let display_name = HSTRING::from(DISPLAY_NAME);
                let icon_path = HSTRING::from(&icon_path_str);
                let session_cb: IAudioSessionNotification = SessionNotify {
                    tx: tx.clone(),
                    self_pid,
                    display_name: display_name.clone(),
                    icon_path: icon_path.clone(),
                    icon_path_str: icon_path_str.clone(),
                }
                .into();
                let device_cb: IMMNotificationClient = DeviceNotify { tx: tx.clone() }.into();
                unsafe {
                    let _ = enumerator.RegisterEndpointNotificationCallback(&device_cb);
                }
                let mut registered_managers: HashMap<String, IAudioSessionManager2> = HashMap::new();

                // Initial pass to attach notifications to active endpoints.
                brand_all_endpoints(
                    &enumerator,
                    &session_cb,
                    &mut registered_managers,
                    self_pid,
                    &display_name,
                    &icon_path,
                    &icon_path_str,
                );

                // Event-driven branding with a lightweight 5s safety sweep so late-starting
                // WebView2 AudioService processes (YouTube iframe / HLS / device switch) never
                // stay branded as "msedgewebview2".
                loop {
                    match rx.recv_timeout(Duration::from_secs(15)) {
                        Ok(()) => {
                            while rx.try_recv().is_ok() {}
                            brand_all_endpoints(
                                &enumerator,
                                &session_cb,
                                &mut registered_managers,
                                self_pid,
                                &display_name,
                                &icon_path,
                                &icon_path_str,
                            );
                            for delay_ms in [400u64, 1400u64] {
                                std::thread::sleep(Duration::from_millis(delay_ms));
                                while rx.try_recv().is_ok() {}
                                brand_all_endpoints(
                                    &enumerator,
                                    &session_cb,
                                    &mut registered_managers,
                                    self_pid,
                                    &display_name,
                                    &icon_path,
                                    &icon_path_str,
                                );
                            }
                        }
                        Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {
                            brand_all_endpoints(
                                &enumerator,
                                &session_cb,
                                &mut registered_managers,
                                self_pid,
                                &display_name,
                                &icon_path,
                                &icon_path_str,
                            );
                        }
                        Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => break,
                    }
                }
            })
            .ok();
    }

    pub fn trigger() {
        if let Some(tx) = WAKE_TX.get() {
            let _ = tx.try_send(());
        }
    }
}

#[cfg(windows)]
pub use win::{start, trigger};

#[cfg(not(windows))]
pub fn start() {}

#[cfg(not(windows))]
pub fn trigger() {}

#[cfg(test)]
mod tests {
    use super::is_descendant_or_self;
    use std::collections::HashMap;

    #[test]
    fn matches_self_and_nested_webview2_children_only() {
        let mut parents = HashMap::new();
        // Larpify (100) -> msedgewebview2 browser (200) -> msedgewebview2 audio service (300)
        parents.insert(100, 1);
        parents.insert(200, 100);
        parents.insert(300, 200);
        // Unrelated app (500) -> its own msedgewebview2 (600)
        parents.insert(500, 1);
        parents.insert(600, 500);
        // Pathological PID cycle
        parents.insert(700, 701);
        parents.insert(701, 700);

        assert!(is_descendant_or_self(100, 100, &parents));
        assert!(is_descendant_or_self(200, 100, &parents));
        assert!(is_descendant_or_self(300, 100, &parents));
        assert!(!is_descendant_or_self(500, 100, &parents));
        assert!(!is_descendant_or_self(600, 100, &parents));
        assert!(!is_descendant_or_self(700, 100, &parents));
        assert!(!is_descendant_or_self(0, 100, &parents));
    }
}
