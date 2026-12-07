import { describe, it, expect } from 'vitest';
import { parseYouTubeLink } from '@/lib/ytLinks';

describe('parseYouTubeLink', () => {
  it('parses watch, short and youtu.be links', () => {
    expect(parseYouTubeLink('https://www.youtube.com/watch?v=4D7u5KF7SP8&t=10')).toEqual({ kind: 'video', videoId: '4D7u5KF7SP8', playlistId: undefined });
    expect(parseYouTubeLink('https://music.youtube.com/watch?v=4D7u5KF7SP8&list=RDAMVM4D7u5KF7SP8')).toEqual({ kind: 'video', videoId: '4D7u5KF7SP8', playlistId: 'RDAMVM4D7u5KF7SP8' });
    expect(parseYouTubeLink('youtu.be/4D7u5KF7SP8?si=abc')).toEqual({ kind: 'video', videoId: '4D7u5KF7SP8', playlistId: undefined });
    expect(parseYouTubeLink('https://youtube.com/shorts/4D7u5KF7SP8')).toEqual({ kind: 'video', videoId: '4D7u5KF7SP8' });
  });
  it('parses playlists, albums and artists', () => {
    expect(parseYouTubeLink('https://music.youtube.com/playlist?list=RDCLAK5uy_abc')).toEqual({ kind: 'playlist', playlistId: 'RDCLAK5uy_abc' });
    expect(parseYouTubeLink('https://music.youtube.com/browse/MPREb_K8qWMWVqXGi')).toEqual({ kind: 'album', browseId: 'MPREb_K8qWMWVqXGi' });
    expect(parseYouTubeLink('https://music.youtube.com/channel/UCRr1xG_2WIDs18a6cIiCxeA')).toEqual({ kind: 'artist', channelId: 'UCRr1xG_2WIDs18a6cIiCxeA' });
  });
  it('ignores normal queries and foreign hosts', () => {
    expect(parseYouTubeLink('daft punk get lucky')).toBeNull();
    expect(parseYouTubeLink('https://evil.com/watch?v=4D7u5KF7SP8')).toBeNull();
    expect(parseYouTubeLink('https://www.youtube.com/watch?v=short')).toBeNull();
  });
});
