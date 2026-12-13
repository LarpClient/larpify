import { describe, expect, it } from 'vitest';
import { youtubePlaylistId } from '@/lib/ytPlaylistId';

describe('youtubePlaylistId', () => {
  it('reads links from YouTube and YouTube Music', () => {
    expect(youtubePlaylistId('https://music.youtube.com/playlist?list=PLabc123&si=x')).toBe('PLabc123');
    expect(youtubePlaylistId('youtube.com/watch?v=dQw4w9WgXcQ&list=PLzzz')).toBe('PLzzz');
    expect(youtubePlaylistId('PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI')).toBe('PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI');
  });
  it('rejects other sites and videos without a playlist', () => {
    expect(youtubePlaylistId('https://evil.example/playlist?list=PL1')).toBeNull();
    expect(youtubePlaylistId('https://youtube.com/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(youtubePlaylistId('hello world')).toBeNull();
  });
});
