import { describe, it, expect } from 'vitest';
import { toTrack, toAlbum, toMediaItem, collectNodes } from '@/providers/ytmusic/mappers';

describe('YouTube.js node mappers', () => {
  it('maps a song list item', () => {
    const node = {
      type: 'MusicResponsiveListItem', item_type: 'song', id: '4D7u5KF7SP8',
      title: 'Get Lucky', artists: [{ name: 'Daft Punk', channel_id: 'UCR' }],
      album: { id: 'MPREb_x', name: 'RAM' }, duration: { text: '6:10', seconds: 370 },
      thumbnail: { contents: [{ url: 'https://lh3.googleusercontent.com/x=w60-h60-l90-rj', width: 60 }, { url: 'https://lh3.googleusercontent.com/x=w120-h120-l90-rj', width: 120 }] },
    };
    const t = toTrack(node)!;
    expect(t.id).toBe('ytmusic:4D7u5KF7SP8');
    expect(t.artists[0]).toEqual({ id: 'UCR', name: 'Daft Punk' });
    expect(t.durationSec).toBe(370);
    expect(t.artwork).toBe('https://lh3.googleusercontent.com/x=w544-h544-l90-rj');
    expect(toMediaItem(node)?.type).toBe('track');
  });

  it('rejects nodes without a valid video id', () => {
    expect(toTrack({ id: 'MPREb_x', title: 'x' })).toBeNull();
    expect(toTrack({ id: 'abcdefghijk' })).toBeNull();
  });

  it('maps albums with subtitle year/kind', () => {
    const a = toAlbum({ id: 'MPREb_1', title: { text: 'Discovery' }, subtitle: { text: 'Album • 2001' } })!;
    expect(a.year).toBe('2001');
    expect(a.kind).toBe('Album');
  });

  it('collects nested nodes by type', () => {
    const tree = { contents: [{ type: 'ItemSection', contents: [{ type: 'Message' }] }, { type: 'MusicShelf', contents: [{ type: 'MusicResponsiveListItem', id: 1 }, { type: 'MusicResponsiveListItem', id: 2 }] }] };
    expect(collectNodes(tree, ['MusicResponsiveListItem'])).toHaveLength(2);
  });
});
