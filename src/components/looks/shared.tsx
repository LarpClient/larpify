/** Pieces both experimental full screen looks use. */
import { useNavigate } from 'react-router-dom';
import { Heart, SlidersHorizontal } from 'lucide-react';
import type { Track } from '@/core/types';
import { startDj, stopDj, useDj } from '@/dj/dj';
import { useT } from '@/i18n';
import { eqSupported } from '@/lib/audioFx';
import { useAsync } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import { activeLineIndex } from '@/lyrics/lrc';
import { fetchLyrics } from '@/lyrics/lrclib';
import { useClock } from '@/player/store';
import { useLibrary } from '@/stores/library';
import { useSettings } from '@/stores/settings';
import { useUi } from '@/stores/ui';
import { DjIcon } from '../DjIcon';

/** The lyric line being sung and the one before it; empty when the song has no timed lyrics. */
export function useSungLine(track: Track | undefined): { before: string; now: string } {
  const { data } = useAsync(async () => (track ? { id: track.id, lines: (await fetchLyrics(track).catch(() => null))?.synced ?? null } : null), [track?.id]);
  // While the next song's words load, the last song's must not be shown.
  const lines = data && data.id === track?.id ? data.lines : null;
  const offset = useSettings((s) => (track ? (s.lyricsOffsets[track.id] ?? 0) : 0));
  const index = useClock((c) => (lines ? activeLineIndex(lines, c.position + 0.15 + offset) : -1));
  if (!lines || index < 0) return { before: '', now: '' };
  return { before: lines[index - 1]?.text ?? '', now: lines[index]?.text || '♪' };
}

/** Like, DJ and equalizer. */
export function LookActions({ track }: { track: Track | undefined }) {
  const t = useT();
  const navigate = useNavigate();
  const liked = useLibrary((s) => !!track && !!s.likedIds[track.id]);
  const dj = useDj((s) => s.active);
  return (
    <div className="flex items-center gap-2">
      {track && (
        <button type="button" className={cn('look-round', liked && 'text-[#FF9A6B]')} aria-label={liked ? t('common.unlike') : t('common.like')} onClick={() => useUi.getState().openPlaylistPicker([track])}>
          <Heart className="h-5 w-5" fill={liked ? 'currentColor' : 'none'} />
        </button>
      )}
      <button type="button" className="look-pill" aria-pressed={dj} onClick={dj ? stopDj : startDj}>
        <DjIcon active={dj} className="h-7 w-7" />
        {t(dj ? 'dj.stop' : 'dj.start')}
      </button>
      {eqSupported() && (
        <button type="button" className="look-round" aria-label={t('settings.eq')} title={t('settings.eq')} onClick={() => { useUi.getState().setFullscreen(false); navigate('/settings?tab=sound'); }}>
          <SlidersHorizontal className="h-5 w-5" />
        </button>
      )}
    </div>
  );
}
