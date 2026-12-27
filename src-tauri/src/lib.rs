//! Larpify desktop shell. App logic lives in the web frontend; the Rust side
//! provides a native window and `yt_fetch`, a tiny HTTP client restricted to
//! YouTube *metadata* hosts (browsers block these via CORS). Media playback
//! always goes through the official YouTube IFrame player — media hosts such
//! as googlevideo.com are deliberately not allowed.

mod audio_session;
mod bandcamp;
mod discord;
mod hotkeys;
mod local_files;
mod pc_sync;
mod smtc;
mod soundcloud;

use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::LazyLock;
#[cfg(desktop)]
use tauri::menu::{MenuBuilder, MenuItemBuilder, PredefinedMenuItem};
#[cfg(desktop)]
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager};
#[cfg(desktop)]
use tauri::WindowEvent;
use std::time::{Duration, Instant};

const ALLOWED_HOSTS: [&str; 3] = ["www.youtube.com", "music.youtube.com", "youtubei.googleapis.com"];
const UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const MAX_BODY: usize = 512 * 1024;

static CLIENT: LazyLock<reqwest::Client> = LazyLock::new(|| {
    reqwest::Client::builder()
        .user_agent(UA)
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(30))
        .pool_max_idle_per_host(1)
        .pool_idle_timeout(Duration::from_secs(15))
        .build()
        .expect("failed to build HTTP client")
});

/// Ask Windows to trim unused pages from this process's working set AND its descendant
/// `msedgewebview2.exe` renderer/GPU processes when minimized or hidden to tray.
#[cfg(windows)]
fn trim_working_set() {
    use std::collections::HashMap;
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
        TH32CS_SNAPPROCESS,
    };

    const PROCESS_SET_QUOTA: u32 = 0x0100;

    extern "system" {
        fn GetCurrentProcess() -> isize;
        fn OpenProcess(desired_access: u32, inherit_handle: i32, process_id: u32) -> isize;
        fn SetProcessWorkingSetSize(process: isize, min: usize, max: usize) -> i32;
    }

    unsafe {
        let _ = SetProcessWorkingSetSize(GetCurrentProcess(), usize::MAX, usize::MAX);

        let root_pid = std::process::id();
        let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
            return;
        };
        let mut parents: HashMap<u32, u32> = HashMap::new();
        let mut entry = PROCESSENTRY32W {
            dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        if Process32FirstW(snap, &mut entry).is_ok() {
            loop {
                parents.insert(entry.th32ProcessID, entry.th32ParentProcessID);
                if Process32NextW(snap, &mut entry).is_err() {
                    break;
                }
            }
        }
        let _ = CloseHandle(snap);

        for &pid in parents.keys() {
            if pid == root_pid || pid == 0 {
                continue;
            }
            let mut cur = pid;
            let mut descendant = false;
            for _ in 0..16 {
                match parents.get(&cur).copied() {
                    Some(p) if p == root_pid => {
                        descendant = true;
                        break;
                    }
                    Some(p) if p != 0 && p != cur => cur = p,
                    _ => break,
                }
            }
            if descendant {
                let h = OpenProcess(PROCESS_SET_QUOTA, 0, pid);
                if h != 0 {
                    let _ = SetProcessWorkingSetSize(h, usize::MAX, usize::MAX);
                    let _ = CloseHandle(windows::Win32::Foundation::HANDLE(h as *mut core::ffi::c_void));
                }
            }
        }
    }
}

#[cfg(all(desktop, not(windows)))]
fn trim_working_set() {}

#[derive(Deserialize)]
pub struct YtRequest {
    url: String,
    method: String,
    headers: Vec<(String, String)>,
    body: Option<String>,
}

#[derive(Serialize)]
pub struct YtResponse {
    status: u16,
    headers: Vec<(String, String)>,
    body: String,
}

fn validate(url: &str) -> Result<reqwest::Url, String> {
    let parsed = reqwest::Url::parse(url).map_err(|e| format!("invalid url: {e}"))?;
    if parsed.scheme() != "https" {
        return Err("only https is allowed".into());
    }
    match parsed.host_str() {
        Some(h) if ALLOWED_HOSTS.contains(&h) => Ok(parsed),
        other => Err(format!("host not allowed: {other:?}")),
    }
}

#[tauri::command]
async fn yt_fetch(req: YtRequest) -> Result<YtResponse, String> {
    let url = validate(&req.url)?;
    let method = reqwest::Method::from_bytes(req.method.as_bytes()).map_err(|e| e.to_string())?;
    if req.body.as_ref().is_some_and(|b| b.len() > MAX_BODY) {
        return Err("request body too large".into());
    }
    let origin = if url.host_str() == Some("music.youtube.com") { "https://music.youtube.com" } else { "https://www.youtube.com" };
    let mut builder = CLIENT
        .request(method, url.clone())
        .header("origin", origin)
        .header("referer", format!("{origin}/"));
    for (k, v) in req.headers {
        let key = k.to_ascii_lowercase();
        let forward = matches!(key.as_str(), "content-type" | "accept" | "accept-language")
            || key.starts_with("x-goog-")
            || key.starts_with("x-youtube-")
            || key == "x-origin";
        if forward {
            builder = builder.header(key, v);
        }
    }
    if let Some(body) = req.body {
        builder = builder.body(body);
    }
    let res = builder.send().await.map_err(|e| format!("request to {} failed: {e}", url.host_str().unwrap_or("?")))?;
    let status = res.status().as_u16();
    let headers = res
        .headers()
        .iter()
        .filter_map(|(k, v)| v.to_str().ok().map(|v| (k.to_string(), v.to_string())))
        .filter(|(k, _)| k == "content-type")
        .collect();
    let body = res.text().await.map_err(|e| format!("reading response failed: {e}"))?;
    Ok(YtResponse { status, headers, body })
}

