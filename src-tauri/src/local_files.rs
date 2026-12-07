//! Local audio file scanner & metadata reader (zero external crates).
//! Supports full lossless FLAC (parses STREAMINFO + VORBIS_COMMENT for exact
//! duration, sample rate, bit depth, title, artist, album), WAV, MP3 (ID3v2),
//! OGG, OPUS, M4A, AAC.

use serde::Serialize;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

const AUDIO_EXTS: &[&str] = &["flac", "wav", "mp3", "ogg", "opus", "m4a", "aac", "aiff", "webm"];

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct LocalTrackMeta {
    pub path: String,
    pub title: String,
    pub artist: String,
    pub album: Option<String>,
    pub duration_sec: Option<u32>,
    pub format: String,
    pub sample_rate: Option<u32>,
    pub bit_depth: Option<u8>,
    pub size_bytes: u64,
}

fn is_audio_file(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| AUDIO_EXTS.contains(&e.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

fn fallback_from_filename(path: &Path) -> (String, String) {
    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Unknown")
        .trim();
    // Strip leading track numbers like "01 - " or "01. "
    let cleaned = stem
        .trim_start_matches(|c: char| c.is_ascii_digit() || c == '.' || c == ' ')
        .trim_start_matches('-')
        .trim();
    let base = if cleaned.is_empty() { stem } else { cleaned };
    if let Some((a, t)) = base.split_once(" - ") {
        (t.trim().to_string(), a.trim().to_string())
    } else {
        (base.to_string(), "Local File".to_string())
    }
}

struct ParsedMeta {
    title: Option<String>,
    artist: Option<String>,
    album: Option<String>,
    duration_sec: Option<u32>,
    sample_rate: Option<u32>,
    bit_depth: Option<u8>,
}

/// Parses native FLAC STREAMINFO (sample rate, bit depth, exact duration) and VORBIS_COMMENT tags.
fn parse_flac(path: &Path) -> Option<ParsedMeta> {
    let mut f = File::open(path).ok()?;
    let mut magic = [0u8; 4];
    f.read_exact(&mut magic).ok()?;
    if &magic != b"fLaC" {
        return None;
    }

    let mut out = ParsedMeta {
        title: None,
        artist: None,
        album: None,
        duration_sec: None,
        sample_rate: None,
        bit_depth: None,
    };

    for _ in 0..32 {
        let mut hdr = [0u8; 4];
        if f.read_exact(&mut hdr).is_err() {
            break;
        }
        let is_last = (hdr[0] & 0x80) != 0;
        let block_type = hdr[0] & 0x7F;
        let len = ((hdr[1] as u32) << 16) | ((hdr[2] as u32) << 8) | (hdr[3] as u32);

        if block_type == 0 && len >= 34 {
            // STREAMINFO
            let mut buf = vec![0u8; len as usize];
            if f.read_exact(&mut buf).is_ok() {
                // Bytes 10..18: 20-bit sample_rate, 3-bit channels-1, 5-bit bps-1, 36-bit total_samples
                let sr = ((buf[10] as u32) << 12) | ((buf[11] as u32) << 4) | ((buf[12] as u32) >> 4);
                let bps = (((buf[12] & 0x01) << 4) | (buf[13] >> 4)) + 1;
                let total_samples: u64 = (((buf[13] & 0x0F) as u64) << 32)
                    | ((buf[14] as u64) << 24)
                    | ((buf[15] as u64) << 16)
                    | ((buf[16] as u64) << 8)
                    | (buf[17] as u64);
                if sr > 0 {
                    out.sample_rate = Some(sr);
                    out.bit_depth = Some(bps);
                    if total_samples > 0 {
                        out.duration_sec = Some((total_samples / sr as u64) as u32);
                    }
                }
            }
        } else if block_type == 4 && len <= 1024 * 1024 {
            // VORBIS_COMMENT
            let mut buf = vec![0u8; len as usize];
            if f.read_exact(&mut buf).is_ok() {
                let mut pos = 0usize;
                if pos + 4 <= buf.len() {
                    let vlen = u32::from_le_bytes([buf[0], buf[1], buf[2], buf[3]]) as usize;
                    pos += 4 + vlen;
                }
                if pos + 4 <= buf.len() {
                    let count = u32::from_le_bytes([buf[pos], buf[pos + 1], buf[pos + 2], buf[pos + 3]]) as usize;
                    pos += 4;
                    for _ in 0..count.min(128) {
                        if pos + 4 > buf.len() {
                            break;
                        }
                        let clen = u32::from_le_bytes([buf[pos], buf[pos + 1], buf[pos + 2], buf[pos + 3]]) as usize;
                        pos += 4;
                        if pos + clen > buf.len() {
                            break;
                        }
                        if let Ok(s) = std::str::from_utf8(&buf[pos..pos + clen]) {
                            if let Some((k, v)) = s.split_once('=') {
                                let val = v.trim();
                                if !val.is_empty() {
                                    match k.to_ascii_uppercase().as_str() {
                                        "TITLE" => out.title = Some(val.to_string()),
                                        "ARTIST" | "ALBUMARTIST" if out.artist.is_none() => out.artist = Some(val.to_string()),
                                        "ALBUM" => out.album = Some(val.to_string()),
                                        _ => {}
                                    }
                                }
                            }
                        }
                        pos += clen;
                    }
                }
            }
        } else {
            if f.seek(SeekFrom::Current(len as i64)).is_err() {
                break;
            }
        }
        if is_last {
            break;
        }
    }
    Some(out)
}

/// Minimal ID3v2.3 / ID3v2.4 text frame reader for MP3 files (TIT2, TPE1, TALB).
fn parse_id3v2(path: &Path) -> Option<ParsedMeta> {
    let mut f = File::open(path).ok()?;
    let mut hdr = [0u8; 10];
    f.read_exact(&mut hdr).ok()?;
    if &hdr[0..3] != b"ID3" {
        return None;
    }
    let version = hdr[3];
    let tag_size = (((hdr[6] & 0x7F) as usize) << 21)
        | (((hdr[7] & 0x7F) as usize) << 14)
        | (((hdr[8] & 0x7F) as usize) << 7)
        | ((hdr[9] & 0x7F) as usize);
    let read_len = tag_size.min(512 * 1024);
    let mut buf = vec![0u8; read_len];
    f.read_exact(&mut buf).ok()?;

    let mut out = ParsedMeta {
        title: None,
        artist: None,
        album: None,
        duration_sec: None,
        sample_rate: None,
        bit_depth: None,
    };

    let mut pos = 0usize;
    while pos + 10 <= buf.len() {
        let frame_id = &buf[pos..pos + 4];
        if frame_id[0] == 0 {
            break;
        }
        let fsize = if version == 4 {
            (((buf[pos + 4] & 0x7F) as usize) << 21)
                | (((buf[pos + 5] & 0x7F) as usize) << 14)
                | (((buf[pos + 6] & 0x7F) as usize) << 7)
                | ((buf[pos + 7] & 0x7F) as usize)
        } else {
            u32::from_be_bytes([buf[pos + 4], buf[pos + 5], buf[pos + 6], buf[pos + 7]]) as usize
        };
        pos += 10;
        if fsize == 0 || pos + fsize > buf.len() {
            break;
        }
        let payload = &buf[pos..pos + fsize];
        pos += fsize;

        if matches!(frame_id, b"TIT2" | b"TPE1" | b"TALB") && payload.len() > 1 {
            let enc = payload[0];
            let data = &payload[1..];
            let text = match enc {
                0 => data.iter().take_while(|&&b| b != 0).map(|&b| b as char).collect::<String>(),
                3 => String::from_utf8_lossy(data).trim_matches('\0').to_string(),
                1 | 2 => decode_utf16(data, enc == 2),
                _ => String::new(),
            };
            let trimmed = text.trim();
            if !trimmed.is_empty() {
                match frame_id {
                    b"TIT2" => out.title = Some(trimmed.to_string()),
                    b"TPE1" => out.artist = Some(trimmed.to_string()),
                    b"TALB" => out.album = Some(trimmed.to_string()),
                    _ => {}
                }
            }
        }
    }
    Some(out)
}

fn decode_utf16(bytes: &[u8], big_endian_default: bool) -> String {
    if bytes.len() < 2 {
        return String::new();
    }
    let (be, slice) = if bytes[0] == 0xFF && bytes[1] == 0xFE {
        (false, &bytes[2..])
    } else if bytes[0] == 0xFE && bytes[1] == 0xFF {
        (true, &bytes[2..])
    } else {
        (big_endian_default, bytes)
    };
    let units: Vec<u16> = slice
        .chunks_exact(2)
        .map(|c| if be { u16::from_be_bytes([c[0], c[1]]) } else { u16::from_le_bytes([c[0], c[1]]) })
        .take_while(|&u| u != 0)
        .collect();
    String::from_utf16_lossy(&units)
}

pub fn inspect_file(path: &Path) -> Option<LocalTrackMeta> {
    if !path.is_file() || !is_audio_file(path) {
        return None;
    }
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_uppercase();
    let size_bytes = std::fs::metadata(path).map(|m| m.len()).unwrap_or(0);
    let parsed = match ext.as_str() {
        "FLAC" => parse_flac(path),
        "MP3" => parse_id3v2(path),
        _ => None,
    };

    let (fb_title, fb_artist) = fallback_from_filename(path);
    let title = parsed.as_ref().and_then(|p| p.title.clone()).unwrap_or(fb_title);
    let artist = parsed.as_ref().and_then(|p| p.artist.clone()).unwrap_or(fb_artist);
    let album = parsed.as_ref().and_then(|p| p.album.clone());
    let duration_sec = parsed.as_ref().and_then(|p| p.duration_sec);
    let sample_rate = parsed.as_ref().and_then(|p| p.sample_rate);
    let bit_depth = parsed.as_ref().and_then(|p| p.bit_depth);

    let format = match (ext.as_str(), bit_depth, sample_rate) {
        ("FLAC", Some(b), Some(sr)) if b > 16 || sr > 48000 => format!("FLAC {b}-bit/{}kHz", sr / 1000),
        ("FLAC", _, _) => "FLAC".to_string(),
        (other, _, _) => other.to_string(),
    };

    Some(LocalTrackMeta {
        path: path.to_string_lossy().into_owned(),
        title,
        artist,
        album,
        duration_sec,
        format,
        sample_rate,
        bit_depth,
        size_bytes,
    })
}

fn collect_recursive(dir: &Path, out: &mut Vec<PathBuf>, depth: usize) {
    if depth > 8 || out.len() >= 5000 {
        return;
    }
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_dir() {
            collect_recursive(&p, out, depth + 1);
        } else if is_audio_file(&p) {
            out.push(p);
        }
    }
}

pub fn scan_folder(dir: &str) -> Result<Vec<LocalTrackMeta>, String> {
    let root = PathBuf::from(dir);
    if !root.is_dir() {
        return Err("Folder does not exist".into());
    }
    let mut files = Vec::new();
    collect_recursive(&root, &mut files, 0);
    files.sort();
    Ok(files.iter().filter_map(|p| inspect_file(p)).collect())
}

pub fn inspect_paths(paths: &[String]) -> Vec<LocalTrackMeta> {
    paths.iter().filter_map(|p| inspect_file(Path::new(p))).collect()
}

/// Native Windows file/folder picker using PowerShell STA WinForms (zero extra crates).
#[cfg(windows)]
pub fn pick_folder_dialog() -> Result<Option<String>, String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x08000000;
    let script = r#"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
$d = New-Object System.Windows.Forms.FolderBrowserDialog
$d.Description = 'Wybierz folder z muzyka (FLAC, WAV, MP3, OGG, OPUS...)'
if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $d.SelectedPath }
"#;
    let out = std::process::Command::new("powershell")
        .args(["-NoProfile", "-STA", "-Command", script])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("dialog failed: {e}"))?;
    let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
    Ok(if s.is_empty() { None } else { Some(s) })
}

#[cfg(windows)]
pub fn pick_files_dialog() -> Result<Vec<String>, String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x08000000;
    let script = r#"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
$d = New-Object System.Windows.Forms.OpenFileDialog
$d.Multiselect = $true
$d.Filter = 'Audio (*.flac;*.wav;*.mp3;*.ogg;*.opus;*.m4a;*.aac)|*.flac;*.wav;*.mp3;*.ogg;*.opus;*.m4a;*.aac|All files (*.*)|*.*'
if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { $d.FileNames | ForEach-Object { Write-Output $_ } }
"#;
    let out = std::process::Command::new("powershell")
        .args(["-NoProfile", "-STA", "-Command", script])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("dialog failed: {e}"))?;
    Ok(String::from_utf8_lossy(&out.stdout)
        .lines()
        .map(|l| l.trim().to_string())
        .filter(|l| !l.is_empty())
        .collect())
}

#[cfg(not(windows))]
pub fn pick_folder_dialog() -> Result<Option<String>, String> {
    Ok(None)
}

#[cfg(not(windows))]
pub fn pick_files_dialog() -> Result<Vec<String>, String> {
    Ok(Vec::new())
}
