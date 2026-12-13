import type { PlaybackSource } from '@/core/types';

export type EngineState = 'idle' | 'loading' | 'playing' | 'paused' | 'buffering' | 'ended';

export interface EngineError {
  code: 'embed_blocked' | 'not_found' | 'invalid' | 'html5' | 'unknown';
  raw?: number;
}

export interface EngineEvents {
  onState(state: EngineState): void;
  onError(err: EngineError): void;
  onReady(): void;
  /** Another device took the account over, so playback here stopped. */
  onElsewhere?(): void;
}

/** Abstraction over a concrete player so other sources can be added later. */
export interface PlaybackEngine {
  readonly kind: PlaybackSource['kind'];
  mount(container: HTMLElement, events: EngineEvents): Promise<void>;
  load(source: PlaybackSource, opts: { autoplay: boolean; startSec?: number }): void;
  play(): void;
  pause(): void;
  seek(sec: number): void;
  setVolume(volume0to100: number): void;
  setMuted(muted: boolean): void;
  setPlaybackRate?(rate: number): void;
  currentTime(): number;
  duration(): number;
}
