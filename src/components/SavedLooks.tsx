/** The "Mine" tab of the GUI editor: save the current look, and swap looks by code. */
import { useState } from 'react';
import { Copy, Trash2 } from 'lucide-react';
import { useT } from '@/i18n';
import { uid } from '@/lib/utils';
import { useSettings } from '@/stores/settings';
import { useUi } from '@/stores/ui';
import { sanitizeCustomColors } from '@/theme/customColors';
import { sanitizeGuiLayout } from '@/theme/guiLayout';
import { cleanName, decodeLook, encodeLook, type SavedLook } from '@/theme/savedLooks';

const field = 'min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-2.5 py-1.5 text-xs text-[var(--fg)]';

export function SavedLooks() {
  const t = useT();
  const looks = useSettings((s) => s.savedLooks);
  const set = useSettings((s) => s.set);
  const toast = useUi((s) => s.toast);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [doomed, setDoomed] = useState<string | null>(null);

  const apply = (look: Omit<SavedLook, 'id'>) =>
    set({ guiLayout: sanitizeGuiLayout(look.gui), customColors: sanitizeCustomColors(look.colors), colorTheme: look.theme });

  const save = () => {
    const s = useSettings.getState();
    const look = { id: uid(), name: cleanName(name) || `${t('looks.default')} ${looks.length + 1}`, gui: sanitizeGuiLayout(s.guiLayout), colors: sanitizeCustomColors(s.customColors), theme: s.colorTheme };
    set({ savedLooks: [...looks, look] });
    setName('');
    toast(t('looks.saved'), 'success');
  };

  const add = () => {
    const found = decodeLook(code);
    if (!found) return toast(t('looks.badCode'));
    set({ savedLooks: [...looks, { ...found, id: uid() }] });
    apply(found);
    setCode('');
    toast(t('looks.added', { name: found.name }), 'success');
  };

  const copy = (look: SavedLook) => {
    const text = encodeLook(look);
    void navigator.clipboard.writeText(text).then(() => toast(t('common.copied'), 'success'), () => setCode(text));
  };

  return (
    <div className="space-y-3">
      <form className="flex gap-1.5" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <input className={field} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder={t('looks.name')} aria-label={t('looks.name')} />
        <button type="submit" className="btn-accent shrink-0 px-3 py-1.5 text-xs">{t('looks.save')}</button>
      </form>
      {looks.map((look) => (
        <div key={look.id} className="flex items-center gap-1 rounded-lg border border-[var(--border)] px-1.5 py-1">
          <button type="button" className="min-w-0 flex-1 truncate px-1 py-1 text-left text-xs font-semibold hover:text-[var(--accent)]" onClick={() => apply(look)}>{look.name}</button>
          <button type="button" className="btn-ghost p-1.5" aria-label={t('looks.copy')} title={t('looks.copy')} onClick={() => copy(look)}><Copy className="h-3.5 w-3.5" /></button>
          {/* Deleting takes two clicks: there is no bringing a look back. */}
          <button type="button" className={doomed === look.id ? 'btn-ghost p-1.5 text-red-400' : 'btn-ghost p-1.5'} aria-label={t('common.delete')} title={t('looks.deleteTwice')} onBlur={() => setDoomed(null)}
            onClick={() => (doomed === look.id ? set({ savedLooks: looks.filter((l) => l.id !== look.id) }) : setDoomed(look.id))}>
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
      <form className="flex gap-1.5" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <input className={field} value={code} onChange={(e) => setCode(e.target.value)} placeholder={t('looks.paste')} aria-label={t('looks.paste')} />
        <button type="submit" disabled={!code.trim()} className="btn-ghost shrink-0 px-3 py-1.5 text-xs font-semibold disabled:opacity-40">{t('looks.add')}</button>
      </form>
      <p className="text-[11px] text-[var(--fg-muted)]">{t('looks.note')}</p>
    </div>
  );
}
