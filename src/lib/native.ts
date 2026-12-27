import { invoke } from '@tauri-apps/api/core';
import { android } from './android';
import { ios } from './ios';
import { isAndroid, isIos, isLinux, isMobileApp } from './platform';

/** Opens a web page in the system browser (where the web view cannot by itself). */
export const openExternal = (url: string) => (isIos() || isLinux() ? ios.openUrl(url) : android.openUrl(url));

/** Opens a page in the user's own browser on every system, where they are signed in. */
export const openInBrowser = (url: string) => (isAndroid() ? android.openUrl(url) : ios.openUrl(url));

/** Saves an export through the phone's own file or share dialog. */
export const saveNative = async (name: string, blob: Blob) => {
  if (isLinux()) return invoke<boolean>('save_export', new Uint8Array(await blob.arrayBuffer()), { headers: { 'x-name': encodeURIComponent(name) } });
  return isIos() ? ios.saveFile(name, blob) : android.saveFile(name, blob);
};

/** True where an <a download> click does nothing and saveNative is needed. */
export const needsNativeSave = () => isMobileApp() || isLinux();
