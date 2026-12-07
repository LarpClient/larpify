import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import type { HistoryEntry } from '@/core/types';
import { useT } from '@/i18n';
import { artistKey, computePeriod, firstPlays } from '@/services/stats';
import { usePlayer } from '@/player/store';
import { RankList, Section, formatMinutes } from '@/components/stats/Charts';
import { rangeSpec, type RangeId } from './common';
import { cn } from '@/lib/utils';

/** Full "who did I listen to, and for how long" breakdown. */
export function ArtistsTab({ history, range, weekKey, lang }: { history: HistoryEntry[]; range: RangeId; weekKey?: string; lang: 'pl' | 'en' }) {
  const t = useT();
  const playTracks = usePlayer((s) => s.playTracks);
  const [open, setOpen] = useState<string | null>(null);
  const [limit, setLimit] = useState(25);
  const first = useMemo(() => firstPlays(history), [history]);
  const spec = useMemo(() => rangeSpec(range, history, weekKey), [range, history, weekKey]);
  const cur = useMemo(() => computePeriod(history, spec.start, spec.end, first), [history, spec, first]);
  const fmt = (m: number) => formatMinutes(m, lang);

  const tracksFor = (key: string) => cur.topTracks.filter((x) => x.track.artists[0] && artistKey(x.track.artists[0]) === key);

  return (
    <Section title={`${t('st.topArtists')} · ${cur.topArtists.length}`}>
      <RankList
        valueLabel={fmt}
        emptyText={t('stats.empty')}
        items={cur.topArtists.slice(0, limit).map((a) => {
          const isOpen = open === a.key;
          const tracks = isOpen ? tracksFor(a.key) : [];
          return {
            key: a.key,
            title: a.artist.name,
            artwork: a.artwork,
            round: true,
            minutes: a.ms / 60000,
            meta: `${t('st.playsCount', { n: a.plays })} · ${t('st.tracksBy', { n: a.tracks })} · ${t('st.share', { p: cur.totalMs ? Math.round((a.ms / cur.totalMs) * 100) : 0 })}`,
            extra: (
              <div className="pl-12">
                <button onClick={() => setOpen(isOpen ? null : a.key)} className="btn-ghost flex items-center gap-1 px-2 py-0.5 text-xs">
                  <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', isOpen && 'rotate-180')} /> {t('st.artistTop', { name: a.artist.name })}
                </button>
                {isOpen && (
                  <div className="mb-3 mt-1 rounded-lg bg-[var(--surface-2)] p-2">
                    <ol className="space-y-0.5">
                      {tracks.slice(0, 10).map((x, i) => (
                        <li key={x.track.id}>
                          <button onClick={() => playTracks(tracks.map((y) => y.track), i, a.artist.name)} className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-sm hover:bg-[var(--surface-hover)]">
                            <span className="w-5 text-right text-xs text-[var(--fg-subtle)]">{i + 1}</span>
                            <span className="min-w-0 flex-1 truncate">{x.track.title}</span>
                            <span className="text-xs tabular-nums text-[var(--fg-muted)]">{fmt(x.ms / 60000)} · {x.plays}×</span>
                          </button>
                        </li>
                      ))}
                    </ol>
                    {a.artist.id && <Link to={`/artist/${a.artist.id}`} state={{ name: a.artist.name }} className="mt-1 inline-block px-2 text-xs font-semibold hover:underline">{t('st.openArtist')} →</Link>}
                  </div>
                )}
              </div>
            ),
          };
        })}
      />
      {cur.topArtists.length > limit && (
        <button onClick={() => setLimit((l) => l + 25)} className="chip mt-3">{t('st.showAll')}</button>
      )}
    </Section>
  );
}
