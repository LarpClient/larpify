import type { StateStorage } from 'zustand/middleware';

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

/**
 * Zustand StateStorage backed by IndexedDB with transparent one-time migration
 * from localStorage and graceful fallback when IndexedDB is unavailable.
 */
export const idbStorage: StateStorage = {
  getItem: async (name) => {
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
  },
  setItem: async (name, value) => {
    if (!hasIdb()) {
      try { localStorage.setItem(name, value); } catch { /* quota */ }
      return;
    }
    try {
      await idbSet(name, value);
    } catch {
      try { localStorage.setItem(name, value); } catch { /* quota */ }
    }
  },
  removeItem: async (name) => {
    if (hasIdb()) {
      try { await idbDel(name); } catch { /* ignore */ }
    }
    try { localStorage.removeItem(name); } catch { /* ignore */ }
  },
};
