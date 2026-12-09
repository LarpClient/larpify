import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, Copy, Crown, ExternalLink, LogOut, Pause, Play, Radio, RotateCcw, RotateCw, ShieldCheck, SkipBack, SkipForward, Sparkles, Users } from 'lucide-react';
import { useJam, normalizeJamCode } from '@/stores/jam';
import { normalizeBlendCode, useBlendRoom } from '@/stores/blendRoom';
import { usePlayer } from '@/player/store';
import { useLibrary } from '@/stores/library';
import { useSettings } from '@/stores/settings';
import { useUi } from '@/stores/ui';
import { useT } from '@/i18n';
import {
  buildEnrichedBlendPlaylist,
  decodeBlendCode,
  encodeBlendCode,
  extractEnrichedTasteProfile,
  extractTasteProfile,
  type TasteProfile,
} from '@/lib/blend';
import { Artwork } from './Artwork';
import { artistNames, cn } from '@/lib/utils';

export function JamPanel() {
  const t = useT();
  const [mode, setMode] = useState<'jam' | 'blend'>('jam');
  const status = useJam((s) => s.status);
  const jamLive = status === 'connected' || status === 'reconnecting';

  return (
    <div className="space-y-3 p-4">
      <div className="grid grid-cols-2 gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/70 p-1">
        <button
          type="button"
          onClick={() => setMode('jam')}
          className={cn(
            'flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition-colors',
            mode === 'jam' ? 'bg-[var(--surface)] text-[var(--fg)] shadow-sm' : 'text-[var(--fg-muted)] hover:text-[var(--fg)]',
          )}
        >
          <Radio className="h-3.5 w-3.5" />
          {t('jam.title')}
          {jamLive && <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_6px_#34d399]" />}
        </button>
        <button
          type="button"
          onClick={() => setMode('blend')}
          className={cn(
            'flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition-colors',
            mode === 'blend' ? 'bg-[var(--surface)] text-[var(--fg)] shadow-sm' : 'text-[var(--fg-muted)] hover:text-[var(--fg)]',
          )}
        >
          <Sparkles className="h-3.5 w-3.5" />
          {t('blend.title')}
        </button>
      </div>

      {mode === 'jam' ? <JamTab onOpenBlend={() => setMode('blend')} /> : <BlendTab />}
    </div>
  );
}

function JamTab({ onOpenBlend }: { onOpenBlend: () => void }) {
  const t = useT();
  const status = useJam((s) => s.status);
  const role = useJam((s) => s.role);
  const roomCode = useJam((s) => s.roomCode);
  const nickname = useJam((s) => s.nickname);
  const members = useJam((s) => s.members);
  const permissions = useJam((s) => s.permissions);
  const hostQueuePreview = useJam((s) => s.hostQueuePreview);
  const hostQueueIndex = useJam((s) => s.hostQueueIndex);
  const setNickname = useJam((s) => s.setNickname);
  const setPermission = useJam((s) => s.setPermission);
  const createRoom = useJam((s) => s.createRoom);
  const joinRoom = useJam((s) => s.joinRoom);
  const leaveRoom = useJam((s) => s.leaveRoom);
  const sendControl = useJam((s) => s.sendControl);
  const seekRelative = useJam((s) => s.seekRelative);
  const requestJamBlend = useJam((s) => s.requestJamBlend);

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
      <div className="space-y-4">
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
    <div className="space-y-4">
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
          <div className="mt-3 space-y-2 border-t border-[var(--border)] pt-3">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--fg-subtle)]">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>{t('jam.permissionsTitle')}</span>
            </div>
            <label className="flex cursor-pointer items-center justify-between gap-2 text-xs text-[var(--fg-muted)]">
              <span>{t('jam.permQueue')}</span>
              <input
                type="checkbox"
                checked={permissions.canQueue}
                onChange={(e) => setPermission('canQueue', e.target.checked)}
                className="h-4 w-4 accent-[var(--accent)]"
              />
            </label>
            <label className="flex cursor-pointer items-center justify-between gap-2 text-xs text-[var(--fg-muted)]">
              <span>{t('jam.permPlayback')}</span>
              <input
                type="checkbox"
                checked={permissions.canPlayback}
                onChange={(e) => setPermission('canPlayback', e.target.checked)}
                className="h-4 w-4 accent-[var(--accent)]"
              />
            </label>
            <label className="flex cursor-pointer items-center justify-between gap-2 text-xs text-[var(--fg-muted)]">
              <span>{t('jam.permPlayNow')}</span>
              <input
                type="checkbox"
                checked={permissions.canPlayNow}
                onChange={(e) => setPermission('canPlayNow', e.target.checked)}
                className="h-4 w-4 accent-[var(--accent)]"
              />
            </label>
          </div>
        )}

        {role === 'guest' && (
          <div className="mt-3 space-y-2 border-t border-[var(--border)] pt-2.5">
            {permissions.canPlayback && (
              <div className="flex items-center justify-center gap-1.5">
                <button type="button" onClick={() => seekRelative(-10)} className="btn-ghost flex items-center gap-0.5 px-2 py-1.5 text-[11px]" title="-10s">
                  <RotateCcw className="h-3.5 w-3.5" /> 10s
                </button>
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
                <button type="button" onClick={() => seekRelative(10)} className="btn-ghost flex items-center gap-0.5 px-2 py-1.5 text-[11px]" title="+10s">
                  10s <RotateCw className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
            <div className="flex flex-wrap gap-1 pt-0.5 text-[10px]">
              {permissions.canQueue && <span className="rounded-md bg-[var(--surface)] px-2 py-0.5 text-[var(--fg-muted)]">✓ {t('jam.permQueue')}</span>}
              {permissions.canPlayback && <span className="rounded-md bg-[var(--surface)] px-2 py-0.5 text-[var(--fg-muted)]">✓ Seek / Skip</span>}
              {permissions.canPlayNow && <span className="rounded-md bg-[var(--surface)] px-2 py-0.5 text-[var(--fg-muted)]">✓ {t('jam.permPlayNow')}</span>}
            </div>
          </div>
        )}
      </div>

      {/* Quick jump to live Blend when 2+ members are in the room */}
      {members.length >= 2 && (
        <button
          type="button"
          onClick={() => {
            requestJamBlend();
            onOpenBlend();
          }}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-[color-mix(in_srgb,var(--accent)_40%,var(--border))] bg-[color-mix(in_srgb,var(--accent)_14%,transparent)] px-3 py-2 text-xs font-semibold accent-text hover:bg-[color-mix(in_srgb,var(--accent)_22%,transparent)]"
        >
          <Sparkles className="h-3.5 w-3.5" />
          {t('blend.fromJam', { n: members.length })}
        </button>
      )}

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

function BlendTab() {
  const t = useT();
  const navigate = useNavigate();
  const lang = useSettings((s) => s.language);
  const nickname = useJam((s) => s.nickname);
  const setNickname = useJam((s) => s.setNickname);
  const jamStatus = useJam((s) => s.status);
  const jamMembers = useJam((s) => s.members);
  const blendProfiles = useJam((s) => s.blendProfiles);
  const requestJamBlend = useJam((s) => s.requestJamBlend);

  const roomPhase = useBlendRoom((s) => s.phase);
  const roomCode = useBlendRoom((s) => s.code);
  const created = useBlendRoom((s) => s.created);
  const createInvite = useBlendRoom((s) => s.createInvite);
  const joinInvite = useBlendRoom((s) => s.joinInvite);
  const cancelInvite = useBlendRoom((s) => s.cancelInvite);
  const setCreated = useBlendRoom((s) => s.setCreated);

  const history = useLibrary((s) => s.history);
  const liked = useLibrary((s) => s.liked);
  const artists = useLibrary((s) => s.artists);
  const playlists = useLibrary((s) => s.playlists);
  const createPlaylist = useLibrary((s) => s.createPlaylist);

  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [friendCode, setFriendCode] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [syncingJam, setSyncingJam] = useState(false);
  const [buildingOffline, setBuildingOffline] = useState(false);
  const [showOffline, setShowOffline] = useState(false);

  const myLocalProfile = useMemo(
    () => extractTasteProfile(nickname, { history, liked, artists, playlists }),
    [nickname, history, liked, artists, playlists],
  );

  const jamProfileList = Object.values(blendProfiles);
  const inLiveJam = jamStatus === 'connected' && jamMembers.length >= 2;
  const inviteActive = roomPhase === 'connecting' || roomPhase === 'waiting' || roomPhase === 'building';

  const saveBlendAsync = async (profiles: TasteProfile[]) => {
    const result = await buildEnrichedBlendPlaylist(profiles, 50, lang);
    if (result.tracks.length === 0) {
      useUi.getState().toast(t('blend.emptyResult'), 'error');
      return;
    }
    const pl = createPlaylist(result.title, result.tracks, {
      description: result.description,
      coverUrl: result.coverUrl,
    });
    setCreated({ playlistId: pl.id, result });
    useUi.getState().toast(t('blend.created', { title: result.title, n: result.tracks.length }), 'success');
  };

  const handleCopyInviteCode = () => {
    if (!roomCode) return;
    void navigator.clipboard?.writeText(roomCode).then(() => {
      setCopiedInvite(true);
      useUi.getState().toast(t('jam.codeCopied', { code: roomCode }), 'success');
      window.setTimeout(() => setCopiedInvite(false), 1800);
    });
  };

  const handleCopyMyCode = async () => {
    const enriched = await extractEnrichedTasteProfile(nickname, { history, liked, artists, playlists });
    const code = encodeBlendCode(enriched);
    void navigator.clipboard?.writeText(code).then(() => {
      setCopiedCode(true);
      useUi.getState().toast(t('blend.codeCopied'), 'success');
      window.setTimeout(() => setCopiedCode(false), 1800);
    });
  };

  const handleGenerateFromCode = async () => {
    const friend = decodeBlendCode(friendCode);
    if (!friend) {
      useUi.getState().toast(t('blend.invalidCode'), 'error');
      return;
    }
    setBuildingOffline(true);
    try {
      const me = await extractEnrichedTasteProfile(nickname, { history, liked, artists, playlists });
      await saveBlendAsync([me, friend]);
      setFriendCode('');
    } finally {
      setBuildingOffline(false);
    }
  };

  const handleJamBlend = () => {
    if (jamProfileList.length >= 2) {
      setSyncingJam(true);
      void saveBlendAsync(jamProfileList).finally(() => setSyncingJam(false));
      return;
    }
    setSyncingJam(true);
    requestJamBlend();
    window.setTimeout(() => {
      const latest = Object.values(useJam.getState().blendProfiles);
      if (latest.length >= 2) {
        void saveBlendAsync(latest).finally(() => setSyncingJam(false));
      } else {
        setSyncingJam(false);
      }
    }, 1800);
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/70 p-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[color-mix(in_srgb,var(--accent)_18%,transparent)] accent-text">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <h3 className="font-display text-base font-bold">{t('blend.title')}</h3>
            <p className="text-xs text-[var(--fg-muted)]">{t('blend.subtitle')}</p>
          </div>
        </div>
        <p className="mt-2.5 rounded-lg bg-[var(--surface)]/70 px-3 py-1.5 text-[11px] text-[var(--fg-subtle)]">
          {t('blend.spotifyBonus')}
        </p>
      </div>

      {/* Live Jam 1-click Blend */}
      {inLiveJam && (
        <div className="space-y-2 rounded-xl border border-[color-mix(in_srgb,var(--accent)_40%,var(--border))] bg-[color-mix(in_srgb,var(--accent)_10%,var(--surface-2))] p-3.5">
          <div className="text-xs font-semibold accent-text">{t('blend.fromJam', { n: jamMembers.length })}</div>
          <p className="text-[11px] text-[var(--fg-muted)]">
            {syncingJam
              ? t('blend.building')
              : jamProfileList.length >= 2
                ? t('blend.jamReady', { n: jamProfileList.length })
                : t('blend.fromJamHint')}
          </p>
          <button
            type="button"
            disabled={syncingJam}
            onClick={handleJamBlend}
            className="btn-primary flex w-full items-center justify-center gap-2 py-2 text-xs font-semibold disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {syncingJam ? t('blend.building') : t('blend.generate')}
          </button>
        </div>
      )}

      {/* Short 4-digit BLEND-XXXX live invite */}
      <div className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/50 p-3.5">
        <div className="space-y-1">
          <label className="text-[11px] font-medium text-[var(--fg-muted)]">{t('jam.nickname')}</label>
          <input
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
            placeholder={t('jam.nicknamePlaceholder')}
            className="input w-full text-xs"
            maxLength={28}
          />
        </div>

        {inviteActive ? (
          <div className="space-y-2.5 rounded-xl border border-[color-mix(in_srgb,var(--accent)_40%,var(--border))] bg-[color-mix(in_srgb,var(--accent)_10%,var(--surface))] p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold">
                <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
                <span>{roomPhase === 'building' ? t('blend.building') : t('jam.connecting')}</span>
              </div>
              <button type="button" onClick={cancelInvite} className="btn-ghost px-2 py-0.5 text-[11px] text-rose-400">
                {t('blend.cancel')}
              </button>
            </div>
            {roomCode && (
              <div className="flex items-center justify-between rounded-lg border border-[var(--border)] bg-[var(--surface)]/80 px-3 py-2">
                <div className="font-mono text-base font-bold tracking-widest">{roomCode}</div>
                <button
                  type="button"
                  onClick={handleCopyInviteCode}
                  className="btn-ghost flex items-center gap-1 border border-[var(--border)] px-2 py-1 text-xs"
                >
                  {copiedInvite ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  {t('jam.copyCode')}
                </button>
              </div>
            )}
            <p className="text-[11px] text-[var(--fg-muted)]">{t('blend.inviteWaiting')}</p>
          </div>
        ) : (
          <>
            <button
              type="button"
              onClick={() => void createInvite(nickname)}
              className="btn-primary flex w-full items-center justify-center gap-2 py-2.5 text-xs font-semibold"
            >
              <Sparkles className="h-4 w-4" />
              {t('blend.inviteBtn')}
            </button>

            <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-[var(--fg-subtle)]">
              <span className="h-px flex-1 bg-[var(--border)]" />
              <span>{t('jam.orJoin')}</span>
              <span className="h-px flex-1 bg-[var(--border)]" />
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const norm = normalizeBlendCode(joinCodeInput);
                if (norm) void joinInvite(norm, nickname);
              }}
              className="flex gap-2"
            >
              <input
                value={joinCodeInput}
                onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                placeholder={t('blend.inviteCodePlaceholder')}
                className="input flex-1 font-mono text-xs uppercase tracking-wider"
                maxLength={14}
              />
              <button
                type="submit"
                disabled={!normalizeBlendCode(joinCodeInput)}
                className="btn-ghost border border-[var(--border)] px-3.5 text-xs font-semibold disabled:opacity-40"
              >
                {t('jam.join')}
              </button>
            </form>
          </>
        )}
      </div>

      {/* Generated Blend Story Card */}
      {created && (
        <div className="space-y-3 overflow-hidden rounded-2xl border border-[color-mix(in_srgb,var(--accent)_45%,var(--border))] bg-gradient-to-br from-[color-mix(in_srgb,var(--accent)_22%,var(--surface-2))] via-[var(--surface-2)] to-[color-mix(in_srgb,#d946ef_14%,var(--surface-2))] p-4 shadow-lg">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase tracking-widest accent-text">Larpify Blend</div>
              <div className="truncate font-display text-base font-bold">{created.result.title}</div>
              <div className="text-xs text-[var(--fg-muted)]">
                {t('blend.match', { pct: created.result.matchPercent })} · {created.result.tracks.length}
              </div>
            </div>
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] font-display text-sm font-extrabold text-[var(--accent-fg)] shadow-md">
              {created.result.matchPercent}%
            </div>
          </div>

          {/* Shared Anthem */}
          {created.result.sharedAnthem && (
            <div className="space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--fg-subtle)]">{t('blend.anthem')}</div>
              <div className="flex items-center gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)]/75 p-2">
                <Artwork src={created.result.sharedAnthem.artwork} size={80} className="h-10 w-10 shrink-0" rounded="rounded-lg" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-bold">{created.result.sharedAnthem.title}</div>
                  <div className="truncate text-[11px] text-[var(--fg-muted)]">{artistNames(created.result.sharedAnthem.artists)}</div>
                </div>
              </div>
            </div>
          )}

          {/* Shared Artists */}
          {created.result.sharedArtists.length > 0 && (
            <div className="space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--fg-subtle)]">{t('blend.sharedArtists')}</div>
              <div className="flex flex-wrap gap-1">
                {created.result.sharedArtists.map((a) => (
                  <span key={a} className="rounded-full border border-[var(--border)] bg-[var(--surface)]/80 px-2 py-0.5 text-[11px] font-medium">
                    {a}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Who listened to what preview */}
          <div className="space-y-1">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--fg-subtle)]">{t('blend.whoListened')}</div>
            <div className="max-h-44 space-y-1 overflow-y-auto pr-1">
              {created.result.tracks.slice(0, 15).map((tr, i) => (
                <div key={`${tr.id}-${i}`} className="flex items-center justify-between gap-2 rounded-lg bg-[var(--surface)]/55 px-2 py-1">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[11px] font-medium">{tr.title}</div>
                    <div className="truncate text-[10px] text-[var(--fg-subtle)]">{artistNames(tr.artists)}</div>
                  </div>
                  {tr.blendTag && (
                    <span
                      className={cn(
                        'shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold',
                        tr.blendTag.kind === 'shared'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : tr.blendTag.kind === 'discovery'
                            ? 'bg-fuchsia-500/20 text-fuchsia-300'
                            : 'bg-[color-mix(in_srgb,var(--accent)_18%,transparent)] accent-text',
                      )}
                    >
                      {tr.blendTag.label}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={() => navigate(`/playlist/${created.playlistId}`)}
              className="btn-ghost flex flex-1 items-center justify-center gap-1.5 border border-[var(--border)] py-1.5 text-xs font-semibold"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              {t('blend.openPlaylist')}
            </button>
            <button
              type="button"
              onClick={() => usePlayer.getState().playTracks(created.result.tracks, 0, created.result.title)}
              className="btn-primary flex flex-1 items-center justify-center gap-1.5 py-1.5 text-xs font-semibold"
            >
              <Play className="h-3.5 w-3.5" fill="currentColor" />
              {t('blend.playNow')}
            </button>
          </div>
        </div>
      )}

      {/* Collapsible offline taste-code fallback */}
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/30 p-3">
        <button
          type="button"
          onClick={() => setShowOffline((v) => !v)}
          className="flex w-full items-center justify-between text-xs font-medium text-[var(--fg-muted)] hover:text-[var(--fg)]"
        >
          <span>{t('blend.offlineToggle')}</span>
          <span>{showOffline ? '−' : '+'}</span>
        </button>
        {showOffline && (
          <div className="mt-3 space-y-2.5">
            {myLocalProfile.topArtists.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {myLocalProfile.topArtists.slice(0, 6).map((a) => (
                  <span key={a.norm} className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[10px] text-[var(--fg-muted)]">
                    {a.name}
                  </span>
                ))}
              </div>
            )}
            <button
              type="button"
              onClick={() => void handleCopyMyCode()}
              className="btn-ghost flex w-full items-center justify-center gap-1.5 border border-[var(--border)] py-1.5 text-xs font-semibold"
            >
              {copiedCode ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {t('blend.copyMyCode')}
            </button>
            <textarea
              value={friendCode}
              onChange={(e) => setFriendCode(e.target.value)}
              placeholder={t('blend.friendCodePlaceholder')}
              rows={2}
              className="input w-full resize-none font-mono text-[11px]"
            />
            <button
              type="button"
              disabled={!friendCode.trim() || buildingOffline}
              onClick={() => void handleGenerateFromCode()}
              className="btn-primary flex w-full items-center justify-center gap-1.5 py-2 text-xs font-semibold disabled:opacity-40"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {buildingOffline ? t('blend.building') : t('blend.generate')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
