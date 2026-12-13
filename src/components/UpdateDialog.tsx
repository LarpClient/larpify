import { android } from '@/lib/android';
import { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, Download, ExternalLink, X, Loader2 } from 'lucide-react';
import { APP_VERSION, useUpdater } from '@/services/updater';
import { isAndroid, isIos, isLinux, isTauri } from '@/lib/platform';
import { useT } from '@/i18n';

/**
 * Centered auto-update warning modal connected to GitHub Releases.
 * Checks automatically shortly after startup; on desktop (Tauri) downloads
 * the installer directly with a live progress bar and launches it.
 */
export function UpdateDialog() {
  const t = useT();
  const { update, open, downloading, progress, error, dismiss, setDownloading, setError } = useUpdater();

  // Check GitHub Releases automatically 4 seconds after startup.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void useUpdater.getState().checkForUpdates(false);
    }, 4000);
    return () => window.clearTimeout(timer);
  }, []);

  // Listen for download progress events from Rust in Tauri.
  useEffect(() => {
    if (!isTauri() || !downloading) return;
    let unlisten: (() => void) | undefined;
    void import('@tauri-apps/api/event').then(async ({ listen }) => {
      unlisten = await listen<{ downloaded: number; total: number }>('update-progress', (e) => {
        const { downloaded, total } = e.payload;
        if (total > 0) setDownloading(true, Math.min(100, Math.round((downloaded / total) * 100)));
      });
    });
    return () => unlisten?.();
  }, [downloading, setDownloading]);

  const handleInstall = async () => {
    if (!update) return;
    // iPhones install through AltStore or SideStore, so just open the download.
    if (isTauri() && !isIos() && !isLinux() && update.installerUrl && update.installerName) {
      setError(null);
      setDownloading(true, 0);
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const path = await invoke<string>('download_and_install_update', {
          url: update.installerUrl,
          filename: update.installerName,
        });
        if (isAndroid()) {
          await android.installApk(path);
          setDownloading(false);
        }
      } catch (err) {
        setError(String(err));
      }
    } else {
      window.open(update.installerUrl ?? update.releaseUrl, '_blank', 'noopener,noreferrer');
    }
  };

  const sizeMb = update?.installerSize ? `${(update.installerSize / (1024 * 1024)).toFixed(1)} MB` : null;

  return (
    <AnimatePresence>
      {open && update && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={dismiss}
          className="fixed inset-0 z-[95] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={t('update.title')}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 12 }}
            transition={{ duration: 0.18 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md overflow-hidden rounded-2xl border border-amber-400/35 bg-[var(--bg-elev)] shadow-[var(--shadow)]"
          >
            {/* Warning header banner */}
            <div className="flex items-center justify-between gap-3 border-b border-amber-400/20 bg-amber-500/12 px-5 py-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-400/20 text-amber-300">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="font-display text-lg font-bold leading-tight text-[var(--fg)]">{t('update.title')}</h2>
                  <div className="mt-0.5 flex items-center gap-2 text-xs font-semibold text-amber-300">
                    <span>{t('update.versionChange', { current: APP_VERSION, next: update.version })}</span>
                    {sizeMb && <span className="text-[var(--fg-subtle)]">· {sizeMb}</span>}
                  </div>
                </div>
              </div>
              {!downloading && (
                <button type="button" onClick={dismiss} aria-label={t('common.close')} className="btn-ghost p-1.5">
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            <div className="space-y-4 p-5">
              <p className="text-sm text-[var(--fg-muted)]">{t('update.warning')}</p>

              {update.notes && (
                <div className="scroll-area max-h-40 whitespace-pre-wrap rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3 text-xs leading-relaxed text-[var(--fg-muted)]">
                  {update.notes}
                </div>
              )}

              {downloading && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-[var(--fg-muted)]">
                    <span className="flex items-center gap-1.5"><Loader2 className="h-3.5 w-3.5 animate-spin accent-text" /> {t('update.downloading', { pct: progress })}</span>
                    <span className="tabular-nums">{progress}%</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface-2)]">
                    <div className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-150" style={{ width: `${Math.max(4, progress)}%` }} />
                  </div>
                </div>
              )}

              {error && <p className="rounded-lg bg-red-500/15 px-3 py-2 text-xs text-red-300">{error}</p>}

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                {!downloading && (
                  <>
                    <button type="button" onClick={dismiss} className="btn-ghost px-4 py-2 text-sm">
                      {t('update.later')}
                    </button>
                    <a
                      href={update.releaseUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="chip flex items-center gap-1.5 py-2 text-sm"
                    >
                      <ExternalLink className="h-3.5 w-3.5" /> {t('update.viewGithub')}
                    </a>
                  </>
                )}
                <button
                  type="button"
                  disabled={downloading}
                  onClick={() => void handleInstall()}
                  className="btn-accent flex items-center gap-2 px-5 py-2 text-sm disabled:opacity-60"
                >
                  {downloading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                  {t('update.downloadInstall')}
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
