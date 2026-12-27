import { create } from 'zustand';
import { isAndroid, isIos, isLinux, isPlayStore } from '@/lib/platform';
import pkg from '../../package.json';
import { useNotifications } from '@/stores/notifications';
import { useSettings } from '@/stores/settings';
import { translate } from '@/i18n';

export const APP_VERSION: string = pkg.version;
export const GITHUB_REPO = 'LarpClient/larpify';

export interface UpdateInfo {
  version: string;
  tag: string;
  notes: string;
  releaseUrl: string;
  installerUrl: string | null;
  installerName: string | null;
  installerSize: number | null;
}

/** Compares two semver strings like "v0.2.0" and "0.1.0". Returns true if `remote > current`. */
export function isNewerVersion(remote: string, current: string): boolean {
  const parse = (v: string) =>
    v
      .trim()
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .map((n) => parseInt(n, 10) || 0);
  const a = parse(remote);
  const b = parse(current);
  const len = Math.max(a.length, b.length, 3);
  for (let i = 0; i < len; i++) {
    const ai = a[i] ?? 0;
    const bi = b[i] ?? 0;
    if (ai > bi) return true;
    if (ai < bi) return false;
  }
  return false;
}

interface GitHubAsset {
  name: string;
  browser_download_url: string;
  size: number;
}

interface GitHubRelease {
  tag_name: string;
  body?: string;
  html_url: string;
  draft?: boolean;
  prerelease?: boolean;
  assets?: GitHubAsset[];
}

export async function fetchLatestRelease(): Promise<UpdateInfo | null> {
  const res = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases/latest`, {
    headers: { Accept: 'application/vnd.github+json' },
  });
  // Not the same as "up to date": GitHub limits how often one address may ask.
  if (!res.ok) throw new Error(`GitHub ${res.status}`);
  const data = (await res.json()) as GitHubRelease;
  if (!data?.tag_name || data.draft) return null;
  const version = data.tag_name.replace(/^v/i, '');
  if (!isNewerVersion(version, APP_VERSION)) return null;

  const assets = data.assets ?? [];
  const preferred = isLinux()
    ? assets.find((a) => /\.AppImage$/i.test(a.name)) ?? assets.find((a) => /\.deb$/i.test(a.name)) ?? null
    : isIos()
    ? assets.find((a) => /\.ipa$/i.test(a.name)) ?? null
    : isAndroid()
    ? assets.find((a) => /\.apk$/i.test(a.name)) ?? null
    : assets.find((a) => /-setup\.exe$/i.test(a.name)) ??
      assets.find((a) => /\.msi$/i.test(a.name)) ??
      assets.find((a) => /\.exe$/i.test(a.name)) ??
      null;
  // A release without an APK is not an Android update.
  if ((isAndroid() || isIos() || isLinux()) && !preferred) return null;

  return {
    version,
    tag: data.tag_name,
    notes: (data.body ?? '').trim(),
    releaseUrl: data.html_url,
    installerUrl: preferred?.browser_download_url ?? null,
    installerName: preferred?.name ?? null,
    installerSize: preferred?.size ?? null,
  };
}

interface UpdaterState {
  checking: boolean;
  update: UpdateInfo | null;
  open: boolean;
  downloading: boolean;
  progress: number; // 0..100
  error: string | null;
  upToDate: boolean;
  /** The last check got no answer. */
  failed: boolean;
  /** The version whose window was closed: coming back to the app does not reopen it. */
  dismissed: string | null;
  checkForUpdates: (manual?: boolean) => Promise<UpdateInfo | null>;
  dismiss: () => void;
  setDownloading: (downloading: boolean, progress?: number) => void;
  setError: (error: string | null) => void;
}

export const useUpdater = create<UpdaterState>()((set, get) => ({
  checking: false,
  update: null,
  open: false,
  downloading: false,
  progress: 0,
  error: null,
  upToDate: false,
  failed: false,
  dismissed: null,

  checkForUpdates: async (manual = false) => {
    // Google Play updates the app itself.
    if (isPlayStore || get().checking) return get().update;
    set({ checking: true, error: null, upToDate: false, failed: false });
    try {
      const info = await fetchLatestRelease();
      if (info) {
        const lang = useSettings.getState().language;
        useNotifications.getState().push({
          id: `update:${info.version}`,
          kind: 'update',
          title: `${translate(lang, 'update.title')} (v${info.version})`,
          body: info.notes.split('\n')[0] || translate(lang, 'update.warning'),
          updateVersion: info.version,
        });
        set({ update: info, open: manual || info.version !== get().dismissed, checking: false, upToDate: false });
        return info;
      }
      set({ update: null, checking: false, upToDate: manual });
      return null;
    } catch (err) {
      set({ checking: false, failed: true, error: manual ? String((err as Error).message || err) : null });
      return null;
    }
  },
  dismiss: () => {
    if (!get().downloading) set({ open: false, dismissed: get().update?.version ?? null });
  },
  setDownloading: (downloading, progress) => set((s) => ({ downloading, progress: progress ?? s.progress })),
  setError: (error) => set({ error, downloading: false }),
}));

const RECHECK_MS = 10 * 60 * 1000;

/**
 * Looks for a new version at every start, and again on coming back to the app: phones and the
 * tray keep it running for days. A check with no answer (no internet yet) is repeated.
 */
export function watchForUpdates(): () => void {
  let last = 0;
  let retries = 0;
  let timer = 0;
  const run = async () => {
    window.clearTimeout(timer);
    last = Date.now();
    await useUpdater.getState().checkForUpdates(false);
    if (useUpdater.getState().failed && retries < 3) timer = window.setTimeout(() => void run(), 30_000 * ++retries);
    else retries = 0;
  };
  const onBack = () => {
    if (!document.hidden && last && Date.now() - last >= RECHECK_MS) void run();
  };
  timer = window.setTimeout(() => void run(), 1500);
  document.addEventListener('visibilitychange', onBack);
  window.addEventListener('focus', onBack);
  return () => {
    window.clearTimeout(timer);
    document.removeEventListener('visibilitychange', onBack);
    window.removeEventListener('focus', onBack);
  };
}
