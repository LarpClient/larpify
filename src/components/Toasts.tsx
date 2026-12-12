import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, AlertCircle, Info } from 'lucide-react';
import { useUi } from '@/stores/ui';

export function Toasts() {
  const toasts = useUi((s) => s.toasts);
  const dismiss = useUi((s) => s.dismiss);
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-36 z-[90] flex flex-col items-center gap-2 px-4 md:bottom-28" aria-live="polite">
      <AnimatePresence>
        {toasts.map((t) => {
          const Icon = t.tone === 'error' ? AlertCircle : t.tone === 'success' ? CheckCircle2 : Info;
          return (
            <motion.div
              key={t.id}
              layout
              initial={{ opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.96 }}
              onClick={() => dismiss(t.id)}
              role="status"
              className="glass pointer-events-auto flex w-fit max-w-[min(28rem,calc(100vw-2rem))] cursor-pointer items-center gap-2.5 rounded-2xl border border-[var(--border)] px-4 py-2.5 text-sm shadow-[var(--shadow)]"
            >
              <Icon className={t.tone === 'error' ? 'h-4 w-4 shrink-0 text-red-400' : 'h-4 w-4 shrink-0 accent-text'} />
              <span className="min-w-0 break-words">{t.message}</span>
              {t.action && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    t.action?.onClick();
                    dismiss(t.id);
                  }}
                  className="ml-1 shrink-0 rounded-full bg-[var(--accent)] px-2.5 py-0.5 text-xs font-semibold text-[var(--accent-fg)] transition-opacity hover:opacity-90"
                >
                  {t.action.label}
                </button>
              )}
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
