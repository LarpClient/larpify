//! One-off LAN transfer from the desktop app to the phone.
//!
//! The desktop serves a read-only HTTP endpoint while the user keeps sharing on.
//! The frontend encrypts the library with a key derived from the pairing code,
//! so settings and API keys are never readable on the network. Every request
//! needs a token derived from the same code, and only the listed files exist.

use std::io::{BufRead, BufReader, Write};
use std::net::{Ipv4Addr, SocketAddrV4, TcpListener, TcpStream, UdpSocket};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

const PORT: u16 = 43822;
const LIFETIME: Duration = Duration::from_secs(60 * 60);
/// Bumping this ends the running server.
static GENERATION: AtomicU64 = AtomicU64::new(0);

struct Share {
    token: String,
    library: String,
    files: Vec<String>,
}

fn lan_address() -> Option<String> {
    // Connecting a UDP socket sends nothing; it only picks the outgoing interface.
    let socket = UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect("8.8.8.8:80").ok()?;
    Some(socket.local_addr().ok()?.ip().to_string())
}

fn respond(stream: &mut TcpStream, status: &str, length: u64) -> std::io::Result<()> {
    write!(stream, "HTTP/1.1 {status}\r\nContent-Length: {length}\r\nConnection: close\r\n\r\n")
}

fn handle(mut stream: TcpStream, share: &Share) -> std::io::Result<()> {
    stream.set_nonblocking(false)?;
    stream.set_read_timeout(Some(Duration::from_secs(10)))?;
    let mut line = String::new();
    BufReader::new(std::io::Read::take(&stream, 2048)).read_line(&mut line)?;
    let path = line.split_whitespace().nth(1).unwrap_or("");
    let mut parts = path.trim_start_matches('/').split('/');
    if parts.next() != Some(share.token.as_str()) {
        return respond(&mut stream, "403 Forbidden", 0);
    }
    let kind = parts.next().unwrap_or("");
    let index: Option<usize> = parts.next().and_then(|v| v.parse().ok());
    if kind == "library" {
        respond(&mut stream, "200 OK", share.library.len() as u64)?;
        return stream.write_all(share.library.as_bytes());
    }
    let file = index.and_then(|i| share.files.get(i)).map(PathBuf::from).and_then(|p| match kind {
        "file" => Some(p),
        "lrc" => Some(p.with_extension("lrc")),
        _ => None,
    });
    match file.and_then(|p| std::fs::File::open(p).ok()) {
        Some(mut f) => {
            respond(&mut stream, "200 OK", f.metadata()?.len())?;
            std::io::copy(&mut f, &mut stream)?;
            Ok(())
        }
        None => respond(&mut stream, "404 Not Found", 0),
    }
}

#[tauri::command]
pub fn sync_serve(token: String, library: String, files: Vec<String>) -> Result<String, String> {
    if cfg!(mobile) {
        return Err("sharing is only available on desktop".into());
    }
    if token.len() < 32 {
        return Err("invalid token".into());
    }
    let address = lan_address().ok_or("no local network connection")?;
    let generation = GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
    // A previous server needs a moment to release the port.
    let mut listener = None;
    for _ in 0..20 {
        if let Ok(l) = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::UNSPECIFIED, PORT)) {
            listener = Some(l);
            break;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    let listener = listener.ok_or_else(|| format!("port {PORT} is busy"))?;
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    let share = Arc::new(Share { token, library, files });
    std::thread::spawn(move || {
        let started = Instant::now();
        while GENERATION.load(Ordering::SeqCst) == generation && started.elapsed() < LIFETIME {
            match listener.accept() {
                Ok((stream, _)) => {
                    let share = share.clone();
                    std::thread::spawn(move || {
                        let _ = handle(stream, &share);
                    });
                }
                Err(_) => std::thread::sleep(Duration::from_millis(50)),
            }
        }
    });
    Ok(address)
}

#[tauri::command]
pub fn sync_stop() {
    GENERATION.fetch_add(1, Ordering::SeqCst);
}

/// Only plain private-network addresses are accepted as the computer to copy from.
fn url_for(host: &str, token: &str, tail: &str) -> Result<String, String> {
    let ip: Ipv4Addr = host.trim().parse().map_err(|_| "invalid address")?;
    if !(ip.is_private() || ip.is_link_local()) {
        return Err("address must be on the local network".into());
    }
    if !token.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err("invalid token".into());
    }
    Ok(format!("http://{ip}:{PORT}/{token}/{tail}"))
}

async fn fetch(url: String) -> Result<reqwest::Response, String> {
    let res = crate::CLIENT
        .get(url)
        .timeout(Duration::from_secs(30 * 60))
        .send()
        .await
        .map_err(|e| format!("cannot reach the computer: {}", e.without_url()))?;
    if !res.status().is_success() {
        return Err(format!("computer returned HTTP {}", res.status().as_u16()));
    }
    Ok(res)
}

/// "Some(true)" the code was accepted, "Some(false)" a Larpify answered but refused it.
async fn probe(ip: Ipv4Addr, token: &str, wait: Duration) -> Option<bool> {
    // Any answer counts, so this also finds computers running older versions.
    let url = format!("http://{ip}:{PORT}/{token}/ping");
    let res = crate::CLIENT.get(url).timeout(wait).send().await.ok()?;
    Some(res.status().as_u16() != 403)
}

