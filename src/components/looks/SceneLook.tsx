/** Experimental "Scene": the cover fills the screen and its lower edge is water that moves with the music. */
import { useEffect, useRef } from 'react';
import type { Track } from '@/core/types';
import { useT } from '@/i18n';
import { artistNames, artworkUrl } from '@/lib/utils';
import { eqSpectrum } from '@/lib/youtubeEq';
import { usePlayer } from '@/player/store';
import { useSettings } from '@/stores/settings';
import { Artwork } from '../Artwork';
import { ProgressBar, TransportControls } from '../PlayerControls';
import { VideoSlot } from '../VideoHost';
import { LookActions, useSungLine } from './shared';

/** How hard the bass hits right now, 0..1: from the sound where it can be read, else a steady pulse. */
function bass(bins: Uint8Array<ArrayBuffer>, clock: number): number {
  const analyser = eqSpectrum();
  if (analyser) {
    analyser.getByteFrequencyData(bins);
    const hz = analyser.context.sampleRate / analyser.fftSize;
    let sum = 0;
    let count = 0;
    for (let i = Math.max(1, Math.round(40 / hz)); i <= Math.round(150 / hz) && i < bins.length; i++) {
      sum += bins[i]!;
      count++;
    }
    const level = count ? sum / count / 255 : 0;
    if (level > 0.02) return Math.min(1, level * level * 1.4);
  }
  return Math.exp(-((clock * 1.6) % 1) * 5);
}

function useWater(url: string | undefined) {
  const ref = useRef<HTMLCanvasElement>(null);
  const playing = usePlayer((s) => s.status === 'playing');
  const still = useSettings((s) => s.reduceMotion);
  const playingRef = useRef(playing);
  playingRef.current = playing;

  useEffect(() => {
    const view = ref.current;
    const ctx = view?.getContext('2d');
    if (!view || !ctx) return;
    // The cover, already cut to the window: every frame copies from here.
    const picture = document.createElement('canvas');
    const image = new Image();
    let ready = false;
    let clock = 0;
    const bins = new Uint8Array(2048);
    const motes = Array.from({ length: 56 }, (_, i) => ({ x: ((i * 211) % 997) / 997, y: ((i * 137) % 983) / 983, r: 0.6 + (i % 5) * 0.35, v: 0.008 + (i % 7) * 0.004, p: i }));

    const paint = (beat: number, dt: number) => {
      const w = view.width;
      const h = view.height;
      const zoom = 1.035 + Math.sin(clock / 7) * 0.025;
      const left = (w - w * zoom) / 2;
      const up = -(zoom - 1) * h * 0.4;
      ctx.drawImage(picture, left, up, w * zoom, h * zoom);
      const shore = Math.round(h * 0.78);
      for (let y = shore; y < h; y += 3) {
        const depth = (y - shore) / (h - shore);
        const push = Math.sin(y * 0.11 - clock * 2.6) * (2 + depth * 16) * (0.6 + beat * 0.8) + Math.sin(y * 0.047 + clock * 1.3) * depth * 9;
        const from = Math.max(0, shore - (y - shore) * 1.5);
        ctx.drawImage(picture, -left / zoom, (from - up) / zoom, w / zoom, 4 / zoom, push - 16, y, w + 32, 4);
        ctx.fillStyle = `rgba(14, 9, 30, ${0.2 + depth * 0.45})`;
        ctx.fillRect(0, y, w, 3);
      }
      for (const m of motes) {
        m.y -= m.v * dt * (1 + beat);
        if (m.y < 0) m.y = 0.78;
        ctx.fillStyle = `rgba(255, 228, 196, ${0.14 + 0.3 * beat * ((m.p % 3) / 2) + 0.1 * Math.sin(clock * 2 + m.p)})`;
        ctx.beginPath();
        ctx.arc(m.x * w + Math.sin(clock * 0.6 + m.p) * 14, m.y * h, m.r * (1 + beat * 0.5), 0, 6.283);
        ctx.fill();
      }
    };

    const compose = () => {
      const w = view.clientWidth;
      const h = view.clientHeight;
      if (!w || !h) return;
      view.width = picture.width = w;
      view.height = picture.height = h;
      const cut = picture.getContext('2d');
      ready = !!cut && image.naturalWidth > 0;
      if (!cut || !ready) return;
      // YouTube's small thumbnails are 4:3 with black bars above and below the picture.
      const bars = /i\.ytimg\.com\/.*\/(hq|sd)?default\./.test(image.src) ? image.naturalHeight * 0.125 : 0;
      const tall = image.naturalHeight - 2 * bars;
      const k = Math.max(w / image.naturalWidth, h / tall);
      // A small cover blown up this far looks better slightly soft than in blocks.
      cut.filter = k > 2.4 ? 'blur(2px)' : 'none';
      cut.drawImage(image, 0, bars, image.naturalWidth, tall, (w - image.naturalWidth * k) / 2, (h - tall * k) * 0.35, image.naturalWidth * k, tall * k);
      paint(0, 0);
    };

    if (url) {
      image.referrerPolicy = 'no-referrer';
      image.onload = compose;
      image.src = url;
    }
    const sizes = new ResizeObserver(compose);
    sizes.observe(view);

    let frame = 0;
    let last = 0;
    let due = 0;
    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      const on = playingRef.current;
      // 60 frames a second, also on screens that refresh faster; half that while paused.
      if (now < due - 2) return;
      // Half the frames in lite mode.
      due = Math.max(due, now - 8) + 1000 / ((on ? 60 : 30) / (useSettings.getState().liteMode ? 2 : 1));
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (!ready) return;
      // Paused, the water still drifts, only slower and without the beat.
      clock += on ? dt : dt * 0.3;
      paint(on ? bass(bins, clock) : 0, on ? dt : 0);
    };
    if (!still) frame = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(frame);
      sizes.disconnect();
      image.onload = null;
    };
  }, [url, still]);

  return ref;
}