#[tauri::command]
async fn yt_audio_stream(video_id: String, prefer_hls: Option<bool>) -> Result<String, String> {
    if video_id.len() < 6
        || video_id.len() > 20
        || !video_id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return Err("invalid video id".into());
    }
    let want_hls = prefer_hls.unwrap_or(false);

    let clients: [(&str, serde_json::Value); 2] = [
        (
            "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)",
            serde_json::json!({
                "clientName": "IOS",
                "clientVersion": "20.10.4",
                "deviceMake": "Apple",
                "deviceModel": "iPhone16,2",
                "osName": "iPhone",
                "osVersion": "18.3.2.22D82",
                "hl": "en",
                "gl": "US"
            }),
        ),
        (
            "com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip",
            serde_json::json!({
                "clientName": "ANDROID_VR",
                "clientVersion": "1.60.19",
                "deviceMake": "Oculus",
                "deviceModel": "Quest 3",
                "osName": "Android",
                "osVersion": "12L",
                "androidSdkVersion": 32,
                "hl": "en",
                "gl": "US"
            }),
        ),
    ];

    let mut last_err = String::from("no audio stream available");
    for (ua, client_ctx) in clients {
        let body = serde_json::json!({
            "videoId": video_id,
            "context": { "client": client_ctx },
            "contentCheckOk": true,
            "racyCheckOk": true,
        });
        let res = match CLIENT
            .post("https://www.youtube.com/youtubei/v1/player?prettyPrint=false")
            .header("User-Agent", ua)
            .header("Content-Type", "application/json")
            .body(body.to_string())
            .send()
            .await
        {
            Ok(r) => r,
            Err(e) => {
                last_err = format!("player request failed: {e}");
                continue;
            }
        };
        let text = match res.text().await {
            Ok(t) => t,
            Err(e) => {
                last_err = format!("player read failed: {e}");
                continue;
            }
        };
        let json: serde_json::Value = match serde_json::from_str(&text) {
            Ok(v) => v,
            Err(e) => {
                last_err = format!("invalid player json: {e}");
                continue;
            }
        };

        // On iOS, AVPlayer natively plays YouTube's HLS manifest (used by the official iOS app),
        // whereas raw DASH adaptiveFormats can be rejected by WKWebView/AVFoundation.
        if want_hls {
            if let Some(hls) = json
                .pointer("/streamingData/hlsManifestUrl")
                .and_then(|u| u.as_str())
            {
                return Ok(hls.to_string());
            }
            if let Some(prog) = json
                .pointer("/streamingData/formats")
                .and_then(|v| v.as_array())
                .and_then(|arr| {
                    arr.iter().find(|f| {
                        f.get("mimeType")
                            .and_then(|m| m.as_str())
                            .is_some_and(|m| m.starts_with("video/mp4") || m.starts_with("audio/mp4"))
                            && f.get("url").and_then(|u| u.as_str()).is_some()
                    })
                })
                .and_then(|f| f.get("url"))
                .and_then(|u| u.as_str())
            {
                return Ok(prog.to_string());
            }
        }

        let formats = json
            .pointer("/streamingData/adaptiveFormats")
            .and_then(|v| v.as_array());

        if let Some(arr) = formats {
            // Prefer AAC audio/mp4 (plays natively in both iOS WKWebView and Android WebView `<audio>`).
            let best_mp4 = arr
                .iter()
                .filter(|f| {
                    f.get("mimeType")
                        .and_then(|m| m.as_str())
                        .is_some_and(|m| m.starts_with("audio/mp4"))
                        && f.get("url").and_then(|u| u.as_str()).is_some()
                })
                .max_by_key(|f| f.get("bitrate").and_then(|b| b.as_u64()).unwrap_or(0));

            if let Some(url) = best_mp4.and_then(|f| f.get("url")).and_then(|u| u.as_str()) {
                return Ok(url.to_string());
            }

            let best_any = arr
                .iter()
                .filter(|f| {
                    f.get("mimeType")
                        .and_then(|m| m.as_str())
                        .is_some_and(|m| m.starts_with("audio/"))
                        && f.get("url").and_then(|u| u.as_str()).is_some()
                })
                .max_by_key(|f| f.get("bitrate").and_then(|b| b.as_u64()).unwrap_or(0));

            if let Some(url) = best_any.and_then(|f| f.get("url")).and_then(|u| u.as_str()) {
                return Ok(url.to_string());
            }
        }

        if let Some(hls) = json
            .pointer("/streamingData/hlsManifestUrl")
            .and_then(|u| u.as_str())
        {
            return Ok(hls.to_string());
        }

        if let Some(reason) = json
            .pointer("/playabilityStatus/reason")
            .and_then(|r| r.as_str())
        {
            last_err = reason.to_string();
        }
    }

    Err(last_err)
}

/// When true, closing the main window hides it to the tray instead of quitting.
static CLOSE_TO_TRAY: AtomicBool = AtomicBool::new(false);

