/**
 * iOS gives the app a new container folder on every update or re-sign, so the
 * saved paths of copied music go stale. Point them at the current folder.
 */
import { useLibrary } from '@/stores/library';

const CONTAINER = /(\/|%2F)Containers(\/|%2F)Data(\/|%2F)Application(\/|%2F)([0-9A-Fa-f-]{36})/g;

/** Rewrites every container id in `json` (plain or URL-encoded paths) to `current`. */
export const moveContainer = (json: string, current: string): string =>
  json.replace(CONTAINER, (match, _a, _b, _c, _d, old: string) => match.replace(old, current));

export async function repairIosPaths(): Promise<void> {
  const { appDataDir } = await import('@tauri-apps/api/path');
  const current = /Application\/([0-9A-Fa-f-]{36})/.exec(await appDataDir())?.[1];
  if (!current) return;
  const run = () => {
    const { playlists, liked, history, localTracks } = useLibrary.getState();
    const before = JSON.stringify({ playlists, liked, history, localTracks });
    const after = moveContainer(before, current);
    if (after !== before) useLibrary.getState().hydrate(JSON.parse(after));
  };
  if (useLibrary.persist.hasHydrated()) run();
  else useLibrary.persist.onFinishHydration(run);
}
