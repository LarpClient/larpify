import { describe, expect, it } from 'vitest';
import type { Track } from '@/core/types';
import { mergeSync, type SyncData } from '@/lib/syncMerge';

const yt = (id: string): Track => ({ id, provider: 'ytmusic', externalId: id, title: id, artists: [], source: { kind: 'youtube', videoId: id } });
const file = (id: string, path: string): Track => ({ id, provider: 'local', externalId: id, title: 'Song', artists: [{ name: 'A' }], format: 'MP3', source: { kind: 'local', path } });
const empty = (): SyncData => ({ playlists: [], liked: [], albums: [], artists: [], history: [], deleted: {}, historyClearedAt: '' });
const list = (tracks: Track[], updatedAt: string) => ({ id: 'p', name: 'Mix', tracks, createdAt: '2026-01-01', updatedAt });

describe('device sync merge', () => {
  it('keeps likes from both sides and applies the newer deletion', () => {
    const pc = { ...empty(), liked: [{ track: yt('a'), likedAt: '2026-01-02' }] };
    const phone = { ...empty(), liked: [{ track: yt('b'), likedAt: '2026-01-03' }], deleted: { 'liked:a': '2026-01-04' } };
    expect(mergeSync(pc, phone, []).liked.map((l) => l.track.id)).toEqual(['b']);
    expect(mergeSync(phone, pc, []).liked.map((l) => l.track.id)).toEqual(['b']);
  });

  it('lets a re-like beat an older deletion', () => {
    const pc = { ...empty(), liked: [{ track: yt('a'), likedAt: '2026-01-05' }] };
    const phone = { ...empty(), deleted: { 'liked:a': '2026-01-04' } };
    expect(mergeSync(phone, pc, []).liked).toHaveLength(1);
  });

  it('takes the newer playlist and keeps local files pointing at this device', () => {
    const onPc = file('local:pc', 'C:\\Music\\song.mp3');
    const onPhone = file('local:phone', '/phone/song.mp3');
    const pc = { ...empty(), playlists: [list([onPc], '2026-01-01')] };
    const phone = { ...empty(), playlists: [list([onPhone, yt('c')], '2026-01-02')] };
    const merged = mergeSync(pc, phone, [onPc]);
    expect(merged.playlists[0].tracks.map((t) => t.id)).toEqual(['local:pc', 'c']);
  });
});
