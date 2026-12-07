import { Copy, ListEnd, Pin, Play, Trash2 } from 'lucide-react';
import { openMenuFromEvent, type MenuItem } from './Menu';
import { useLibrary } from '@/stores/library';
import { usePlayer } from '@/player/store';
import { useSettings } from '@/stores/settings';
import { useUi } from '@/stores/ui';
import type { Playlist } from '@/core/types';
import type { MessageKey } from '@/i18n';

type TranslateFn = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** Opens the custom context menu for a user playlist (Sidebar, Library, etc.). */
export function openPlaylistContextMenu(e: React.MouseEvent, playlist: Playlist, t: TranslateFn) {
  const pinned = useSettings.getState().pinnedPlaylistIds.includes(playlist.id);
  const items: MenuItem[] = [];

  if (playlist.tracks.length > 0) {
    items.push(
      {
        label: t('common.play'),
        icon: Play,
        onClick: () => usePlayer.getState().playTracks(playlist.tracks, 0, playlist.name),
      },
      {
        label: t('common.addToQueue'),
        icon: ListEnd,
        onClick: () => {
          usePlayer.getState().addToQueue(playlist.tracks);
          useUi.getState().toast(t('queue.added'), 'info');
        },
      },
    );
  }

  items.push(
    {
      label: pinned ? t('sidebar.unpin') : t('sidebar.pin'),
      icon: Pin,
      divider: items.length > 0,
      onClick: () => useSettings.getState().togglePinPlaylist(playlist.id),
    },
    {
      label: t('playlist.duplicate'),
      icon: Copy,
      onClick: () => {
        const copy = useLibrary.getState().duplicatePlaylist(playlist.id, t('playlist.copySuffix'));
        if (copy) useUi.getState().toast(t('playlist.duplicated', { name: copy.name }), 'success');
      },
    },
    {
      label: t('common.delete'),
      icon: Trash2,
      danger: true,
      divider: true,
      onClick: () => useUi.getState().confirmDeletePlaylist({ id: playlist.id, name: playlist.name }),
    },
  );

  openMenuFromEvent(e, items);
}
