import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Upload, FileText, Link2, LogOut, Check } from 'lucide-react';
import { useT, errorKey } from '@/i18n';
import { useProvider } from '@/services/provider';
import { useLibrary } from '@/stores/library';
import { useUi } from '@/stores/ui';
import {
  completeSpotifyLogin, fetchSpotifyTracks, listSpotifyPlaylists, matchAll, spotifyConfigured, spotifySignOut,
  spotifyToken, startSpotifyLogin, tracksFromCsv, tracksFromText, type ExternalTrack, type SpotifyPlaylistSummary,
} from '@/services/spotifyImport';
import { Artwork } from '@/components/Artwork';
import { Spinner } from '@/components/States';
import { isTauri } from '@/lib/platform';

export default function ImportPage() {
  const t = useT();
  const provider = useProvider();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [token, setToken] = useState(spotifyToken());
  const [playlists, setPlaylists] = useState<SpotifyPlaylistSummary[] | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<{ id: string; name: string; matched: number; total: number; unmatched: ExternalTrack[] } | null>(null);
  const [text, setText] = useState('');
  const [textName, setTextName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  // OAuth redirect back from Spotify
  useEffect(() => {
    const code = params.get('code');
    if (!code) return;
    setParams({}, { replace: true });
    completeSpotifyLogin(code).then(() => setToken(spotifyToken())).catch((e) => setError(String(e.message ?? e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!token) return;
    listSpotifyPlaylists().then(setPlaylists).catch((e) => setError(String(e.message ?? e)));
  }, [token]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const runImport = async (name: string, source: 'spotify' | 'csv' | 'text', load: () => Promise<ExternalTrack[]>) => {
    setError(null);
    setResult(null);
    try {
      const ext = await load();
      if (!ext.length) throw new Error(t('search.noResults', { q: name }));
      abortRef.current = new AbortController();
      setProgress({ done: 0, total: ext.length });
      const { matched, unmatched } = await matchAll(provider, ext, (done, total) => setProgress({ done, total }), abortRef.current.signal);
      const p = useLibrary.getState().createPlaylist(name, matched, { importedFrom: source });
      setResult({ id: p.id, name: p.name, matched: matched.length, total: ext.length, unmatched });
      useUi.getState().toast(t('import.done', { matched: matched.length, total: ext.length, name: p.name }), 'success');
    } catch (e) {
      setError(e instanceof Error && !('code' in e) ? e.message : t(errorKey(e)));
    } finally {
      setProgress(null);
    }
  };

  const busy = progress !== null;

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 pb-10 pt-6 sm:px-6">
      <div>
        <h1 className="font-display text-3xl font-bold">{t('import.title')}</h1>
        <p className="mt-1 text-[var(--fg-muted)]">{t('import.subtitle')}</p>
      </div>

      {progress && (
        <div className="card p-5">
          <div className="mb-2 flex items-center gap-3 text-sm"><Spinner className="h-4 w-4" /> {t('import.matching', progress)}</div>
          <div className="h-2 overflow-hidden rounded-full bg-[var(--surface-2)]">
            <div className="h-full bg-[var(--accent)] transition-all" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
          </div>
        </div>
      )}
      {error && <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">{error}</div>}
      {result && (
        <div className="card space-y-3 p-5">
          <div className="flex items-center gap-2 font-semibold"><Check className="h-5 w-5 accent-text" /> {t('import.done', { matched: result.matched, total: result.total, name: result.name })}</div>
          <button onClick={() => navigate(`/playlist/${result.id}`)} className="btn-accent px-5 py-2 text-sm">{t('import.open')}</button>
          {result.unmatched.length > 0 && (
            <details className="text-sm text-[var(--fg-muted)]">
              <summary className="cursor-pointer">{t('import.unmatched')} ({result.unmatched.length})</summary>
              <ul className="mt-2 max-h-48 space-y-0.5 overflow-auto">
                {result.unmatched.map((u, i) => <li key={i}>{u.artists.join(', ')} — {u.title}</li>)}
              </ul>
            </details>
          )}
        </div>
      )}

      <section className="card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 font-display text-lg font-bold"><Link2 className="h-5 w-5 text-[#1ed760]" /> Spotify</h2>
            <p className="mt-1 text-sm text-[var(--fg-muted)]">{isTauri() ? t('import.spotifyDesktop') : spotifyConfigured() ? t('import.spotifyHint') : t('import.spotifyMissing')}</p>
          </div>
          {spotifyConfigured() && !isTauri() && (token ? (
            <button onClick={() => { spotifySignOut(); setToken(null); setPlaylists(null); }} className="btn-ghost flex items-center gap-2 px-3 py-2 text-sm"><LogOut className="h-4 w-4" /> {t('import.signOut')}</button>
          ) : (
            <button onClick={() => void startSpotifyLogin()} className="rounded-full bg-[#1ed760] px-5 py-2 text-sm font-semibold text-black">{t('import.spotify')}</button>
          ))}
        </div>
        {token && !playlists && <div className="mt-4"><Spinner /></div>}
        {playlists && (
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {playlists.map((p) => (
              <button
                key={p.id}
                disabled={busy}
                onClick={() => runImport(p.name, 'spotify', () => fetchSpotifyTracks(p.id))}
                className="flex items-center gap-3 rounded-lg bg-[var(--surface-2)] p-2 text-left hover:bg-[var(--surface-hover)] disabled:opacity-50"
              >
                <Artwork src={p.image} kind="playlist" size={120} className="h-12 w-12" rounded="rounded-md" />
                <div className="min-w-0">
                  <div className="truncate font-medium">{p.name}</div>
                  {p.total >= 0 && <div className="text-xs text-[var(--fg-muted)]">{t('common.songs', { n: p.total })}</div>}
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="card p-5">
        <h2 className="flex items-center gap-2 font-display text-lg font-bold"><Upload className="h-5 w-5 accent-text" /> {t('import.csv')}</h2>
        <p className="mt-1 text-sm text-[var(--fg-muted)]">{t('import.csvHint')}</p>
        <input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            void runImport(f.name.replace(/\.csv$/i, ''), 'csv', async () => tracksFromCsv(await f.text()));
            e.target.value = '';
          }}
        />
        <button disabled={busy} onClick={() => fileRef.current?.click()} className="btn-accent mt-4 px-5 py-2 text-sm disabled:opacity-50">{t('import.start')}</button>
      </section>

      <section className="card p-5">
        <h2 className="flex items-center gap-2 font-display text-lg font-bold"><FileText className="h-5 w-5 accent-text" /> {t('import.text')}</h2>
        <p className="mt-1 text-sm text-[var(--fg-muted)]">{t('import.textHint')}</p>
        <input className="input mt-3" value={textName} onChange={(e) => setTextName(e.target.value)} placeholder={t('playlist.name')} aria-label={t('playlist.name')} maxLength={200} />
        <textarea className="input mt-3 min-h-36 font-mono text-sm" value={text} onChange={(e) => setText(e.target.value)} placeholder={'Daft Punk - Get Lucky\nDawid Podsiadło - Małomiasteczkowy'} />
        <button disabled={busy || !text.trim()} onClick={() => runImport(textName.trim() || `Import ${new Date().toLocaleDateString()}`, 'text', async () => tracksFromText(text))} className="btn-accent mt-3 px-5 py-2 text-sm disabled:opacity-50">{t('import.start')}</button>
      </section>
    </div>
  );
}
