//! Bandcamp public metadata, search, album/track link resolution, and MP3 stream resolver.
//! Reads Bandcamp's public `data-tralbum` embedded JSON and `fuzzysearch` autocomplete API —
//! no API key or account required. Stream URLs (`t4.bcbits.com`) are refreshed on demand
//! and cached briefly in memory so playback is instant and never expires mid-session.

use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

const STREAM_CACHE_TTL: Duration = Duration::from_secs(20 * 60);

static STREAM_CACHE: LazyLock<Mutex<HashMap<String, (String, Instant)>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct BcTrackDto {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub album: Option<String>,
    pub artwork: Option<String>,
    pub duration_sec: Option<u64>,
    pub page_url: String,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct BcResolveResult {
    /// `"track"` or `"album"`
    pub kind: String,
    pub title: String,
    pub artist: String,
    pub artwork: Option<String>,
    pub url: String,
    pub track: Option<BcTrackDto>,
    pub tracks: Vec<BcTrackDto>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct BcSearchHit {
    /// `"track"` or `"album"`
    pub kind: String,
    pub title: String,
    pub artist: String,
    pub album: Option<String>,
    pub url: String,
    pub artwork: Option<String>,
}

/// Bandcamp's autocomplete API occasionally duplicates the origin prefix
/// (e.g. `https://artist.bandcamp.comhttps://artist.bandcamp.com/album/foo`).
fn clean_bc_url(raw: &str) -> String {
    let s = raw.trim();
    if let Some(idx) = s.rfind("https://") {
        if idx > 0 {
            return s[idx..].to_string();
        }
    }
    if let Some(idx) = s.rfind("http://") {
        if idx > 0 {
            return s[idx..].to_string();
        }
    }
    s.to_string()
}

fn validate_bc_url(raw: &str) -> Result<reqwest::Url, String> {
    let cleaned = clean_bc_url(raw);
    let with_scheme = if cleaned.starts_with("http://") || cleaned.starts_with("https://") {
        cleaned
    } else {
        format!("https://{cleaned}")
    };
    let mut parsed = reqwest::Url::parse(&with_scheme).map_err(|e| format!("Invalid URL: {e}"))?;
    if parsed.scheme() != "https" && parsed.scheme() != "http" {
        return Err("Only http/https Bandcamp URLs are supported".into());
    }
    let host = parsed.host_str().unwrap_or("").to_ascii_lowercase();
    if host != "bandcamp.com" && !host.ends_with(".bandcamp.com") {
        return Err(format!("Not a Bandcamp URL: {host}"));
    }
    parsed.set_fragment(None);
    parsed.set_query(None);
    Ok(parsed)
}

fn decode_html_entities(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(pos) = rest.find('&') {
        out.push_str(&rest[..pos]);
        let after = &rest[pos + 1..];
        if let Some(semi) = after.find(';') {
            let entity = &after[..semi];
            let decoded: Option<char> = match entity {
                "quot" => Some('"'),
                "amp" => Some('&'),
                "apos" => Some('\''),
                "lt" => Some('<'),
                "gt" => Some('>'),
                _ if entity.starts_with("#x") || entity.starts_with("#X") => {
                    u32::from_str_radix(&entity[2..], 16).ok().and_then(char::from_u32)
                }
                _ if entity.starts_with('#') => entity[1..].parse::<u32>().ok().and_then(char::from_u32),
                _ => None,
            };
            if let Some(ch) = decoded {
                out.push(ch);
                rest = &after[semi + 1..];
                continue;
            }
        }
        out.push('&');
        rest = after;
    }
    out.push_str(rest);
    out
}

fn extract_tralbum_json(html: &str) -> Result<Value, String> {
    let marker = "data-tralbum=\"";
    let start = html
        .find(marker)
        .ok_or_else(|| "Nie znaleziono danych utworu/albumu na tej stronie Bandcamp.".to_string())?
        + marker.len();
    let tail = &html[start..];
    let end = tail
        .find('"')
        .ok_or_else(|| "Uszkodzone metadane Bandcamp.".to_string())?;
    let decoded = decode_html_entities(&tail[..end]);
    serde_json::from_str::<Value>(&decoded).map_err(|e| format!("Invalid Bandcamp JSON: {e}"))
}

fn artwork_from_id(art_id: Option<u64>) -> Option<String> {
    let id = art_id.filter(|&n| n > 0)?;
    Some(format!("https://f4.bcbits.com/img/a{id}_10.jpg"))
}

fn cache_stream(key: &str, stream_url: &str) {
    if let Ok(mut map) = STREAM_CACHE.lock() {
        if map.len() > 250 {
            map.retain(|_, (_, ts)| ts.elapsed() < STREAM_CACHE_TTL);
        }
        map.insert(key.to_string(), (stream_url.to_string(), Instant::now()));
    }
}

fn get_cached_stream(key: &str) -> Option<String> {
    if let Ok(map) = STREAM_CACHE.lock() {
        if let Some((url, ts)) = map.get(key) {
            if ts.elapsed() < STREAM_CACHE_TTL {
                return Some(url.clone());
            }
        }
    }
    None
}

fn parse_tralbum(page_url: &reqwest::Url, json: &Value) -> Result<BcResolveResult, String> {
    let origin = page_url.origin().ascii_serialization();
    let artist = json
        .get("artist")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Bandcamp")
        .to_string();
    let item_type = json.get("item_type").and_then(Value::as_str).unwrap_or("");
    let title = json
        .pointer("/current/title")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&artist)
        .to_string();
    let album_art = artwork_from_id(json.get("art_id").and_then(Value::as_u64));
    let is_album = item_type == "album" || page_url.path().contains("/album/");

    let raw_tracks = json
        .get("trackinfo")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();

    let mut tracks = Vec::new();
    for item in raw_tracks {
        let Some(mp3) = item.pointer("/file/mp3-128").and_then(Value::as_str).filter(|s| !s.is_empty()) else {
            continue;
        };
        let Some(track_title) = item.get("title").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()) else {
            continue;
        };
        let tid = item
            .get("track_id")
            .or_else(|| item.get("id"))
            .and_then(Value::as_u64)
            .map(|n| n.to_string())
            .unwrap_or_else(|| format!("bc-{}", tracks.len() + 1));
        let track_page = item
            .get("title_link")
            .and_then(Value::as_str)
            .filter(|s| !s.is_empty())
            .map(|link| {
                if link.starts_with("http://") || link.starts_with("https://") {
                    clean_bc_url(link)
                } else {
                    format!("{origin}{link}")
                }
            })
            .unwrap_or_else(|| page_url.to_string());
        let duration_sec = item
            .get("duration")
            .and_then(Value::as_f64)
            .map(|d| d.round() as u64)
            .filter(|&s| s > 0);
        let track_art = artwork_from_id(item.get("art_id").and_then(Value::as_u64)).or_else(|| album_art.clone());

        // Pre-warm stream cache so hitting Play right after resolving is instant.
        cache_stream(&format!("{track_page}#{tid}"), mp3);
        cache_stream(&format!("{}#{tid}", page_url.as_str()), mp3);

        tracks.push(BcTrackDto {
            id: tid,
            title: track_title.to_string(),
            artist: artist.clone(),
            album: if is_album { Some(title.clone()) } else { None },
            artwork: track_art,
            duration_sec,
            page_url: track_page,
        });
    }

    if tracks.is_empty() {
        return Err("Brak dostępnego darmowego strumienia dla tego wydania Bandcamp.".into());
    }

    let kind = if is_album { "album" } else { "track" };
    let first = tracks.first().cloned();
    Ok(BcResolveResult {
        kind: kind.into(),
        title,
        artist,
        artwork: album_art.or_else(|| first.as_ref().and_then(|t| t.artwork.clone())),
        url: page_url.to_string(),
        track: if kind == "track" { first } else { None },
        tracks,
    })
}

