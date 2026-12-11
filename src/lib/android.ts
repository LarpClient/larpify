/**
 * Bridge to the native Android shell (see MainActivity.kt). Provides what the
 * desktop app gets from Rust and the OS: pickers, system browser, saving files,
 * installing updates and media controls.
 */
interface NativeBridge {
  postMessage: (message: string) => void;
  onmessage: ((event: { data: string }) => void) | null;
}

const pending = new Map<number, (result: unknown) => void>();
let nextId = 0;

function call<T>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
  const bridge = (window as unknown as { LarpifyNative?: NativeBridge }).LarpifyNative;
  if (!bridge) return Promise.reject(new Error('Android bridge unavailable'));
  bridge.onmessage ??= (event) => {
    const { id, result } = JSON.parse(event.data) as { id: number; result: unknown };
    pending.get(id)?.(result);
    pending.delete(id);
  };
  const id = ++nextId;
  return new Promise<T>((resolve) => {
    pending.set(id, resolve as (result: unknown) => void);
    bridge.postMessage(JSON.stringify({ id, cmd, args }));
  });
}

export const android = {
  pickFiles: () => call<string[] | null>('pickFiles').then((paths) => paths ?? []),
  pickFolder: () => call<string | null>('pickFolder'),
  syncFolder: (path: string) => call<boolean>('syncFolder', { path }),
  removeFolder: (path: string) => call<boolean>('removeFolder', { path }),
  requestLocalNetwork: () => call<boolean | null>('requestLan'),
  openUrl: (url: string) => call<boolean>('openUrl', { url }),
  installApk: (path: string) => call<boolean>('installApk', { path }),
  setMedia: (state: Record<string, unknown>) => call<boolean>('media', state),
  saveFile: async (name: string, blob: Blob) => {
    const data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
    return call<boolean>('saveFile', { name, data });
  },
};

/** The WebView has no tabs, so send external links to the system browser. */
export function routeExternalLinks(open: (url: string) => unknown = android.openUrl): void {
  const external = (url: string) => /^https?:\/\//i.test(url) && !url.startsWith(window.location.origin);
  document.addEventListener('click', (e) => {
    const link = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (link && external(link.href)) {
      e.preventDefault();
      void open(link.href);
    }
  });
  window.open = (url) => {
    if (url && external(String(url))) void open(String(url));
    return null;
  };
}
