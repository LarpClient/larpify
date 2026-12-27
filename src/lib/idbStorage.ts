import type { PersistStorage, StorageValue } from 'zustand/middleware';

const DB_NAME = 'larpify-db';
const STORE_NAME = 'kv';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error('Failed to open IndexedDB'));
    };
  });
  return dbPromise;
}

function hasIdb(): boolean {
  return typeof indexedDB !== 'undefined';
}

function idbGet(key: string): Promise<string | null> {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(key);
        req.onsuccess = () => resolve(typeof req.result === 'string' ? req.result : null);
        req.onerror = () => reject(req.error);
      }),
  );
}

function idbSet(key: string, value: string): Promise<void> {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(value, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      }),
  );
}

function idbDel(key: string): Promise<void> {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      }),
  );
}

// Kept as objects: turning megabytes into text happens once per write, not on every change.
const pendingValues = new Map<string, unknown>();
const pendingTimers = new Map<string, ReturnType<typeof setTimeout>>();
const lastWrittenSig = new Map<string, string>();
const WRITE_DEBOUNCE_MS = 1000;

/** Compact signature (length + FNV-1a) so we skip identical IDB writes without retaining a duplicate string in RAM. */
function payloadSig(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${s.length}:${h >>> 0}`;
}

function flushKey(name: string): Promise<void> {
  const timer = pendingTimers.get(name);
  if (timer !== undefined) {
    clearTimeout(timer);
    pendingTimers.delete(name);
  }
  const pending = pendingValues.get(name);
  if (pending === undefined) return Promise.resolve();
  pendingValues.delete(name);
  const value = JSON.stringify(pending);
  const sig = payloadSig(value);
  if (lastWrittenSig.get(name) === sig) return Promise.resolve();
  lastWrittenSig.set(name, sig);
  if (!hasIdb()) {
    try { localStorage.setItem(name, value); } catch { /* quota */ }
    return Promise.resolve();
  }
  return idbSet(name, value).catch(() => {
    try { localStorage.setItem(name, value); } catch { /* quota */ }
  });
}

function flushAllPending(): void {
  for (const key of [...pendingValues.keys()]) {
    void flushKey(key);
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', flushAllPending);
  window.addEventListener('pagehide', flushAllPending);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) flushAllPending();
  });
}

const read = async (name: string): Promise<string | null> => {
  if (!hasIdb()) {
    try { return localStorage.getItem(name); } catch { return null; }
  }
  try {
    const fromIdb = await idbGet(name);
    if (fromIdb !== null) return fromIdb;
    // One-time migration from legacy localStorage.
    const legacy = typeof localStorage !== 'undefined' ? localStorage.getItem(name) : null;
    if (legacy !== null) {
      await idbSet(name, legacy).catch(() => {});
      try { localStorage.removeItem(name); } catch { /* ignore */ }
      return legacy;
    }
    return null;
  } catch {
    try { return localStorage.getItem(name); } catch { return null; }
  }
};

/**
 * Zustand PersistStorage backed by IndexedDB, with a one-time migration from localStorage,
 * coalesced debounced writes, and a fallback when IndexedDB is unavailable. What is stored
 * is the same JSON text as before.
 */
export const idbStorage = <S>(): PersistStorage<S> => ({
  getItem: async (name) => {
    if (pendingValues.has(name)) return pendingValues.get(name) as StorageValue<S>;
    const text = await read(name);
    return text === null ? null : (JSON.parse(text) as StorageValue<S>);
  },
  setItem: (name, value) => {
    pendingValues.set(name, value);
    const prev = pendingTimers.get(name);
    if (prev !== undefined) clearTimeout(prev);
    pendingTimers.set(
      name,
      setTimeout(() => {
        void flushKey(name);
      }, WRITE_DEBOUNCE_MS),
    );
  },
  removeItem: async (name) => {
    const prev = pendingTimers.get(name);
    if (prev !== undefined) {
      clearTimeout(prev);
      pendingTimers.delete(name);
    }
    pendingValues.delete(name);
    lastWrittenSig.delete(name);
    if (hasIdb()) {
      try { await idbDel(name); } catch { /* ignore */ }
    }
    try { localStorage.removeItem(name); } catch { /* ignore */ }
  },
});
