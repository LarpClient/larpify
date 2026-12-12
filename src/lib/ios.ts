/**
 * iPhone and iPad counterpart of lib/android.ts. Everything here is plain web or
 * Tauri plugin APIs, there is no custom native code.
 */
import { invoke } from '@tauri-apps/api/core';

const CHUNK = 4 * 1024 * 1024;
const hex = (text: string) => Array.from(new TextEncoder().encode(text), (b) => b.toString(16).padStart(2, '0')).join('');

export const ios = {
  openUrl: async (url: string) => {
    const { openUrl } = await import('@tauri-apps/plugin-opener');
    await openUrl(url);
    return true;
  },

  /** Hands an export to the share sheet, where "Save to Files" lives. */
  saveFile: async (name: string, blob: Blob) => {
    const file = new File([blob], name, { type: blob.type || 'application/octet-stream' });
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
      } catch {
        /* the user closed the sheet */
      }
      return true;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    return true;
  },

  /** Copies picked files into app storage so they survive a restart. */
  storeFiles: async (files: File[]): Promise<string[]> => {
    const paths: string[] = [];
    for (const file of files) {
      let path = '';
      for (let offset = 0; offset < file.size || offset === 0; offset += CHUNK) {
        const bytes = await file.slice(offset, offset + CHUNK).arrayBuffer();
        path = await invoke<string>('write_local_chunk', bytes, { headers: { 'x-name': hex(file.name), 'x-dir': String(file.size), 'x-offset': String(offset) } });
        if (file.size === 0) break;
      }
      paths.push(path);
    }
    return paths;
  },
};