pub async fn resolve(client: &reqwest::Client, raw_url: &str) -> Result<BcResolveResult, String> {
    let url = validate_bc_url(raw_url)?;
    let res = client
        .get(url.as_str())
        .send()
        .await
        .map_err(|e| format!("Bandcamp request failed: {e}"))?;
    let status = res.status().as_u16();
    if status == 404 {
        return Err("Nie znaleziono strony Bandcamp.".into());
    }
    if !res.status().is_success() {
        return Err(format!("Bandcamp HTTP {status}"));
    }
    let final_url = res.url().clone();
    let html = res
        .text()
        .await
        .map_err(|e| format!("Bandcamp read failed: {e}"))?;
    let json = extract_tralbum_json(&html)?;
    parse_tralbum(&final_url, &json)
}

pub async fn resolve_stream(
    client: &reqwest::Client,
    page_url: &str,
    track_id: Option<&str>,
) -> Result<String, String> {
    let url = validate_bc_url(page_url)?;
    let cache_key = format!("{}#{}", url.as_str(), track_id.unwrap_or(""));
    if let Some(hit) = get_cached_stream(&cache_key) {
        return Ok(hit);
    }

    let res = client
        .get(url.as_str())
        .send()
        .await
        .map_err(|e| format!("Bandcamp stream fetch failed: {e}"))?;
    if !res.status().is_success() {
        return Err(format!("Bandcamp HTTP {}", res.status().as_u16()));
    }
    let html = res
        .text()
        .await
        .map_err(|e| format!("Bandcamp read failed: {e}"))?;
    let json = extract_tralbum_json(&html)?;
    let trackinfo = json
        .get("trackinfo")
        .and_then(Value::as_array)
        .ok_or_else(|| "Brak danych strumienia Bandcamp.".to_string())?;

    let mut fallback: Option<String> = None;
    for item in trackinfo {
        let Some(mp3) = item.pointer("/file/mp3-128").and_then(Value::as_str).filter(|s| !s.is_empty()) else {
            continue;
        };
        let tid = item
            .get("track_id")
            .or_else(|| item.get("id"))
            .and_then(Value::as_u64)
            .map(|n| n.to_string());
        if let Some(ref id_str) = tid {
            cache_stream(&format!("{}#{id_str}", url.as_str()), mp3);
        }
        if let Some(wanted) = track_id {
            if tid.as_deref() == Some(wanted) {
                cache_stream(&cache_key, mp3);
                return Ok(mp3.to_string());
            }
        }
        if fallback.is_none() {
            fallback = Some(mp3.to_string());
        }
    }

    if let Some(mp3) = fallback {
        cache_stream(&cache_key, &mp3);
        return Ok(mp3);
    }
    Err("Brak darmowego strumienia MP3 dla tego utworu Bandcamp.".into())
}

