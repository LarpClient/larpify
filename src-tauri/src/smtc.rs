//! Native Windows System Media Transport Controls (SMTC) owned directly by `larpify.exe`.
//!
//! Because WebView2's built-in `HardwareMediaKeyHandling` publishes SMTC under
//! `msedgewebview2.exe`, disabling it in Chromium and publishing SMTC directly from
//! `larpify.exe`'s main HWND guarantees Windows 11 Media Flyout, Windhawk Dynamic Island,
//! ModernFlyouts, and hardware media keys all display **"Larpify"** with Larpify's icon.

use serde::Deserialize;

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SmtcPayload {
    pub title: Option<String>,
    pub artist: Option<String>,
    pub album: Option<String>,
    pub cover_url: Option<String>,
    pub duration_sec: Option<f64>,
    pub position_sec: Option<f64>,
    /// `"playing" | "paused" | "stopped"`
    pub status: String,
}

#[cfg(windows)]
mod win {
    use super::SmtcPayload;
    use souvlaki::{
        MediaControlEvent, MediaControls, MediaMetadata, MediaPlayback, MediaPosition,
        PlatformConfig, SeekDirection,
    };
    use std::sync::{Mutex, OnceLock};
    use std::time::Duration;
    use tauri::{AppHandle, Emitter, Manager};

    struct SmtcHandle {
        controls: MediaControls,
        last_meta_key: String,
    }

    // `MediaControls` holds a WinRT SMTC pointer bound to the main window HWND;
    // guarding all access behind a Mutex keeps calls serialized and safe.
    unsafe impl Send for SmtcHandle {}

    static SMTC: OnceLock<Mutex<SmtcHandle>> = OnceLock::new();

    pub fn init(app: &AppHandle) {
        if SMTC.get().is_some() {
            return;
        }
        let Some(window) = app.get_webview_window("main") else {
            return;
        };
        let Ok(hwnd) = window.hwnd() else {
            return;
        };

        let config = PlatformConfig {
            dbus_name: "larpify",
            display_name: "Larpify",
            hwnd: Some(hwnd.0 as *mut core::ffi::c_void),
        };

        let mut controls = match MediaControls::new(config) {
            Ok(c) => c,
            Err(err) => {
                log::warn!("smtc: MediaControls::new failed: {err:?}");
                return;
            }
        };

        let handle = app.clone();
        if let Err(err) = controls.attach(move |event: MediaControlEvent| match event {
            MediaControlEvent::Play => {
                let _ = handle.emit("smtc-action", "play");
            }
            MediaControlEvent::Pause => {
                let _ = handle.emit("smtc-action", "pause");
            }
            MediaControlEvent::Toggle => {
                let _ = handle.emit("smtc-action", "toggle");
            }
            MediaControlEvent::Next => {
                let _ = handle.emit("smtc-action", "next");
            }
            MediaControlEvent::Previous => {
                let _ = handle.emit("smtc-action", "prev");
            }
            MediaControlEvent::Stop => {
                let _ = handle.emit("smtc-action", "pause");
            }
            MediaControlEvent::SetPosition(MediaPosition(dur)) => {
                let _ = handle.emit("smtc-seek", dur.as_secs_f64());
            }
            MediaControlEvent::SeekBy(dir, dur) => {
                let delta = match dir {
                    SeekDirection::Forward => dur.as_secs_f64(),
                    SeekDirection::Backward => -dur.as_secs_f64(),
                };
                let _ = handle.emit("smtc-seek-by", delta);
            }
            _ => {}
        }) {
            log::warn!("smtc: attach failed: {err:?}");
            return;
        }

        let _ = SMTC.set(Mutex::new(SmtcHandle {
            controls,
            last_meta_key: String::new(),
        }));
    }

    pub fn update(payload: SmtcPayload) {
        let Some(lock) = SMTC.get() else {
            return;
        };
        let Ok(mut state) = lock.lock() else {
            return;
        };

        if payload.status == "stopped" || payload.title.is_none() {
            let _ = state.controls.set_playback(MediaPlayback::Stopped);
            return;
        }

        let title = payload.title.as_deref();
        let artist = payload.artist.as_deref();
        let album = payload.album.as_deref();
        let cover_url = payload
            .cover_url
            .as_deref()
            .filter(|u| u.starts_with("http://") || u.starts_with("https://"));
        let duration = payload
            .duration_sec
            .filter(|&d| d.is_finite() && d > 0.0)
            .map(Duration::from_secs_f64);

        let meta_key = format!(
            "{}|{}|{}|{}|{}",
            title.unwrap_or(""),
            artist.unwrap_or(""),
            album.unwrap_or(""),
            cover_url.unwrap_or(""),
            duration.map(|d| d.as_secs()).unwrap_or(0)
        );
        if meta_key != state.last_meta_key {
            state.last_meta_key = meta_key;
            let _ = state.controls.set_metadata(MediaMetadata {
                title,
                artist,
                album,
                cover_url,
                duration,
            });
        }

        let progress = payload
            .position_sec
            .filter(|&p| p.is_finite() && p >= 0.0)
            .map(|p| MediaPosition(Duration::from_secs_f64(p)));

        let pb = if payload.status == "playing" {
            MediaPlayback::Playing { progress }
        } else {
            MediaPlayback::Paused { progress }
        };
        let _ = state.controls.set_playback(pb);
    }
}

#[cfg(windows)]
pub use win::{init, update};

#[cfg(not(windows))]
pub fn init(_app: &tauri::AppHandle) {}

#[cfg(not(windows))]
pub fn update(_payload: SmtcPayload) {}
