/** The "For you" lists as things with a title and a cover, for their tiles and their pages. */
import { useEffect, useMemo } from 'react';
import type { Playlist, Track } from '@/core/types';
import { useT } from '@/i18n';
import { ENOUGH, useForYou } from '@/services/forYou';
import { useLibrary } from '@/stores/library';

export interface MixList extends Playlist { title: string; sub: string }

/** Builds today's lists once the library has something to go on; true when it does. */
export function useForYouRefresh(): boolean {
  const enough = useLibrary((s) => s.history.length + s.liked.length >= ENOUGH);
  useEffect(() => {
    // Waits a moment, so the page draws first and the library has loaded.
    const later = window.setTimeout(() => void useForYou.getState().refresh(), 1500);
    return () => window.clearTimeout(later);
  }, [enough]);
  return enough;
}

export function useMixes(): MixList[] {
  const t = useT();
  const data = useForYou((s) => s.data);
  return useMemo(() => {
    if (!data) return [];
    const list = (id: string, title: string, sub: string, tracks: Track[]): MixList => ({ id, name: title, title, sub, tracks, createdAt: data.day, updatedAt: data.day });
    return [
      ...data.mixes.map((m) => list(m.id, t('forYou.mix', { name: m.lead }), m.others.length ? t('forYou.mixWith', { names: m.others.join(', ') }) : m.lead, m.tracks)),
      ...(data.discover.length ? [list('discover', t('forYou.discover'), t('forYou.discoverSub'), data.discover)] : []),
      ...(data.forgotten.length ? [list('forgotten', t('forYou.forgotten'), t('forYou.forgottenSub'), data.forgotten)] : []),
    ];
    // The translator is a new function on every render; the language is what matters.
  }, [data, t('forYou.title')]);
}
