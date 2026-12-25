import { X } from 'lucide-react';
import { useT } from '@/i18n';
import { EQ_BANDS, EQ_PRESETS, eqSupported } from '@/lib/audioFx';
import { isIos } from '@/lib/platform';
import { usePlayer } from '@/player/store';
import { useSettings } from '@/stores/settings';
import { Toggle } from './QueueList';

const bandLabel = (hz: number) => (hz >= 1000 ? `${Math.round(hz / 100) / 10}k` : String(hz));

export function CrossfadeSetting() {
  const t = useT();
  const seconds = useSettings((s) => s.crossfadeSec);
  const set = useSettings((s) => s.set);
  if (isIos()) return null;
  return (
    <div className="py-4">
      <div className="flex items-center justify-between gap-3">
        <span className="font-medium">{t('settings.crossfade')}</span>
        <span className="text-sm font-semibold tabular-nums accent-text">{seconds ? `${seconds} s` : t('settings.off')}</span>
      </div>
      <input
        type="range"
        min={0}
        max={12}
        step={1}
        value={seconds}
        onChange={(e) => set({ crossfadeSec: Number(e.target.value) })}
        aria-label={t('settings.crossfade')}
        className="mt-3 w-full accent-[var(--accent)]"
      />
      <p className="mt-1 text-sm text-[var(--fg-muted)]">{t('settings.crossfadeHint')}</p>
    </div>
  );
}

export function EqualizerCard() {
  const t = useT();
  const enabled = useSettings((s) => s.eqEnabled);
  const gains = useSettings((s) => s.eqGains);
  const set = useSettings((s) => s.set);
  if (!eqSupported()) return null;

  const toggle = (next: boolean) => {
    set({ eqEnabled: next });
    // The song playing now has to be loaded again to pass through the equalizer.
    const player = usePlayer.getState();
    const kind = player.current()?.source.kind;
    if (next && player.status === 'playing' && (kind === 'soundcloud' || kind === 'bandcamp' || kind === 'local')) player.reloadCurrent();
  };

  return (
    <section className="card p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold">{t('settings.eq')}</h2>
          <p className="mt-1 text-sm text-[var(--fg-muted)]">{t('settings.eqHint')}</p>
        </div>
        <Toggle checked={enabled} onChange={toggle} label={t('settings.eq')} />
      </div>
      <div className={enabled ? '' : 'pointer-events-none opacity-40'}>
        <div className="mt-4 flex flex-wrap gap-2">
          {(Object.keys(EQ_PRESETS) as Array<keyof typeof EQ_PRESETS>).map((name) => (
            <button
              key={name}
              type="button"
              data-active={EQ_PRESETS[name].every((v, i) => gains[i] === v)}
              onClick={() => set({ eqGains: [...EQ_PRESETS[name]] })}
              className="chip data-[active=true]:!bg-[var(--accent)]"
            >
              {t(`settings.eqPreset.${name}` as const)}
            </button>
          ))}
        </div>
        <div className="mt-5 flex justify-between gap-2 sm:justify-start sm:gap-8">
          {EQ_BANDS.map((hz, i) => (
            <label key={hz} className="flex flex-col items-center gap-2 text-xs tabular-nums">
              <span className="font-semibold">{(gains[i] ?? 0) > 0 ? `+${gains[i]}` : (gains[i] ?? 0)}</span>
              <input
                type="range"
                min={-12}
                max={12}
                step={1}
                value={gains[i] ?? 0}
                disabled={!enabled}
                onChange={(e) => set({ eqGains: EQ_BANDS.map((_, n) => (n === i ? Number(e.target.value) : (gains[n] ?? 0))) })}
                aria-label={`${bandLabel(hz)} Hz`}
                className="h-32 w-6 accent-[var(--accent)]"
                style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
              />
              <span className="text-[var(--fg-muted)]">{bandLabel(hz)}</span>
            </label>
          ))}
        </div>
      </div>
    </section>
  );
}

export function BlockedCard() {
  const t = useT();
  const tracks = useSettings((s) => s.blockedTracks);
  const artists = useSettings((s) => s.blockedArtists);
  const set = useSettings((s) => s.set);
  const rows = [
    ...artists.map((name) => ({ key: `a:${name}`, text: name, remove: () => set({ blockedArtists: artists.filter((n) => n !== name) }) })),
    ...tracks.map((b) => ({ key: b.id, text: `${b.artist} — ${b.title}`, remove: () => set({ blockedTracks: tracks.filter((x) => x.id !== b.id) }) })),
  ];
  return (
    <section className="card p-5">
      <h2 className="font-display text-lg font-bold">{t('settings.blocked')}</h2>
      <p className="mt-1 text-sm text-[var(--fg-muted)]">{rows.length ? t('settings.blockedHint') : t('settings.blockedEmpty')}</p>
      {rows.length > 0 && (
        <ul className="mt-3 divide-y divide-[var(--border)]">
          {rows.map((row) => (
            <li key={row.key} className="flex items-center justify-between gap-3 py-2">
              <span className="min-w-0 truncate text-sm">{row.text}</span>
              <button type="button" onClick={row.remove} className="chip flex shrink-0 items-center gap-1 text-xs">
                <X className="h-3.5 w-3.5" /> {t('settings.unblock')}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
