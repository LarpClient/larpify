import { motion } from 'framer-motion';
import { cn } from '@/lib/utils';

/**
 * Larpify mark: three rising equalizer bars wrapped in an orbit, with a play
 * glyph cut into the tallest bar and a four-point spark. Uses currentColor
 * for the accent so it adapts to light/dark surfaces.
 */
export function LogoMark({ size = 32, animated = false, className }: { size?: number; animated?: boolean; className?: string }) {
  const bars = [
    { x: -96, y: -34, w: 50, h: 104, r: 18 },
    { x: -30, y: -84, w: 50, h: 154, r: 18 },
    { x: 36, y: -138, w: 62, h: 208, r: 20 },
  ];
  return (
    <svg viewBox="0 0 512 512" width={size} height={size} className={cn('shrink-0', className)} aria-hidden>
      <g transform="translate(256 268) rotate(-16)">
        <path d="M -168 6 A 168 58 0 0 1 168 -6" fill="none" stroke="var(--logo-accent)" strokeOpacity=".35" strokeWidth="16" strokeLinecap="round" />
        {bars.map((b, i) => (
          <motion.rect
            key={i}
            x={b.x}
            width={b.w}
            rx={b.r}
            fill="var(--logo-accent)"
            initial={animated ? { y: 70, height: 0 } : false}
            animate={{ y: b.y, height: b.h }}
            transition={{ delay: 0.15 + i * 0.12, type: 'spring', stiffness: 160, damping: 16 }}
          />
        ))}
        <motion.path
          d="M 56 -86 L 84 -68 L 56 -50 Z"
          fill="var(--logo-cut)"
          stroke="var(--logo-cut)"
          strokeWidth="6"
          strokeLinejoin="round"
          initial={animated ? { opacity: 0 } : false}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.6 }}
        />
        <motion.path
          d="M 168 -6 A 168 58 0 0 1 -168 6"
          fill="none"
          stroke="var(--logo-accent)"
          strokeWidth="18"
          strokeLinecap="round"
          initial={animated ? { pathLength: 0 } : false}
          animate={{ pathLength: 1 }}
          transition={{ delay: 0.35, duration: 0.8, ease: [0.65, 0, 0.35, 1] }}
        />
      </g>
      <motion.path
        d="M 392 96 C 396 128 404 136 436 140 C 404 144 396 152 392 184 C 388 152 380 144 348 140 C 380 136 388 128 392 96 Z"
        fill="var(--logo-accent)"
        style={{ transformOrigin: '392px 140px' }}
        initial={animated ? { scale: 0, rotate: -90 } : false}
        animate={{ scale: 1, rotate: 0 }}
        transition={{ delay: 0.9, type: 'spring', stiffness: 220, damping: 12 }}
      />
    </svg>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn('font-display font-bold tracking-tight text-[var(--fg)]', className)}>
      larpify<span className="text-[var(--logo-accent)]">.</span>
    </span>
  );
}

export function Logo({ size = 30, className }: { size?: number; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <LogoMark size={size} />
      <Wordmark className="text-xl" />
    </span>
  );
}
