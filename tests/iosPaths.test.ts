import { describe, expect, it } from 'vitest';
import { moveContainer } from '@/lib/iosPaths';

const OLD = '11111111-2222-3333-4444-555555555555';
const NEW = 'AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE';

describe('iOS container move', () => {
  it('rewrites plain and encoded paths and leaves the rest alone', () => {
    const json = JSON.stringify({
      path: `/var/mobile/Containers/Data/Application/${OLD}/Library/a.mp3`,
      art: `asset://localhost/%2Fvar%2Fmobile%2FContainers%2FData%2FApplication%2F${OLD}%2FLibrary%2Fa.jpg`,
      web: 'https://example.com/Application/x',
    });
    const moved = moveContainer(json, NEW);
    expect(moved).not.toContain(OLD);
    expect(moved.split(NEW)).toHaveLength(3);
    expect(moved).toContain('https://example.com/Application/x');
  });
});
