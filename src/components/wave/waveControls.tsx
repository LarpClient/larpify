/** Pulling the wave to set the sound, and the ready-made shapes of it. */
import { useRef } from 'react';
import { useT } from '@/i18n';
import { EQ_PRESETS, eqGainsFor, eqSupported } from '@/lib/audioFx';
import { cn } from '@/lib/utils';
import { bandAt, yGain, type Pointer, type Shape } from '@/lib/waves';
import { setEqualizer } from '@/player/setEqualizer';
import { useSettings } from '@/stores/settings';

/** A press counts as a pull only after it travels this far, so a stray click changes nothing. */
const SLOP = 6;

/**
 * Handlers for whatever catches the pointer over the wave; `canvas` is where the wave is drawn,
 * which need not be the same element. Empty where there is no equalizer (phones).
 */
export function useWaveGrab(pointer: Pointer, shape: Shape, canvas: () => HTMLCanvasElement | null) {
  const press = useRef<{ x: number; y: number } | null>(null);
  if (!eqSupported()) return {};

  const release = () => {
    press.current = null;
    pointer.held = null;
  };

  return {
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button !== 0) return;
      press.current = { x: e.clientX, y: e.clientY };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: React.PointerEvent) => {
      const box = canvas()?.getBoundingClientRect();
      if (!box?.width) return;
      const band = bandAt(e.clientX - box.left, box.width);
      pointer.hover = band;
      const from = press.current;
      if (!from || (pointer.held === null && Math.hypot(e.clientX - from.x, e.clientY - from.y) < SLOP)) return;
      // Pulling the wave means wanting to hear it.
      if (!useSettings.getState().eqEnabled) setEqualizer(true);
      pointer.held = band;
      const gain = yGain(e.clientY - box.top, box.height, shape);
      const gains = eqGainsFor(useSettings.getState().eqGains).map((old, i) => {
        if (i === band) return Math.round(gain);
        // The neighbours follow part of the way, so the wave stays round.
        return Math.abs(i - band) === 1 ? Math.round(old + (gain - old) * 0.3) : old;
      });
      useSettings.getState().set({ eqGains: gains });
    },
    onPointerUp: release,
    onPointerCancel: release,
    onPointerLeave: () => { pointer.hover = null; },
  };
}

const SHOWN = ['flat', 'bass', 'vocal', 'rock', 'hiphop', 'electro'] as const;

export function WavePresets({ className }: { className?: string }) {
  const t = useT();
  const enabled = useSettings((s) => s.eqEnabled);
  const saved = useSettings((s) => s.eqGains);
  if (!eqSupported()) return null;
  const gains = eqGainsFor(saved);
  return (
    <div className={cn('wave-presets', className)} onPointerDown={(e) => e.stopPropagation()}>
      {SHOWN.map((name) => (
        <button
          key={name}
          type="button"
          aria-pressed={enabled && EQ_PRESETS[name].every((v, i) => gains[i] === v)}
          onClick={() => {
            useSettings.getState().set({ eqGains: [...EQ_PRESETS[name]] });
            if (!useSettings.getState().eqEnabled) setEqualizer(true);
          }}
        >
          {t(`settings.eqPreset.${name}` as const)}
        </button>
      ))}
    </div>
  );
}

/** Bass, middle, treble: which part of the wave is which. */
export function WaveLabels({ className }: { className?: string }) {
  const t = useT();
  return (
    <div className={cn('wave-labels', className)} aria-hidden="true">
      <span>{t('settings.eqLow')}</span>
      <span>{t('settings.eqMid')}</span>
      <span>{t('settings.eqHigh')}</span>
    </div>
  );
}