pub async fn search(client: &reqwest::Client, query: &str, limit: u32) -> Result<Vec<BcSearchHit>, String> {
    let q = query.trim();
    if q.is_empty() {
        return Ok(Vec::new());
    }
    let mut url = reqwest::Url::parse("https://bandcamp.com/api/fuzzysearch/2/app_autocomplete")
        .map_err(|e| e.to_string())?;
    url.query_pairs_mut()
        .append_pair("q", q)
        .append_pair("param_with_locations", "true");

    let res = client
        .get(url.as_str())
        .send()
        .await
        .map_err(|e| format!("Bandcamp search failed: {e}"))?;
    if !res.status().is_success() {
        return Err(format!("Bandcamp search HTTP {}", res.status().as_u16()));
    }
    let body = res
        .text()
        .await
        .map_err(|e| format!("Bandcamp search read failed: {e}"))?;
    let json: Value = serde_json::from_str(&body).map_err(|e| format!("Invalid Bandcamp search JSON: {e}"))?;

    let mut out = Vec::new();
    let max_items = limit.clamp(1, 30) as usize;
    if let Some(arr) = json.get("results").and_then(Value::as_array) {
        for item in arr {
            if out.len() >= max_items {
                break;
            }
            let rtype = item.get("type").and_then(Value::as_str).unwrap_or("");
            if rtype != "t" && rtype != "a" {
                continue;
            }
            let Some(raw_url) = item.get("url").and_then(Value::as_str) else {
                continue;
            };
            let Ok(valid_url) = validate_bc_url(raw_url) else {
                continue;
            };
            let Some(title) = item.get("name").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()) else {
                continue;
            };
            let artist = item
                .get("band_name")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("Bandcamp")
                .to_string();
            let album = item
                .get("album_name")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string);
            let artwork = artwork_from_id(item.get("art_id").and_then(Value::as_u64))
                .or_else(|| item.get("img").and_then(Value::as_str).map(str::to_string));

            out.push(BcSearchHit {
                kind: if rtype == "t" { "track".into() } else { "album".into() },
                title: title.to_string(),
                artist,
                album,
                url: valid_url.to_string(),
                artwork,
            });
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn cleans_duplicated_bandcamp_autocomplete_urls() {
        assert_eq!(
            clean_bc_url("https://aphextwin.bandcamp.comhttps://aphextwin.bandcamp.com/album/drukqs"),
            "https://aphextwin.bandcamp.com/album/drukqs"
        );
        assert!(validate_bc_url("https://aphextwin.bandcamp.com/album/drukqs?from=search").is_ok());
        assert!(validate_bc_url("https://evil.example/album/x").is_err());
    }

    #[test]
    fn decodes_html_entities_in_tralbum_attribute() {
        let html = r#"<script data-tralbum="{&quot;artist&quot;:&quot;A &amp; B&quot;,&quot;current&quot;:{&quot;title&quot;:&quot;Rock &#39;n&#39; Roll&quot;}}"></script>"#;
        let json = extract_tralbum_json(html).unwrap();
        assert_eq!(json["artist"], "A & B");
        assert_eq!(json["current"]["title"], "Rock 'n' Roll");
    }

    #[test]
    fn parses_tralbum_album_and_skips_unstreamable_tracks() {
        let url = reqwest::Url::parse("https://aphextwin.bandcamp.com/album/drukqs").unwrap();
        let data = json!({
            "artist": "Aphex Twin",
            "item_type": "album",
            "art_id": 2683258024u64,
            "current": { "title": "Drukqs" },
            "trackinfo": [
                {
                    "track_id": 1001,
                    "title": "Jynweythek",
                    "title_link": "/track/jynweythek",
                    "duration": 143.88,
                    "file": { "mp3-128": "https://t4.bcbits.com/stream/abc/mp3-128/1001" }
                },
                {
                    "track_id": 1002,
                    "title": "Preorder Only",
                    "title_link": "/track/preorder",
                    "duration": 200.0,
                    "file": null
                }
            ]
        });
        let res = parse_tralbum(&url, &data).unwrap();
        assert_eq!(res.kind, "album");
        assert_eq!(res.artwork.as_deref(), Some("https://f4.bcbits.com/img/a2683258024_10.jpg"));
        assert_eq!(res.tracks.len(), 1);
        assert_eq!(res.tracks[0].page_url, "https://aphextwin.bandcamp.com/track/jynweythek");
        assert_eq!(res.tracks[0].duration_sec, Some(144));
    }
}
