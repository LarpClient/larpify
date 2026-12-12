import { describe, expect, it, vi } from 'vitest';
import type { Track } from '@/core/types';
import { findOnSoundCloud, matchUpload } from '@/player/soundcloudBackground';

const track = (title: string, artists: string | string[], durationSec: number, id = title): Track => ({
  id, provider: 'ytmusic', externalId: id, title, artists: [artists].flat().map((name) => ({ name })), durationSec,
  source: { kind: 'soundcloud', trackId: id },
});

// Titles and uploaders as SoundCloud really returns them.
describe('SoundCloud stand-in for YouTube songs', () => {
  it('accepts the usual "Artist - Title" uploads', () => {
    expect(matchUpload(track('BlackBerry', 'Sentino', 223), track('Sentino - BlackBerry', 'Sentino, Hellfield, Crackhouse', 223))).not.toBeNull();
    expect(matchUpload(track('Lot', ['Kizo', 'Wac Toja', 'BeMelo'], 156), track('Kizo · Wac Toja · BeMelo - Lot', 'Kizo · Wac Toja · BeMelo', 156))).not.toBeNull();
    expect(matchUpload(track('Sunflower', ['Post Malone', 'Swae Lee'], 158), track('Post Malone, Swae Lee - Sunflower (Spider-Man: Into the Spider-Verse)', 'somebody', 160))).not.toBeNull();
  });

  it('rejects remixes, previews, other songs and other lengths', () => {
    const lot = track('Lot', ['Kizo', 'Wac Toja'], 156);
    expect(matchUpload(lot, track('Kizo ft. Wac Toja - LOT (Watermelon Remix)', 'watermelon', 160))).toBeNull();
    expect(matchUpload(lot, track('Kizo, Wac Toja - Tornado', 'Kizo, Wac Toja', 154))).toBeNull();
    const sunflower = track('Sunflower', 'Post Malone', 158);
    expect(matchUpload(sunflower, track('Sunflower (Spider-Man: Into the Spider-Verse)', 'Post Malone, Swae Lee', 30))).toBeNull();
    expect(matchUpload(sunflower, track('Post Malone - Sunflower', 'tienn', 600))).toBeNull();
    expect(matchUpload(track('BlackBerry', 'Sentino', 223), track('Sentino - Blackberry ale to hymn dożynek', 'sztywniak', 223))).toBeNull();
  });

  it('prefers the artist over a re-upload and searches once', async () => {
    const search = vi.fn(async () => [track('Sentino - BlackBerry', 'doboszek', 223, 'copy'), track('Sentino - BlackBerry', 'Sentino', 223, 'own')]);
    const wanted = track('BlackBerry', 'Sentino', 223, 'yt1');
    expect(await findOnSoundCloud(wanted, search)).toEqual({ kind: 'soundcloud', trackId: 'own' });
    await findOnSoundCloud(wanted, search);
    expect(search).toHaveBeenCalledTimes(1);
  });
});
