import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Modal } from './Modal';
import { useUi } from '@/stores/ui';
import { useLibrary } from '@/stores/library';
import { useSettings } from '@/stores/settings';
import { useT, type MessageKey } from '@/i18n';
import { parseMusicLink } from '@/lib/ytLinks';

/** Asks for a name before creating a playlist, then opens it. */
export function NewPlaylistDialog() {
  const t = useT();
  const navigate = useNavigate();
  const open = useUi((s) => s.newPlaylistOpen);
  const setOpen = useUi((s) => s.setNewPlaylistOpen);
  const count = useLibrary((s) => s.playlists.length);
  const draft = useUi((s) => s.newPlaylistDraft);
  const [name, setName] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open) return;
    setName(draft?.name ?? `${t('playlist.new')} #${count + 1}`);
    // Select the default name after it is rendered so typing replaces it.
    const id = window.setTimeout(() => { inputRef.current?.focus(); inputRef.current?.select(); }, 60);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  return (
    <Modal open={open} onClose={() => setOpen(false)} title={t('playlist.new')}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const p = useLibrary.getState().createPlaylist(name.trim() || `${t('playlist.new')} #${count + 1}`, draft?.tracks ?? []);
          setOpen(false);
          useUi.getState().toast(t('playlist.created'), 'success');
          navigate(`/playlist/${p.id}`);
        }}
      >
        {draft && draft.tracks.length > 0 && <p className="text-sm text-[var(--fg-muted)]">{t('common.songs', { n: draft.tracks.length })}</p>}
        <label className="block text-sm text-[var(--fg-muted)]">
          {t('playlist.namePrompt')}
          <input ref={inputRef} className="input mt-1" value={name} onChange={(e) => setName(e.target.value)} maxLength={200} />
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={() => setOpen(false)} className="btn-ghost px-4 py-2">{t('common.cancel')}</button>
          <button type="submit" className="btn-accent px-5 py-2">{t('playlist.create')}</button>
        </div>
      </form>
    </Modal>
  );
}

/** Confirms deleting a user playlist triggered from a context menu (Sidebar / Library). */
export function DeletePlaylistDialog() {
  const t = useT();
  const navigate = useNavigate();
  const location = useLocation();
  const target = useUi((s) => s.deletePlaylistTarget);
  const setTarget = useUi((s) => s.confirmDeletePlaylist);

  const handleConfirm = () => {
    if (!target) return;
    useLibrary.getState().deletePlaylist(target.id);
    const pinned = useSettings.getState().pinnedPlaylistIds;
    if (pinned.includes(target.id)) {
      useSettings.getState().set({ pinnedPlaylistIds: pinned.filter((x) => x !== target.id) });
    }
    setTarget(null);
    useUi.getState().toast(t('playlist.deleted'), 'info');
    if (location.pathname === `/playlist/${target.id}`) {
      navigate('/library');
    }
  };

  return (
    <Modal open={!!target} onClose={() => setTarget(null)} title={t('common.delete')}>
      {target && (
        <div className="space-y-4">
          <p className="text-sm text-[var(--fg-muted)]">
            {t('playlist.deleteConfirm', { name: target.name })}
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setTarget(null)} className="btn-ghost px-4 py-2">
              {t('common.cancel')}
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              className="rounded-full bg-red-500 px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-600"
            >
              {t('common.delete')}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

export const SHORTCUTS: Array<{ keys: string[][]; label: MessageKey }> = [
  { keys: [['Ctrl', 'K']], label: 'shortcuts.commandPalette' },
  { keys: [['/']], label: 'shortcuts.search' },
  { keys: [['Space']], label: 'shortcuts.playPause' },
  { keys: [['Shift', '→'], ['Shift', '←']], label: 'shortcuts.nextPrev' },
  { keys: [['Ctrl', '→'], ['Ctrl', '←']], label: 'shortcuts.seek' },
  { keys: [['Ctrl', '↑'], ['Ctrl', '↓']], label: 'shortcuts.volume' },
  { keys: [['M']], label: 'shortcuts.mute' },
  { keys: [['S']], label: 'shortcuts.shuffle' },
  { keys: [['R']], label: 'shortcuts.repeat' },
  { keys: [['L']], label: 'shortcuts.lyrics' },
  { keys: [['Q']], label: 'shortcuts.queue' },
  { keys: [['F']], label: 'shortcuts.fullscreen' },
  { keys: [['Alt', '←'], ['Alt', '→']], label: 'shortcuts.navigate' },
  { keys: [['Ctrl', 'V']], label: 'shortcuts.paste' },
  { keys: [['?']], label: 'shortcuts.help' },
  { keys: [['Esc']], label: 'shortcuts.close' },
];

export function ShortcutsDialog() {
  const t = useT();
  const open = useUi((s) => s.shortcutsOpen);
  const setOpen = useUi((s) => s.setShortcutsOpen);
  return (
    <Modal open={open} onClose={() => setOpen(false)} title={t('shortcuts.title')}>
      <ul className="divide-y divide-[var(--border)]">
        {SHORTCUTS.map((s) => (
          <li key={s.label} className="flex items-center justify-between gap-4 py-2 text-sm">
            <span className="text-[var(--fg-muted)]">{t(s.label)}</span>
            <span className="flex flex-wrap justify-end gap-1.5">
              {s.keys.map((combo, i) => (
                <span key={i} className="flex items-center gap-1">
                  {i > 0 && <span className="text-[var(--fg-subtle)]">/</span>}
                  {combo.map((k) => (
                    <kbd key={k} className="min-w-6 rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-1.5 py-0.5 text-center font-sans text-xs font-semibold shadow-[0_1px_0_var(--border)]">{k}</kbd>
                  ))}
                </span>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

/** Bridges global shortcuts that need the router: Ctrl+K, Alt+←/→, mouse back/forward, pasted links. */
export function ShortcutRouterBridge() {
  const navigate = useNavigate();
  const location = useLocation();
  useEffect(() => {
    const onSearch = () => {
      if (location.pathname === '/search') {
        const el = document.querySelector<HTMLInputElement>('input[data-search-input]');
        el?.focus();
        el?.select();
      } else navigate('/search');
    };
    const onNav = (e: Event) => navigate((e as CustomEvent<number>).detail);
    const onPaste = (e: ClipboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      const text = e.clipboardData?.getData('text')?.trim() ?? '';
      if (!parseMusicLink(text)) return;
      e.preventDefault();
      useUi.getState().setFullscreen(false);
      navigate(`/search?q=${encodeURIComponent(text)}`, { state: { pasted: Date.now() } });
    };
    const onMouse = (e: MouseEvent) => {
      if (e.button === 3) { e.preventDefault(); navigate(-1); }
      if (e.button === 4) { e.preventDefault(); navigate(1); }
    };
    window.addEventListener('larpify:search', onSearch);
    window.addEventListener('larpify:navigate', onNav);
    window.addEventListener('paste', onPaste);
    window.addEventListener('mouseup', onMouse);
    return () => {
      window.removeEventListener('larpify:search', onSearch);
      window.removeEventListener('larpify:navigate', onNav);
      window.removeEventListener('paste', onPaste);
      window.removeEventListener('mouseup', onMouse);
    };
  }, [navigate, location.pathname]);
  return null;
}