/// Opens YouTube's own sign-in page in a second window. It shares the web view
/// profile, so the player picks the account up; the page has no access to the app.
/// (Async: creating a window from a blocking command deadlocks on Windows.)
#[tauri::command]
async fn open_youtube_login(app: AppHandle) -> Result<(), String> {
    #[cfg(windows)]
    {
        if let Some(window) = app.get_webview_window("youtube-login") {
            return window.set_focus().map_err(|e| e.to_string());
        }
        let url = "https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fwww.youtube.com%2F"
            .parse()
            .map_err(|_| "invalid address")?;
        let mut builder = tauri::WebviewWindowBuilder::new(&app, "youtube-login", tauri::WebviewUrl::External(url))
            .title("YouTube — Larpify")
            .inner_size(520.0, 720.0)
            .center();
        // Windows sharing one profile must be started with identical browser arguments.
        if let Some(args) = app.config().app.windows.first().and_then(|w| w.additional_browser_args.clone()) {
            builder = builder.additional_browser_args(&args);
        }
        builder.build().map_err(|e| e.to_string())?;
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = app;
        Err("YouTube sign-in is only available on Windows".into())
    }
}

#[tauri::command]
fn set_close_to_tray(enabled: bool) {
    CLOSE_TO_TRAY.store(enabled, Ordering::Relaxed);
}

#[tauri::command]
fn set_tray_tooltip(app: AppHandle, text: String) {
    #[cfg(mobile)]
    let _ = (&app, &text);
    #[cfg(desktop)]
    if let Some(tray) = app.tray_by_id("main") {
        let _ = tray.set_tooltip(Some(text.chars().take(120).collect::<String>()));
    }
}

#[tauri::command]
fn set_global_shortcuts(enabled: bool) {
    hotkeys::set_enabled(enabled);
}

#[tauri::command]
fn set_global_hotkey(action: String, mods: u32, vk: u32) {
    hotkeys::set_action_hotkey(&action, mods, vk);
}

#[tauri::command]
fn set_multitap_hotkey(mods: u32, vk: u32) {
    hotkeys::set_multitap_hotkey(mods, vk);
}

#[tauri::command]
fn brand_audio_session() {
    audio_session::trigger();
}

#[tauri::command]
fn set_smtc_state(payload: smtc::SmtcPayload) {
    smtc::update(payload);
}

#[cfg(windows)]
mod autostart {
    const HKEY_CURRENT_USER: isize = -2147483647; // 0x80000001
    const KEY_READ: u32 = 0x20019;
    const KEY_SET_VALUE: u32 = 0x0002;
    const REG_SZ: u32 = 1;
    const RUN_SUBKEY: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\Run";
    const VALUE_NAME: &str = "Larpify";

    #[link(name = "advapi32")]
    extern "system" {
        fn RegOpenKeyExW(hkey: isize, sub_key: *const u16, options: u32, sam: u32, result: *mut isize) -> i32;
        fn RegQueryValueExW(hkey: isize, name: *const u16, reserved: *const u32, ty: *mut u32, data: *mut u8, len: *mut u32) -> i32;
        fn RegSetValueExW(hkey: isize, name: *const u16, reserved: u32, ty: u32, data: *const u8, len: u32) -> i32;
        fn RegDeleteValueW(hkey: isize, name: *const u16) -> i32;
        fn RegCloseKey(hkey: isize) -> i32;
    }

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    pub fn is_enabled() -> bool {
        let sub = wide(RUN_SUBKEY);
        let name = wide(VALUE_NAME);
        unsafe {
            let mut hkey: isize = 0;
            if RegOpenKeyExW(HKEY_CURRENT_USER, sub.as_ptr(), 0, KEY_READ, &mut hkey) != 0 {
                return false;
            }
            let mut ty: u32 = 0;
            let mut len: u32 = 0;
            let status = RegQueryValueExW(hkey, name.as_ptr(), std::ptr::null(), &mut ty, std::ptr::null_mut(), &mut len);
            let _ = RegCloseKey(hkey);
            status == 0 && len > 2
        }
    }

    pub fn set_enabled(enabled: bool) -> Result<(), String> {
        let sub = wide(RUN_SUBKEY);
        let name = wide(VALUE_NAME);
        unsafe {
            let mut hkey: isize = 0;
            let open = RegOpenKeyExW(HKEY_CURRENT_USER, sub.as_ptr(), 0, KEY_SET_VALUE, &mut hkey);
            if open != 0 {
                return Err(format!("Cannot open Run registry key (code {open})"));
            }
            let res = if enabled {
                let exe = std::env::current_exe().map_err(|e| e.to_string())?;
                let cmd = format!("\"{}\"", exe.to_string_lossy());
                let data = wide(&cmd);
                let byte_len = (data.len() * 2) as u32;
                let st = RegSetValueExW(hkey, name.as_ptr(), 0, REG_SZ, data.as_ptr() as *const u8, byte_len);
                if st == 0 { Ok(()) } else { Err(format!("RegSetValueExW failed (code {st})")) }
            } else {
                let st = RegDeleteValueW(hkey, name.as_ptr());
                // ERROR_FILE_NOT_FOUND (2) is fine when already disabled.
                if st == 0 || st == 2 { Ok(()) } else { Err(format!("RegDeleteValueW failed (code {st})")) }
            };
            let _ = RegCloseKey(hkey);
            res
        }
    }
}

#[cfg(target_os = "linux")]
mod autostart {
    use std::path::PathBuf;

    fn desktop_path() -> Option<PathBuf> {
        let home = std::env::var_os("HOME")?;
        Some(PathBuf::from(home).join(".config/autostart/larpify.desktop"))
    }

    pub fn is_enabled() -> bool {
        desktop_path().is_some_and(|p| p.is_file())
    }

