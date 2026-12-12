import { useState } from 'react';
import { Loader2, Smartphone } from 'lucide-react';
import { useT } from '@/i18n';
import { isDesktop } from '@/lib/platform';
import { LocalNetworkDenied, getActiveShare, importFromPc, normalizeCode, startSharing, stopSharing } from '@/services/pcSync';
import { useUi } from '@/stores/ui';

export function PcSync() {
  const t = useT();
  return (
    <section className="card px-5 pb-5">
      <h2 className="flex items-center gap-2 py-4 font-display text-lg font-bold">
        <Smartphone className="h-5 w-5" /> {t('sync.title')}
      </h2>
      {isDesktop() ? <Share /> : <Receive />}
    </section>
  );
}

function Share() {
  const t = useT();
  const [share, setShare] = useState<{ address: string; code: string } | null>(getActiveShare);
  const [busy, setBusy] = useState(false);

  const start = async () => {
    setBusy(true);
    try {
      setShare(await startSharing());
    } catch (e) {
      useUi.getState().toast(String((e as Error).message ?? e), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <p className="text-sm text-[var(--fg-muted)]">{t('sync.pcHint')}</p>
      {share ? (
        <>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-[var(--fg-muted)]">{t('sync.address')}</dt>
            <dd className="select-text font-mono text-lg font-bold">{share.address}</dd>
            <dt className="text-[var(--fg-muted)]">{t('sync.code')}</dt>
            <dd className="select-text font-mono text-lg font-bold">{share.code}</dd>
          </dl>
          <button className="chip" onClick={() => { void stopSharing(); setShare(null); }}>{t('sync.stop')}</button>
        </>
      ) : (
        <button className="btn-accent px-5 py-2 text-sm" disabled={busy} onClick={() => void start()}>{t('sync.start')}</button>
      )}
    </div>
  );
}

function Receive() {
  const t = useT();
  const [host, setHost] = useState('');
  const [code, setCode] = useState('');
  const [music, setMusic] = useState(true);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const busy = progress !== null;

  const run = async () => {
    setProgress({ done: 0, total: 0 });
    try {
      const { copied, failed } = await importFromPc(host, code, music, (done, total) => setProgress({ done, total }));
      useUi.getState().toast(t('sync.done', { n: copied }), 'success');
      if (failed) useUi.getState().toast(t('sync.skipped', { n: failed }), 'error');
    } catch (e) {
      console.error('[larpify] PC import failed', e);
      const reason = String((e as Error).message ?? e);
      const message =
        e instanceof LocalNetworkDenied ? t('sync.permission')
          : reason === 'wrong-code' ? t('sync.wrongCode')
            : reason === 'not-found' || reason === 'no-network' ? t('sync.notFound')
              : `${t('sync.failed')} (${reason})`;
      useUi.getState().toast(message, 'error');
    } finally {
      setProgress(null);
    }
  };

  return (
    <div className="space-y-3">
      <p className="text-sm text-[var(--fg-muted)]">{t('sync.phoneHint')}</p>
      <input className="input" inputMode="decimal" placeholder={t('sync.addressOptional')} aria-label={t('sync.address')} value={host} onChange={(e) => setHost(e.target.value.replace(',', '.').trim())} />
      <input className="input font-mono uppercase" autoCapitalize="characters" autoCorrect="off" placeholder={`${t('sync.code')} (XXXX-XXXX)`} aria-label={t('sync.code')} value={code} onChange={(e) => setCode(e.target.value)} />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={music} onChange={(e) => setMusic(e.target.checked)} /> {t('sync.music')}
      </label>
      <button className="btn-accent flex items-center gap-2 px-5 py-2 text-sm disabled:opacity-60" disabled={busy || normalizeCode(code).length !== 8} onClick={() => void run()}>
        {busy && <Loader2 className="h-4 w-4 animate-spin" />} {t('sync.import')}
      </button>
      {progress && progress.total > 0 && <p className="text-xs text-[var(--fg-muted)]">{t('sync.progress', progress)}</p>}
    </div>
  );
}
