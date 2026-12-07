import { motion } from 'framer-motion';
import { LogoMark } from '@/brand/Logo';

export function SplashScreen() {
  return (
    <motion.div
      className="fixed inset-0 z-[200] flex flex-col items-center justify-center bg-[var(--bg)]"
      exit={{ opacity: 0, scale: 1.04 }}
      transition={{ duration: 0.45, ease: 'easeInOut' }}
    >
      <div className="absolute h-72 w-72 rounded-full bg-[var(--accent)] opacity-10 blur-[90px]" />
      <LogoMark size={128} animated />
      <motion.div
        initial={{ opacity: 0, y: 10, letterSpacing: '0.3em' }}
        animate={{ opacity: 1, y: 0, letterSpacing: '-0.02em' }}
        transition={{ delay: 0.7, duration: 0.6, ease: 'easeOut' }}
        className="mt-6 font-display text-4xl font-bold text-[var(--fg)]"
      >
        larpify<span className="text-[var(--accent)]">.</span>
      </motion.div>
      <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.1 }} className="mt-2 text-sm text-[var(--fg-muted)]">
        Your music. Your rules.
      </motion.p>
    </motion.div>
  );
}
