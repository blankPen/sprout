/**
 * Tiny key-value store on IndexedDB. It is the offline cache for everything
 * the app keeps on this device: family libraries, sync metadata, device keys.
 * Falls back to an in-memory map when IndexedDB is unavailable (private mode,
 * old browser), so the app still works for the current session.
 */

const DB_NAME = 'sprout';
const DB_VERSION = 1;
const STORE = 'kv';

const memory = new Map<string, unknown>();
let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') {
        resolve(null);
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function tx<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  return openDb().then(
    (db) =>
      new Promise<T | null>((resolve) => {
        if (!db) {
          resolve(null);
          return;
        }
        try {
          const t = db.transaction(STORE, mode);
          const req = fn(t.objectStore(STORE));
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      }),
  );
}

export async function kvGet<T>(key: string): Promise<T | undefined> {
  const db = await openDb();
  if (!db) return memory.get(key) as T | undefined;
  const value = await tx<T>('readonly', (s) => s.get(key) as IDBRequest<T>);
  return value === null ? undefined : value;
}

export async function kvSet(key: string, value: unknown): Promise<boolean> {
  const db = await openDb();
  if (!db) {
    memory.set(key, value);
    return true;
  }
  try {
    await new Promise<void>((resolve, reject) => {
      const t = db.transaction(STORE, 'readwrite');
      t.objectStore(STORE).put(value, key);
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
    return true;
  } catch {
    memory.set(key, value);
    return false;
  }
}

export async function kvDel(key: string): Promise<void> {
  const db = await openDb();
  if (!db) {
    memory.delete(key);
    return;
  }
  await tx('readwrite', (s) => s.delete(key));
}

export async function kvKeys(prefix = ''): Promise<string[]> {
  const db = await openDb();
  if (!db) return [...memory.keys()].filter((k) => k.startsWith(prefix));
  const keys = await tx<IDBValidKey[]>('readonly', (s) => s.getAllKeys());
  return (keys ?? []).map(String).filter((k) => k.startsWith(prefix));
}

/** Removes every key from the store (in-memory fallback included). Resolves true when storage is empty afterwards. */
export async function kvClear(): Promise<boolean> {
  memory.clear();
  const db = await openDb();
  if (!db) return true;
  try {
    await new Promise<void>((resolve, reject) => {
      const t = db.transaction(STORE, 'readwrite');
      t.objectStore(STORE).clear();
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
    return true;
  } catch {
    return false;
  }
}

/** Test helper: drop the in-memory fallback and cached connection. */
export function resetIdbForTests(): void {
  memory.clear();
  dbPromise = null;
}
