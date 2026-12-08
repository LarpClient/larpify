import { useNavigate } from 'react-router-dom';
import { Play, ListEnd, ListMusic, ListPlus, Disc3, UserRound, Link2, Search } from 'lucide-react';
import type { BandcampLink, MusicLink, SoundCloudLink, SpotifyLink } from '@/lib/ytLinks';
import type { Album, Artist, RemotePlaylist, Track } from '@/core/types';
import { useProvider } from '@/services/provider';
import { getProvider } from '@/providers/registry';
import { isSpotifySignedIn } from '@/services/spotifyAuth';
import { resolveSoundCloudUrl } from '@/services/soundcloud';
import { resolveBandcampUrl } from '@/services/bandcamp';
import { useAsync } from '@/lib/hooks';
import { usePlayer } from '@/player/store';
import { useLibrary } from '@/stores/library';
import { useSettings } from '@/stores/settings';
import { useUi } from '@/stores/ui';
import { useT } from '@/i18n';
import { Artwork } from './Artwork';
import { TrackList } from './TrackRow';
import { ErrorState, Skeleton } from './States';
import { artistNames, formatTime } from '@/lib/utils';

type ResolvedSpotify =
  | { kind: 'track'; track: Track; label?: string }
  | { kind: 'album'; album: Album; route: string }
  | { kind: 'playlist'; playlist: RemotePlaylist; route: string }
  | { kind: 'artist'; artist: Artist; route: string }
  | { kind: 'oembed'; title: string; artwork?: string; searchQuery: string };

