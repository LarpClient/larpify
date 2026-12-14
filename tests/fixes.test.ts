import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Track } from '@/core/types';
import { originalTrack } from '@/lib/originalTrack';
import { registerShortcuts } from '@/lib/shortcuts';
import { swipeAction } from '@/lib/useSwipeRow';
import { usePlayer } from '@/player/store';
import { useLibrary } from '@/stores/library';

const stand: Track = {
  id: 'ytmusic:v1', provider: 'ytmusic', externalId: 'v1', title: 'Song', artists: [{ name: 'A' }],
  source: { kind: 'soundcloud', trackId: '7' },
};

describe('SoundCloud stand-ins', () => {
  it('are saved as the song they stand in for', () => {
    const list = useLibrary.getState().createPlaylist('p');
    useLibrary.getState().addToPlaylist(list.id, [stand]);
    useLibrary.getState().toggleLike(stand);
    expect(useLibrary.getState().playlists.find((p) => p.id === list.id)?.tracks[0]?.source).toEqual({ kind: 'youtube', videoId: 'v1' });
    expect(useLibrary.getState().liked[0]?.track.source).toEqual({ kind: 'youtube', videoId: 'v1' });
  });

  it('leaves real SoundCloud songs alone', () => {
    const own: Track = { ...stand, provider: 'soundcloud' };
    expect(originalTrack(own)).toBe(own);
  });
});

describe('swiping a song in a list', () => {
  it('queues to the right, opens playlists to the left, ignores a nudge', () => {
    expect([swipeAction(90), swipeAction(-90), swipeAction(40), swipeAction(-40)]).toEqual(['queue', 'playlist', null, null]);
  });
});

describe('Space on a button', () => {
  const togglePlay = vi.fn();
  let off: () => void;
  beforeEach(() => {
    togglePlay.mockReset();
    usePlayer.setState({ togglePlay });
    off = registerShortcuts();
  });
  afterEach(() => { off(); document.body.innerHTML = ''; });

  const press = (el: Element, key: string) => {
    const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    el.dispatchEvent(e);
    return e;
  };

  it('pauses after a mouse click, but still presses a button reached with Tab', () => {
    const button = document.body.appendChild(document.createElement('button'));
    button.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(press(button, ' ').defaultPrevented).toBe(true);
    expect(togglePlay).toHaveBeenCalledTimes(1);
    press(document.body, 'Tab');
    expect(press(button, ' ').defaultPrevented).toBe(false);
    expect(togglePlay).toHaveBeenCalledTimes(1);
  });
});
