import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { MonitorPlay, Move } from 'lucide-react';
import { engine, usePlayer } from '@/player/store';
import { useLoadedEngine } from '@/player/multiEngine';
import { isSpotifySignedIn } from '@/services/spotifyAuth';
import { useSettings } from '@/stores/settings';
import { useT } from '@/i18n';
import { cn, uid } from '@/lib/utils';
import { isDesktop, isMobileApp } from '@/lib/platform';

/**
 * The YouTube iframe must never be destroyed while music plays (that would
 * stop playback) and must stay visible (≥200×200 px per YouTube policies).
 * We therefore keep ONE persistent, fixed-position host element and move it
 * over whichever <VideoSlot> currently has the highest priority. When no
 * slot is mounted it floats as a compact card above the player bar.
 */
interface Slot { el: HTMLElement; priority: number }
const useSlots = create<{ slots: Record<string, Slot>; set: (id: string, s: Slot | null) => void }>()((set, get) => ({
  slots: {},
  set: (id, s) => {
    const next = { ...get().slots };
    if (s) next[id] = s;
    else delete next[id];
    set({ slots: next });
  },
}));

export function VideoSlot({ priority, className }: { priority: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const id = uid();
    if (ref.current) useSlots.getState().set(id, { el: ref.current, priority });
    return () => useSlots.getState().set(id, null);
  }, [priority]);
  return <div ref={ref} className={cn('relative min-h-[200px] min-w-[200px] overflow-hidden rounded-xl bg-black/40', className)} />;
}

/** A Spotify song can be playing through YouTube: equalizer on, or no Spotify account. */
export function useYouTubeStandIn(): boolean {
  const spotify = usePlayer((s) => s.queue[s.index]?.source.kind === 'spotify');
  return useLoadedEngine((s) => s.kind) === 'youtube' && spotify;
}

/** Whether YouTube's player is what plays right now, so it has to be somewhere on screen. */
export function useYouTubeShowing(): boolean {
  const standIn = useYouTubeStandIn();
  const youtube = usePlayer((s) => s.queue[s.index]?.source.kind === 'youtube');
  const pinned = usePlayer((s) => {
    const source = s.queue[s.index]?.source;
    return source?.kind === 'youtube' && !!source.pinSource;
  });
  const spotify = useSettings((s) => s.provider === 'spotify');
  const loaded = useLoadedEngine((s) => s.kind);
  // A phone shows it only for a song that is in YouTube's own player.
  const onPhone = useLoadedEngine((s) => s.kind === 'youtube' && !!s.embed);
  if (isMobileApp()) return onPhone;
  return (standIn || (youtube && (loaded ? loaded === 'youtube' : (pinned || !(spotify && isSpotifySignedIn())))));
}

