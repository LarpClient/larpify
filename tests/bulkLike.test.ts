import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bulkTrackMenuItems } from '@/components/trackActions';
import { useLibrary } from '@/stores/library';
import { track } from './fixtures';

describe('bulkTrackMenuItems & bulk like', () => {
  beforeEach(() => {
    useLibrary.setState({ liked: [], likedIds: {}, outbox: [] });
  });

  it('likes all selected tracks at once and calls onDone', () => {
    const t1 = track('a');
    const t2 = track('b');
    const t3 = track('c');
    useLibrary.getState().toggleLike(t1);

    const onDone = vi.fn();
    const items = bulkTrackMenuItems([t1, t2, t3], { onDone });
    items[0].onClick();

    expect(useLibrary.getState().isLiked(t1.id)).toBe(true);
    expect(useLibrary.getState().isLiked(t2.id)).toBe(true);
    expect(useLibrary.getState().isLiked(t3.id)).toBe(true);
    expect(useLibrary.getState().liked).toHaveLength(3);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('unlikes all selected tracks when every selected track is already liked', () => {
    const t1 = track('a');
    const t2 = track('b');
    useLibrary.getState().setLikedMany([t1, t2], true);

    const onDone = vi.fn();
    const items = bulkTrackMenuItems([t1, t2], { onDone });
    items[0].onClick();

    expect(useLibrary.getState().liked).toHaveLength(0);
    expect(useLibrary.getState().isLiked(t1.id)).toBe(false);
    expect(useLibrary.getState().isLiked(t2.id)).toBe(false);
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
