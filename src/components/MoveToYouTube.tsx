/** A button that moves a playlist's (or the liked) Spotify songs over to YouTube. */
import { useState } from 'react';
import { MonitorPlay } from 'lucide-react';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';
import { moveToYouTube, onSpotify } from '@/services/toYouTube';
import { useLibrary } from '@/stores/library';
import { useUi } from '@/stores/ui';

/** Without `playlistId` it works on the liked songs. */
export function MoveToYouTube({ playlistId, className }: { playlistId?: string; className?: string }) {
  const t = useT();
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const count = useLibrary((s) =>
    (playlistId ? (s.playlists.find((p) => p.id === playlistId)?.tracks ?? []) : s.liked.map((l) => l.track)).filter(onSpotify).length,
  );
  if (!count && !progress) return null;

  const run = async () => {
    const lib = useLibrary.getState();
    const tracks = playlistId ? (lib.playlists.find((p) => p.id === playlistId)?.tracks ?? []) : lib.liked.map((l) => l.track);
    setProgress({ done: 0, total: count });
    try {
      const result = await moveToYouTube(tracks, (done, total) => setProgress({ done, total }));
      if (playlistId) useLibrary.getState().updatePlaylist(playlistId, { tracks: result.tracks, onYouTube: true });
      else useLibrary.getState().replaceLiked(result.tracks);
      useUi.getState().toast(t(result.missing ? 'toYouTube.doneMissing' : 'toYouTube.done', { n: result.moved, missing: result.missing }), 'success');
    } finally {
      setProgress(null);
    }
  };

  return (
    <button type="button" onClick={() => void run()} disabled={!!progress} className={cn('btn-ghost flex items-center gap-1.5 border border-[var(--border)] px-3 py-1.5 text-xs font-semibold disabled:opacity-60', className)}>
      <MonitorPlay className="h-3.5 w-3.5 text-[#ff4d6d]" />
      {progress ? t('toYouTube.working', progress) : t('toYouTube.move', { n: count })}
    </button>
  );
}