    pub fn set_enabled(enabled: bool) -> Result<(), String> {
        let path = desktop_path().ok_or_else(|| "HOME not set".to_string())?;
        if enabled {
            if let Some(parent) = path.parent() {
                std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            let exe = std::env::current_exe().map_err(|e| e.to_string())?;
            let content = format!(
                "[Desktop Entry]\nType=Application\nName=Larpify\nExec=\"{}\"\nX-GNOME-Autostart-enabled=true\n",
                exe.to_string_lossy()
            );
            std::fs::write(&path, content).map_err(|e| e.to_string())
        } else if path.is_file() {
            std::fs::remove_file(&path).map_err(|e| e.to_string())
        } else {
            Ok(())
        }
    }
}

#[cfg(target_os = "macos")]
mod autostart {
    use std::path::PathBuf;

    fn plist_path() -> Option<PathBuf> {
        let home = std::env::var_os("HOME")?;
        Some(PathBuf::from(home).join("Library/LaunchAgents/app.larpify.desktop.plist"))
    }

    pub fn is_enabled() -> bool {
        plist_path().is_some_and(|p| p.is_file())
    }

    pub fn set_enabled(enabled: bool) -> Result<(), String> {
        let path = plist_path().ok_or_else(|| "HOME not set".to_string())?;
        if enabled {
            if let Some(parent) = path.parent() {
                std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            let exe = std::env::current_exe().map_err(|e| e.to_string())?;
            let content = format!(
                "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n<plist version=\"1.0\"><dict><key>Label</key><string>app.larpify.desktop</string><key>ProgramArguments</key><array><string>{}</string></array><key>RunAtLoad</key><true/></dict></plist>\n",
                exe.to_string_lossy()
            );
            std::fs::write(&path, content).map_err(|e| e.to_string())
        } else if path.is_file() {
            std::fs::remove_file(&path).map_err(|e| e.to_string())
        } else {
            Ok(())
        }
    }
}

#[cfg(mobile)]
mod autostart {
    pub fn is_enabled() -> bool { false }
    pub fn set_enabled(_enabled: bool) -> Result<(), String> { Err("autostart is not available on phones".into()) }
}

#[tauri::command]
fn get_autostart() -> bool {
    autostart::is_enabled()
}

#[tauri::command]
fn set_autostart(enabled: bool) -> Result<(), String> {
    autostart::set_enabled(enabled)
}

#[tauri::command]
async fn set_discord_presence(payload: discord::PresencePayload) -> Result<String, String> {
    tokio::task::spawn_blocking(move || discord::set_presence(payload))
        .await
        .map_err(|e| format!("task join error: {e}"))?
}

fn validate_update_url(url: &str) -> Result<reqwest::Url, String> {
    let parsed = reqwest::Url::parse(url).map_err(|e| format!("invalid url: {e}"))?;
    if parsed.scheme() != "https" {
        return Err("only https is allowed".into());
    }
    match parsed.host_str() {
        Some(h) if h == "github.com" || h.ends_with(".githubusercontent.com") => Ok(parsed),
        other => Err(format!("update host not allowed: {other:?}")),
    }
}

#[derive(Serialize, Clone)]
struct UpdateProgress {
    downloaded: u64,
    total: u64,
}

#[tauri::command]
async fn download_and_install_update(app: AppHandle, url: String, filename: String) -> Result<String, String> {
    use std::io::Write;
    let parsed = validate_update_url(&url)?;
    let safe_name: String = filename
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
        .collect();
    let extensions: &[&str] = if cfg!(target_os = "android") { &[".apk"] } else { &[".exe", ".msi"] };
    if safe_name.is_empty() || !extensions.iter().any(|e| safe_name.ends_with(e)) {
        return Err("invalid installer filename".into());
    }

    let mut res = CLIENT
        .get(parsed)
        .send()
        .await
        .map_err(|e| format!("download failed: {e}"))?;
    if !res.status().is_success() {
        return Err(format!("download returned HTTP {}", res.status().as_u16()));
    }

    let total = res.content_length().unwrap_or(0);
    // Android has no usable temp dir; the cache dir is what the installer can be given.
    let dir = if cfg!(target_os = "android") {
        app.path().app_cache_dir().map_err(|e| e.to_string())?
    } else {
        std::env::temp_dir()
    };
    std::fs::create_dir_all(&dir).map_err(|e| format!("cannot create temp dir: {e}"))?;
    let dest = dir.join(&safe_name);
    let mut file = std::fs::File::create(&dest).map_err(|e| format!("cannot create temp file: {e}"))?;
    let mut downloaded: u64 = 0;

    while let Some(chunk) = res.chunk().await.map_err(|e| format!("read error: {e}"))? {
        file.write_all(&chunk).map_err(|e| format!("write error: {e}"))?;
        downloaded += chunk.len() as u64;
        let _ = app.emit("update-progress", UpdateProgress { downloaded, total });
    }
    file.flush().map_err(|e| format!("flush error: {e}"))?;
    drop(file);

    #[cfg(windows)]
    {
        if safe_name.ends_with(".msi") {
            std::process::Command::new("msiexec")
                .args(["/i", &dest.to_string_lossy()])
                .spawn()
                .map_err(|e| format!("failed to launch installer: {e}"))?;
        } else {
            std::process::Command::new(&dest)
                .spawn()
                .map_err(|e| format!("failed to launch installer: {e}"))?;
        }
    }
    // On Android the frontend hands the file to the system installer.
    #[cfg(desktop)]
    app.exit(0);
    Ok(dest.to_string_lossy().into_owned())
}

#[cfg(desktop)]
fn show_main(app: &AppHandle) {
    let _ = app.emit("tray-hidden", false);
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

#[cfg(desktop)]
fn build_tray(app: &tauri::App) -> tauri::Result<()> {
    let play = MenuItemBuilder::with_id("toggle", "Odtwórz / Pauza").build(app)?;
    let next = MenuItemBuilder::with_id("next", "Następny").build(app)?;
    let prev = MenuItemBuilder::with_id("prev", "Poprzedni").build(app)?;
    let show = MenuItemBuilder::with_id("show", "Otwórz Larpify").build(app)?;
    let quit = MenuItemBuilder::with_id("quit", "Zamknij").build(app)?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let menu = MenuBuilder::new(app).items(&[&play, &next, &prev, &sep1, &show, &sep2, &quit]).build()?;

    let mut builder = TrayIconBuilder::with_id("main")
        .tooltip("Larpify")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "toggle" | "next" | "prev" => {
                let _ = app.emit("tray-action", event.id().as_ref().to_string());
            }
            "show" => show_main(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                show_main(tray.app_handle());
            }
        });
    match app.default_window_icon() {
        Some(icon) => builder = builder.icon(icon.clone()),
        None => log::warn!("tray: no default window icon available"),
    }
    let tray = builder.build(app)?;
    log::info!("tray: created id={:?}", tray.id());
    Ok(())
}

#[cfg(windows)]
mod single_instance {
    use tauri::AppHandle;

