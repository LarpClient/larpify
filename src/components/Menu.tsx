import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';
import { motion, AnimatePresence } from 'framer-motion';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface MenuItem { label: string; icon?: LucideIcon; onClick: () => void; danger?: boolean; divider?: boolean }

interface MenuState { open: boolean; x: number; y: number; items: MenuItem[]; show: (x: number, y: number, items: MenuItem[]) => void; hide: () => void }

export const useMenu = create<MenuState>()((set) => ({
  open: false, x: 0, y: 0, items: [],
  show: (x, y, items) => set({ open: true, x, y, items }),
  hide: () => set({ open: false }),
}));

export function openMenuFromEvent(e: React.MouseEvent, items: MenuItem[]) {
  e.preventDefault();
  e.stopPropagation();
  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
  const x = e.type === 'contextmenu' ? e.clientX : rect.right;
  const y = e.type === 'contextmenu' ? e.clientY : rect.bottom + 4;
  useMenu.getState().show(x, y, items);
}

export function MenuHost() {
  const { open, x, y, items, hide } = useMenu();
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });

  useLayoutEffect(() => {
    if (!open || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    const left = Math.min(x, window.innerWidth - r.width - 8);
    const top = y + r.height > window.innerHeight - 8 ? Math.max(8, y - r.height) : y;
    setPos({ left: Math.max(8, left - (x === left ? 0 : 0)), top });
  }, [open, x, y, items]);

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== 'Escape') return;
      if (e.type === 'pointerdown' && ref.current?.contains(e.target as Node)) return;
      hide();
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', close);
    window.addEventListener('resize', hide);
    window.addEventListener('wheel', hide, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', close);
      window.removeEventListener('resize', hide);
      window.removeEventListener('wheel', hide);
    };
  }, [open, hide]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          ref={ref}
          role="menu"
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.96 }}
          transition={{ duration: 0.12 }}
          style={{ left: pos.left, top: pos.top }}
          className="glass fixed z-[100] min-w-56 rounded-xl border border-[var(--border)] p-1.5 shadow-[var(--shadow)]"
        >
          {items.map((it, i) => (
            <div key={i}>
              {it.divider && <div className="my-1 h-px bg-[var(--border)]" />}
              <button
                role="menuitem"
                onClick={() => {
                  hide();
                  it.onClick();
                }}
                className={cn(
                  'flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-[var(--surface-hover)]',
                  it.danger && 'text-red-400',
                )}
              >
                {it.icon && <it.icon className="h-4 w-4 opacity-80" />}
                {it.label}
              </button>
            </div>
          ))}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
