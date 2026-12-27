import { Heart, HeartOff, ListPlus, ListEnd, ListStart, Radio, Disc3, UserRound, Link2, Trash2, Ban, Download } from 'lucide-react';
import type { Track } from '@/core/types';
import type { MenuItem } from './Menu';
import { usePlayer } from '@/player/store';
import { useLibrary } from '@/stores/library';
import { useUi } from '@/stores/ui';
import { useJam } from '@/stores/jam';
import { blockArtist, blockTrack } from '@/lib/blocklist';
import { translate, type MessageKey } from '@/i18n';
import { useSettings } from '@/stores/settings';
import { openInBrowser } from '@/lib/native';

type Nav = (to: string) => void;

export function trackMenuItems(track: Track, navigate: Nav, extra?: { onRemove?: () => void }): MenuItem[] {
  const t = (k: MessageKey, v?: Record<string, string | number>) => translate(useSettings.getState().language, k, v);
  const lib = useLibrary.getState();
  const liked = lib.isLiked(track.id);
  const ui = useUi.getState();
  const items: MenuItem[] = [
    {
      label: t('common.playNext'),
      icon: ListStart,
      onClick: () => {
        if (!useJam.getState().sendAddToQueue(track, true)) {
          usePlayer.getState().playNext([track]);
          ui.toast(t('queue.added'), 'success');
        }
      },
    },
    {
      label: t('common.addToQueue'),
      icon: ListEnd,
      onClick: () => {
        if (!useJam.getState().sendAddToQueue(track, false)) {
          usePlayer.getState().addToQueue([track]);
          ui.toast(t('queue.added'), 'success');
        }
      },
    },
    { label: t('common.addToPlaylist'), icon: ListPlus, onClick: () => ui.openPlaylistPicker([track]) },
    { label: liked ? t('common.unlike') : t('common.like'), icon: liked ? HeartOff : Heart, onClick: () => useLibrary.getState().toggleLike(track) },
  ];
  if (track.source.kind === 'local') {
    items.push({
      label: t('local.assignArtist'),
      icon: UserRound,
      onClick: () => ui.openLocalEditor([track]),
      divider: true,
    });
  } else if (track.source.kind !== 'soundcloud' && track.source.kind !== 'bandcamp') {
    items.push({ label: t('common.startRadio'), icon: Radio, onClick: () => void usePlayer.getState().playRadio(track), divider: true });
  }
  const artist = track.artists.find((a) => a.id);
  if (artist?.id && (track.provider === 'ytmusic' || track.provider === 'spotify' || track.provider === 'local')) {
    items.push({ label: t('common.goToArtist'), icon: UserRound, onClick: () => navigate(`/artist/${artist.id}`) });
  }
  if (track.album?.id) items.push({ label: t('common.goToAlbum'), icon: Disc3, onClick: () => navigate(`/album/${track.album!.id}`) });
  const shareUrl =
    track.source.kind === 'spotify'
      ? `https://open.spotify.com/track/${track.externalId}`
      : track.source.kind === 'local'
        ? track.source.path
        : track.source.kind === 'soundcloud'
          ? (track.source.permalinkUrl ?? `https://soundcloud.com/tracks/${track.source.trackId}`)
          : track.source.kind === 'bandcamp'
            ? track.source.pageUrl
            : `https://music.youtube.com/watch?v=${track.source.videoId}`;
  items.push({
    label: t('common.copyLink'), icon: Link2,
    onClick: () => void navigator.clipboard?.writeText(shareUrl).then(() => ui.toast(t('common.copied'))),
  });
  // SoundCloud hands the file only to a signed-in visitor of the track's page.
  if (track.source.kind === 'soundcloud' && track.source.downloadable) {
    items.push({
      label: t('soundcloud.download'),
      icon: Download,
      onClick: () => void openInBrowser(shareUrl).then(() => ui.toast(t('soundcloud.downloadHint')), () => ui.toast(shareUrl)),
    });
  }
  /** Leaves the song at once if it is the one playing. */
  const block = (run: () => void, what: string) => {
    run();
    ui.toast(t('block.done', { what }), 'success');
    const player = usePlayer.getState();
    if (player.current()?.id === track.id) player.next(true);
  };
  items.push({ label: t('block.track'), icon: Ban, divider: true, onClick: () => block(() => blockTrack(track), track.title) });
  const byName = track.artists[0]?.name;
  if (byName) items.push({ label: t('block.artist'), icon: Ban, onClick: () => block(() => blockArtist(byName), byName) });
  if (extra?.onRemove) items.push({ label: t('common.removeFromPlaylist'), icon: Trash2, onClick: extra.onRemove, danger: true, divider: true });
  return items;
}

export function bulkTrackMenuItems(
  tracks: Track[],
  extra?: { onRemove?: () => void; onDone?: () => void },
): MenuItem[] {
  const t = (k: MessageKey, v?: Record<string, string | number>) => translate(useSettings.getState().language, k, v);
  const lib = useLibrary.getState();
  const allLiked = tracks.length > 0 && tracks.every((tr) => lib.isLiked(tr.id));
  const ui = useUi.getState();
  const finish = () => extra?.onDone?.();
  const items: MenuItem[] = [
    {
      label: allLiked ? t('common.unlike') : t('common.like'),
      icon: allLiked ? HeartOff : Heart,
      onClick: () => {
        const n = useLibrary.getState().setLikedMany(tracks, !allLiked);
        ui.toast(t(allLiked ? 'list.unlikedMany' : 'list.likedMany', { n }), 'success');
        finish();
      },
    },
    {
      label: t('common.addToPlaylist'),
      icon: ListPlus,
      onClick: () => {
        ui.openPlaylistPicker(tracks);
        finish();
      },
    },
    {
      label: t('common.playNext'),
      icon: ListStart,
      divider: true,
      onClick: () => {
        usePlayer.getState().playNext(tracks);
        ui.toast(t('queue.added'), 'success');
        finish();
      },
    },
    {
      label: t('common.addToQueue'),
      icon: ListEnd,
      onClick: () => {
        usePlayer.getState().addToQueue(tracks);
        ui.toast(t('queue.added'), 'success');
        finish();
      },
    },
  ];
  if (tracks.length > 0 && tracks.every((tr) => tr.source.kind === 'local')) {
    items.push({
      label: t('local.assignArtist'),
      icon: UserRound,
      divider: true,
      onClick: () => {
        ui.openLocalEditor(tracks);
        finish();
      },
    });
  }
  if (extra?.onRemove) {
    items.push({
      label: t('common.delete'),
      icon: Trash2,
      danger: true,
      divider: true,
      onClick: () => {
        extra.onRemove?.();
        finish();
      },
    });
  }
  return items;
}
