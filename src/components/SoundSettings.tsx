import { X } from 'lucide-react';
import { useT } from '@/i18n';
import { isIos } from '@/lib/platform';
import { useSettings } from '@/stores/settings';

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
