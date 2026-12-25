/** Plays one recorded DJ line. One element for all of them: iPhone only unlocks it once, by a tap. */
import { SILENT_WAV_DATA_URI } from '@/player/backgroundAudio';
import { DJ_LINES, type DjLineKind } from './lines';

let audio: HTMLAudioElement | null = null;
let objectUrl = '';
const lastPick: Partial<Record<DjLineKind, number>> = {};

export interface DjCue { text: string; play: () => Promise<void>; stop: () => void }

export function djCue(kind: DjLineKind, volume: number, random: () => number = Math.random): DjCue {
  const lines = DJ_LINES[kind];
  let i = Math.floor(random() * lines.length);
  if (i === lastPick[kind]) i = (i + 1) % lines.length;
  lastPick[kind] = i;
  let finish = () => {};
  return {
    text: lines[i]!,
    play: () =>
      new Promise<void>((resolve) => {
        if (!audio) {
          // Still inside the tap that started the DJ: play silence so the phone lets this element talk.
          audio = new Audio(SILENT_WAV_DATA_URI);
          void Promise.resolve(audio.play()).catch(() => {});
        }
        const el = audio;
        let over = false;
        // A voice that cannot play must never keep the song waiting.
        const timeout = window.setTimeout(() => finish(), 12_000);
        finish = () => {
          over = true;
          window.clearTimeout(timeout);
          el.onended = el.onerror = null;
          finish = () => {};
          resolve();
        };
        el.onended = el.onerror = null;
        // Through a blob: not every WebView can play a file straight from the app's own protocol.
        void fetch(`${import.meta.env.BASE_URL}dj/${kind}_${String(i + 1).padStart(2, '0')}.mp3`)
          .then((res) => (res.ok ? res.blob() : Promise.reject(new Error(String(res.status)))))
          .then((blob) => {
            if (over) return;
            if (objectUrl) URL.revokeObjectURL(objectUrl);
            objectUrl = URL.createObjectURL(blob);
            el.src = objectUrl;
            el.volume = Math.max(0, Math.min(1, volume));
            el.onended = el.onerror = () => finish();
            return el.play();
          })
          .catch(() => finish());
      }),
    stop: () => {
      audio?.pause();
      finish();
    },
  };
}
