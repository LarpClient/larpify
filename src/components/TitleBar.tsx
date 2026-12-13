import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { Maximize2, Minus, Square, Copy, X, ChevronLeft, ChevronRight } from 'lucide-react';
import { useT } from '@/i18n';
import { toggleWindowFullscreen, useWindowFullscreen } from '@/lib/windowFullscreen';
import { LogoMark } from '@/brand/Logo';
import { usePlayer } from '@/player/store';
import { isDesktop } from '@/lib/platform';
import { artistNames, cn } from '@/lib/utils';
import { NotificationBell } from './NotificationBell';

/**
 * Frameless window title bar for the desktop app. It uses the app's own
 * background so the window chrome blends into Larpify. Dragging works via
 * `data-tauri-drag-region` (double-click toggles maximise).
 */
export function TitleBar() {
  const [maximized, setMaximized] = useState(false);
  const track = usePlayer((s) => s.queue[s.index]);
  const playing = usePlayer((s) => s.status === 'playing');
  const enabled = isDesktop();
  const osFullscreen = useWindowFullscreen((s) => s.on);
  const t = useT();
  const navigate = useNavigate();
  const location = useLocation();
  const navType = useNavigationType();
  // React Router keeps the history index in history.state.idx. A PUSH truncates
  // forward history, so the furthest reachable index resets to the current one.
  const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
  const maxIdx = useRef(idx);
  if (navType === 'PUSH' || idx > maxIdx.current) maxIdx.current = idx;
  void location.key; // re-render on every navigation

  useEffect(() => {
    if (!enabled) return;
    let unlisten: (() => void) | undefined;
    void import('@tauri-apps/api/window').then(async ({ getCurrentWindow }) => {
      const win = getCurrentWindow();
      setMaximized(await win.isMaximized());
      unlisten = await win.onResized(async () => setMaximized(await win.isMaximized()));
    });
    return () => unlisten?.();
  }, [enabled]);

  useEffect(() => {
    document.title = track && playing ? `${track.title} · ${artistNames(track.artists)} — Larpify` : 'Larpify — Your music. Your rules.';
  }, [track, playing]);

  if (!enabled || osFullscreen) return null;

  const call = (fn: 'minimize' | 'toggleMaximize' | 'close') =>
    void import('@tauri-apps/api/window').then(({ getCurrentWindow }) => getCurrentWindow()[fn]());

  return (
    <div data-tauri-drag-region className="flex h-9 shrink-0 select-none items-center bg-transparent pl-2 text-xs text-[var(--fg-muted)]">
      <div className="mr-2 flex items-center gap-0.5">
        <NavButton label={t('nav.back')} disabled={idx <= 0} onClick={() => navigate(-1)}><ChevronLeft className="h-4 w-4" /></NavButton>
        <NavButton label={t('nav.forward')} disabled={idx >= maxIdx.current} onClick={() => navigate(1)}><ChevronRight className="h-4 w-4" /></NavButton>
      </div>
      <div data-tauri-drag-region className="pointer-events-none flex min-w-0 flex-1 items-center gap-2">
        <LogoMark size={16} />
        <span className="font-display font-semibold text-[var(--fg)]">larpify<span className="text-[var(--logo-accent)]">.</span></span>
        {track && playing && <span className="truncate text-[var(--fg-subtle)]">· {track.title} — {artistNames(track.artists)}</span>}
      </div>
      <div className="flex h-full items-center">
        <NotificationBell className="mr-1.5" />
        <WinButton label={`${t('window.fullscreen')} (F11)`} onClick={() => void toggleWindowFullscreen(true)}><Maximize2 className="h-3.5 w-3.5" /></WinButton>
        <WinButton label="Minimize" onClick={() => call('minimize')}><Minus className="h-4 w-4" /></WinButton>
        <WinButton label={maximized ? 'Restore' : 'Maximize'} onClick={() => call('toggleMaximize')}>
          {maximized ? <Copy className="h-3.5 w-3.5 -scale-x-100" /> : <Square className="h-3.5 w-3.5" />}
        </WinButton>
        <WinButton label="Close" danger onClick={() => call('close')}><X className="h-4 w-4" /></WinButton>
      </div>
    </div>
  );
}

function WinButton({ label, onClick, children, danger }: { label: string; onClick: () => void; children: React.ReactNode; danger?: boolean }) {
  return (
    <button
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn('flex h-full w-12 items-center justify-center !rounded-none text-[var(--fg-muted)] transition-colors hover:text-[var(--fg)]', danger ? 'hover:bg-[#e81123] hover:!text-white' : 'hover:bg-[var(--surface-hover)]')}
    >
      {children}
    </button>
  );
}

function NavButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button
      aria-label={label}
      title={`${label} (Alt+${label === 'Wstecz' || label === 'Back' ? '←' : '→'})`}
      onClick={onClick}
      disabled={disabled}
      className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--fg-muted)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--fg)] disabled:pointer-events-none disabled:opacity-30"
    >
      {children}
    </button>
  );
}
