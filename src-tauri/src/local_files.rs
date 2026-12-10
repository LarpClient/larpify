//! Local audio file scanner, embedded cover art extractor, metadata/duration parser,
//! local `.lrc` reader, and native cross-platform file/folder dialogs (`rfd`).
//!
//! Supported metadata & duration:
//! - FLAC: STREAMINFO (exact duration, sample rate, bit depth), VORBIS_COMMENT, PICTURE (cover art)
//! - MP3: ID3v2.3 / ID3v2.4 (TIT2, TPE1, TALB, APIC cover art) + Xing/Info/VBRI/CBR duration
//! - WAV: RIFF/WAVE fmt + data (exact duration, bit depth, sample rate) + LIST/INFO tags
//! - OGG / OPUS: Vorbis/Opus header + VorbisComment/OpusTags + final OggS granule duration
//! - M4A / MP4 / AAC: ISO BMFF moov/mvhd duration + udta/meta/ilst tags & covr artwork

use serde::Serialize;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

const AUDIO_EXTS: &[&str] = &["flac", "wav", "mp3", "ogg", "opus", "m4a", "aac", "aiff", "webm"];
const MAX_ART_BYTES: usize = 8 * 1024 * 1024;
const MAX_LRC_BYTES: u64 = 512 * 1024;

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
    pub artwork_path: Option<String>,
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

#[derive(Default)]
struct ParsedMeta {
    title: Option<String>,
    artist: Option<String>,
    album: Option<String>,
    duration_sec: Option<u32>,
    sample_rate: Option<u32>,
    bit_depth: Option<u8>,
    artwork: Option<(Vec<u8>, &'static str)>,
}

fn fnv1a64(bytes: &[u8]) -> u64 {
    let mut h: u64 = 0xcbf29ce484222325;
    for &b in bytes {
        h ^= b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    h
}

fn detect_image_ext(mime: &str, data: &[u8]) -> &'static str {
    let lower = mime.to_ascii_lowercase();
    if lower.contains("png") || data.starts_with(b"\x89PNG\r\n\x1a\n") {
        "png"
    } else if lower.contains("webp") || (data.len() >= 12 && &data[0..4] == b"RIFF" && &data[8..12] == b"WEBP") {
        "webp"
    } else if lower.contains("gif") || data.starts_with(b"GIF8") {
        "gif"
    } else {
        "jpg"
    }
}

fn save_cached_art(cache_dir: &Path, data: &[u8], ext: &str) -> Option<String> {
    if data.is_empty() || data.len() > MAX_ART_BYTES {
        return None;
    }
    std::fs::create_dir_all(cache_dir).ok()?;
    let hash = fnv1a64(data);
    let dest = cache_dir.join(format!("{hash:016x}.{ext}"));
    if !dest.is_file() {
        let _ = std::fs::write(&dest, data);
    }
    dest.is_file().then(|| dest.to_string_lossy().into_owned())
}

fn parse_vorbis_comment_bytes(buf: &[u8], out: &mut ParsedMeta) {
    let mut pos = 0usize;
    if pos + 4 <= buf.len() {
        let vlen = u32::from_le_bytes([buf[0], buf[1], buf[2], buf[3]]) as usize;
        pos = pos.saturating_add(4).saturating_add(vlen);
    }
    if pos + 4 > buf.len() {
        return;
    }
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

/// Parses native FLAC STREAMINFO (sample rate, bit depth, exact duration),
/// VORBIS_COMMENT tags, and embedded PICTURE cover art (block type 6).
fn parse_flac(path: &Path) -> Option<ParsedMeta> {
    let mut f = File::open(path).ok()?;
    let mut magic = [0u8; 4];
    f.read_exact(&mut magic).ok()?;
    if &magic != b"fLaC" {
        return None;
    }

    let mut out = ParsedMeta::default();

    for _ in 0..64 {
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
                parse_vorbis_comment_bytes(&buf, &mut out);
            }
        } else if block_type == 6 && out.artwork.is_none() && (len as usize) <= MAX_ART_BYTES {
            // PICTURE block
            let mut buf = vec![0u8; len as usize];
            if f.read_exact(&mut buf).is_ok() && buf.len() >= 32 {
                let mut pos = 4; // skip picture type
                let mime_len = u32::from_be_bytes([buf[pos], buf[pos + 1], buf[pos + 2], buf[pos + 3]]) as usize;
                pos += 4;
                if pos + mime_len + 4 <= buf.len() {
                    let mime = std::str::from_utf8(&buf[pos..pos + mime_len]).unwrap_or("");
                    pos += mime_len;
                    let desc_len = u32::from_be_bytes([buf[pos], buf[pos + 1], buf[pos + 2], buf[pos + 3]]) as usize;
                    pos += 4 + desc_len + 16; // skip description + width/height/depth/colors
                    if pos + 4 <= buf.len() {
                        let data_len = u32::from_be_bytes([buf[pos], buf[pos + 1], buf[pos + 2], buf[pos + 3]]) as usize;
                        pos += 4;
                        if data_len > 0 && pos + data_len <= buf.len() {
                            let img = buf[pos..pos + data_len].to_vec();
                            let ext = detect_image_ext(mime, &img);
                            out.artwork = Some((img, ext));
                        }
                    }
                }
            }
        } else if f.seek(SeekFrom::Current(len as i64)).is_err() {
            break;
        }
        if is_last {
            break;
        }
    }
    Some(out)
}