export function SceneLook({ track, video }: { track: Track | undefined; video: boolean }) {
  const t = useT();
  const water = useWater(artworkUrl(track?.artwork, 1200));
  const { before, now } = useSungLine(track);
  const queue = usePlayer((s) => s.queue);
  const index = usePlayer((s) => s.index);
  const next = queue.slice(index + 1, index + 4);

  return (
    <>
      <canvas ref={water} className="absolute inset-0 h-full w-full" />
      <div className="look-shade pointer-events-none absolute inset-0" />
      <div className="relative flex h-full flex-col justify-between gap-4 px-5 pb-5 pt-20 sm:px-12 sm:pb-8">
        <div className="min-h-0 max-w-3xl overflow-hidden" aria-live="polite">
          <p className="truncate font-display text-lg font-bold text-white/45 sm:text-xl">{before}</p>
          <p key={now} className="look-line font-display text-2xl font-bold leading-tight sm:text-4xl">{now}</p>
        </div>
        <div className="flex flex-col gap-5 min-[900px]:flex-row min-[900px]:items-end min-[900px]:justify-between">
          <div className="min-w-0 flex-1 min-[900px]:max-w-[820px]">
            <p className="truncate text-base font-semibold text-white/85 sm:text-lg">
              {track ? [artistNames(track.artists), track.album?.name].filter(Boolean).join('  ·  ') : ''}
            </p>
            <h1 className="look-title mt-1 line-clamp-2 font-display font-black">{track?.title ?? t('player.nothing')}</h1>
            <ProgressBar className="look-progress mt-3 max-w-[660px]" />
            <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-3">
              <TransportControls size="lg" />
              <LookActions track={track} />
            </div>
          </div>
          {video ? (
            // YouTube's own player has to stay visible while it is the one playing.
            <VideoSlot priority={12} className="order-first h-[200px] w-full max-w-[356px] shrink-0 min-[900px]:order-last" />
          ) : next.length > 0 && (
            <div className="hidden shrink-0 min-[900px]:block">
              <p className="mb-2 text-sm font-semibold text-white/70">{t('look.next')}</p>
              <div className="flex gap-3">
                {next.map((song, i) => (
                  <button key={`${song.id}-${i}`} type="button" className="look-thumb" title={`${song.title} · ${artistNames(song.artists)}`} aria-label={song.title} onClick={() => usePlayer.getState().jumpTo(index + 1 + i)}>
                    <Artwork src={song.artwork} size={160} className="h-[72px] w-[72px]" rounded="rounded-2xl" />
                  </button>
                ))}
              </div>
              <p className="mt-2 max-w-[240px] truncate text-sm font-semibold">{next[0]!.title}  ·  {artistNames(next[0]!.artists)}</p>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
