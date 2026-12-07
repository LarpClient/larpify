import { useSettings } from '@/stores/settings';
import { getProvider } from '@/providers/registry';
import type { MusicProvider } from '@/providers/types';

export function currentProvider(): MusicProvider {
  const s = useSettings.getState();
  return getProvider({ id: s.provider, youtubeApiKey: s.youtubeApiKey, region: s.region, lang: s.language === 'pl' ? 'pl' : 'en' });
}

export function useProvider(): MusicProvider {
  const id = useSettings((s) => s.provider);
  const key = useSettings((s) => s.youtubeApiKey);
  const region = useSettings((s) => s.region);
  const lang = useSettings((s) => s.language);
  return getProvider({ id, youtubeApiKey: key, region, lang: lang === 'pl' ? 'pl' : 'en' });
}
