/** The wave along the bottom of the whole app, in the test interface "Fala". */
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import type { Pointer, Shape } from '@/lib/waves';
import { useUi } from '@/stores/ui';
import { useWaveHue, WaveCanvas } from './WaveCanvas';
import { WaveLabels } from './waveControls';
import './wave.css';

export const BACKDROP_SHAPE: Shape = { mid: 0.52, span: 0.18, reach: 0.85 };
/** Start catches the pointer (see WaveHome) and the wave here draws what it does. */
export const backdropPointer: Pointer = { hover: null, held: null };
export const backdropCanvas: { current: HTMLCanvasElement | null } = { current: null };

/** Where the page starts: the wave begins there, so the library never covers its bass. */
function usePageLeft(): number {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    const page = document.querySelector('.main-view');
    if (!page) return;
    const measure = () => setLeft(Math.round(page.getBoundingClientRect().left));
    const sizes = new ResizeObserver(measure);
    sizes.observe(page);
    window.addEventListener('resize', measure);
    measure();
    return () => {
      sizes.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);
  return left;
}

export function WaveBackdrop() {
  const home = useLocation().pathname === '/';
  const hue = useWaveHue();
  const left = usePageLeft();
  // The full screen player covers everything, so there is nothing to draw behind it.
  const covered = useUi((s) => s.fullscreen);
  return (
    <div className="wave-backdrop" data-dim={!home} aria-hidden="true">
      <div className="wave-glow" style={{ background: `radial-gradient(80% 60% at 55% 0%, hsl(${hue} 55% 34% / .75), transparent 70%)` }} />
      {!covered && (
        <div className="wave-bed" style={{ left }}>
          <WaveCanvas shape={BACKDROP_SHAPE} pointer={backdropPointer} canvasRef={backdropCanvas} className="wave-sea" aside={!home} />
          <WaveLabels />
        </div>
      )}
    </div>
  );
}