async function fetchSpotifyOembed(url: string): Promise<{ title?: string; thumbnail_url?: string } | null> {
  try {
    const res = await fetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(url)}`);
    if (!res.ok) return null;
    return (await res.json()) as { title?: string; thumbnail_url?: string };
  } catch {
    return null;
  }
}

function isSpotifyLink(link: MusicLink): link is SpotifyLink {
  return link.kind === 'spotify_track' || link.kind === 'spotify_album' || link.kind === 'spotify_playlist' || link.kind === 'spotify_artist';
}

function isSoundCloudLink(link: MusicLink): link is SoundCloudLink {
  return link.kind === 'soundcloud';
}

function isBandcampLink(link: MusicLink): link is BandcampLink {
  return link.kind === 'bandcamp';
}

/** Direct tile for a pasted YouTube / YouTube Music, Spotify, SoundCloud, or Bandcamp link. */
export function LinkResult({ link }: { link: MusicLink }) {
  const t = useT();
  const navigate = useNavigate();
  const provider = useProvider();
  const playTracks = usePlayer((s) => s.playTracks);

  const isSpotify = isSpotifyLink(link);
  const isSoundCloud = isSoundCloudLink(link);
  const isBandcamp = isBandcampLink(link);
  const videoId = link.kind === 'video' ? link.videoId : null;

  const ytTrack = useAsync(
    async () => {
      if (!videoId) return null;
      const s = useSettings.getState();
      const yt = provider.id === 'ytmusic' || provider.id === 'youtube-data'
        ? provider
        : getProvider({ id: 'ytmusic', region: s.region, lang: s.language });
      const tr = yt.getTrack ? await yt.getTrack(videoId) : null;
      if (!tr) return null;
      if (tr.source.kind === 'youtube' && provider.id === 'spotify') {
        return {
          ...tr,
          format: tr.format ?? 'YouTube',
          source: { ...tr.source, pinSource: true },
        };
      }
      return tr;
    },
    [videoId, provider],
    !!videoId,
  );

  const scResolved = useAsync(
    () => (isSoundCloud ? resolveSoundCloudUrl((link as SoundCloudLink).url) : Promise.resolve(null)),
    [isSoundCloud ? (link as SoundCloudLink).url : ''],
    isSoundCloud,
  );

  const bcResolved = useAsync(
    () => (isBandcamp ? resolveBandcampUrl((link as BandcampLink).url) : Promise.resolve(null)),
    [isBandcamp ? (link as BandcampLink).url : ''],
    isBandcamp,
  );

  const spResolved = useAsync<ResolvedSpotify | null>(
    async () => {
      if (!isSpotify) return null;
      const spLink = link as SpotifyLink;
      // 1) If signed in to Spotify, fetch directly from Spotify Web API.
      if (isSpotifySignedIn()) {
        const sp = getProvider({ id: 'spotify' });
        try {
          if (spLink.kind === 'spotify_track' && sp.getTrack) {
            const tr = await sp.getTrack(spLink.id);
            if (tr) return { kind: 'track', track: tr };
          } else if (spLink.kind === 'spotify_album' && sp.getAlbum) {
            const alb = await sp.getAlbum(spLink.id);
            return { kind: 'album', album: alb, route: `/album/${alb.id}` };
          } else if (spLink.kind === 'spotify_playlist' && sp.getPlaylist) {
            const pl = await sp.getPlaylist(spLink.id);
            return { kind: 'playlist', playlist: pl, route: `/remote-playlist/spotify/${pl.id}` };
          } else if (spLink.kind === 'spotify_artist' && sp.getArtist) {
            const ar = await sp.getArtist(spLink.id);
            return { kind: 'artist', artist: ar.artist, route: `/artist/${ar.artist.id}` };
          }
        } catch { /* fall back to oEmbed + catalog match */ }
      }

      // 2) Public Spotify oEmbed -> match in active catalog (works without a Spotify account!).
      const oe = await fetchSpotifyOembed(spLink.url);
      const title = oe?.title?.trim();
      if (!title) return null;

      if (spLink.kind === 'spotify_track') {
        const hits = await provider.search(title, 'tracks').catch(() => null);
        if (hits?.tracks[0]) return { kind: 'track', track: hits.tracks[0], label: title };
      } else if (spLink.kind === 'spotify_album') {
        const hits = await provider.search(title, 'albums').catch(() => null);
        if (hits?.albums[0]) return { kind: 'album', album: hits.albums[0], route: `/album/${hits.albums[0].id}` };
      } else if (spLink.kind === 'spotify_playlist') {
        const hits = await provider.search(title, 'playlists').catch(() => null);
        if (hits?.playlists[0]) {
          return { kind: 'playlist', playlist: hits.playlists[0], route: `/remote-playlist/${provider.id}/${hits.playlists[0].id}` };
        }
      } else if (spLink.kind === 'spotify_artist') {
        const hits = await provider.search(title, 'artists').catch(() => null);
        if (hits?.artists[0]) return { kind: 'artist', artist: hits.artists[0], route: `/artist/${hits.artists[0].id}` };
      }

      return { kind: 'oembed', title, artwork: oe?.thumbnail_url, searchQuery: title };
    },
    [isSpotify ? (link as SpotifyLink).url : '', provider],
    isSpotify,
  );

  const shell = (children: React.ReactNode) => (
    <section className="animate-fade-in">
      <h2 className="mb-3 flex items-center gap-2 font-display text-xl font-bold">
        <Link2 className="h-5 w-5 accent-text" /> {isSpotify ? t('link.spotifyTitle') : isSoundCloud ? t('link.soundcloudTitle') : isBandcamp ? t('link.bandcampTitle') : t('link.title')}
      </h2>
      <div className="flex flex-wrap items-center gap-4 rounded-2xl bg-[var(--surface-2)] p-4">{children}</div>
    </section>
  );

  if (isBandcampLink(link)) {
    if (bcResolved.loading) {
      return shell(<><Skeleton className="h-20 w-20" /><div className="flex-1 space-y-2"><Skeleton className="h-5 w-1/2" /><Skeleton className="h-4 w-1/3" /></div></>);
    }
    if (bcResolved.error) return <ErrorState error={bcResolved.error} onRetry={bcResolved.reload} />;
    const res = bcResolved.data;
    if (!res) return shell(<p className="text-[var(--fg-muted)]">{t('link.notFound')}</p>);

    if (res.kind === 'track' && res.track) {
      const tr = res.track;
      return shell(
        <>
          <Artwork src={tr.artwork} size={300} className="h-20 w-20 shadow-lg" />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold uppercase tracking-wider text-[#3cc2e6]">
              Bandcamp · {t('search.tracks')}
            </div>
            <div className="truncate font-display text-2xl font-bold">{tr.title}</div>
            <div className="truncate text-sm text-[var(--fg-muted)]">
              {artistNames(tr.artists)}{tr.durationSec ? ` • ${formatTime(tr.durationSec)}` : ''}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => playTracks([tr], 0)} className="btn-accent flex items-center gap-2 px-5 py-2.5">
              <Play className="h-4 w-4" fill="currentColor" /> {t('link.play')}
            </button>
            <button
              onClick={() => { usePlayer.getState().addToQueue([tr]); useUi.getState().toast(t('queue.added'), 'success'); }}
              className="chip flex items-center gap-2"
            >
              <ListEnd className="h-4 w-4" /> {t('common.addToQueue')}
            </button>
            <button
              onClick={() => useUi.getState().openPlaylistPicker([tr])}
              className="chip flex items-center gap-2"
            >
              <ListPlus className="h-4 w-4" /> {t('common.addToPlaylist')}
            </button>
          </div>
        </>,
      );
    }

    return (
      <div className="space-y-4">
        {shell(
          <>
            <Artwork src={res.artwork} kind="playlist" size={300} className="h-20 w-20 shadow-lg" />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold uppercase tracking-wider text-[#3cc2e6]">
                Bandcamp · {t('common.songs', { n: res.tracks.length })}
              </div>
              <div className="truncate font-display text-2xl font-bold">{res.title}</div>
              <div className="truncate text-sm text-[var(--fg-muted)]">{res.artist}</div>
            </div>
            <div className="flex flex-wrap gap-2">
              {res.tracks.length > 0 && (
                <>
                  <button onClick={() => playTracks(res.tracks, 0, res.title)} className="btn-accent flex items-center gap-2 px-5 py-2.5">
                    <Play className="h-4 w-4" fill="currentColor" /> {t('link.play')}
                  </button>
                  <button
                    onClick={() => {
                      const p = useLibrary.getState().createPlaylist(`${res.artist} — ${res.title}`, res.tracks, {
                        importedFrom: 'bandcamp',
                        coverUrl: res.artwork,
                      });
                      useUi.getState().toast(t('playlist.created'), 'success');
                      navigate(`/playlist/${p.id}`);
                    }}
                    className="chip flex items-center gap-2"
                  >
                    <ListMusic className="h-4 w-4" /> {t('playlist.saveCopy')}
                  </button>
                </>
              )}
            </div>
          </>,
        )}
        {res.tracks.length > 0 && (
          <TrackList tracks={res.tracks} contextLabel={res.title} showAlbum={false} />
        )}
      </div>
    );
  }

  if (isSoundCloudLink(link)) {
    if (scResolved.loading) {
      return shell(<><Skeleton className="h-20 w-20" /><div className="flex-1 space-y-2"><Skeleton className="h-5 w-1/2" /><Skeleton className="h-4 w-1/3" /></div></>);
    }
    if (scResolved.error) return <ErrorState error={scResolved.error} onRetry={scResolved.reload} />;
    const res = scResolved.data;
    if (!res) return shell(<p className="text-[var(--fg-muted)]">{t('link.notFound')}</p>);

    if (res.kind === 'track' && res.track) {
      const tr = res.track;
      return shell(
        <>
          <Artwork src={tr.artwork} size={300} className="h-20 w-20 shadow-lg" />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold uppercase tracking-wider text-[#ff7700]">
              SoundCloud · {tr.format === 'SC · 30s Go+' ? '30s preview (Go+)' : t('search.tracks')}
            </div>
            <div className="truncate font-display text-2xl font-bold">{tr.title}</div>
            <div className="truncate text-sm text-[var(--fg-muted)]">
              {artistNames(tr.artists)}{tr.durationSec ? ` • ${formatTime(tr.durationSec)}` : ''}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => playTracks([tr], 0)} className="btn-accent flex items-center gap-2 px-5 py-2.5">
              <Play className="h-4 w-4" fill="currentColor" /> {t('link.play')}
            </button>
            <button
              onClick={() => { usePlayer.getState().addToQueue([tr]); useUi.getState().toast(t('queue.added'), 'success'); }}
              className="chip flex items-center gap-2"
            >
              <ListEnd className="h-4 w-4" /> {t('common.addToQueue')}
            </button>
            <button
              onClick={() => useUi.getState().openPlaylistPicker([tr])}
              className="chip flex items-center gap-2"
            >
              <ListPlus className="h-4 w-4" /> {t('common.addToPlaylist')}
            </button>
          </div>
        </>,
      );
    }

    return (
      <div className="space-y-4">
        {shell(
          <>
            <Artwork src={res.artwork} kind="playlist" size={300} className="h-20 w-20 shadow-lg" />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold uppercase tracking-wider text-[#ff7700]">
                SoundCloud · {t('common.songs', { n: res.tracks.length })}
              </div>
              <div className="truncate font-display text-2xl font-bold">{res.title}</div>
              {res.author && <div className="truncate text-sm text-[var(--fg-muted)]">{res.author}</div>}
            </div>
            <div className="flex flex-wrap gap-2">
              {res.tracks.length > 0 && (
                <>
                  <button onClick={() => playTracks(res.tracks, 0, res.title)} className="btn-accent flex items-center gap-2 px-5 py-2.5">
                    <Play className="h-4 w-4" fill="currentColor" /> {t('link.play')}
                  </button>
                  <button
                    onClick={() => {
                      const p = useLibrary.getState().createPlaylist(res.title, res.tracks, {
                        importedFrom: 'soundcloud',
                        coverUrl: res.artwork,
                      });
                      useUi.getState().toast(t('playlist.created'), 'success');
                      navigate(`/playlist/${p.id}`);
                    }}
                    className="chip flex items-center gap-2"
                  >
                    <ListMusic className="h-4 w-4" /> {t('playlist.saveCopy')}
                  </button>
                </>
              )}
            </div>
          </>,
        )}
        {res.tracks.length > 0 && (
          <TrackList tracks={res.tracks} contextLabel={res.title} showAlbum={false} />
        )}
      </div>
    );
  }

  if (isSpotifyLink(link)) {
    if (spResolved.loading) {
      return shell(<><Skeleton className="h-20 w-20" /><div className="flex-1 space-y-2"><Skeleton className="h-5 w-1/2" /><Skeleton className="h-4 w-1/3" /></div></>);
    }
    if (spResolved.error) return <ErrorState error={spResolved.error} onRetry={spResolved.reload} />;
    const res = spResolved.data;
    if (!res) return shell(<p className="text-[var(--fg-muted)]">{t('link.notFound')}</p>);

    if (res.kind === 'track') {
      const tr = res.track;
      return shell(
        <>
          <Artwork src={tr.artwork} size={300} className="h-20 w-20 shadow-lg" />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold uppercase tracking-wider text-[var(--fg-subtle)]">Spotify · {t('search.tracks')}</div>
            <div className="truncate font-display text-2xl font-bold">{tr.title}</div>
            <div className="truncate text-sm text-[var(--fg-muted)]">{artistNames(tr.artists)}{tr.durationSec ? ` • ${formatTime(tr.durationSec)}` : ''}</div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => playTracks([tr], 0)} className="btn-accent flex items-center gap-2 px-5 py-2.5"><Play className="h-4 w-4" fill="currentColor" /> {t('link.play')}</button>
            <button onClick={() => { usePlayer.getState().addToQueue([tr]); useUi.getState().toast(t('queue.added'), 'success'); }} className="chip flex items-center gap-2"><ListEnd className="h-4 w-4" /> {t('common.addToQueue')}</button>
          </div>
        </>,
      );
    }

    if (res.kind === 'album') {
      return shell(
        <>
          <Artwork src={res.album.artwork} size={300} className="h-20 w-20 shadow-lg" />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold uppercase tracking-wider text-[var(--fg-subtle)]">Spotify · {t('search.albums')}</div>
            <div className="truncate font-display text-2xl font-bold">{res.album.title}</div>
            <div className="truncate text-sm text-[var(--fg-muted)]">{artistNames(res.album.artists)}</div>
          </div>
          <button onClick={() => navigate(res.route)} className="btn-accent flex items-center gap-2 px-5 py-2.5"><Disc3 className="h-4 w-4" /> {t('link.openAlbum')}</button>
        </>,
      );
    }

    if (res.kind === 'playlist') {
      return shell(
        <>
          <Artwork src={res.playlist.artwork} kind="playlist" size={300} className="h-20 w-20 shadow-lg" />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold uppercase tracking-wider text-[var(--fg-subtle)]">Spotify · {t('search.playlists')}</div>
            <div className="truncate font-display text-2xl font-bold">{res.playlist.title}</div>
            {res.playlist.subtitle && <div className="truncate text-sm text-[var(--fg-muted)]">{res.playlist.subtitle}</div>}
          </div>
          <button onClick={() => navigate(res.route)} className="btn-accent flex items-center gap-2 px-5 py-2.5"><ListMusic className="h-4 w-4" /> {t('link.openPlaylist')}</button>
        </>,
      );
    }

    if (res.kind === 'artist') {
      return shell(
        <>
          <Artwork src={res.artist.artwork} kind="artist" size={300} className="h-20 w-20 shadow-lg" rounded="rounded-full" />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold uppercase tracking-wider text-[var(--fg-subtle)]">Spotify · {t('search.artists')}</div>
            <div className="truncate font-display text-2xl font-bold">{res.artist.name}</div>
          </div>
          <button onClick={() => navigate(res.route)} className="btn-accent flex items-center gap-2 px-5 py-2.5"><UserRound className="h-4 w-4" /> {t('link.openArtist')}</button>
        </>,
      );
    }

    return shell(
      <>
        <Artwork src={res.artwork} size={300} className="h-20 w-20 shadow-lg" />
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold uppercase tracking-wider text-[var(--fg-subtle)]">Spotify</div>
          <div className="truncate font-display text-2xl font-bold">{res.title}</div>
        </div>
        <button onClick={() => navigate(`/search?q=${encodeURIComponent(res.searchQuery)}`)} className="btn-accent flex items-center gap-2 px-5 py-2.5">
          <Search className="h-4 w-4" /> {t('nav.search')}
        </button>
      </>,
    );
  }

  if (link.kind === 'video') {
    if (ytTrack.loading) return shell(<><Skeleton className="h-20 w-20" /><div className="flex-1 space-y-2"><Skeleton className="h-5 w-1/2" /><Skeleton className="h-4 w-1/3" /></div></>);
    if (ytTrack.error) return <ErrorState error={ytTrack.error} onRetry={ytTrack.reload} />;
    if (!ytTrack.data) return shell(<p className="text-[var(--fg-muted)]">{t('link.notFound')}</p>);
    const track = ytTrack.data;
    return shell(
      <>
        <Artwork src={track.artwork} size={300} className="h-20 w-20 shadow-lg" />
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold uppercase tracking-wider text-[var(--fg-subtle)]">{t('search.tracks')}</div>
          <div className="truncate font-display text-2xl font-bold">{track.title}</div>
          <div className="truncate text-sm text-[var(--fg-muted)]">{artistNames(track.artists)}{track.durationSec ? ` • ${formatTime(track.durationSec)}` : ''}</div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => playTracks([track], 0)} className="btn-accent flex items-center gap-2 px-5 py-2.5"><Play className="h-4 w-4" fill="currentColor" /> {t('link.play')}</button>
          <button onClick={() => { usePlayer.getState().addToQueue([track]); useUi.getState().toast(t('queue.added'), 'success'); }} className="chip flex items-center gap-2"><ListEnd className="h-4 w-4" /> {t('common.addToQueue')}</button>
          <button onClick={() => useUi.getState().openPlaylistPicker([track])} className="chip flex items-center gap-2"><ListPlus className="h-4 w-4" /> {t('common.addToPlaylist')}</button>
          {link.playlistId && !link.playlistId.startsWith('RD') && (
            <button onClick={() => navigate(`/remote-playlist/${provider.id === 'spotify' ? 'ytmusic' : provider.id}/${link.playlistId}`)} className="chip flex items-center gap-2"><ListMusic className="h-4 w-4" /> {t('link.openPlaylist')}</button>
          )}
        </div>
      </>,
    );
  }

  const ytProviderId = provider.id === 'spotify' ? 'ytmusic' : provider.id;
  const target =
    link.kind === 'playlist' ? { to: `/remote-playlist/${ytProviderId}/${link.playlistId}`, icon: ListMusic, label: t('link.openPlaylist'), ok: true }
      : link.kind === 'album' ? { to: `/album/${link.browseId}`, icon: Disc3, label: t('link.openAlbum'), ok: true }
        : { to: `/artist/${link.channelId}`, icon: UserRound, label: t('link.openArtist'), ok: true };
  return shell(
    <>
      <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-[var(--surface-hover)]"><target.icon className="h-6 w-6 accent-text" /></div>
      <div className="min-w-0 flex-1 truncate text-sm text-[var(--fg-muted)]">{target.ok ? target.label : t('errors.unsupported')}</div>
      {target.ok && <button onClick={() => navigate(target.to)} className="btn-accent px-5 py-2.5">{target.label}</button>}
    </>,
  );
}