    const ERROR_ALREADY_EXISTS: u32 = 183;
    const EVENT_MODIFY_STATE: u32 = 0x0002;
    const INFINITE: u32 = 0xFFFF_FFFF;

    extern "system" {
        fn CreateMutexW(attrs: *const u8, initial_owner: i32, name: *const u16) -> isize;
        fn CreateEventW(attrs: *const u8, manual_reset: i32, initial_state: i32, name: *const u16) -> isize;
        fn OpenEventW(desired_access: u32, inherit_handle: i32, name: *const u16) -> isize;
        fn SetEvent(handle: isize) -> i32;
        fn WaitForSingleObject(handle: isize, milliseconds: u32) -> u32;
        fn CloseHandle(handle: isize) -> i32;
        fn GetLastError() -> u32;
    }

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    /// Ensures only one desktop instance of Larpify runs at a time.
    /// Returns `Some(event_handle)` for the primary instance (which should spawn `watch`),
    /// or `None` after signaling the already-running instance to show & focus its window.
    pub fn acquire() -> Option<isize> {
        let mutex_name = wide("Local\\app.larpify.desktop.single_instance");
        let event_name = wide("Local\\app.larpify.desktop.show_window");
        unsafe {
            let mutex = CreateMutexW(std::ptr::null(), 0, mutex_name.as_ptr());
            if mutex != 0 && GetLastError() == ERROR_ALREADY_EXISTS {
                let ev = OpenEventW(EVENT_MODIFY_STATE, 0, event_name.as_ptr());
                if ev != 0 {
                    let _ = SetEvent(ev);
                    let _ = CloseHandle(ev);
                }
                let _ = CloseHandle(mutex);
                return None;
            }
            // Keep `mutex` handle alive for the lifetime of the process (OS cleans it up on exit).
            let ev = CreateEventW(std::ptr::null(), 0, 0, event_name.as_ptr());
            Some(ev)
        }
    }

    pub fn watch(ev: isize, app: AppHandle) {
        if ev == 0 {
            return;
        }
        std::thread::spawn(move || unsafe {
            loop {
                if WaitForSingleObject(ev, INFINITE) == 0 {
                    super::show_main(&app);
                } else {
                    break;
                }
            }
        });
    }
}

#[cfg(all(desktop, not(windows)))]
mod single_instance {
    use tauri::AppHandle;
    pub fn acquire() -> Option<isize> { Some(0) }
    pub fn watch(_ev: isize, _app: AppHandle) {}
}

/// Login pages shown inside the app on iPhone. Sending the user to Safari would
/// suspend Larpify, and Spotify's answer would have nowhere to arrive.
#[cfg(target_os = "ios")]
mod ios_browser {
    use objc2::rc::{Allocated, Retained};
    use objc2::runtime::AnyObject;
    use objc2::{class, msg_send};
    use objc2_foundation::NSString;
    use std::ffi::c_void;
    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
    use tauri::{AppHandle, Manager};

    #[link(name = "SafariServices", kind = "framework")]
    extern "C" {}

    /// The page on screen: a pointer we own one reference to, or 0.
    static SHOWN: AtomicUsize = AtomicUsize::new(0);
    static CLOSED_BY_USER: AtomicBool = AtomicBool::new(false);

    // The functions below touch UIKit, so they only ever run on the main thread.
    unsafe fn on_screen(page: &AnyObject) -> bool {
        let parent: Option<Retained<AnyObject>> = msg_send![page, presentingViewController];
        parent.is_some()
    }

    unsafe fn dismiss() {
        let Some(page) = Retained::from_raw(SHOWN.swap(0, Ordering::SeqCst) as *mut AnyObject) else { return };
        if on_screen(&page) {
            let _: () = msg_send![&*page, dismissViewControllerAnimated: true, completion: std::ptr::null::<c_void>()];
        }
    }

