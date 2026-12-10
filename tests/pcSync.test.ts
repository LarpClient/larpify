import { describe, expect, it, vi } from 'vitest';
import type { Track } from '@/core/types';

const pc = { library: '', token: '' };
vi.mock('@tauri-apps/api/core', () => ({
  convertFileSrc: (p: string) => `asset://${p}`,
  invoke: async (cmd: string, args: any) => {
    if (cmd === 'sync_serve') {
      Object.assign(pc, { library: args.library, token: args.token });
      return '192.168.1.5';
    }
    if (cmd === 'sync_get') {
      if (args.token !== pc.token) throw new Error('403');
      return pc.library;
    }
    if (cmd === 'sync_download') return args.lrc ? '/phone/song.lrc' : '/phone/song.mp3';
    if (cmd === 'inspect_local_files') return [{ path: '/phone/song.mp3', title: 'file title', artist: 'x', format: 'MP3', sizeBytes: 1 }];
    return null;
  },
}));

const { importFromPc, startSharing } = await import('@/services/pcSync');
const { useLibrary } = await import('@/stores/library');
const { useSettings } = await import('@/stores/settings');

const song: Track = {
  id: 'local:pc', provider: 'local', externalId: 'pc', title: 'Edited on PC', artists: [{ name: 'A' }],
  source: { kind: 'local', path: 'C:\\Music\\song.mp3', format: 'MP3' },
};

describe('PC to phone transfer', () => {
  it('moves playlists, likes, keys and music, pointing them at the phone copies', async () => {
    useLibrary.getState().hydrate({
      localTracks: [song],
      liked: [{ track: song, likedAt: '2026-01-01' }],
      playlists: [{ id: 'p1', name: 'Mix', tracks: [song], createdAt: '2026-01-01', updatedAt: '2026-01-01' }],
    });
    useSettings.getState().set({ lastFmApiKey: 'secret-key' });
    const { code } = await startSharing();
    expect(pc.library).not.toContain('secret-key');

    useLibrary.getState().hydrate({ localTracks: [], liked: [], playlists: [] });
    useSettings.getState().set({ lastFmApiKey: '' });
    await expect(importFromPc('192.168.1.5', 'AAAA-AAAA', true, () => {})).rejects.toThrow();

    const result = await importFromPc('192.168.1.5', code.toLowerCase(), true, () => {});
    expect(result).toEqual({ copied: 1, failed: 0 });
    const lib = useLibrary.getState();
    const copy = lib.playlists[0].tracks[0];
    expect(copy.title).toBe('Edited on PC');
    expect(copy.source).toMatchObject({ path: '/phone/song.mp3' });
    expect(lib.liked[0].track.id).toBe(copy.id);
    expect(lib.localTracks).toHaveLength(1);
    expect(useSettings.getState().lastFmApiKey).toBe('secret-key');
  });
});