/// ID3v2.3 / ID3v2.4 metadata + APIC cover art + MPEG duration (Xing/Info/VBRI/CBR) for MP3 files.
fn parse_mp3(path: &Path, size_bytes: u64) -> Option<ParsedMeta> {
    let mut f = File::open(path).ok()?;
    let mut out = ParsedMeta::default();
    let mut audio_start: u64 = 0;

    let mut hdr = [0u8; 10];
    if f.read_exact(&mut hdr).is_ok() && &hdr[0..3] == b"ID3" {
        let version = hdr[3];
        let tag_size = (((hdr[6] & 0x7F) as usize) << 21)
            | (((hdr[7] & 0x7F) as usize) << 14)
            | (((hdr[8] & 0x7F) as usize) << 7)
            | ((hdr[9] & 0x7F) as usize);
        audio_start = 10 + tag_size as u64;
        let read_len = tag_size.min(MAX_ART_BYTES);
        let mut buf = vec![0u8; read_len];
        if f.read_exact(&mut buf).is_ok() {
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
                } else if frame_id == b"APIC" && out.artwork.is_none() && payload.len() > 16 {
                    let enc = payload[0];
                    let rest = &payload[1..];
                    if let Some(mime_end) = rest.iter().position(|&b| b == 0) {
                        let mime = std::str::from_utf8(&rest[..mime_end]).unwrap_or("");
                        let after_mime = &rest[mime_end + 1..];
                        if after_mime.len() > 2 {
                            // Skip 1-byte picture type + null-terminated description
                            let desc = &after_mime[1..];
                            let img_start = if enc == 1 || enc == 2 {
                                let mut i = 0;
                                let mut found = None;
                                while i + 1 < desc.len() {
                                    if desc[i] == 0 && desc[i + 1] == 0 {
                                        found = Some(i + 2);
                                        break;
                                    }
                                    i += 2;
                                }
                                found
                            } else {
                                desc.iter().position(|&b| b == 0).map(|i| i + 1)
                            };
                            if let Some(off) = img_start {
                                if off < desc.len() {
                                    let img = desc[off..].to_vec();
                                    let ext = detect_image_ext(mime, &img);
                                    out.artwork = Some((img, ext));
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    // Parse MPEG frame header for accurate duration (Xing/Info/VBRI VBR or CBR estimate).
    if f.seek(SeekFrom::Start(audio_start)).is_ok() {
        let mut scan = vec![0u8; 32 * 1024];
        let n = f.read(&mut scan).unwrap_or(0);
        scan.truncate(n);
        if let Some((dur, sr)) = parse_mpeg_duration(&scan, size_bytes.saturating_sub(audio_start)) {
            out.duration_sec = Some(dur);
            out.sample_rate = Some(sr);
        }
    }

    Some(out)
}

fn parse_mpeg_duration(buf: &[u8], audio_bytes: u64) -> Option<(u32, u32)> {
    const BITRATES_V1_L3: [u32; 16] = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
    const BITRATES_V2_L3: [u32; 16] = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
    const SR_V1: [u32; 4] = [44100, 48000, 32000, 0];
    const SR_V2: [u32; 4] = [22050, 24000, 16000, 0];
    const SR_V25: [u32; 4] = [11025, 12000, 8000, 0];

    for i in 0..buf.len().saturating_sub(48) {
        if buf[i] != 0xFF || (buf[i + 1] & 0xE0) != 0xE0 {
            continue;
        }
        let ver_bits = (buf[i + 1] >> 3) & 0x03;
        let layer_bits = (buf[i + 1] >> 1) & 0x03;
        let br_idx = ((buf[i + 2] >> 4) & 0x0F) as usize;
        let sr_idx = ((buf[i + 2] >> 2) & 0x03) as usize;
        if ver_bits == 1 || layer_bits != 1 || br_idx == 0 || br_idx == 15 || sr_idx == 3 {
            continue;
        }
        let is_v1 = ver_bits == 3;
        let sr = match ver_bits {
            3 => SR_V1[sr_idx],
            2 => SR_V2[sr_idx],
            0 => SR_V25[sr_idx],
            _ => 0,
        };
        let bitrate_kbps = if is_v1 { BITRATES_V1_L3[br_idx] } else { BITRATES_V2_L3[br_idx] };
        if sr == 0 || bitrate_kbps == 0 {
            continue;
        }

        let samples_per_frame: u64 = if is_v1 { 1152 } else { 576 };
        let mono = ((buf[i + 3] >> 6) & 0x03) == 3;
        let xing_off = i + 4 + match (is_v1, mono) {
            (true, false) => 32,
            (true, true) => 17,
            (false, false) => 17,
            (false, true) => 9,
        };

        // Check Xing / Info VBR header
        if xing_off + 12 <= buf.len() && (&buf[xing_off..xing_off + 4] == b"Xing" || &buf[xing_off..xing_off + 4] == b"Info") {
            let flags = u32::from_be_bytes([buf[xing_off + 4], buf[xing_off + 5], buf[xing_off + 6], buf[xing_off + 7]]);
            if (flags & 0x01) != 0 {
                let frames = u32::from_be_bytes([buf[xing_off + 8], buf[xing_off + 9], buf[xing_off + 10], buf[xing_off + 11]]) as u64;
                if frames > 0 {
                    let dur = (frames * samples_per_frame / sr as u64) as u32;
                    return Some((dur, sr));
                }
            }
        }
        // Check VBRI header
        let vbri_off = i + 36;
        if vbri_off + 18 <= buf.len() && &buf[vbri_off..vbri_off + 4] == b"VBRI" {
            let frames = u32::from_be_bytes([buf[vbri_off + 14], buf[vbri_off + 15], buf[vbri_off + 16], buf[vbri_off + 17]]) as u64;
            if frames > 0 {
                let dur = (frames * samples_per_frame / sr as u64) as u32;
                return Some((dur, sr));
            }
        }

        // CBR fallback
        let dur = ((audio_bytes * 8) / (bitrate_kbps as u64 * 1000)) as u32;
        return Some((dur, sr));
    }
    None
}

/// Parses WAV (RIFF/WAVE) header for exact duration, sample rate, bit depth, and LIST/INFO tags.
fn parse_wav(path: &Path) -> Option<ParsedMeta> {
    let mut f = File::open(path).ok()?;
    let mut hdr = [0u8; 12];
    f.read_exact(&mut hdr).ok()?;
    if &hdr[0..4] != b"RIFF" || &hdr[8..12] != b"WAVE" {
        return None;
    }

    let mut out = ParsedMeta::default();
    let mut byte_rate: u32 = 0;
    let mut data_size: u64 = 0;

    for _ in 0..64 {
        let mut chdr = [0u8; 8];
        if f.read_exact(&mut chdr).is_err() {
            break;
        }
        let id = &chdr[0..4];
        let size = u32::from_le_bytes([chdr[4], chdr[5], chdr[6], chdr[7]]) as u64;
        let padded = size + (size & 1);

        if id == b"fmt " && size >= 16 && size <= 1024 {
            let mut buf = vec![0u8; size as usize];
            if f.read_exact(&mut buf).is_ok() {
                let sr = u32::from_le_bytes([buf[4], buf[5], buf[6], buf[7]]);
                byte_rate = u32::from_le_bytes([buf[8], buf[9], buf[10], buf[11]]);
                let bps = u16::from_le_bytes([buf[14], buf[15]]) as u8;
                if sr > 0 {
                    out.sample_rate = Some(sr);
                }
                if bps > 0 {
                    out.bit_depth = Some(bps);
                }
            }
            if size & 1 == 1 {
                let _ = f.seek(SeekFrom::Current(1));
            }
        } else if id == b"data" {
            data_size = size;
            if f.seek(SeekFrom::Current(padded as i64)).is_err() {
                break;
            }
        } else if id == b"LIST" && size >= 4 && size <= 256 * 1024 {
            let mut buf = vec![0u8; size as usize];
            if f.read_exact(&mut buf).is_ok() && &buf[0..4] == b"INFO" {
                let mut pos = 4usize;
                while pos + 8 <= buf.len() {
                    let sub_id = &buf[pos..pos + 4];
                    let sub_len = u32::from_le_bytes([buf[pos + 4], buf[pos + 5], buf[pos + 6], buf[pos + 7]]) as usize;
                    pos += 8;
                    if pos + sub_len > buf.len() {
                        break;
                    }
                    let txt = String::from_utf8_lossy(&buf[pos..pos + sub_len]).trim_matches('\0').trim().to_string();
                    if !txt.is_empty() {
                        match sub_id {
                            b"INAM" => out.title = Some(txt),
                            b"IART" => out.artist = Some(txt),
                            b"IPRD" => out.album = Some(txt),
                            _ => {}
                        }
                    }
                    pos += sub_len + (sub_len & 1);
                }
            }
            if size & 1 == 1 {
                let _ = f.seek(SeekFrom::Current(1));
            }
        } else if f.seek(SeekFrom::Current(padded as i64)).is_err() {
            break;
        }
    }

    if byte_rate > 0 && data_size > 0 {
        out.duration_sec = Some((data_size / byte_rate as u64) as u32);
    }
    Some(out)
}

/// Parses OGG (Vorbis / Opus) header, comment tags, and final OggS page granule position for exact duration.
fn parse_ogg(path: &Path, size_bytes: u64) -> Option<ParsedMeta> {
    let mut f = File::open(path).ok()?;
    let head_len = (size_bytes as usize).min(64 * 1024);
    let mut head = vec![0u8; head_len];
    f.read_exact(&mut head).ok()?;
    if head.len() < 32 || &head[0..4] != b"OggS" {
        return None;
    }

    let mut out = ParsedMeta::default();
    let mut sample_rate: u32 = 0;
    let mut pre_skip: u64 = 0;

    // Detect Vorbis or Opus header in the first pages
    if let Some(pos) = head.windows(7).position(|w| w == b"\x01vorbis") {
        if pos + 16 <= head.len() {
            sample_rate = u32::from_le_bytes([head[pos + 12], head[pos + 13], head[pos + 14], head[pos + 15]]);
        }
    } else if let Some(pos) = head.windows(8).position(|w| w == b"OpusHead") {
        sample_rate = 48000;
        if pos + 12 <= head.len() {
            pre_skip = u16::from_le_bytes([head[pos + 10], head[pos + 11]]) as u64;
        }
    }
    if sample_rate > 0 {
        out.sample_rate = Some(sample_rate);
    }

    // Parse VorbisComment (\x03vorbis) or OpusTags
    if let Some(pos) = head.windows(7).position(|w| w == b"\x03vorbis") {
        parse_vorbis_comment_bytes(&head[pos + 7..], &mut out);
    } else if let Some(pos) = head.windows(8).position(|w| w == b"OpusTags") {
        parse_vorbis_comment_bytes(&head[pos + 8..], &mut out);
    }

    // Scan tail of file for the last OggS page's granule_position
    if sample_rate > 0 {
        let tail_size = size_bytes.min(64 * 1024);
        if f.seek(SeekFrom::Start(size_bytes - tail_size)).is_ok() {
            let mut tail = vec![0u8; tail_size as usize];
            if f.read_exact(&mut tail).is_ok() {
                for i in (0..tail.len().saturating_sub(14)).rev() {
                    if &tail[i..i + 4] == b"OggS" {
                        let gran = i64::from_le_bytes([
                            tail[i + 6], tail[i + 7], tail[i + 8], tail[i + 9],
                            tail[i + 10], tail[i + 11], tail[i + 12], tail[i + 13],
                        ]);
                        if gran > 0 {
                            let samples = (gran as u64).saturating_sub(pre_skip);
                            out.duration_sec = Some((samples / sample_rate as u64) as u32);
                            break;
                        }
                    }
                }
            }
        }
    }

    Some(out)
}

/// Parses M4A / MP4 ISO BMFF atoms: `moov/mvhd` for exact duration and `moov/udta/meta/ilst` for tags + `covr` art.
fn parse_mp4(path: &Path, size_bytes: u64) -> Option<ParsedMeta> {
    let mut f = File::open(path).ok()?;
    let mut out = ParsedMeta::default();
    let mut pos: u64 = 0;

    while pos + 8 <= size_bytes {
        f.seek(SeekFrom::Start(pos)).ok()?;
        let mut hdr = [0u8; 8];
        if f.read_exact(&mut hdr).is_err() {
            break;
        }
        let mut box_size = u32::from_be_bytes([hdr[0], hdr[1], hdr[2], hdr[3]]) as u64;
        let box_type = &hdr[4..8];
        let mut hdr_len = 8u64;
        if box_size == 1 {
            let mut ext = [0u8; 8];
            f.read_exact(&mut ext).ok()?;
            box_size = u64::from_be_bytes(ext);
            hdr_len = 16;
        } else if box_size == 0 {
            box_size = size_bytes - pos;
        }
        if box_size < hdr_len || pos + box_size > size_bytes {
            break;
        }
        if box_type == b"moov" && (box_size - hdr_len) <= 16 * 1024 * 1024 {
            let mut moov = vec![0u8; (box_size - hdr_len) as usize];
            if f.read_exact(&mut moov).is_ok() {
                walk_mp4_boxes(&moov, &mut out);
            }
            break;
        }
        pos += box_size;
    }

    Some(out)
}

fn walk_mp4_boxes(buf: &[u8], out: &mut ParsedMeta) {
    let mut pos = 0usize;
    while pos + 8 <= buf.len() {
        let mut size = u32::from_be_bytes([buf[pos], buf[pos + 1], buf[pos + 2], buf[pos + 3]]) as usize;
        let kind = &buf[pos + 4..pos + 8];
        let hdr = 8usize;
        if size == 0 {
            size = buf.len() - pos;
        }
        if size < hdr || pos + size > buf.len() {
            break;
        }
        let body = &buf[pos + hdr..pos + size];

        match kind {
            b"mvhd" if body.len() >= 20 => {
                let ver = body[0];
                if ver == 0 && body.len() >= 20 {
                    let timescale = u32::from_be_bytes([body[12], body[13], body[14], body[15]]);
                    let duration = u32::from_be_bytes([body[16], body[17], body[18], body[19]]);
                    if timescale > 0 && duration > 0 {
                        out.duration_sec = Some(duration / timescale);
                    }
                } else if ver == 1 && body.len() >= 32 {
                    let timescale = u32::from_be_bytes([body[20], body[21], body[22], body[23]]) as u64;
                    let duration = u64::from_be_bytes([
                        body[24], body[25], body[26], body[27],
                        body[28], body[29], body[30], body[31],
                    ]);
                    if timescale > 0 && duration > 0 {
                        out.duration_sec = Some((duration / timescale) as u32);
                    }
                }
            }
            b"udta" => walk_mp4_boxes(body, out),
            b"meta" if body.len() > 4 => walk_mp4_boxes(&body[4..], out), // FullBox: 4-byte version/flags
            b"ilst" => parse_mp4_ilst(body, out),
            _ => {}
        }

        pos += size;
    }
}

fn parse_mp4_ilst(buf: &[u8], out: &mut ParsedMeta) {
    let mut pos = 0usize;
    while pos + 8 <= buf.len() {
        let size = u32::from_be_bytes([buf[pos], buf[pos + 1], buf[pos + 2], buf[pos + 3]]) as usize;
        let kind = &buf[pos + 4..pos + 8];
        if size < 8 || pos + size > buf.len() {
            break;
        }
        let item = &buf[pos + 8..pos + size];
        // Find child `data` atom (8-byte header + 8-byte type/locale)
        let mut ipos = 0usize;
        while ipos + 16 <= item.len() {
            let dsize = u32::from_be_bytes([item[ipos], item[ipos + 1], item[ipos + 2], item[ipos + 3]]) as usize;
            let dkind = &item[ipos + 4..ipos + 8];
            if dsize < 16 || ipos + dsize > item.len() {
                break;
            }
            if dkind == b"data" {
                let dtype = u32::from_be_bytes([item[ipos + 8], item[ipos + 9], item[ipos + 10], item[ipos + 11]]);
                let val = &item[ipos + 16..ipos + dsize];
                if kind == b"covr" && out.artwork.is_none() && val.len() <= MAX_ART_BYTES {
                    let ext = match dtype {
                        14 => "png",
                        13 => "jpg",
                        _ => detect_image_ext("", val),
                    };
                    out.artwork = Some((val.to_vec(), ext));
                } else if dtype == 1 {
                    let txt = String::from_utf8_lossy(val).trim().to_string();
                    if !txt.is_empty() {
                        match kind {
                            b"\xa9nam" => out.title = Some(txt),
                            b"\xa9ART" | b"aART" if out.artist.is_none() => out.artist = Some(txt),
                            b"\xa9alb" => out.album = Some(txt),
                            _ => {}
                        }
                    }
                }
                break;
            }
            ipos += dsize;
        }
        pos += size;
    }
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

pub fn inspect_file(path: &Path, art_cache_dir: Option<&Path>) -> Option<LocalTrackMeta> {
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
        "MP3" => parse_mp3(path, size_bytes),
        "WAV" => parse_wav(path),
        "OGG" | "OPUS" => parse_ogg(path, size_bytes),
        "M4A" | "MP4" | "AAC" => parse_mp4(path, size_bytes),
        _ => None,
    };

    let (fb_title, fb_artist) = fallback_from_filename(path);
    let title = parsed.as_ref().and_then(|p| p.title.clone()).unwrap_or(fb_title);
    let artist = parsed.as_ref().and_then(|p| p.artist.clone()).unwrap_or(fb_artist);
    let album = parsed.as_ref().and_then(|p| p.album.clone());
    let duration_sec = parsed.as_ref().and_then(|p| p.duration_sec);
    let sample_rate = parsed.as_ref().and_then(|p| p.sample_rate);
    let bit_depth = parsed.as_ref().and_then(|p| p.bit_depth);
    let artwork_path = parsed
        .as_ref()
        .and_then(|p| p.artwork.as_ref())
        .and_then(|(bytes, img_ext)| art_cache_dir.and_then(|dir| save_cached_art(dir, bytes, img_ext)));

    let format = match (ext.as_str(), bit_depth, sample_rate) {
        ("FLAC" | "WAV", Some(b), Some(sr)) if b > 16 || sr > 48000 => format!("{ext} {b}-bit/{}kHz", sr / 1000),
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
        artwork_path,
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

pub fn scan_folder(dir: &str, art_cache_dir: Option<&Path>) -> Result<Vec<LocalTrackMeta>, String> {
    let root = PathBuf::from(dir);
    if !root.is_dir() {
        return Err("Folder does not exist".into());
    }
    let mut files = Vec::new();
    collect_recursive(&root, &mut files, 0);
    files.sort();
    Ok(files.iter().filter_map(|p| inspect_file(p, art_cache_dir)).collect())
}

pub fn inspect_paths(paths: &[String], art_cache_dir: Option<&Path>) -> Vec<LocalTrackMeta> {
    let mut files = Vec::new();
    for raw in paths {
        let p = PathBuf::from(raw);
        if p.is_dir() {
            collect_recursive(&p, &mut files, 0);
        } else if is_audio_file(&p) {
            files.push(p);
        }
    }
    files.sort();
    files.dedup();
    files.iter().filter_map(|p| inspect_file(p, art_cache_dir)).collect()
}

/// Reads a sidecar `.lrc` lyrics file next to a local audio track (e.g. `Song.flac` -> `Song.lrc`).
pub fn read_sidecar_lrc(audio_path: &str) -> Result<Option<String>, String> {
    let p = Path::new(audio_path);
    if !is_audio_file(p) {
        return Ok(None);
    }
    let lrc_path = p.with_extension("lrc");
    if !lrc_path.is_file() {
        return Ok(None);
    }
    let meta = std::fs::metadata(&lrc_path).map_err(|e| e.to_string())?;
    if meta.len() > MAX_LRC_BYTES {
        return Ok(None);
    }
    let bytes = std::fs::read(&lrc_path).map_err(|e| e.to_string())?;
    let text = String::from_utf8_lossy(&bytes);
    let clean = text.trim_start_matches('\u{feff}').to_string();
    Ok(if clean.trim().is_empty() { None } else { Some(clean) })
}

/// Modern native OS folder picker (Windows IFileOpenDialog, macOS NSOpenPanel, Linux XDG/GTK).
#[cfg(desktop)]
pub fn pick_folder_dialog() -> Result<Option<String>, String> {
    Ok(rfd::FileDialog::new()
        .set_title("Larpify — Choose music folder")
        .pick_folder()
        .map(|p| p.to_string_lossy().into_owned()))
}

/// Modern native OS multi-file picker for audio files.
#[cfg(desktop)]
pub fn pick_files_dialog() -> Result<Vec<String>, String> {
    Ok(rfd::FileDialog::new()
        .set_title("Larpify — Choose audio files")
        .add_filter("Audio", AUDIO_EXTS)
        .pick_files()
        .unwrap_or_default()
        .into_iter()
        .map(|p| p.to_string_lossy().into_owned())
        .collect())
}

// On Android the pickers live in MainActivity.kt.
#[cfg(mobile)]
pub fn pick_folder_dialog() -> Result<Option<String>, String> {
    Err("use the Android picker".into())
}

#[cfg(mobile)]
pub fn pick_files_dialog() -> Result<Vec<String>, String> {
    Err("use the Android picker".into())
}