    pub fn open(app: &AppHandle, url: String) -> Result<(), String> {
        let window = app.get_webview_window("main").ok_or("no window")?;
        CLOSED_BY_USER.store(false, Ordering::SeqCst);
        window
            .with_webview(move |webview| unsafe {
                dismiss();
                let host = webview.view_controller() as *mut AnyObject;
                let text = NSString::from_str(&url);
                let target: Option<Retained<AnyObject>> = msg_send![class!(NSURL), URLWithString: &*text];
                let Some(target) = target else { return };
                let allocated: Allocated<AnyObject> = msg_send![class!(SFSafariViewController), alloc];
                let page: Option<Retained<AnyObject>> = msg_send![allocated, initWithURL: &*target];
                let Some(page) = page else { return };
                let _: () = msg_send![host, presentViewController: &*page, animated: true, completion: std::ptr::null::<c_void>()];
                SHOWN.store(Retained::into_raw(page) as usize, Ordering::SeqCst);
            })
            .map_err(|e| e.to_string())
    }

    pub fn close(app: &AppHandle) {
        let _ = app.run_on_main_thread(|| unsafe { dismiss() });
    }

    /// Whether the user tapped "Done". The answer lags one call behind.
    pub fn closed_by_user(app: &AppHandle) -> bool {
        let _ = app.run_on_main_thread(|| unsafe {
            let page = SHOWN.load(Ordering::SeqCst) as *const AnyObject;
            if page.as_ref().is_some_and(|page| !on_screen(page)) {
                CLOSED_BY_USER.store(true, Ordering::SeqCst);
            }
        });
        CLOSED_BY_USER.load(Ordering::SeqCst)
    }
}

/// Generation counter so a new Spotify OAuth attempt cancels any lingering listener on port 43821.
static OAUTH_GEN: AtomicU64 = AtomicU64::new(0);

#[tauri::command]
async fn spotify_oauth_listen(app: AppHandle, auth_url: String) -> Result<String, String> {
    let parsed = reqwest::Url::parse(&auth_url).map_err(|e| format!("invalid url: {e}"))?;
    if parsed.scheme() != "https" || parsed.host_str() != Some("accounts.spotify.com") {
        return Err("invalid spotify auth url".into());
    }

    let my_gen = OAUTH_GEN.fetch_add(1, Ordering::SeqCst) + 1;

    // Give any previous listener a moment to observe the new generation and drop port 43821.
    let mut listener = None;
    let mut last_err = String::new();
    for _ in 0..12 {
        match std::net::TcpListener::bind("127.0.0.1:43821") {
            Ok(l) => {
                listener = Some(l);
                break;
            }
            Err(e) => {
                last_err = e.to_string();
                tokio::time::sleep(Duration::from_millis(60)).await;
            }
        }
    }
    let listener = listener.ok_or_else(|| format!("cannot bind loopback port 43821: {last_err}"))?;
    listener
        .set_nonblocking(true)
        .map_err(|e| format!("failed to configure oauth listener: {e}"))?;

    // Open system browser to Spotify login without cmd.exe (cmd splits URLs on '&'!).
    #[cfg(windows)]
    {
        let _ = std::process::Command::new("rundll32")
            .args(["url.dll,FileProtocolHandler", &auth_url])
            .spawn();
    }
    #[cfg(target_os = "macos")]
    {
        let _ = std::process::Command::new("open").arg(&auth_url).spawn();
    }
    #[cfg(target_os = "linux")]
    {
        let _ = std::process::Command::new("xdg-open").arg(&auth_url).spawn();
    }

    #[cfg(target_os = "ios")]
    ios_browser::open(&app, auth_url.clone())?;
    let waiting = app.clone();

    // Wait for the single OAuth callback with a 3-minute timeout and cooperative cancellation.
    let answer = tokio::task::spawn_blocking(move || -> Result<String, String> {
        let _ = &waiting;
        use std::io::{ErrorKind, Read, Write};
        let deadline = Instant::now() + Duration::from_secs(180);
        let mut stream = loop {
            if OAUTH_GEN.load(Ordering::SeqCst) != my_gen {
                return Err("Spotify login cancelled".into());
            }
            if Instant::now() >= deadline {
                return Err("Spotify login timed out — please try again".into());
            }
            match listener.accept() {
                Ok((s, _)) => break s,
                Err(e) if e.kind() == ErrorKind::WouldBlock => {
                    #[cfg(target_os = "ios")]
                    if ios_browser::closed_by_user(&waiting) {
                        return Err("Spotify login cancelled".into());
                    }
                    std::thread::sleep(Duration::from_millis(50));
                }
                Err(e) => return Err(format!("accept failed: {e}")),
            }
        };
        let _ = stream.set_nonblocking(false);
        let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));
        let mut buf = [0u8; 4096];
        let n = stream.read(&mut buf).map_err(|e| format!("read failed: {e}"))?;
        let req = String::from_utf8_lossy(&buf[..n]);
        let first_line = req.lines().next().unwrap_or("");
        let path = first_line.split_whitespace().nth(1).unwrap_or("");
        let full = reqwest::Url::parse(&format!("http://127.0.0.1:43821{path}"))
            .map_err(|e| format!("parse callback failed: {e}"))?;
        let code = full.query_pairs().find(|(k, _)| k == "code").map(|(_, v)| v.into_owned());
        let err = full.query_pairs().find(|(k, _)| k == "error").map(|(_, v)| v.into_owned());

        let html = if code.is_some() {
            "<html><body style='background:#07080a;color:#f3f5f0;font-family:sans-serif;display:flex;height:100vh;align-items:center;justify-content:center;margin:0'><h2>✓ Połączono ze Spotify! Możesz zamknąć tę kartę i wrócić do Larpify.</h2></body></html>"
        } else {
            "<html><body style='background:#07080a;color:#f87171;font-family:sans-serif;display:flex;height:100vh;align-items:center;justify-content:center;margin:0'><h2>Logowanie Spotify anulowane lub nieudane.</h2></body></html>"
        };
        let resp = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            html.len(),
            html
        );
        let _ = stream.write_all(resp.as_bytes());
        let _ = stream.flush();

