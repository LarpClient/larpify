import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useT } from '@/i18n';
import { createLinkCode, isLinkCode, joinLink, leaveLink, useDeviceSync } from '@/services/deviceSync';

export function DeviceSync() {
  const t = useT();
  const { code, status, syncedAt } = useDeviceSync();
  const [input, setInput] = useState('');

  return (
    <section className="card space-y-3 px-5 pb-5">
      <h2 className="flex items-center gap-2 pt-4 font-display text-lg font-bold">
        <RefreshCw className="h-5 w-5" /> {t('devsync.title')}
      </h2>
      <p className="text-sm text-[var(--fg-muted)]">{t('devsync.hint')}</p>
      {code ? (
        <>
          <p className="select-text break-all font-mono text-lg font-bold">{code}</p>
          <p className="text-sm text-[var(--fg-muted)]" role="status">
            {status === 'synced' && syncedAt
              ? t('devsync.synced', { time: new Date(syncedAt).toLocaleTimeString() })
              : status === 'waiting' ? t('devsync.waiting') : t('devsync.offline')}
          </p>
          <div className="flex gap-2">
            <button className="chip" onClick={() => void navigator.clipboard.writeText(code)}>{t('devsync.copy')}</button>
            <button className="chip" onClick={leaveLink}>{t('devsync.leave')}</button>
          </div>
        </>
      ) : (
        <>
          <button className="btn-accent px-5 py-2 text-sm" onClick={createLinkCode}>{t('devsync.create')}</button>
          <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); joinLink(input); }}>
            <input className="input font-mono uppercase" autoCapitalize="characters" autoCorrect="off" spellCheck={false} placeholder="XXXX-XXXX-XXXX-XXXX" aria-label={t('devsync.enter')} value={input} onChange={(e) => setInput(e.target.value)} />
            <button type="submit" className="chip" disabled={!isLinkCode(input)}>{t('devsync.join')}</button>
          </form>
        </>
      )}
    </section>
  );
}
