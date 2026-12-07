import type { Track } from '@/core/types';
import { normalizeText } from './utils';

export type TrackSort = 'custom' | 'title' | 'artist' | 'duration';

export interface TrackView { track: Track; index: number }

/**
 * Filters (title + artists + album) and sorts a track list, keeping each
 * track's original index so actions like "remove" target the right item.
 */
export function filterAndSort(tracks: Track[], query: string, sort: TrackSort): TrackView[] {
  const q = normalizeText(query);
  const terms = q ? q.split(' ').filter(Boolean) : [];
  let view = tracks.map((track, index) => ({ track, index }));
  if (terms.length) {
    view = view.filter(({ track }) => {
      const hay = normalizeText(`${track.title} ${track.artists.map((a) => a.name).join(' ')} ${track.album?.name ?? ''}`);
      return terms.every((term) => hay.includes(term));
    });
  }
  const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
  const artist = (t: Track) => t.artists[0]?.name ?? '';
  switch (sort) {
    case 'title':
      view.sort((a, b) => collator.compare(a.track.title, b.track.title));
      break;
    case 'artist':
      view.sort((a, b) => collator.compare(artist(a.track), artist(b.track)) || collator.compare(a.track.title, b.track.title));
      break;
    case 'duration':
      view.sort((a, b) => (a.track.durationSec ?? Infinity) - (b.track.durationSec ?? Infinity));
      break;
    default:
      break;
  }
  return view;
}
