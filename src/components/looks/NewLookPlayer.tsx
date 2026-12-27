/** The experimental full screen player, chosen in Settings > Experimental. */
import { useEffect } from 'react';
import { motion } from 'framer-motion';
import { ChevronDown } from 'lucide-react';
import { LogoMark } from '@/brand/Logo';
import { useT } from '@/i18n';
import { isMobileApp } from '@/lib/platform';
import { useLoadedEngine } from '@/player/multiEngine';
import { usePlayer } from '@/player/store';
import { useSettings } from '@/stores/settings';
import { useUi } from '@/stores/ui';
import { SceneLook } from './SceneLook';
import { VinylLook } from './VinylLook';
import { WaveLook } from './WaveLook';
import { CoversLook } from './CoversLook';
import { LinesLook } from './LinesLook';
import { LyricsLook } from './LyricsLook';
import '../wave/wave.css';
import './looks.css';

const LOOKS = { scena: SceneLook, winyl: VinylLook, fala: WaveLook, tekst: LyricsLook, okladki: CoversLook, linie: LinesLook };

export function NewLookPlayer({ look }: { look: keyof typeof LOOKS }) {
  const t = useT();
  const setOpen = useUi((s) => s.setFullscreen);
  const set = useSettings((s) => s.set);
  const track = usePlayer((s) => s.queue[s.index]);
  const video = useLoadedEngine((s) => s.kind) === 'youtube' && !!track && !isMobileApp();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    // The YouTube card sits outside and has to be told where its place ended up.
    const moved = window.setTimeout(() => window.dispatchEvent(new Event('larpify:layout')), 350);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.clearTimeout(moved);
    };
  }, [setOpen]);

  const Look = LOOKS[look];

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.35 }} className="look fixed inset-0 z-50 overflow-hidden" role="dialog" aria-label={t('common.fullscreen')}>
      <Look track={track} video={video} />
      <header className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between gap-3 p-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:p-5">
        <div className="pointer-events-auto flex items-center gap-2">
          <button type="button" className="look-round" aria-label={t('common.close')} onClick={() => setOpen(false)}><ChevronDown className="h-6 w-6" /></button>
          <LogoMark size={40} className="hidden sm:block" />
        </div>
        <div className="look-switch pointer-events-auto" role="group" aria-label={t('exp.title')}>
          {(['scena', 'winyl', 'fala', 'tekst', 'okladki', 'linie'] as const).map((id) => (
            <button key={id} type="button" aria-pressed={look === id} onClick={() => set({ experimentalLook: id })}>{t(`exp.${id}` as const)}</button>
          ))}
        </div>
        <div className="w-11 sm:w-[92px]" />
      </header>
    </motion.div>
  );
}
