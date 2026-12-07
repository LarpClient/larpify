//! Zero-dependency Discord Rich Presence IPC client.
//! Connects to local Discord IPC (`\\.\pipe\discord-ipc-0..9` on Windows,
//! Unix socket on macOS/Linux) and updates Listening activity (`type: 2`)
//! with album artwork, live progress bar timestamps, and clickable buttons.

use serde::Deserialize;
use serde_json::{json, Value};
use std::io::{Read, Write};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

const DEFAULT_DISCORD_CLIENT_ID: &str = "1579568640817238017";

#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PresencePayload {
    #[serde(default)]
    pub client_id: String,
    pub details: Option<String>,
    pub state: Option<String>,
    pub album: Option<String>,
    pub artwork_url: Option<String>,
    #[serde(default)]
    pub position_sec: u64,
    #[serde(default)]
    pub duration_sec: u64,
    pub track_url: Option<String>,
    pub track_button_label: Option<String>,
}

struct IpcConn {
    stream: IpcStream,
    client_id: String,
}

static IPC: Mutex<Option<IpcConn>> = Mutex::new(None);

#[cfg(windows)]
type IpcStream = std::fs::File;

#[cfg(unix)]
type IpcStream = std::os::unix::net::UnixStream;

fn open_raw_pipe() -> Option<IpcStream> {
    #[cfg(windows)]
    {
        use std::fs::OpenOptions;
        for i in 0..10 {
            let path = format!(r"\\.\pipe\discord-ipc-{i}");
            if let Ok(f) = OpenOptions::new().read(true).write(true).open(&path) {
                return Some(f);
            }
        }
        None
    }
    #[cfg(unix)]
    {
        use std::os::unix::net::UnixStream;
        let dirs = [
            std::env::var("XDG_RUNTIME_DIR").ok(),
            std::env::var("TMPDIR").ok(),
            Some("/tmp".to_string()),
        ];
        for dir in dirs.into_iter().flatten() {
            for i in 0..10 {
                let path = format!("{dir}/discord-ipc-{i}");
                if let Ok(s) = UnixStream::connect(&path) {
                    return Some(s);
                }
            }
        }
        None
    }
}

fn connect_ipc(client_id: &str) -> Result<IpcConn, String> {
    let mut stream = open_raw_pipe().ok_or_else(|| "Discord desktop app is not running".to_string())?;
    let handshake = json!({ "v": 1, "client_id": client_id });
    write_frame(&mut stream, 0, &handshake.to_string()).map_err(|e| format!("IPC write failed: {e}"))?;
    let resp = read_frame(&mut stream).map_err(|e| format!("IPC handshake failed: {e}"))?;
    if let Ok(v) = serde_json::from_slice::<Value>(&resp) {
        if v.get("evt").and_then(|e| e.as_str()) == Some("ERROR") {
            let msg = v
                .pointer("/data/message")
                .and_then(|m| m.as_str())
                .unwrap_or("Invalid Discord Application ID");
            return Err(msg.to_string());
        }
    }
    Ok(IpcConn {
        stream,
        client_id: client_id.to_string(),
    })
}

fn write_frame<W: Write>(w: &mut W, opcode: u32, payload: &str) -> std::io::Result<()> {
    let bytes = payload.as_bytes();
    let mut header = [0u8; 8];
    header[0..4].copy_from_slice(&opcode.to_le_bytes());
    header[4..8].copy_from_slice(&(bytes.len() as u32).to_le_bytes());
    w.write_all(&header)?;
    w.write_all(bytes)?;
    w.flush()
}

fn read_frame<R: Read>(r: &mut R) -> std::io::Result<Vec<u8>> {
    let mut header = [0u8; 8];
    r.read_exact(&mut header)?;
    let len = u32::from_le_bytes([header[4], header[5], header[6], header[7]]) as usize;
    if len > 64 * 1024 {
        return Ok(Vec::new());
    }
    let mut buf = vec![0u8; len];
    r.read_exact(&mut buf)?;
    Ok(buf)
}

fn clamp_rpc_text(s: &str, max_chars: usize) -> String {
    let trimmed: String = s.trim().chars().take(max_chars).collect();
    if trimmed.chars().count() < 2 {
        format!("{trimmed} ")
    } else {
        trimmed
    }
}

