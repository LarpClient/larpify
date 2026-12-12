import { useEffect, useRef, useState } from 'react';
import { Bell, CheckCheck, Download, Sparkles, Trash2, X } from 'lucide-react';
import { useNotifications, type AppNotification } from '@/stores/notifications';
import { useUpdater } from '@/services/updater';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';

export function NotificationBell({ className }: { className?: string }) {
  const t = useT();
  const items = useNotifications((s) => s.items);
  const markRead = useNotifications((s) => s.markRead);
  const markAllRead = useNotifications((s) => s.markAllRead);
  const remove = useNotifications((s) => s.remove);
  const clear = useNotifications((s) => s.clear);
  const openWrapped = useNotifications((s) => s.openWrapped);

  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const unread = items.filter((i) => !i.read).length;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const handleClickItem = (item: AppNotification) => {
    markRead(item.id);
    setOpen(false);
    if (item.kind === 'wrapped' && item.wrapped) {
      openWrapped(item.wrapped);
    } else if (item.kind === 'update') {
      const u = useUpdater.getState();
      if (u.update) useUpdater.setState({ open: true });
      else void u.checkForUpdates(true);
    }
  };

  return (
    <div ref={ref} className={cn('relative', className)}>
      <button
        type="button"
        aria-label={t('notif.title')}
        title={t('notif.title')}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          'relative flex h-7 w-7 items-center justify-center rounded-full text-[var(--fg-muted)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]',
          open && 'bg-[var(--surface-hover)] text-[var(--fg)]',
        )}
      >
        <Bell className="h-4 w-4" />
        {unread > 0 && (
          <span className="absolute right-0.5 top-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[9px] font-bold leading-none text-[var(--accent-fg)]">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="glass fixed right-3 top-[calc(env(safe-area-inset-top)+2.75rem)] z-[85] w-80 overflow-hidden rounded-2xl border border-[var(--border)] shadow-2xl sm:w-96">
          <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 accent-text" />
              <span className="font-display text-sm font-bold text-[var(--fg)]">{t('notif.title')}</span>
              {unread > 0 && (
                <span className="rounded-full bg-[color-mix(in_srgb,var(--accent)_18%,transparent)] px-2 py-0.5 text-[10px] font-bold accent-text">
                  {unread}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1">
              {unread > 0 && (
                <button
                  type="button"
                  onClick={markAllRead}
                  title={t('notif.markAllRead')}
                  className="btn-ghost p-1.5"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                </button>
              )}
              {items.length > 0 && (
                <button
                  type="button"
                  onClick={clear}
                  title={t('notif.clear')}
                  className="btn-ghost p-1.5 text-red-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="scroll-area max-h-96 divide-y divide-[var(--border)]">
            {items.length === 0 ? (
              <div className="px-4 py-10 text-center text-xs text-[var(--fg-muted)]">
                {t('notif.empty')}
              </div>
            ) : (
              items.map((item) => (
                <div
                  key={item.id}
                  onClick={() => handleClickItem(item)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => e.key === 'Enter' && handleClickItem(item)}
                  className={cn(
                    'group flex cursor-pointer items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--surface-hover)]',
                    !item.read && 'bg-[color-mix(in_srgb,var(--accent)_7%,transparent)]',
                  )}
                >
                  <div
                    className={cn(
                      'mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl',
                      item.kind === 'wrapped'
                        ? 'bg-[color-mix(in_srgb,var(--accent)_20%,transparent)] accent-text'
                        : 'bg-[var(--surface-2)] text-[var(--fg)]',
                    )}
                  >
                    {item.kind === 'wrapped' ? <Sparkles className="h-4 w-4" /> : <Download className="h-4 w-4" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-xs font-semibold text-[var(--fg)]">{item.title}</span>
                      {!item.read && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]" />}
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-xs text-[var(--fg-muted)]">{item.body}</p>
                    <span className="mt-1 block text-[10px] text-[var(--fg-subtle)]">
                      {new Date(item.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-label={t('common.delete')}
                    onClick={(e) => {
                      e.stopPropagation();
                      remove(item.id);
                    }}
                    className="btn-ghost p-1 opacity-0 transition-opacity group-hover:opacity-100"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
