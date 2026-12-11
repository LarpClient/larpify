import { android } from './android';
import { ios } from './ios';
import { isIos } from './platform';

/** Opens a web page in the system browser (phones only). */
export const openExternal = (url: string) => (isIos() ? ios.openUrl(url) : android.openUrl(url));

/** Saves an export through the phone's own file or share dialog. */
export const saveNative = (name: string, blob: Blob) => (isIos() ? ios.saveFile(name, blob) : android.saveFile(name, blob));
