import { isIos } from '@/lib/platform';

/**
 * Tiny valid 1-sample silent PCM WAV (44 bytes).
 * Playing a muted/silent looping `<audio>` on mobile keeps the OS audio session
 * and WebView JS event loop alive across track transitions (while resolving the
 * next SoundCloud/Bandcamp/Spotify URL) and while iframe-based sources (YouTube)
 * play in the background on iOS and Android.
 */
export const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

let keepAliveAudio: HTMLAudioElement | null = null;
let stopTimer: number | null = null;
let activeSession = false;

function ensureAudio(): HTMLAudioElement | null {
  if (typeof Audio === 'undefined') return null;
  if (!keepAliveAudio) {
    const audio = new Audio(SILENT_WAV_DATA_URI);
    audio.loop = true;
    audio.volume = 0.001;
    audio.preload = 'auto';
    audio.setAttribute('playsinline', '');
    audio.setAttribute('webkit-playsinline', '');
    keepAliveAudio = audio;
  }
  return keepAliveAudio;
}

function activateNativeSession(): void {
  if (!isIos()) return;
  void import('@tauri-apps/api/core')
    .then(({ invoke }) => invoke('activate_background_audio'))
    .catch(() => {});
}

/**
 * Keeps the iOS WKWebView and native AVAudioSession alive while playback is active
 * (including `loading` / `buffering` between tracks) for every music source.
 * Android uses MediaService (foreground service + WakeLock) natively and does not
 * need a second silent `<audio>` element that could contend for WebView audio focus.
 */
export function syncBackgroundAudio(active: boolean): void {
  if (!isIos()) return;
  if (active) {
    if (stopTimer !== null) {
      window.clearTimeout(stopTimer);
      stopTimer = null;
    }
    if (!activeSession) {
      activeSession = true;
      activateNativeSession();
    }
    const audio = ensureAudio();
    if (audio && audio.paused) {
      void audio.play().catch(() => {});
    }
    return;
  }

  // Keep alive briefly after pause so quick skips or track switches never drop the session.
  if (stopTimer === null && activeSession) {
    stopTimer = window.setTimeout(() => {
      stopTimer = null;
      activeSession = false;
      keepAliveAudio?.pause();
    }, 5000);
  }
}

export function stopBackgroundAudio(): void {
  if (stopTimer !== null) {
    window.clearTimeout(stopTimer);
    stopTimer = null;
  }
  activeSession = false;
  keepAliveAudio?.pause();
}
