import type { Track } from '@/core/types';
import { useSettings } from '@/stores/settings';
import { artistNames } from '@/lib/utils';

/** Minimal pure-TS MD5 for Last.fm API request signing (no external deps). */
function md5(str: string): string {
  const bytes = new TextEncoder().encode(str);
  const len = bytes.length;
  const bitLen = len * 8;
  const paddedLen = (((len + 8) >> 6) + 1) << 6;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[len] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, bitLen >>> 0, true);
  view.setUint32(paddedLen - 4, Math.floor(bitLen / 0x100000000) >>> 0, true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  const s = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
  ];
  const K = new Uint32Array(64);
  for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0;

  for (let offset = 0; offset < paddedLen; offset += 64) {
    const M = new Uint32Array(16);
    for (let j = 0; j < 16; j++) M[j] = view.getUint32(offset + j * 4, true);
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F: number, g: number;
      if (i < 16) { F = (B & C) | (~B & D); g = i; }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
      else { F = C ^ (B | ~D); g = (7 * i) % 16; }
      F = (F + A + K[i] + M[g]) >>> 0;
      A = D;
      D = C;
      C = B;
      B = (B + ((F << s[i]) | (F >>> (32 - s[i])))) >>> 0;
    }
    a0 = (a0 + A) >>> 0;
    b0 = (b0 + B) >>> 0;
    c0 = (c0 + C) >>> 0;
    d0 = (d0 + D) >>> 0;
  }

  const out = new Uint8Array(16);
  const ov = new DataView(out.buffer);
  ov.setUint32(0, a0, true);
  ov.setUint32(4, b0, true);
  ov.setUint32(8, c0, true);
  ov.setUint32(12, d0, true);
  return Array.from(out, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function postListenBrainz(token: string, listenType: 'playing_now' | 'single', track: Track, timestampSec?: number) {
  const payloadItem: Record<string, unknown> = {
    track_metadata: {
      artist_name: artistNames(track.artists) || 'Unknown Artist',
      track_name: track.title,
      ...(track.album?.name ? { release_name: track.album.name } : {}),
      additional_info: {
        media_player: 'Larpify',
        submission_client: 'Larpify',
        ...(track.durationSec ? { duration: Math.round(track.durationSec) } : {}),
      },
    },
  };
  if (listenType === 'single' && timestampSec) payloadItem.listened_at = timestampSec;

  await fetch('https://api.listenbrainz.org/1/submit-listens', {
    method: 'POST',
    headers: {
      Authorization: `Token ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ listen_type: listenType, payload: [payloadItem] }),
  });
}

async function postLastFm(
  method: 'track.updateNowPlaying' | 'track.scrobble',
  track: Track,
  apiKey: string,
  apiSecret: string,
  sessionKey: string,
  timestampSec?: number,
) {
  const params: Record<string, string> = {
    method,
    api_key: apiKey,
    sk: sessionKey,
    artist: artistNames(track.artists) || 'Unknown Artist',
    track: track.title,
  };
  if (track.album?.name) params.album = track.album.name;
  if (track.durationSec) params.duration = String(Math.round(track.durationSec));
  if (method === 'track.scrobble' && timestampSec) params.timestamp = String(timestampSec);

  const sigBase = Object.keys(params).sort().map((k) => `${k}${params[k]}`).join('') + apiSecret;
  const body = new URLSearchParams({ ...params, api_sig: md5(sigBase), format: 'json' });
  await fetch('https://ws.audioscrobbler.com/2.0/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
}

export function scrobbleNowPlaying(track: Track): void {
  const { listenBrainzToken, lastFmApiKey, lastFmApiSecret, lastFmSessionKey } = useSettings.getState();
  if (listenBrainzToken.trim()) {
    void postListenBrainz(listenBrainzToken.trim(), 'playing_now', track).catch(() => {});
  }
  if (lastFmApiKey.trim() && lastFmApiSecret.trim() && lastFmSessionKey.trim()) {
    void postLastFm('track.updateNowPlaying', track, lastFmApiKey.trim(), lastFmApiSecret.trim(), lastFmSessionKey.trim()).catch(() => {});
  }
}

export function scrobbleTrack(track: Track, startedAtMs?: number): void {
  const { listenBrainzToken, lastFmApiKey, lastFmApiSecret, lastFmSessionKey } = useSettings.getState();
  const ts = Math.floor((startedAtMs ?? Date.now()) / 1000);
  if (listenBrainzToken.trim()) {
    void postListenBrainz(listenBrainzToken.trim(), 'single', track, ts).catch(() => {});
  }
  if (lastFmApiKey.trim() && lastFmApiSecret.trim() && lastFmSessionKey.trim()) {
    void postLastFm('track.scrobble', track, lastFmApiKey.trim(), lastFmApiSecret.trim(), lastFmSessionKey.trim(), ts).catch(() => {});
  }
}
