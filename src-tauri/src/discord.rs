//! Minimal, zero-dependency Discord Rich Presence IPC client.
//! Connects to local Discord IPC (`\\.\pipe\discord-ipc-0..9` on Windows,
//! Unix socket on macOS/Linux) and updates Listening activity.

use serde_json::json;
use std::io::{Read, Write};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

// Public Discord application ID for Larpify Rich Presence.
const DISCORD_CLIENT_ID: &str = "1315000000000000000";

static IPC: Mutex<Option<IpcStream>> = Mutex::new(None);

#[cfg(windows)]
type IpcStream = std::fs::File;

#[cfg(unix)]
type IpcStream = std::os::unix::net::UnixStream;

fn connect_ipc() -> Option<IpcStream> {
    #[cfg(windows)]
    {
        use std::fs::OpenOptions;
        for i in 0..10 {
            let path = format!(r"\\.\pipe\discord-ipc-{i}");
            if let Ok(mut f) = OpenOptions::new().read(true).write(true).open(&path) {
                let handshake = json!({ "v": 1, "client_id": DISCORD_CLIENT_ID });
                if write_frame(&mut f, 0, &handshake.to_string()).is_ok() {
                    let _ = read_frame(&mut f);
                    return Some(f);
                }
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
                if let Ok(mut s) = UnixStream::connect(&path) {
                    let handshake = json!({ "v": 1, "client_id": DISCORD_CLIENT_ID });
                    if write_frame(&mut s, 0, &handshake.to_string()).is_ok() {
                        let _ = read_frame(&mut s);
                        return Some(s);
                    }
                }
            }
        }
        None
    }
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

pub fn set_presence(details: Option<String>, state: Option<String>, duration_sec: u64) {
    let pid = std::process::id();
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);

    let activity = details.map(|d| {
        let mut act = json!({
            "type": 2, // Listening
            "details": d.chars().take(128).collect::<String>(),
            "state": state.unwrap_or_else(|| "Larpify".into()).chars().take(128).collect::<String>(),
        });
        if duration_sec > 0 && now > 0 {
            act["timestamps"] = json!({ "start": now, "end": now + duration_sec });
        }
        act
    });

    let frame = json!({
        "cmd": "SET_ACTIVITY",
        "args": {
            "pid": pid,
            "activity": activity,
        },
        "nonce": format!("larpify-{now}"),
    })
    .to_string();

    let Ok(mut guard) = IPC.lock() else { return };
    if guard.is_none() {
        *guard = connect_ipc();
    }
    if let Some(stream) = guard.as_mut() {
        if write_frame(stream, 1, &frame).is_err() {
            // Reconnect once if Discord restarted.
            *guard = connect_ipc();
            if let Some(s) = guard.as_mut() {
                let _ = write_frame(s, 1, &frame);
            }
        }
    }
}