pub fn set_presence(p: PresencePayload) -> Result<String, String> {
    let raw_id = p.client_id.trim();
    let client_id = if raw_id.is_empty() {
        DEFAULT_DISCORD_CLIENT_ID.to_string()
    } else {
        raw_id.to_string()
    };
    if client_id.len() < 15 || !client_id.chars().all(|c| c.is_ascii_digit()) {
        // Clear any existing connection if client_id was removed.
        if let Ok(mut guard) = IPC.lock() {
            *guard = None;
        }
        return Err("missing_client_id".to_string());
    }

    let pid = std::process::id();
    let now_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);

    let activity = p.details.as_deref().filter(|s| !s.trim().is_empty()).map(|d| {
        let state_str = p
            .state
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or("Larpify");

        let mut act = json!({
            "type": 2, // Listening
            "details": clamp_rpc_text(d, 128),
            "state": clamp_rpc_text(state_str, 128),
        });

        if p.duration_sec > 0 && now_ms > 0 {
            let pos_ms = p.position_sec.min(p.duration_sec).saturating_mul(1000);
            let dur_ms = p.duration_sec.saturating_mul(1000);
            let start_ms = now_ms.saturating_sub(pos_ms);
            act["timestamps"] = json!({
                "start": start_ms,
                "end": start_ms.saturating_add(dur_ms),
            });
        }

        if let Some(art) = p.artwork_url.as_deref() {
            let art = art.trim();
            if (art.starts_with("https://") || art.starts_with("http://")) && art.len() <= 256 {
                let mut assets = json!({
                    "large_image": art,
                });
                if let Some(alb) = p.album.as_deref().filter(|s| !s.trim().is_empty()) {
                    assets["large_text"] = json!(clamp_rpc_text(alb, 128));
                } else {
                    assets["large_text"] = json!(clamp_rpc_text(d, 128));
                }
                act["assets"] = assets;
            }
        }

        let mut buttons = Vec::new();
        if let Some(url) = p.track_url.as_deref() {
            let url = url.trim();
            if (url.starts_with("https://") || url.starts_with("http://")) && url.len() <= 512 {
                let label = p
                    .track_button_label
                    .as_deref()
                    .filter(|s| !s.trim().is_empty())
                    .unwrap_or("Listen");
                buttons.push(json!({
                    "label": clamp_rpc_text(label, 32),
                    "url": url,
                }));
            }
        }
        buttons.push(json!({
            "label": "Larpify",
            "url": "https://larpclient.github.io/larpify/",
        }));
        act["buttons"] = Value::Array(buttons);

        act
    });

    let frame = json!({
        "cmd": "SET_ACTIVITY",
        "args": {
            "pid": pid,
            "activity": activity,
        },
        "nonce": format!("larpify-{now_ms}"),
    })
    .to_string();

    let mut guard = IPC.lock().map_err(|_| "IPC lock poisoned".to_string())?;
    let need_reconnect = match guard.as_ref() {
        Some(conn) => conn.client_id != client_id,
        None => true,
    };
    if need_reconnect {
        *guard = Some(connect_ipc(&client_id)?);
    }

    let send_once = |conn: &mut IpcConn| -> Result<(), String> {
        write_frame(&mut conn.stream, 1, &frame).map_err(|e| format!("IPC write failed: {e}"))?;
        let resp = read_frame(&mut conn.stream).map_err(|e| format!("IPC read failed: {e}"))?;
        if let Ok(v) = serde_json::from_slice::<Value>(&resp) {
            if v.get("evt").and_then(|e| e.as_str()) == Some("ERROR") {
                let msg = v
                    .pointer("/data/message")
                    .and_then(|m| m.as_str())
                    .unwrap_or("Discord rejected activity");
                return Err(msg.to_string());
            }
        }
        Ok(())
    };

    if let Some(conn) = guard.as_mut() {
        if let Err(_first_err) = send_once(conn) {
            // Reconnect once if Discord restarted or pipe was broken.
            *guard = Some(connect_ipc(&client_id)?);
            if let Some(conn2) = guard.as_mut() {
                send_once(conn2)?;
            }
        }
    }

    Ok("connected".to_string())
}
