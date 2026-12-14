import { useRef, useState } from 'react';

/** How far a row has to travel before letting go does something. */
export const SWIPE_DISTANCE = 72;

export const swipeAction = (dx: number): 'queue' | 'playlist' | null =>
  dx >= SWIPE_DISTANCE ? 'queue' : dx <= -SWIPE_DISTANCE ? 'playlist' : null;

/**
 * Sideways swipe on a list row, for fingers only. The row needs `touch-action:
 * pan-y`, so scrolling stays with the browser and only sideways moves arrive here.
 */
export function useSwipeRow(onQueue: () => void, onPlaylist: () => void) {
  const [dx, setDx] = useState(0);
  const start = useRef<{ x: number; y: number; sideways: boolean } | null>(null);
  const swiped = useRef(false);

  const reset = () => {
    start.current = null;
    setDx(0);
  };

  return {
    dx,
    handlers: {
      onPointerDown: (e: React.PointerEvent) => {
        swiped.current = false;
        start.current = e.pointerType === 'touch' ? { x: e.clientX, y: e.clientY, sideways: false } : null;
      },
      onPointerMove: (e: React.PointerEvent) => {
        const from = start.current;
        if (!from) return;
        const x = e.clientX - from.x;
        if (!from.sideways) {
          if (Math.abs(x) < 12 || Math.abs(x) < Math.abs(e.clientY - from.y)) return;
          from.sideways = true;
          swiped.current = true;
          e.currentTarget.setPointerCapture?.(e.pointerId);
        }
        setDx(Math.max(-120, Math.min(120, x)));
      },
      onPointerUp: (e: React.PointerEvent) => {
        const from = start.current;
        reset();
        if (!from?.sideways) return;
        const action = swipeAction(e.clientX - from.x);
        if (action === 'queue') onQueue();
        else if (action === 'playlist') onPlaylist();
      },
      onPointerCancel: reset,
      /** A swipe that ends over a button must not press it. */
      onClickCapture: (e: React.MouseEvent) => {
        if (!swiped.current) return;
        swiped.current = false;
        e.preventDefault();
        e.stopPropagation();
      },
    },
  };
}
