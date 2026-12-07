import { useState } from 'react';
import { Plus, ListMusic } from 'lucide-react';
import { Modal } from './Modal';
import { useUi } from '@/stores/ui';
import { useLibrary } from '@/stores/library';
import { useT } from '@/i18n';
import { Artwork } from './Artwork';

export function PlaylistPicker() {
  const t = useT();
  const tracks = useUi((s) => s.playlistPickerFor);
  const close = () => useUi.getState().openPlaylistPicker(null);
  const playlists = useLibrary((s) => s.playlists);
  const [name, setName] = useState('');

  const addTo = (id: string, pname: string) => {
    if (!tracks) return;
    useLibrary.getState().addToPlaylist(id, tracks);
    useUi.getState().toast(t('playlist.added', { name: pname }), 'success');
    close();
  };

  return (
    <Modal open={!!tracks} onClose={close} title={t('common.addToPlaylist')}>
      <form
        className="mb-4 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim() || !tracks) return;
          const p = useLibrary.getState().createPlaylist(name, tracks);
          useUi.getState().toast(t('playlist.added', { name: p.name }), 'success');
          setName('');
          close();
        }}
      >
        <input className="input" placeholder={t('playlist.new')} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        <button className="btn-accent flex shrink-0 items-center gap-1 px-4" type="submit"><Plus className="h-4 w-4" /></button>
      </form>
      <div className="scroll-area -mx-2 max-h-80 space-y-1">
        {playlists.map((p) => (
          <button key={p.id} onClick={() => addTo(p.id, p.name)} className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-[var(--surface-hover)]">
            <Artwork src={p.coverUrl ?? p.tracks[0]?.artwork} kind="playlist" size={120} className="h-10 w-10" rounded="rounded-md" />
            <div className="min-w-0">
              <div className="truncate font-medium">{p.name}</div>
              <div className="text-xs text-[var(--fg-muted)]">{t('common.songs', { n: p.tracks.length })}</div>
            </div>
          </button>
        ))}
        {!playlists.length && (
          <div className="flex items-center gap-2 px-2 py-4 text-sm text-[var(--fg-muted)]"><ListMusic className="h-4 w-4" /> {t('library.empty')}</div>
        )}
      </div>
    </Modal>
  );
}