        if let Some(c) = code {
            Ok(c)
        } else {
            Err(err.unwrap_or_else(|| "missing authorization code".into()))
        }
    })
    .await;
    #[cfg(target_os = "ios")]
    ios_browser::close(&app);
    answer.map_err(|e| format!("oauth task failed: {e}"))?
}

/// Receives a picked file piece by piece (iOS can only hand files to the web view)
/// and writes it into app storage. Returns the file's path.
#[tauri::command]
fn write_local_chunk(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<String, String> {
    use std::io::{Seek, SeekFrom, Write};
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("expected raw bytes".into());
    };
    let header = |name: &str| request.headers().get(name).and_then(|v| v.to_str().ok()).unwrap_or("");
    let raw = header("x-name");
    let decoded: Vec<u8> = (0..raw.len() / 2).filter_map(|i| u8::from_str_radix(&raw[i * 2..i * 2 + 2], 16).ok()).collect();
    let name: String = String::from_utf8_lossy(&decoded)
        .chars()
        .map(|c| if c.is_control() || "\\/:*?\"<>|".contains(c) { '_' } else { c })
        .collect();
    let name = name.trim_start_matches('.');
    if name.is_empty() {
        return Err("invalid file name".into());
    }
    let offset: u64 = header("x-offset").parse().map_err(|_| "invalid offset")?;
    // One folder per size keeps equally named songs apart without renaming them.
    let folder: u64 = header("x-dir").parse().map_err(|_| "invalid folder")?;
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join("music").join("files").join(folder.to_string());
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join(name);
    let mut file = std::fs::OpenOptions::new().write(true).create(true).truncate(offset == 0).open(&path).map_err(|e| e.to_string())?;
    file.seek(SeekFrom::Start(offset)).map_err(|e| e.to_string())?;
    file.write_all(bytes).map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().into_owned())
}

/// "Save as" for exports where the web view ignores download links (Linux).
#[tauri::command]
async fn save_export(request: tauri::ipc::Request<'_>) -> Result<bool, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("expected raw bytes".into());
    };
    let name = request.headers().get("x-name").and_then(|v| v.to_str().ok()).unwrap_or("larpify-export");
    let name: String = name.chars().filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_')).collect();
    #[cfg(desktop)]
    if let Some(file) = rfd::AsyncFileDialog::new().set_file_name(name).save_file().await {
        file.write(bytes).await.map_err(|e| e.to_string())?;
        return Ok(true);
    }
    #[cfg(mobile)]
    let _ = (bytes, name);
    Ok(false)
}

