import { describe, expect, it } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { FullscreenPlayer } from '../src/components/FullscreenPlayer';
import { ArtBackdrop } from '../src/theme/DynamicTheme';
import { Starfield } from '../src/theme/Starfield';
import { useUi } from '../src/stores/ui';
import { usePlayer } from '../src/player/store';

describe('FullscreenPlayer & backdrop occlusion', () => {
  it('toggles fullscreen false -> true -> false without React hook mismatch errors', async () => {
    window.matchMedia = window.matchMedia || ((q: string) => ({
      matches: q.includes('1024'),
      media: q,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }));
    usePlayer.setState({
      queue: [{
        id: 'spotify:123',
        provider: 'spotify',
        externalId: '123',
        title: 'Test Track',
        artists: [{ name: 'Test Artist' }],
        source: { kind: 'spotify', uri: 'spotify:track:123' },
      }],
      index: 0,
      status: 'playing',
    });
    useUi.setState({ fullscreen: false });

    const div = document.createElement('div');
    document.body.appendChild(div);
    const root = createRoot(div);

    const Tree = () => (
      <MemoryRouter>
        <ArtBackdrop />
        <Starfield />
        <FullscreenPlayer />
      </MemoryRouter>
    );

    await act(async () => { root.render(<Tree />); });
    await act(async () => { useUi.setState({ fullscreen: true }); });
    expect(div.textContent).toContain('Test Track');
    await act(async () => { useUi.setState({ fullscreen: false }); });

    root.unmount();
    div.remove();
  });
});
