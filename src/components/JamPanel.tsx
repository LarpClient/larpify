import { useState } from 'react';
import { Check, Copy, Crown, LogOut, Pause, Play, Radio, SkipBack, SkipForward, Users } from 'lucide-react';
import { useJam, normalizeJamCode } from '@/stores/jam';
import { usePlayer } from '@/player/store';
import { useUi } from '@/stores/ui';
import { useT } from '@/i18n';
import { Artwork } from './Artwork';
import { artistNames, cn } from '@/lib/utils';

export function JamPanel() {
  const t = useT();
  const status = useJam((s) => s.status);
  const role = useJam((s) => s.role);
  const roomCode = useJam((s) => s.roomCode);
  const nickname = useJam((s) => s.nickname);
  const members = useJam((s) => s.members);
  const guestControl = useJam((s) => s.guestControl);
  const hostQueuePreview = useJam((s) => s.hostQueuePreview);
  const hostQueueIndex = useJam((s) => s.hostQueueIndex);
  const setNickname = useJam((s) => s.setNickname);
  const setGuestControl = useJam((s) => s.setGuestControl);
  const createRoom = useJam((s) => s.createRoom);
  const joinRoom = useJam((s) => s.joinRoom);
  const leaveRoom = useJam((s) => s.leaveRoom);
  const sendControl = useJam((s) => s.sendControl);

  const localQueue = usePlayer((s) => s.queue);
  const localIndex = usePlayer((s) => s.index);
  const playerStatus = usePlayer((s) => s.status);

  const [codeInput, setCodeInput] = useState('');
  const [copied, setCopied] = useState(false);

  const busy = status === 'connecting';
  const active = status === 'connected' || status === 'reconnecting';

  const copyCode = () => {
    if (!roomCode) return;
    void navigator.clipboard?.writeText(roomCode).then(() => {
      setCopied(true);
      useUi.getState().toast(t('jam.codeCopied', { code: roomCode }), 'success');
      window.setTimeout(() => setCopied(false), 1800);
    });
  };

  if (!active && !busy) {
    return (
      <div className="space-y-4 p-4">
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/70 p-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[color-mix(in_srgb,var(--accent)_18%,transparent)] accent-text">
              <Radio className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-display text-base font-bold">{t('jam.title')}</h3>
              <p className="text-xs text-[var(--fg-muted)]">{t('jam.subtitle')}</p>
            </div>
          </div>
          <p className="mt-3 rounded-lg bg-[var(--surface)]/70 px-3 py-2 text-[11px] text-[var(--fg-subtle)]">
            {t('jam.fallbackNote')}
          </p>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[var(--fg-muted)]">{t('jam.nickname')}</label>
          <input
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
            placeholder={t('jam.nicknamePlaceholder')}
            className="input w-full text-sm"
            maxLength={28}
          />
        </div>

        <button
          type="button"
          onClick={() => void createRoom(nickname)}
          className="btn-primary flex w-full items-center justify-center gap-2 py-2.5 text-sm font-semibold"
        >
          <Radio className="h-4 w-4" />
          {t('jam.create')}
        </button>

        <div className="flex items-center gap-2 text-[11px] uppercase tracking-wider text-[var(--fg-subtle)]">
          <span className="h-px flex-1 bg-[var(--border)]" />
          <span>{t('jam.orJoin')}</span>
          <span className="h-px flex-1 bg-[var(--border)]" />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            const norm = normalizeJamCode(codeInput);
            if (norm) void joinRoom(norm, nickname);
          }}
          className="flex gap-2"
        >
          <input
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
            placeholder={t('jam.codePlaceholder')}
            className="input flex-1 font-mono text-sm uppercase tracking-wider"
            maxLength={14}
          />
          <button
            type="submit"
            disabled={!normalizeJamCode(codeInput)}
            className="btn-ghost border border-[var(--border)] px-4 text-sm font-semibold disabled:opacity-40"
          >
            {t('jam.join')}
          </button>
        </form>
      </div>
    );
  }

  const sharedQueue = role === 'host'
    ? localQueue.slice(Math.max(0, localIndex), Math.max(0, localIndex) + 12)
    : hostQueuePreview.slice(Math.max(0, hostQueueIndex), Math.max(0, hostQueueIndex) + 12);
  const currentTrack = sharedQueue[0] ?? null;
  const upcoming = sharedQueue.slice(1);
  const isPlaying = playerStatus === 'playing' || playerStatus === 'buffering';

  return (
    <div className="space-y-4 p-4">
      <div className="rounded-xl border border-[color-mix(in_srgb,var(--accent)_35%,var(--border))] bg-[color-mix(in_srgb,var(--accent)_10%,var(--surface-2))] p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span
              className={cn(
                'h-2.5 w-2.5 rounded-full',
                status === 'connected' ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]' : 'animate-pulse bg-amber-400',
              )}
            />
            <span className="text-xs font-semibold">
              {status === 'connecting'
                ? t('jam.connecting')
                : status === 'reconnecting'
                  ? t('jam.reconnecting')
                  : t('jam.live')}
            </span>
            <span className="rounded-md bg-[var(--surface)] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[var(--fg-muted)]">
              {role === 'host' ? t('jam.host') : t('jam.guest')}
            </span>
          </div>
          <button
            type="button"
            onClick={leaveRoom}
            className="btn-ghost flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-rose-400 hover:bg-rose-500/10"
          >
            <LogOut className="h-3.5 w-3.5" />
            {role === 'host' ? t('jam.end') : t('jam.leave')}
          </button>
        </div>

        {roomCode && (
          <div className="mt-3 flex items-center justify-between rounded-lg border border-[var(--border)] bg-[var(--surface)]/80 px-3 py-2">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-[var(--fg-subtle)]">{t('jam.roomCode')}</div>
              <div className="font-mono text-lg font-bold tracking-widest">{roomCode}</div>
            </div>
            <button
              type="button"
              onClick={copyCode}
              className="btn-ghost flex items-center gap-1.5 border border-[var(--border)] px-2.5 py-1.5 text-xs font-medium"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {t('jam.copyCode')}
            </button>
          </div>
        )}

        {role === 'host' && (
          <label className="mt-3 flex cursor-pointer items-center justify-between gap-2 text-xs text-[var(--fg-muted)]">
            <span>{t('jam.guestControl')}</span>
            <input
              type="checkbox"
              checked={guestControl}
              onChange={(e) => setGuestControl(e.target.checked)}
              className="h-4 w-4 accent-[var(--accent)]"
            />
          </label>
        )}

        {role === 'guest' && guestControl && (
          <div className="mt-3 flex items-center justify-center gap-2 border-t border-[var(--border)] pt-2.5">
            <button type="button" onClick={() => sendControl('prev')} className="btn-ghost p-2" aria-label={t('common.previous')}>
              <SkipBack className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => sendControl(isPlaying ? 'pause' : 'play')}
              className="btn-primary flex h-8 w-8 items-center justify-center rounded-full"
              aria-label={isPlaying ? t('common.pause') : t('common.play')}
            >
              {isPlaying ? <Pause className="h-4 w-4" fill="currentColor" /> : <Play className="ml-0.5 h-4 w-4" fill="currentColor" />}
            </button>
            <button type="button" onClick={() => sendControl('next')} className="btn-ghost p-2" aria-label={t('common.next')}>
              <SkipForward className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      {/* Listeners */}
      <div className="space-y-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--fg-muted)]">
          <Users className="h-3.5 w-3.5" />
          <span>{t('jam.listeners', { n: members.length })}</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {members.map((m) => (
            <span
              key={m.id}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-2)] px-2.5 py-1 text-xs"
            >
              {m.role === 'host' && <Crown className="h-3 w-3 text-amber-400" />}
              <span className="max-w-[140px] truncate">{m.name}</span>
            </span>
          ))}
        </div>
      </div>

      {/* Shared queue preview */}
      <div className="space-y-2">
        <div className="text-xs font-semibold text-[var(--fg-muted)]">{t('jam.sharedQueue')}</div>
        {currentTrack ? (
          <div className="flex items-center gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/70 p-2">
            <Artwork src={currentTrack.artwork} size={80} className="h-10 w-10 shrink-0" rounded="rounded-lg" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-semibold accent-text">{currentTrack.title}</div>
              <div className="truncate text-[11px] text-[var(--fg-muted)]">{artistNames(currentTrack.artists)}</div>
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-[var(--border)] p-3 text-center text-xs text-[var(--fg-subtle)]">
            {t('jam.waitingHost')}
          </div>
        )}

        {upcoming.length > 0 && (
          <div className="space-y-1">
            {upcoming.map((tr, i) => (
              <div key={`${tr.id}-${i}`} className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-[var(--surface-hover)]">
                <Artwork src={tr.artwork} size={64} className="h-8 w-8 shrink-0" rounded="rounded-md" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-medium">{tr.title}</div>
                  <div className="truncate text-[11px] text-[var(--fg-subtle)]">{artistNames(tr.artists)}</div>
                </div>
              </div>
            ))}
          </div>
        )}

        <p className="text-[11px] text-[var(--fg-subtle)]">{t('jam.queueTip')}</p>
      </div>
    </div>
  );
}