export function VideoHost() {
  const t = useT();
  const mountRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const slots = useSlots((s) => s.slots);
  const hasTrack = usePlayer((s) => {
    const tr = s.queue[s.index];
    return !!tr && tr.source.kind === 'youtube';
  });
  const isPinnedYt = usePlayer((s) => {
    const tr = s.queue[s.index];
    return tr?.source.kind === 'youtube' && !!tr.source.pinSource;
  });
  const isIdle = usePlayer((s) => s.status === 'idle');
  const isSpotifyProvider = useSettings((s) => s.provider === 'spotify');
  // On mobile (iOS & Android), YouTube plays through native HTML5 <audio> for true background playback,
  // so no YouTube video iframe needs to be mounted or shown.
  const standIn = useYouTubeStandIn();
  const shouldMountYt = !isMobileApp() && (standIn || (hasTrack && !(isSpotifyProvider && isIdle && !isPinnedYt)));
  // Only show the card while the YouTube engine is the one actually playing.
  const ytVisible = useYouTubeShowing();
  const [floating, setFloating] = useState(true);
  // Floating card position (free drag). null = default spot above the player bar.
  const [pos, setPos] = useState<{ x: number; y: number } | null>(() => {
    try { return JSON.parse(localStorage.getItem('larpify.videoPos') ?? 'null'); } catch { return null; }
  });
  const [dragging, setDragging] = useState(false);
  const posRef = useRef(pos);
  posRef.current = pos;
  const dragRef = useRef<{ dx: number; dy: number } | null>(null);
  const minTop = isDesktop() ? 44 : 8; // keep clear of the custom window title bar

  const clamp = (x: number, y: number) => {
    const el = hostRef.current;
    const w = el?.offsetWidth ?? 356;
    const h = el?.offsetHeight ?? 200;
    return {
      x: Math.min(Math.max(8, x), window.innerWidth - w - 8),
      y: Math.min(Math.max(minTop, y), window.innerHeight - h - 8),
    };
  };

  const onDragStart = (e: React.PointerEvent) => {
    const el = hostRef.current;
    if (!el) return;
    e.preventDefault();
    const r = el.getBoundingClientRect();
    dragRef.current = { dx: e.clientX - r.left, dy: e.clientY - r.top };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDragging(true);
  };
  const onDragMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    setPos(clamp(e.clientX - dragRef.current.dx, e.clientY - dragRef.current.dy));
  };
  const onDragEnd = () => {
    if (!dragRef.current) return;
    dragRef.current = null;
    setDragging(false);
    setPos((p) => {
      if (!p) return p;
      // Snap gently to viewport edges when within 28px.
      const el = hostRef.current;
      const w = el?.offsetWidth ?? 356;
      const h = el?.offsetHeight ?? 200;
      const snap = 28;
      let { x, y } = p;
      const maxX = window.innerWidth - w - 8;
      const maxY = window.innerHeight - h - 8;
      if (x < 8 + snap) x = 8;
      else if (maxX - x < snap) x = maxX;
      if (y < minTop + snap) y = minTop;
      else if (maxY - y < snap) y = maxY;
      const snapped = clamp(x, y);
      localStorage.setItem('larpify.videoPos', JSON.stringify(snapped));
      return snapped;
    });
  };
  const resetPos = () => {
    setPos(null);
    localStorage.removeItem('larpify.videoPos');
  };

  // Keep the card on screen when the window shrinks.
  useEffect(() => {
    const onResize = () => setPos((p) => (p ? clamp(p.x, p.y) : p));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Lazy-mount the YouTube iframe only when a YouTube track is actually active.
  useEffect(() => {
    if (!shouldMountYt) return;
    const el = mountRef.current;
    if (!el || el.childElementCount) return;
    void engine
      .mount(el, {
        onReady: () => usePlayer.getState()._setReady(),
        onState: (s) => usePlayer.getState()._onEngineState(s),
        onError: (e) => usePlayer.getState()._onEngineError(e.code),
      })
      .catch((err) => console.error('[larpify] YouTube player failed to load', err));
  }, [shouldMountYt]);

  // Phones play the plain sound; YouTube's player is put here when it is needed instead.
  useEffect(() => {
    if (isMobileApp() && mountRef.current) engine.setVideoElement(mountRef.current);
  }, []);

  // Follow the best slot using event-driven observers (0% idle CPU instead of a 60 FPS rAF loop).
  useEffect(() => {
    const best = Object.values(slots).sort((a, b) => b.priority - a.priority)[0];
    setFloating(!best);
    const host = hostRef.current;
    if (!host) return;
    if (!best) {
      // Back to floating: drop docked geometry but keep the user's dragged position.
      const p = posRef.current;
      host.style.cssText = p ? `left:${p.x}px;top:${p.y}px` : '';
      return;
    }

    let raf = 0;
    let last = '';
    const sync = () => {
      raf = 0;
      const r = best.el.getBoundingClientRect();
      const key = `${Math.round(r.left)}|${Math.round(r.top)}|${Math.round(r.width)}|${Math.round(r.height)}`;
      if (key !== last) {
        last = key;
        Object.assign(host.style, {
          left: `${r.left}px`, top: `${r.top}px`, width: `${Math.max(200, r.width)}px`, height: `${Math.max(200, r.height)}px`,
          right: 'auto', bottom: 'auto', borderRadius: getComputedStyle(best.el).borderRadius,
        });
      }
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(sync);
    };

    sync();
    // Run a couple follow-up syncs to catch CSS transitions (e.g. sidebar collapse / fullscreen spring).
    const t1 = window.setTimeout(schedule, 120);
    const t2 = window.setTimeout(schedule, 320);

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null;
    ro?.observe(best.el);
    ro?.observe(document.body);
    window.addEventListener('resize', schedule, { passive: true });
    window.addEventListener('larpify:layout', schedule);
    // Only listen to scroll on actual scrollable ancestors of the slot (avoids forced reflows
    // when scrolling unrelated panes like Main while video is docked in Sidebar).
    const scrollParents: HTMLElement[] = [];
    let p = best.el.parentElement;
    while (p && p !== document.body) {
      if (p.classList.contains('scroll-area')) {
        scrollParents.push(p);
        p.addEventListener('scroll', schedule, { passive: true });
      }
      p = p.parentElement;
    }

    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      ro?.disconnect();
      window.removeEventListener('resize', schedule);
      window.removeEventListener('larpify:layout', schedule);
      for (const sp of scrollParents) sp.removeEventListener('scroll', schedule);
    };
  }, [slots]);

  return (
    <div
      ref={hostRef}
      style={floating && pos ? { left: pos.x, top: pos.y } : undefined}
      aria-label={t('player.ytNotice')}
      className={cn(
        'fixed z-[60] overflow-hidden bg-black shadow-[var(--shadow)] transition-opacity',
        floating && cn('h-[200px] w-[200px] rounded-xl border border-[var(--border)] md:w-[356px]', !pos && 'bottom-[9.5rem] right-3 md:bottom-28'),
        !ytVisible && 'pointer-events-none opacity-0',
      )}
    >
      {floating && (
        <div className="pointer-events-none absolute left-2 top-2 z-10 flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-[10px] text-white/80">
          <MonitorPlay className="h-3 w-3" /> YouTube
        </div>
      )}
      {floating && (
        <div
          role="button"
          tabIndex={-1}
          aria-label="Move video"
          title={t('player.dragVideo')}
          onPointerDown={onDragStart}
          onPointerMove={onDragMove}
          onPointerUp={onDragEnd}
          onPointerCancel={onDragEnd}
          onDoubleClick={resetPos}
          className="absolute inset-x-0 top-0 z-20 flex h-7 cursor-grab touch-none items-start justify-center bg-gradient-to-b from-black/60 to-transparent pt-1 opacity-0 transition-opacity hover:opacity-100 active:cursor-grabbing max-md:opacity-100"
        >
          <span className="flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-[10px] text-white/80"><Move className="h-3 w-3" /> drag</span>
        </div>
      )}
      {/* While dragging, cover the iframe so it can't swallow pointer events. */}
      {dragging && <div className="absolute inset-0 z-10 cursor-grabbing" />}
      <div ref={mountRef} className="h-full w-full [&>div]:h-full [&_iframe]:h-full [&_iframe]:w-full" />
    </div>
  );
}
