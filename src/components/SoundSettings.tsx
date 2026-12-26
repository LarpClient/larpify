import { X } from 'lucide-react';
import { useT } from '@/i18n';
import { isIos } from '@/lib/platform';
import { useSettings } from '@/stores/settings';

/** The two volume curves as they will sound: the longer the fade, the wider they cross. */
function Curves({ seconds }: { seconds: number }) {
  // 20 s of timeline across 300 units, with the change in the middle.
  const half = Math.max(1, (seconds / 20) * 300) / 2;
  const a = 150 - half;
  const b = 150 + half;
  const out = `M0,10 L${a},10 C${a + half},10 ${b},${70 - 25} ${b},70`;
  const into = `M${a},70 C${a},${70 - 25} ${b - half},10 ${b},10 L300,10`;
  return (
    <svg viewBox="0 0 300 76" preserveAspectRatio="none" className="h-24 w-full" aria-hidden="true">
      {seconds > 0 && <rect x={a} y="0" width={b - a} height="76" rx="6" fill="var(--accent)" opacity="0.1" />}
      <path d={`${out} L0,70 Z`} fill="var(--fg)" opacity="0.08" />
      <path d={`${into} L300,70 Z`} fill="var(--accent)" opacity="0.18" />
      <path d={out} fill="none" stroke="var(--fg-muted)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
      <path d={into} fill="none" stroke="var(--accent)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function CrossfadeSetting() {
  const t = useT();
  const seconds = useSettings((s) => s.crossfadeSec);
  const set = useSettings((s) => s.set);
  if (isIos()) return null;
  return (
    <div className="py-4">
      <div className="flex items-center justify-between gap-3">
        <span className="font-medium">{t('settings.crossfade')}</span>
        <span className="text-2xl font-black tabular-nums accent-text">{seconds ? `${seconds} s` : t('settings.off')}</span>
      </div>
      <div className="mt-3">
        <Curves seconds={seconds} />
        <div className="flex justify-between text-xs font-semibold">
          <span className="text-[var(--fg-muted)]">{t('settings.crossfadeOld')}</span>
          <span className="accent-text">{t('settings.crossfadeNew')}</span>
        </div>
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
      <div className="mt-2 flex flex-wrap gap-2">
        {[0, 3, 6, 9, 12].map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={seconds === value}
            onClick={() => set({ crossfadeSec: value })}
            className={`rounded-full px-4 py-1.5 text-xs font-bold transition-colors ${seconds === value ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)]'}`}
          >
            {value ? `${value} s` : t('settings.off')}
          </button>
        ))}
      </div>
      <p className="mt-3 text-sm text-[var(--fg-muted)]">{t('settings.crossfadeHint')}</p>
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
