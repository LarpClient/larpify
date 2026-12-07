import { describe, it, expect } from 'vitest';
import * as Q from '@/lib/queue';
import { track } from './fixtures';

const tracks = ['a', 'b', 'c', 'd', 'e'].map((x) => track(x.padEnd(11, x)));
const seq = (vals: number[]) => { let i = 0; return () => vals[i++ % vals.length]; };

describe('queue', () => {
  it('sets queue and start index', () => {
    const s = Q.setQueue(Q.emptyQueue, tracks, 2);
    expect(s.index).toBe(2);
    expect(s.queue).toHaveLength(5);
  });

  it('advances and stops at end with repeat off', () => {
    const s = { ...Q.setQueue(Q.emptyQueue, tracks, 4) };
    expect(Q.nextIndex(s, { userInitiated: false })).toBeNull();
    expect(Q.nextIndex({ ...s, index: 1 }, { userInitiated: false })).toBe(2);
  });

  it('wraps with repeat all and repeats one track with repeat one', () => {
    const s = Q.setQueue(Q.emptyQueue, tracks, 4);
    expect(Q.nextIndex({ ...s, repeat: 'all' }, { userInitiated: false })).toBe(0);
    expect(Q.nextIndex({ ...s, index: 2, repeat: 'one' }, { userInitiated: false })).toBe(2);
    expect(Q.nextIndex({ ...s, index: 2, repeat: 'one' }, { userInitiated: true })).toBe(3);
  });

  it('prev restarts after 3 seconds', () => {
    const s = Q.setQueue(Q.emptyQueue, tracks, 2);
    expect(Q.prevIndex(s, 10)).toBe('restart');
    expect(Q.prevIndex(s, 1)).toBe(1);
    expect(Q.prevIndex({ ...s, index: 0, repeat: 'all' }, 1)).toBe(4);
  });

  it('shuffle keeps current track first and restores original order', () => {
    const s = Q.setQueue(Q.emptyQueue, tracks, 2);
    const sh = Q.toggleShuffle(s, seq([0.1, 0.9, 0.5, 0.3]));
    expect(sh.shuffle).toBe(true);
    expect(sh.index).toBe(0);
    expect(sh.queue[0].id).toBe(tracks[2].id);
    expect(new Set(sh.queue.map((t) => t.id))).toEqual(new Set(tracks.map((t) => t.id)));
    const back = Q.toggleShuffle({ ...sh, index: 0 });
    expect(back.queue.map((t) => t.id)).toEqual(tracks.map((t) => t.id));
    expect(back.index).toBe(2);
  });

  it('inserts next, appends, removes and moves keeping current index valid', () => {
    let s = Q.setQueue(Q.emptyQueue, tracks, 1);
    const x = track('xxxxxxxxxxx');
    s = Q.insertNext(s, [x]);
    expect(s.queue[2].id).toBe(x.id);
    s = Q.removeAt(s, 0);
    expect(s.index).toBe(0);
    expect(s.queue[s.index].id).toBe(tracks[1].id);
    s = Q.move(s, 0, 3);
    expect(s.queue[s.index].id).toBe(tracks[1].id);
    expect(s.index).toBe(3);
    expect(Q.removeAt(s, s.index)).toBe(s); // cannot remove current
  });

  it('cycles repeat modes', () => {
    expect(Q.cycleRepeat('off')).toBe('all');
    expect(Q.cycleRepeat('all')).toBe('one');
    expect(Q.cycleRepeat('one')).toBe('off');
  });

  it('queues manual priority tracks FIFO before context and consumes on advance', () => {
    let s = Q.setQueue(Q.emptyQueue, tracks, 1); // playing b; context: c, d, e
    const p1 = track('11111111111');
    const p2 = track('22222222222');
    const p0 = track('00000000000');
    s = Q.enqueue(s, [p1]);
    s = Q.enqueue(s, [p2]);
    expect(s.priorityCount).toBe(2);
    expect(s.queue.slice(2, 5).map((t) => t.id)).toEqual([p1.id, p2.id, tracks[2].id]);
    // insertNext puts p0 at the very front of priority queue
    s = Q.insertNext(s, [p0]);
    expect(s.priorityCount).toBe(3);
    expect(s.queue[2].id).toBe(p0.id);
    // advancing consumes priorityCount
    s = Q.selectIndex(s, 2);
    expect(s.priorityCount).toBe(2);
    // clearPriority drops remaining manual items while keeping context
    s = Q.clearPriority(s);
    expect(s.priorityCount).toBe(0);
    expect(s.queue[s.index + 1].id).toBe(tracks[2].id);
  });
});