#[tauri::command]
async fn pick_local_folder() -> Result<Option<String>, String> {
    tokio::task::spawn_blocking(local_files::pick_folder_dialog)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn pick_local_files() -> Result<Vec<String>, String> {
    tokio::task::spawn_blocking(local_files::pick_files_dialog)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn scan_local_folder(app: AppHandle, dir: String) -> Result<Vec<local_files::LocalTrackMeta>, String> {
    let cache_dir = app.path().app_cache_dir().ok().map(|d| d.join("art-cache"));
    tokio::task::spawn_blocking(move || local_files::scan_folder(&dir, cache_dir.as_deref()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn inspect_local_files(app: AppHandle, paths: Vec<String>) -> Result<Vec<local_files::LocalTrackMeta>, String> {
    let cache_dir = app.path().app_cache_dir().ok().map(|d| d.join("art-cache"));
    tokio::task::spawn_blocking(move || local_files::inspect_paths(&paths, cache_dir.as_deref()))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn read_local_lrc(audio_path: String) -> Result<Option<String>, String> {
    tokio::task::spawn_blocking(move || local_files::read_sidecar_lrc(&audio_path))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn sc_resolve(url: String) -> Result<soundcloud::ScResolveResult, String> {
    soundcloud::resolve(&CLIENT, &url).await
}

#[tauri::command]
async fn sc_search(query: String, limit: Option<u32>) -> Result<Vec<soundcloud::ScTrackDto>, String> {
    soundcloud::search_tracks(&CLIENT, &query, limit.unwrap_or(20)).await
}

#[tauri::command]
async fn sc_stream(track_id: u64) -> Result<soundcloud::ScStreamInfo, String> {
    soundcloud::resolve_stream(&CLIENT, track_id).await
}

#[tauri::command]
async fn bc_resolve(url: String) -> Result<bandcamp::BcResolveResult, String> {
    bandcamp::resolve(&CLIENT, &url).await
}

#[tauri::command]
async fn bc_search(query: String, limit: Option<u32>) -> Result<Vec<bandcamp::BcSearchHit>, String> {
    bandcamp::search(&CLIENT, &query, limit.unwrap_or(20)).await
}

#[tauri::command]
async fn bc_stream(page_url: String, track_id: Option<String>) -> Result<String, String> {
    bandcamp::resolve_stream(&CLIENT, &page_url, track_id.as_deref()).await
}

/// Without the "playback" audio category iOS silences the app as soon as it
/// leaves the screen (and whenever the ring switch is muted).
#[cfg(target_os = "ios")]
fn allow_background_audio() {
    use objc2::runtime::AnyObject;
    use objc2::{class, msg_send};
    use objc2_foundation::NSString;

    #[link(name = "AVFoundation", kind = "framework")]
    extern "C" {
        static AVAudioSessionCategoryPlayback: &'static NSString;
    }

    // SAFETY: documented AVAudioSession calls, made on the main thread.
    unsafe {
        let session: *mut AnyObject = msg_send![class!(AVAudioSession), sharedInstance];
        let ok: bool = msg_send![session, setCategory: AVAudioSessionCategoryPlayback, error: std::ptr::null_mut::<*mut AnyObject>()];
        if !ok {
            log::warn!("could not set the playback audio session category");
        }
        let _: bool = msg_send![session, setActive: true, error: std::ptr::null_mut::<*mut AnyObject>()];
    }
}

/// Re-activates the iOS playback audio session when playback starts or resumes
/// (for example after a phone call, Siri, or another app interrupted audio).
#[tauri::command]
fn activate_background_audio(app: AppHandle) {
    #[cfg(target_os = "ios")]
    {
        let _ = app.run_on_main_thread(allow_background_audio);
    }
    #[cfg(not(target_os = "ios"))]
    {
        let _ = app;
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(desktop)]
    let Some(show_event) = single_instance::acquire() else {
        return;
    };

    let builder = tauri::Builder::default();
    // The equalizer for YouTube has to run inside YouTube's own frame.
    #[cfg(windows)]
    let builder = builder.plugin(
        tauri::plugin::Builder::<tauri::Wry>::new("youtube-eq")
            .js_init_script_on_all_frames(include_str!("yt_eq.js"))
            .build(),
    );
    #[cfg(any(target_os = "ios", target_os = "linux", windows))]
    let builder = builder.plugin(tauri_plugin_opener::init());
    let builder = builder
        .invoke_handler(tauri::generate_handler![
            yt_fetch,
            yt_audio_stream,
            set_close_to_tray,
            set_tray_tooltip,
            set_global_shortcuts,
            set_global_hotkey,
            set_multitap_hotkey,
            brand_audio_session,
            activate_background_audio,
            set_smtc_state,
            get_autostart,
            set_autostart,
            set_discord_presence,
            download_and_install_update,
            spotify_oauth_listen,
            pick_local_folder,
            pick_local_files,
            scan_local_folder,
            inspect_local_files,
            read_local_lrc,
            sc_resolve,
            sc_search,
            sc_stream,
            bc_resolve,
            bc_search,
            bc_stream,
            write_local_chunk,
            open_youtube_login,
            save_export,
            pc_sync::sync_serve,
            pc_sync::sync_stop,
            pc_sync::sync_get,
            pc_sync::sync_find,
            pc_sync::sync_download
        ])
        .setup(move |app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            #[cfg(desktop)]
            build_tray(app)?;
            smtc::init(app.handle());
            audio_session::start();
            #[cfg(target_os = "ios")]
            allow_background_audio();
            hotkeys::start(app.handle().clone());
            #[cfg(desktop)]
            single_instance::watch(show_event, app.handle().clone());
            Ok(())
        });

    // Tray, close-to-tray and memory trimming only exist for desktop windows.
    #[cfg(desktop)]
    let builder = builder.on_window_event(|window, event| {
            match event {
                WindowEvent::CloseRequested { api, .. } => {
                    if window.label() == "main" && CLOSE_TO_TRAY.load(Ordering::Relaxed) {
                        api.prevent_close();
                        let _ = window.hide();
                        let _ = window.app_handle().emit("tray-hidden", true);
                        std::thread::spawn(|| {
                            std::thread::sleep(Duration::from_millis(1500));
                            trim_working_set();
                        });
                    }
                }
                WindowEvent::Resized(_) => {
                    if window.label() == "main" && window.is_minimized().unwrap_or(false) {
                        trim_working_set();
                    }
                }
                WindowEvent::Focused(false) => {
                    if window.label() == "main" {
                        static LAST_TRIM_SECS: AtomicU64 = AtomicU64::new(0);
                        let now_secs = std::time::SystemTime::now()
                            .duration_since(std::time::UNIX_EPOCH)
                            .map(|d| d.as_secs())
                            .unwrap_or(0);
                        let prev = LAST_TRIM_SECS.load(Ordering::Relaxed);
                        if now_secs.saturating_sub(prev) >= 30
                            && LAST_TRIM_SECS
                                .compare_exchange(prev, now_secs, Ordering::Relaxed, Ordering::Relaxed)
                                .is_ok()
                        {
                            std::thread::spawn(|| {
                                std::thread::sleep(Duration::from_millis(600));
                                trim_working_set();
                            });
                        }
                    }
                }
                _ => {}
            }
        });

    builder
        .run(tauri::generate_context!())
        .expect("error while running Larpify");
}

#[cfg(test)]
mod tests {
    use super::validate;

    #[test]
    fn only_metadata_hosts_are_allowed() {
        assert!(validate("https://music.youtube.com/youtubei/v1/search?prettyPrint=false").is_ok());
        assert!(validate("https://www.youtube.com/sw.js_data").is_ok());
        assert!(validate("http://music.youtube.com/").is_err());
        assert!(validate("https://rr1---sn-abc.googlevideo.com/videoplayback").is_err());
        assert!(validate("https://evil.example/?u=music.youtube.com").is_err());
    }
}
