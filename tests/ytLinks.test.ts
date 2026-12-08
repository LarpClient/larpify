import { describe, it, expect } from 'vitest';
import { parseBandcampLink, parseMusicLink, parseSoundCloudLink, parseSpotifyLink, parseYouTubeLink } from '@/lib/ytLinks';
import { mapSoundCloudTrack } from '@/services/soundcloud';
import { mapBandcampTrack } from '@/services/bandcamp';

describe('parseBandcampLink & mapBandcampTrack', () => {
  it('parses Bandcamp album and track URLs and rejects other pages', () => {
    expect(parseBandcampLink('https://aphextwin.bandcamp.com/album/drukqs?from=search')).toEqual({
      kind: 'bandcamp',
      url: 'https://aphextwin.bandcamp.com/album/drukqs',
    });
    expect(parseMusicLink('aphextwin.bandcamp.com/track/jynweythek')?.kind).toBe('bandcamp');
    expect(parseBandcampLink('https://aphextwin.bandcamp.com/')).toBeNull();
    expect(parseBandcampLink('https://aphextwin.bandcamp.com/music')).toBeNull();
    expect(parseBandcampLink('https://evil.example/album/x')).toBeNull();
  });

  it('maps Bandcamp track DTOs to a native bandcamp source', () => {
    const tr = mapBandcampTrack({
      id: '3570341042',
      title: 'Jynweythek',
      artist: 'Aphex Twin',
      album: 'Drukqs',
      durationSec: 144,
      pageUrl: 'https://aphextwin.bandcamp.com/track/jynweythek',
    });
    expect(tr.id).toBe('bandcamp:3570341042');
    expect(tr.provider).toBe('bandcamp');
    expect(tr.album?.name).toBe('Drukqs');
    expect(tr.source).toEqual({ kind: 'bandcamp', pageUrl: 'https://aphextwin.bandcamp.com/track/jynweythek', trackId: '3570341042' });
  });
});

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

describe('parseSpotifyLink & parseMusicLink', () => {
  it('parses Spotify track, album, playlist, artist URLs and URIs', () => {
    expect(parseSpotifyLink('https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT?si=123')).toEqual({
      kind: 'spotify_track',
      id: '4cOdK2wGLETKBW3PvgPWqT',
      url: 'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT',
    });
    expect(parseSpotifyLink('https://open.spotify.com/intl-pl/album/4aawyAB9vmqN3uQ7FjRGTy')).toEqual({
      kind: 'spotify_album',
      id: '4aawyAB9vmqN3uQ7FjRGTy',
      url: 'https://open.spotify.com/album/4aawyAB9vmqN3uQ7FjRGTy',
    });
    expect(parseSpotifyLink('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M')).toEqual({
      kind: 'spotify_playlist',
      id: '37i9dQZF1DXcBWIGoYBM5M',
      url: 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M',
    });
    expect(parseSpotifyLink('spotify:artist:4tZwfgrHOc3mvqYlEYSvVi')).toEqual({
      kind: 'spotify_artist',
      id: '4tZwfgrHOc3mvqYlEYSvVi',
      url: 'https://open.spotify.com/artist/4tZwfgrHOc3mvqYlEYSvVi',
    });
    expect(parseMusicLink('https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT')?.kind).toBe('spotify_track');
    expect(parseMusicLink('https://youtu.be/4D7u5KF7SP8')?.kind).toBe('video');
    expect(parseSpotifyLink('https://open.spotify.com/track/invalid')).toBeNull();
  });
});

describe('parseSoundCloudLink & mapSoundCloudTrack', () => {
  it('parses SoundCloud tracks, sets, likes, mobile links, shortlinks, and secret_token', () => {
    expect(parseSoundCloudLink('https://soundcloud.com/sentino/blackberry?utm_source=x')).toEqual({
      kind: 'soundcloud',
      url: 'https://soundcloud.com/sentino/blackberry',
    });
    expect(parseSoundCloudLink('https://m.soundcloud.com/artist/sets/unreleased')).toEqual({
      kind: 'soundcloud',
      url: 'https://soundcloud.com/artist/sets/unreleased',
    });
    expect(parseSoundCloudLink('https://on.soundcloud.com/AbCdEf123')).toEqual({
      kind: 'soundcloud',
      url: 'https://on.soundcloud.com/AbCdEf123',
    });
    expect(parseSoundCloudLink('https://soundcloud.com/u/leak?secret_token=s-xyz&si=1')).toEqual({
      kind: 'soundcloud',
      url: 'https://soundcloud.com/u/leak?secret_token=s-xyz',
    });
    expect(parseMusicLink('https://soundcloud.com/user/likes')).toEqual({
      kind: 'soundcloud',
      url: 'https://soundcloud.com/user/likes',
    });
    expect(parseSoundCloudLink('https://soundcloud.com/discover')).toBeNull();
    expect(parseSoundCloudLink('https://soundcloud.com/')).toBeNull();
  });

  it('maps SoundCloud track DTOs with native source and Go+ badge', () => {
    const tr = mapSoundCloudTrack({
      id: '2432916693',
      title: 'Sentino - BlackBerry',
      artist: 'mxd',
      artwork: 'https://i1.sndcdn.com/artworks-1-t500x500.jpg',
      durationSec: 223,
      permalinkUrl: 'https://soundcloud.com/mxd/blackberry',
      snipped: false,
    });
    expect(tr.id).toBe('soundcloud:2432916693');
    expect(tr.source).toEqual({
      kind: 'soundcloud',
      trackId: '2432916693',
      permalinkUrl: 'https://soundcloud.com/mxd/blackberry',
    });
    expect(tr.format).toBe('SoundCloud');

    const goPlus = mapSoundCloudTrack({
      id: '99',
      title: 'Go+ Track',
      artist: 'Artist',
      snipped: true,
    });
    expect(goPlus.format).toBe('SC · 30s Go+');
  });
});
