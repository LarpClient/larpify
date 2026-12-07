import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useT } from '@/i18n';
import { useAuth } from '@/stores/auth';
import { LogoMark } from '@/brand/Logo';
import { Spinner } from '@/components/States';

export default function AuthPage() {
  const t = useT();
  const navigate = useNavigate();
  const { user, configured, signIn, signUp, magicLink } = useAuth();
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null);

  if (user) return <Navigate to="/" replace />;
  if (!configured) return <div className="p-8 text-[var(--fg-muted)]">{t('settings.supabaseMissing')}</div>;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      if (mode === 'in') {
        await signIn(email, password);
        navigate('/');
      } else {
        const { needsConfirmation } = await signUp(email, password);
        if (needsConfirmation) setMsg({ text: t('auth.checkEmail') });
        else navigate('/');
      }
    } catch (err) {
      setMsg({ text: (err as Error).message, error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-full items-center justify-center p-6">
      <div className="card w-full max-w-sm p-7">
        <div className="mb-6 flex flex-col items-center text-center">
          <LogoMark size={64} />
          <h1 className="mt-3 font-display text-2xl font-bold">{mode === 'in' ? t('auth.signIn') : t('auth.signUp')}</h1>
          <p className="text-sm text-[var(--fg-muted)]">{t('app.tagline')}</p>
        </div>
        <form onSubmit={submit} className="space-y-3">
          <input className="input" type="email" required autoComplete="email" placeholder={t('auth.email')} value={email} onChange={(e) => setEmail(e.target.value)} />
          <input className="input" type="password" required minLength={8} autoComplete={mode === 'in' ? 'current-password' : 'new-password'} placeholder={t('auth.password')} value={password} onChange={(e) => setPassword(e.target.value)} />
          <button type="submit" disabled={busy} className="btn-accent flex w-full items-center justify-center gap-2 py-2.5 disabled:opacity-60">
            {busy && <Spinner className="h-4 w-4" />} {mode === 'in' ? t('auth.signIn') : t('auth.signUp')}
          </button>
        </form>
        <button
          disabled={!email || busy}
          onClick={async () => { try { await magicLink(email); setMsg({ text: t('auth.checkEmail') }); } catch (e) { setMsg({ text: (e as Error).message, error: true }); } }}
          className="btn-ghost mt-2 w-full py-2 text-sm disabled:opacity-40"
        >
          {t('auth.magic')}
        </button>
        {msg && <p className={`mt-3 text-center text-sm ${msg.error ? 'text-red-400' : 'accent-text'}`}>{msg.text}</p>}
        <div className="mt-5 space-y-1 text-center text-sm">
          <button onClick={() => setMode(mode === 'in' ? 'up' : 'in')} className="text-[var(--fg-muted)] hover:text-[var(--fg)] hover:underline">{mode === 'in' ? t('auth.noAccount') : t('auth.haveAccount')}</button>
          <br />
          <button onClick={() => navigate('/')} className="text-[var(--fg-subtle)] hover:underline">{t('auth.local')}</button>
        </div>
      </div>
    </div>
  );
}
