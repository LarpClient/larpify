/** One "For you" list: its songs, and a way to keep it as a playlist. */
import { useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ListPlus } from 'lucide-react';
import { useMixes } from '@/components/forYou/mixes';
import { Hero } from '@/components/Hero';
import { PlaylistCover } from '@/components/newui/tiles';
import { ListSkeleton } from '@/components/States';
import { TrackList } from '@/components/TrackRow';
import { useT } from '@/i18n';
import { useForYou } from '@/services/forYou';
import { useLibrary } from '@/stores/library';
import { useUi } from '@/stores/ui';

export default function MixPage() {
  const { id = '' } = useParams();
  const t = useT();
  const navigate = useNavigate();
  const mix = useMixes().find((m) => m.id === id);
  const loading = useForYou((s) => s.loading);

  useEffect(() => {
    void useForYou.getState().refresh();
  }, []);

  if (!mix) return loading ? <div className="p-6"><ListSkeleton /></div> : <p className="p-6 text-[var(--fg-muted)]">{t('forYou.need')}</p>;

  const keep = () => {
    const made = useLibrary.getState().createPlaylist(mix.title, mix.tracks);
    useUi.getState().toast(t('forYou.saved'), 'success');
    navigate(`/playlist/${made.id}`);
  };

  return (
    <div className="pb-10">
      <Hero
        title={mix.title}
        eyebrow={t('forYou.eyebrow')}
        subtitle={`${mix.sub} · ${t('common.songs', { n: mix.tracks.length })}`}
        tracks={mix.tracks}
        cover={<PlaylistCover playlist={mix} className="h-48 w-48 shrink-0 rounded-xl shadow-2xl sm:h-56 sm:w-56" />}
        actions={<button type="button" onClick={keep} className="chip flex items-center gap-1.5 text-xs"><ListPlus className="h-4 w-4" /> {t('forYou.save')}</button>}
      />
      <div className="px-2 sm:px-4">
        <TrackList tracks={mix.tracks} contextLabel={mix.title} />
      </div>
    </div>
  );
}
