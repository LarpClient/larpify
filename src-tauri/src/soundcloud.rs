//! SoundCloud API v2 metadata, search, link resolution, and audio stream resolver.
//! Discovers SoundCloud's public web `client_id` dynamically (cached 6h, auto-refreshed on 401/403)
//! so public tracks, playlists, likes, remixes, and unreleased uploads stream natively in Larpify.

use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

const CLIENT_ID_TTL: Duration = Duration::from_secs(6 * 60 * 60);
const API_BASE: &str = "https://api-v2.soundcloud.com";

static CLIENT_ID_CACHE: Mutex<Option<(String, Instant)>> = Mutex::new(None);

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ScTrackDto {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub artist_id: Option<String>,
    pub artwork: Option<String>,
    pub duration_sec: Option<u64>,
    pub permalink_url: Option<String>,
    pub snipped: bool,
    /// The uploader allows downloading the file from the track's page.
    pub downloadable: bool,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ScResolveResult {
    /// `"track"` or `"playlist"`
    pub kind: String,
    pub title: String,
    pub author: Option<String>,
    pub artwork: Option<String>,
    pub url: String,
    pub track: Option<ScTrackDto>,
    pub tracks: Vec<ScTrackDto>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ScStreamInfo {
    pub url: String,
    /// `"progressive"` or `"hls"`
    pub protocol: String,
    pub mime_type: String,
    pub snipped: bool,
}

fn extract_script_urls(html: &str) -> Vec<String> {
    let mut urls = Vec::new();
    let needle = "https://a-v2.sndcdn.com/assets/";
    let mut rest = html;
    while let Some(pos) = rest.find(needle) {
        let tail = &rest[pos..];
        let end = tail
            .find(['"', '\'', ' ', '<', '>'])
            .unwrap_or(tail.len());
        let candidate = &tail[..end];
        if candidate.ends_with(".js") {
            urls.push(candidate.to_string());
        }
        rest = &tail[end..];
    }
    urls
}

fn extract_client_id(js: &str) -> Option<String> {
    for prefix in ["client_id:\"", "client_id=\"", "client_id:'", "client_id="] {
        let mut rest = js;
        while let Some(pos) = rest.find(prefix) {
            let start = pos + prefix.len();
            let tail = &rest[start..];
            let token: String = tail
                .chars()
                .take_while(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
                .collect();
            if token.len() == 32 {
                return Some(token);
            }
            rest = &rest[start..];
        }
    }
    None
}

async fn discover_client_id(client: &reqwest::Client) -> Result<String, String> {
    let html = client
        .get("https://soundcloud.com/")
        .send()
        .await
        .map_err(|e| format!("SoundCloud fetch failed: {e}"))?
        .text()
        .await
        .map_err(|e| format!("SoundCloud read failed: {e}"))?;

    let scripts = extract_script_urls(&html);
    for script_url in scripts.iter().rev() {
        let Ok(resp) = client.get(script_url).send().await else {
            continue;
        };
        let Ok(js) = resp.text().await else {
            continue;
        };
        if let Some(cid) = extract_client_id(&js) {
            if let Ok(mut guard) = CLIENT_ID_CACHE.lock() {
                *guard = Some((cid.clone(), Instant::now()));
            }
            return Ok(cid);
        }
    }
    Err("Could not discover SoundCloud client_id".into())
}

async fn get_client_id(client: &reqwest::Client, force_refresh: bool) -> Result<String, String> {
    if !force_refresh {
        if let Ok(guard) = CLIENT_ID_CACHE.lock() {
            if let Some((cid, ts)) = guard.as_ref() {
                if ts.elapsed() < CLIENT_ID_TTL {
                    return Ok(cid.clone());
                }
            }
        }
    }
    discover_client_id(client).await
}

async fn sc_get_json(client: &reqwest::Client, url_without_cid: &str) -> Result<Value, String> {
    for attempt in 0..2 {
        let cid = get_client_id(client, attempt > 0).await?;
        let sep = if url_without_cid.contains('?') { '&' } else { '?' };
        let full = format!("{url_without_cid}{sep}client_id={cid}");
        let res = client
            .get(&full)
            .send()
            .await
            .map_err(|e| format!("SoundCloud request failed: {e}"))?;
        let status = res.status().as_u16();
        if (status == 401 || status == 403) && attempt == 0 {
            continue;
        }
        if status == 404 {
            return Err("Nie znaleziono na SoundCloud.".into());
        }
        if status == 429 {
            return Err("SoundCloud chwilowo ogranicza zapytania — spróbuj za chwilę.".into());
        }
        if !res.status().is_success() {
            return Err(format!("SoundCloud API HTTP {status}"));
        }
        let body = res
            .text()
            .await
            .map_err(|e| format!("Failed to read SoundCloud response: {e}"))?;
        return serde_json::from_str::<Value>(&body)
            .map_err(|e| format!("Invalid SoundCloud JSON: {e}"));
    }
    Err("SoundCloud authentication refresh failed".into())
}

fn upgrade_artwork(raw: Option<&str>) -> Option<String> {
    let s = raw?.trim();
    if s.is_empty() {
        return None;
    }
    if s.contains("-large.") {
        Some(s.replace("-large.", "-t500x500."))
    } else if s.contains("-t300x300.") {
        Some(s.replace("-t300x300.", "-t500x500."))
    } else {
        Some(s.to_string())
    }
}

fn is_track_snipped(v: &Value) -> bool {
    if v.get("policy").and_then(Value::as_str) == Some("SNIP") {
        return true;
    }
    if let Some(tcs) = v.pointer("/media/transcodings").and_then(Value::as_array) {
        if !tcs.is_empty() && tcs.iter().all(|tc| tc.get("snipped").and_then(Value::as_bool) == Some(true)) {
            return true;
        }
    }
    false
}

fn is_downloadable(v: &Value) -> bool {
    let flag = |name: &str| v.get(name).and_then(Value::as_bool);
    flag("downloadable") == Some(true) && flag("has_downloads_left") != Some(false)
}

fn parse_track(v: &Value) -> Option<ScTrackDto> {
    let id = v.get("id").and_then(Value::as_u64)?;
    let title = v.get("title").and_then(Value::as_str)?.trim().to_string();
    if title.is_empty() {
        return None;
    }
    let artist = v
        .pointer("/publisher_metadata/artist")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or_else(|| v.pointer("/user/username").and_then(Value::as_str).map(str::trim))
        .unwrap_or("SoundCloud")
        .to_string();
    let artist_id = v
        .pointer("/user/id")
        .and_then(Value::as_u64)
        .map(|n| format!("sc:{n}"));
    let artwork = upgrade_artwork(
        v.get("artwork_url")
            .and_then(Value::as_str)
            .or_else(|| v.pointer("/user/avatar_url").and_then(Value::as_str)),
    );
    let duration_sec = v
        .get("duration")
        .and_then(Value::as_u64)
        .map(|ms| (ms + 500) / 1000)
        .filter(|&s| s > 0);
    let permalink_url = v.get("permalink_url").and_then(Value::as_str).map(str::to_string);

    Some(ScTrackDto {
        id: id.to_string(),
        title,
        artist,
        artist_id,
        artwork,
        duration_sec,
        permalink_url,
        snipped: is_track_snipped(v),
        downloadable: is_downloadable(v),
    })
}

fn validate_and_normalize_url(raw: &str) -> Result<(reqwest::Url, bool), String> {
    let trimmed = raw.trim();
    let with_scheme = if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        trimmed.to_string()
    } else {
        format!("https://{trimmed}")
    };
    let mut parsed = reqwest::Url::parse(&with_scheme).map_err(|e| format!("Invalid URL: {e}"))?;
    if parsed.scheme() != "https" && parsed.scheme() != "http" {
        return Err("Only http/https SoundCloud URLs are supported".into());
    }
    let host = parsed.host_str().unwrap_or("").to_ascii_lowercase();
    let allowed = matches!(
        host.as_str(),
        "soundcloud.com" | "www.soundcloud.com" | "m.soundcloud.com" | "on.soundcloud.com"
    );
    if !allowed {
        return Err(format!("Not a SoundCloud URL: {host}"));
    }

    // Preserve only secret_token if present (for private/unlisted tracks & playlists).
    let secret = parsed
        .query_pairs()
        .find(|(k, _)| k == "secret_token")
        .map(|(_, v)| v.into_owned());
    parsed.set_fragment(None);
    parsed.set_query(None);
    if let Some(tok) = secret {
        parsed.query_pairs_mut().append_pair("secret_token", &tok);
    }

    // Normalize m.soundcloud.com -> soundcloud.com
    if host == "m.soundcloud.com" || host == "www.soundcloud.com" {
        let _ = parsed.set_host(Some("soundcloud.com"));
    }

    let path = parsed.path().trim_end_matches('/').to_string();
    let is_likes = path.ends_with("/likes") && path.matches('/').count() == 2;
    if is_likes {
        let base_path = path.trim_end_matches("/likes");
        parsed.set_path(base_path);
    }
    Ok((parsed, is_likes))
}

async fn hydrate_track_ids(client: &reqwest::Client, ids: &[u64]) -> HashMap<u64, ScTrackDto> {
    let mut out = HashMap::new();
    for chunk in ids.chunks(50) {
        let joined = chunk
            .iter()
            .map(u64::to_string)
            .collect::<Vec<_>>()
            .join(",");
        let url = format!("{API_BASE}/tracks?ids={joined}");
        if let Ok(Value::Array(arr)) = sc_get_json(client, &url).await {
            for item in arr {
                if let Some(tr) = parse_track(&item) {
                    if let Ok(num) = tr.id.parse::<u64>() {
                        out.insert(num, tr);
                    }
                }
            }
        }
    }
    out
}

pub async fn resolve(client: &reqwest::Client, raw_url: &str) -> Result<ScResolveResult, String> {
    let (mut url, mut is_likes) = validate_and_normalize_url(raw_url)?;

    // Follow short links like https://on.soundcloud.com/xxxxx to canonical soundcloud.com URL.
    if url.host_str().is_some_and(|h| h.eq_ignore_ascii_case("on.soundcloud.com")) {
        let resp = client
            .get(url.as_str())
            .send()
            .await
            .map_err(|e| format!("Failed to expand SoundCloud short link: {e}"))?;
        let final_url = resp.url().as_str().to_string();
        let (norm, likes) = validate_and_normalize_url(&final_url)?;
        url = norm;
        is_likes = likes;
    }

    let mut resolve_url = reqwest::Url::parse(&format!("{API_BASE}/resolve"))
        .map_err(|e| e.to_string())?;
    resolve_url.query_pairs_mut().append_pair("url", url.as_str());
    let data = sc_get_json(client, resolve_url.as_str()).await?;
    let kind = data.get("kind").and_then(Value::as_str).unwrap_or("");

    match kind {
        "track" => {
            let tr = parse_track(&data).ok_or_else(|| "Unsupported SoundCloud track".to_string())?;
            Ok(ScResolveResult {
                kind: "track".into(),
                title: tr.title.clone(),
                author: Some(tr.artist.clone()),
                artwork: tr.artwork.clone(),
                url: tr.permalink_url.clone().unwrap_or_else(|| url.to_string()),
                track: Some(tr.clone()),
                tracks: vec![tr],
            })
        }
        "playlist" => {
            let title = data
                .get("title")
                .and_then(Value::as_str)
                .unwrap_or("SoundCloud Playlist")
                .to_string();
            let author = data
                .pointer("/user/username")
                .and_then(Value::as_str)
                .map(str::to_string);
            let raw_tracks = data
                .get("tracks")
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default();

            let mut missing_ids = Vec::new();
            for item in &raw_tracks {
                if item.get("title").and_then(Value::as_str).is_none() {
                    if let Some(id) = item.get("id").and_then(Value::as_u64) {
                        missing_ids.push(id);
                    }
                }
            }
            let hydrated = if missing_ids.is_empty() {
                HashMap::new()
            } else {
                hydrate_track_ids(client, &missing_ids).await
            };

            let mut tracks = Vec::with_capacity(raw_tracks.len());
            for item in &raw_tracks {
                if let Some(tr) = parse_track(item) {
                    tracks.push(tr);
                } else if let Some(id) = item.get("id").and_then(Value::as_u64) {
                    if let Some(tr) = hydrated.get(&id) {
                        tracks.push(tr.clone());
                    }
                }
            }
            let artwork = upgrade_artwork(data.get("artwork_url").and_then(Value::as_str))
                .or_else(|| tracks.first().and_then(|t| t.artwork.clone()));
            Ok(ScResolveResult {
                kind: "playlist".into(),
                title,
                author,
                artwork,
                url: data
                    .get("permalink_url")
                    .and_then(Value::as_str)
                    .map(str::to_string)
                    .unwrap_or_else(|| url.to_string()),
                track: None,
                tracks,
            })
        }
        "user" => {
            let user_id = data
                .get("id")
                .and_then(Value::as_u64)
                .ok_or_else(|| "Invalid SoundCloud user".to_string())?;
            let username = data
                .get("username")
                .and_then(Value::as_str)
                .unwrap_or("SoundCloud")
                .to_string();
            let artwork = upgrade_artwork(data.get("avatar_url").and_then(Value::as_str));

            let mut tracks = Vec::new();
            let mut next_url = Some(if is_likes {
                format!("{API_BASE}/users/{user_id}/track_likes?limit=100")
            } else {
                format!("{API_BASE}/users/{user_id}/tracks?limit=100")
            });

            // Cap at 5 pages (~500 tracks) to keep resolution responsive.
            for _ in 0..5 {
                let Some(page_url) = next_url.take() else {
                    break;
                };
                let page = sc_get_json(client, &page_url).await?;
                if let Some(arr) = page.get("collection").and_then(Value::as_array) {
                    for item in arr {
                        let node = if is_likes { item.get("track").unwrap_or(item) } else { item };
                        if let Some(tr) = parse_track(node) {
                            tracks.push(tr);
                        }
                    }
                }
                next_url = page
                    .get("next_href")
                    .and_then(Value::as_str)
                    .filter(|s| !s.is_empty())
                    .map(str::to_string);
            }

            let title = if is_likes {
                format!("{username} · Likes")
            } else {
                username.clone()
            };
            Ok(ScResolveResult {
                kind: "playlist".into(),
                title,
                author: Some(username),
                artwork: artwork.or_else(|| tracks.first().and_then(|t| t.artwork.clone())),
                url: url.to_string(),
                track: None,
                tracks,
            })
        }
        _ => Err("Ten link SoundCloud nie jest utworem, playlistą ani profilem.".into()),
    }
}

pub async fn search_tracks(client: &reqwest::Client, query: &str, limit: u32) -> Result<Vec<ScTrackDto>, String> {
    let q = query.trim();
    if q.is_empty() {
        return Ok(Vec::new());
    }
    let lim = limit.clamp(1, 30);
    let mut url = reqwest::Url::parse(&format!("{API_BASE}/search/tracks")).map_err(|e| e.to_string())?;
    url.query_pairs_mut()
        .append_pair("q", q)
        .append_pair("limit", &lim.to_string());
    let data = sc_get_json(client, url.as_str()).await?;
    let tracks = data
        .get("collection")
        .and_then(Value::as_array)
        .map(|arr| arr.iter().filter_map(parse_track).collect())
        .unwrap_or_default();
    Ok(tracks)
}

#[derive(Debug, PartialEq, Eq)]
struct PickedTranscoding {
    url: String,
    protocol: String,
    mime_type: String,
    snipped: bool,
}

fn pick_best_transcoding(transcodings: &[Value]) -> Option<PickedTranscoding> {
    let mut scored: Vec<(i32, PickedTranscoding)> = Vec::new();
    for tc in transcodings {
        let Some(url) = tc.get("url").and_then(Value::as_str) else {
            continue;
        };
        let protocol = tc.pointer("/format/protocol").and_then(Value::as_str).unwrap_or("");
        let mime = tc.pointer("/format/mime_type").and_then(Value::as_str).unwrap_or("");
        // Skip encrypted DRM streams.
        if protocol.contains("encrypted") {
            continue;
        }
        let snipped = tc.get("snipped").and_then(Value::as_bool).unwrap_or(false);
        let mime_lc = mime.to_ascii_lowercase();

        let mut score = if protocol == "progressive" && mime_lc.contains("mpeg") {
            100
        } else if protocol == "hls" && mime_lc.contains("mp4") {
            90
        } else if protocol == "hls" && (mime_lc.contains("mpeg") || mime_lc.contains("mpegurl")) {
            80
        } else if protocol == "progressive" {
            70
        } else if protocol == "hls" && !mime_lc.contains("ogg") {
            60
        } else if protocol == "hls" {
            20
        } else {
            continue;
        };
        if !snipped {
            score += 200;
        }
        scored.push((
            score,
            PickedTranscoding {
                url: url.to_string(),
                protocol: protocol.to_string(),
                mime_type: mime.to_string(),
                snipped,
            },
        ));
    }
    scored.sort_by_key(|a| std::cmp::Reverse(a.0));
    scored.into_iter().next().map(|(_, p)| p)
}

pub async fn resolve_stream(client: &reqwest::Client, track_id: u64) -> Result<ScStreamInfo, String> {
    let track_url = format!("{API_BASE}/tracks/{track_id}");
    let data = sc_get_json(client, &track_url).await?;
    let transcodings = data
        .pointer("/media/transcodings")
        .and_then(Value::as_array)
        .ok_or_else(|| "Brak strumienia audio dla tego utworu SoundCloud.".to_string())?;
    let picked = pick_best_transcoding(transcodings)
        .ok_or_else(|| "Nieobsługiwany format strumienia SoundCloud.".to_string())?;

    let mut media_url = picked.url.clone();
    if let Some(auth) = data.get("track_authorization").and_then(Value::as_str) {
        let sep = if media_url.contains('?') { '&' } else { '?' };
        media_url = format!("{media_url}{sep}track_authorization={auth}");
    }
    let resolved = sc_get_json(client, &media_url).await?;
    let stream_url = resolved
        .get("url")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "SoundCloud nie zwrócił adresu strumienia.".to_string())?
        .to_string();

    Ok(ScStreamInfo {
        url: stream_url,
        protocol: picked.protocol,
        mime_type: picked.mime_type,
        snipped: picked.snipped,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn extracts_client_id_from_bundle() {
        let js = r#"var x=1,client_id:"ZQwbK1JR6Svs9xsJzQ0oDqiegz0A2U8d",y=2;"#;
        assert_eq!(extract_client_id(js).as_deref(), Some("ZQwbK1JR6Svs9xsJzQ0oDqiegz0A2U8d"));
    }

    #[test]
    fn offers_a_download_only_where_the_uploader_does() {
        assert!(is_downloadable(&json!({ "downloadable": true, "has_downloads_left": true })));
        assert!(!is_downloadable(&json!({ "downloadable": true, "has_downloads_left": false })));
        assert!(!is_downloadable(&json!({ "downloadable": false })));
        assert!(!is_downloadable(&json!({})));
    }

    #[test]
    fn upgrades_soundcloud_artwork_resolution() {
        assert_eq!(
            upgrade_artwork(Some("https://i1.sndcdn.com/artworks-abc-large.jpg")).as_deref(),
            Some("https://i1.sndcdn.com/artworks-abc-t500x500.jpg")
        );
    }

    #[test]
    fn normalizes_urls_and_detects_likes() {
        let (u, likes) = validate_and_normalize_url("https://m.soundcloud.com/sentino/likes?utm_source=x").unwrap();
        assert_eq!(u.as_str(), "https://soundcloud.com/sentino");
        assert!(likes);

        let (u2, likes2) = validate_and_normalize_url("https://soundcloud.com/u/track?secret_token=s-abc&si=123").unwrap();
        assert_eq!(u2.as_str(), "https://soundcloud.com/u/track?secret_token=s-abc");
        assert!(!likes2);

        assert!(validate_and_normalize_url("https://evil.example/track").is_err());
    }

    #[test]
    fn prefers_progressive_mp3_then_aac_hls_and_skips_encrypted() {
        let tcs = vec![
            json!({ "url": "https://a/enc", "snipped": false, "format": { "protocol": "ctr-encrypted-hls", "mime_type": "audio/mp4" } }),
            json!({ "url": "https://a/mp3hls", "snipped": false, "format": { "protocol": "hls", "mime_type": "audio/mpegurl" } }),
            json!({ "url": "https://a/aachls", "snipped": false, "format": { "protocol": "hls", "mime_type": "audio/mp4; codecs=\"mp4a.40.2\"" } }),
        ];
        let picked = pick_best_transcoding(&tcs).unwrap();
        assert_eq!(picked.url, "https://a/aachls");
        assert_eq!(picked.protocol, "hls");

        let with_prog = vec![
            json!({ "url": "https://a/aachls", "snipped": false, "format": { "protocol": "hls", "mime_type": "audio/mp4; codecs=\"mp4a.40.2\"" } }),
            json!({ "url": "https://a/prog", "snipped": false, "format": { "protocol": "progressive", "mime_type": "audio/mpeg" } }),
        ];
        assert_eq!(pick_best_transcoding(&with_prog).unwrap().url, "https://a/prog");
    }
}
