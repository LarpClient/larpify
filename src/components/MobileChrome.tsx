import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { BarChart3, HardDrive, History, Import, ListPlus, Radio, Settings, X } from 'lucide-react';
import { LogoMark } from '@/brand/Logo';
import { useT } from '@/i18n';
import { useMediaQuery } from '@/lib/hooks';
import { useSettings } from '@/stores/settings';
import { useUi } from '@/stores/ui';

/** True on phones when the Spotify-style layout is switched on. */
export function useSpotifyMobile(): boolean {
  const narrow = useMediaQuery('(max-width: 767px)');
  const enabled = useSettings((s) => s.spotifyMobileStyle);
  return narrow && enabled;
}

/** Round button in the top-left corner that opens the menu with the pages the bottom bar no longer shows. */
export function MobileAvatar() {
  const t = useT();
  return (
    <button
      type="button"
      aria-label={t('mobile.menu')}
      onClick={() => useUi.getState().setMobileMenuOpen(true)}
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--surface-2)] ring-1 ring-[var(--border)]"
    >
      <LogoMark size={20} />
    </button>
  );
}

function Sheet({ open, onClose, side, label, children }: { open: boolean; onClose: () => void; side: 'left' | 'bottom'; label: string; children: React.ReactNode }) {
  const left = side === 'left';
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[96] bg-black/60" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={label}
            initial={left ? { x: '-100%' } : { y: '100%' }}
            animate={left ? { x: 0 } : { y: 0 }}
            exit={left ? { x: '-100%' } : { y: '100%' }}
            transition={{ type: 'tween', duration: 0.22 }}
            onClick={(e) => e.stopPropagation()}
            className={
              left
                ? 'absolute inset-y-0 left-0 w-[82%] max-w-xs overflow-y-auto bg-[var(--bg-elev)] p-5 pt-[calc(env(safe-area-inset-top)+1.25rem)]'
                : 'absolute inset-x-0 bottom-0 rounded-t-2xl bg-[var(--bg-elev)] p-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]'
            }
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

function Row({ to, icon: Icon, title, hint, onClick }: { to?: string; icon: typeof Radio; title: string; hint?: string; onClick?: () => void }) {
  const navigate = useNavigate();
  return (
    <button
      type="button"
      onClick={() => {
        onClick?.();
        if (to) navigate(to);
      }}
      className="flex w-full items-center gap-4 rounded-xl px-2 py-3 text-left active:bg-[var(--surface-hover)]"
    >
      <Icon className="h-6 w-6 shrink-0 text-[var(--fg-muted)]" />
      <span className="min-w-0">
        <span className="block font-semibold">{title}</span>
        {hint && <span className="block text-sm text-[var(--fg-muted)]">{hint}</span>}
      </span>
    </button>
  );
}

/** Side menu with everything the four-item bottom bar leaves out. */
export function MobileMenu() {
  const t = useT();
  const open = useUi((s) => s.mobileMenuOpen);
  const close = () => useUi.getState().setMobileMenuOpen(false);
  return (
    <Sheet open={open} onClose={close} side="left" label={t('mobile.menu')}>
      <div className="mb-4 flex items-center justify-between">
        <span className="flex items-center gap-2 font-display text-xl font-bold"><LogoMark size={22} /> larpify</span>
        <button type="button" aria-label={t('common.close')} onClick={close} className="btn-ghost p-1.5"><X className="h-5 w-5" /></button>
      </div>
      {[
        { to: '/stats', icon: BarChart3, title: t('nav.stats') },
        { to: '/history', icon: History, title: t('nav.history') },
        { to: '/local', icon: HardDrive, title: t('nav.local') },
        { to: '/import', icon: Import, title: t('nav.import') },
        { to: '/settings', icon: Settings, title: t('nav.settings') },
      ].map((r) => <div key={r.to} onClick={close}><Row {...r} /></div>)}
    </Sheet>
  );
}

/** The "+" button's sheet: new playlist, Jam and import. */
export function CreateSheet() {
  const t = useT();
  const open = useUi((s) => s.createSheetOpen);
  const close = () => useUi.getState().setCreateSheetOpen(false);
  return (
    <Sheet open={open} onClose={close} side="bottom" label={t('mobile.create')}>
      <div onClick={close}>
        <Row icon={ListPlus} title={t('playlist.new')} hint={t('mobile.createPlaylistHint')} onClick={() => useUi.getState().setNewPlaylistOpen(true)} />
        <Row to="/jam" icon={Radio} title="Jam" hint={t('mobile.jamHint')} />
        <Row to="/import" icon={Import} title={t('library.importPlaylists')} />
      </div>
    </Sheet>
  );
}
