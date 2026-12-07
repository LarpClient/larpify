//! Larpify desktop shell. App logic lives in the web frontend; the Rust side
//! provides a native window and `yt_fetch`, a tiny HTTP client restricted to
//! YouTube *metadata* hosts (browsers block these via CORS). Media playback
//! always goes through the official YouTube IFrame player — media hosts such
//! as googlevideo.com are deliberately not allowed.

mod discord;
mod hotkeys;
mod local_files;

use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::LazyLock;
use tauri::menu::{MenuBuilder, MenuItemBuilder, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, WindowEvent};
use std::time::Duration;

const ALLOWED_HOSTS: [&str; 3] = ["www.youtube.com", "music.youtube.com", "youtubei.googleapis.com"];
const UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const MAX_BODY: usize = 512 * 1024;

static CLIENT: LazyLock<reqwest::Client> = LazyLock::new(|| {
    reqwest::Client::builder()
        .user_agent(UA)
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(30))
        .pool_max_idle_per_host(2)
        .pool_idle_timeout(Duration::from_secs(30))
        .build()
        .expect("failed to build HTTP client")
});

/// Ask Windows to trim unused pages from this process's working set when hidden to tray.
#[cfg(windows)]
fn trim_working_set() {
    extern "system" {
        fn GetCurrentProcess() -> isize;
        fn SetProcessWorkingSetSize(process: isize, min: usize, max: usize) -> i32;
    }
    unsafe {
        let _ = SetProcessWorkingSetSize(GetCurrentProcess(), usize::MAX, usize::MAX);
    }
}

#[cfg(not(windows))]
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

/// When true, closing the main window hides it to the tray instead of quitting.
static CLOSE_TO_TRAY: AtomicBool = AtomicBool::new(false);

#[tauri::command]
fn set_close_to_tray(enabled: bool) {
    CLOSE_TO_TRAY.store(enabled, Ordering::Relaxed);
}

#[tauri::command]
fn set_tray_tooltip(app: AppHandle, text: String) {
    if let Some(tray) = app.tray_by_id("main") {
        let _ = tray.set_tooltip(Some(text.chars().take(120).collect::<String>()));
    }
}

#[tauri::command]
fn set_global_shortcuts(enabled: bool) {
    hotkeys::set_enabled(enabled);
}

#[tauri::command]
fn set_multitap_hotkey(mods: u32, vk: u32) {
    hotkeys::set_multitap_hotkey(mods, vk);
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
async fn download_and_install_update(app: AppHandle, url: String, filename: String) -> Result<(), String> {
    use std::io::Write;
    let parsed = validate_update_url(&url)?;
    let safe_name: String = filename
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
        .collect();
    if safe_name.is_empty() || (!safe_name.ends_with(".exe") && !safe_name.ends_with(".msi")) {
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
    let dest = std::env::temp_dir().join(&safe_name);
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
    #[cfg(not(windows))]
    {
        let _ = dest;
    }

    app.exit(0);
    Ok(())
}

fn show_main(app: &AppHandle) {
    let _ = app.emit("tray-hidden", false);
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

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

#[tauri::command]
async fn spotify_oauth_listen(auth_url: String) -> Result<String, String> {
    let parsed = reqwest::Url::parse(&auth_url).map_err(|e| format!("invalid url: {e}"))?;
    if parsed.scheme() != "https" || parsed.host_str() != Some("accounts.spotify.com") {
        return Err("invalid spotify auth url".into());
    }

    let listener = std::net::TcpListener::bind("127.0.0.1:43821")
        .map_err(|e| format!("cannot bind loopback port 43821: {e}"))?;
    listener.set_nonblocking(false).ok();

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

    // Wait for the single OAuth callback in a blocking thread so we don't stall tokio.
    tokio::task::spawn_blocking(move || -> Result<String, String> {
        use std::io::{Read, Write};
        let (mut stream, _) = listener.accept().map_err(|e| format!("accept failed: {e}"))?;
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
    .await
    .map_err(|e| format!("oauth task failed: {e}"))?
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
async fn scan_local_folder(dir: String) -> Result<Vec<local_files::LocalTrackMeta>, String> {
    tokio::task::spawn_blocking(move || local_files::scan_folder(&dir))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn inspect_local_files(paths: Vec<String>) -> Result<Vec<local_files::LocalTrackMeta>, String> {
    tokio::task::spawn_blocking(move || local_files::inspect_paths(&paths))
        .await
        .map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            yt_fetch,
            set_close_to_tray,
            set_tray_tooltip,
            set_global_shortcuts,
            set_multitap_hotkey,
            set_discord_presence,
            download_and_install_update,
            spotify_oauth_listen,
            pick_local_folder,
            pick_local_files,
            scan_local_folder,
            inspect_local_files
        ])
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            build_tray(app)?;
            hotkeys::start(app.handle().clone());
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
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
        })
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