/// Returns the address of the computer that accepts this code: the typed one if
/// it answers, otherwise whichever one on the phone's own network does.
#[tauri::command]
pub async fn sync_find(host: String, token: String) -> Result<String, String> {
    if !token.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err("invalid token".into());
    }
    let mut refused = false;
    if let Ok(ip) = host.trim().parse::<Ipv4Addr>() {
        if ip.is_private() || ip.is_link_local() {
            match probe(ip, &token, Duration::from_secs(4)).await {
                Some(true) => return Ok(ip.to_string()),
                Some(false) => return Err("wrong-code".into()),
                None => {}
            }
        }
    }
    let own: Ipv4Addr = lan_address().and_then(|a| a.parse().ok()).ok_or("no-network")?;
    if !(own.is_private() || own.is_link_local()) {
        return Err("no-network".into());
    }
    let [a, b, c, mine] = own.octets();
    let hosts: Vec<u8> = (1..=254).filter(|d| *d != mine).collect();
    // Small batches: iOS allows an app only a few hundred open sockets.
    for batch in hosts.chunks(48) {
        let tasks: Vec<_> = batch
            .iter()
            .map(|d| {
                let ip = Ipv4Addr::new(a, b, c, *d);
                let token = token.clone();
                tauri::async_runtime::spawn(async move { (ip, probe(ip, &token, Duration::from_millis(1200)).await) })
            })
            .collect();
        for task in tasks {
            match task.await {
                Ok((ip, Some(true))) => return Ok(ip.to_string()),
                Ok((_, Some(false))) => refused = true,
                _ => {}
            }
        }
    }
    Err(if refused { "wrong-code" } else { "not-found" }.into())
}

#[tauri::command]
pub async fn sync_get(host: String, token: String) -> Result<String, String> {
    fetch(url_for(&host, &token, "library")?).await?.text().await.map_err(|e| e.to_string())
}

/// Streams one shared file into app storage and returns its path.
#[tauri::command]
pub async fn sync_download(app: AppHandle, host: String, token: String, index: u32, name: String, lrc: bool) -> Result<String, String> {
    let safe: String = name
        .chars()
        .map(|c| if c.is_control() || "\\/:*?\"<>|".contains(c) { '_' } else { c })
        .collect();
    let (stem, ext) = safe.rsplit_once('.').unwrap_or((safe.as_str(), "bin"));
    let stem: String = stem.chars().take(60).collect();
    let ext = if lrc { "lrc" } else { ext };
    // The name hash keeps files apart even if the order on the computer changes.
    let hash = name.bytes().fold(0xcbf29ce484222325u64, |h, b| (h ^ b as u64).wrapping_mul(0x100000001b3));
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join("music").join("pc");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let dest = dir.join(format!("{stem}-{hash:016x}.{ext}"));

    let kind = if lrc { "lrc" } else { "file" };
    let mut res = fetch(url_for(&host, &token, &format!("{kind}/{index}"))?).await?;
    let size = res.content_length();
    if size.is_some() && std::fs::metadata(&dest).ok().map(|m| m.len()) == size {
        return Ok(dest.to_string_lossy().into_owned());
    }
    let part = dest.with_extension("part");
    let mut file = std::fs::File::create(&part).map_err(|e| e.to_string())?;
    while let Some(chunk) = res.chunk().await.map_err(|e| e.to_string())? {
        file.write_all(&chunk).map_err(|e| e.to_string())?;
    }
    drop(file);
    std::fs::rename(&part, &dest).map_err(|e| e.to_string())?;
    Ok(dest.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;

    #[test]
    fn serves_only_listed_files_to_the_token_holder() {
        let dir = std::env::temp_dir().join("larpify-sync-test");
        std::fs::create_dir_all(&dir).unwrap();
        let song = dir.join("song.mp3");
        std::fs::write(&song, b"audio").unwrap();
        std::fs::write(song.with_extension("lrc"), b"words").unwrap();
        let token = "ab".repeat(16);
        sync_serve(token.clone(), "secret".into(), vec![song.to_string_lossy().into_owned()]).unwrap();

        let get = |path: String| {
            let mut s = TcpStream::connect(("127.0.0.1", PORT)).unwrap();
            write!(s, "GET {path} HTTP/1.1\r\n\r\n").unwrap();
            let mut out = String::new();
            let _ = s.read_to_string(&mut out);
            out
        };
        assert!(get(format!("/{token}/library")).ends_with("secret"));
        assert!(get(format!("/{token}/file/0")).ends_with("audio"));
        assert!(get(format!("/{token}/lrc/0")).ends_with("words"));
        assert!(get(format!("/{token}/file/1")).starts_with("HTTP/1.1 404"));
        assert!(get("/wrong/library".into()).starts_with("HTTP/1.1 403"));
        if let Some(own) = lan_address() {
            let find = |t: &str| tauri::async_runtime::block_on(sync_find(own.clone(), t.into()));
            assert_eq!(find(&token), Ok(own.clone()));
            assert_eq!(find(&"cd".repeat(16)), Err("wrong-code".into()));
        }
        sync_stop();

        assert!(url_for("192.168.1.5", &token, "library").is_ok());
        assert!(url_for("8.8.8.8", &token, "library").is_err());
        assert!(url_for("evil.example", &token, "library").is_err());
    }
}
