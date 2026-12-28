const DB_NAME = "unioffice-projects";
const STORE_NAME = "projects";

// Preserve invocation order for writes to the same project in this tab. IndexedDB
// serializes transactions, but opening several connections asynchronously first
// can otherwise allow an older debounced autosave to be queued after a newer one.
const pendingWrites = new Map<string, Promise<unknown>>();

function enqueueProjectWrite<T>(key: string, operation: () => Promise<T>): Promise<T> {
  const previous = pendingWrites.get(key) ?? Promise.resolve();
  const current = previous.catch(() => undefined).then(operation);
  pendingWrites.set(key, current);
  const cleanup = () => { if (pendingWrites.get(key) === current) pendingWrites.delete(key); };
  void current.then(cleanup, cleanup);
  return current;
}

function openProjectDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    let settled = false;
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => {
      const db = request.result;
      if (settled) {
        db.close();
        return;
      }
      settled = true;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => {
      if (settled) return;
      settled = true;
      reject(request.error || new Error("Не удалось открыть хранилище проектов."));
    };
    request.onblocked = () => {
      if (settled) return;
      settled = true;
      reject(new Error("Хранилище занято другой вкладкой. Закройте старую вкладку UniOffice и повторите."));
    };
  });
}

async function writeLocalProject(key: string, value: unknown): Promise<void> {
  const db = await openProjectDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error("Не удалось сохранить проект."));
      tx.onabort = () => reject(tx.error || new Error("Сохранение проекта отменено."));
    });
  } finally {
    db.close();
  }
}

export function saveLocalProject(key: string, value: unknown): Promise<void> {
  return enqueueProjectWrite(key, () => writeLocalProject(key, value));
}

/** Atomically reads, transforms and writes one record inside a single IndexedDB transaction. */
export async function updateLocalProject<T>(
  key: string,
  update: (current: T | null) => T
): Promise<T> {
  return enqueueProjectWrite(key, async () => {
    const db = await openProjectDb();
    try {
      return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const request = store.get(key);
      let nextValue: T;
      request.onsuccess = () => {
        try {
          nextValue = update((request.result as T | undefined) ?? null);
          store.put(nextValue, key);
        } catch (error) {
          try { tx.abort(); } catch { /* transaction may already be inactive */ }
          reject(error instanceof Error ? error : new Error("Не удалось обновить запись."));
        }
      };
      request.onerror = () => reject(request.error || new Error("Не удалось прочитать запись для обновления."));
      tx.oncomplete = () => resolve(nextValue!);
      tx.onerror = () => reject(tx.error || new Error("Не удалось обновить запись."));
      tx.onabort = () => reject(tx.error || new Error("Обновление записи отменено."));
      });
    } finally {
      db.close();
    }
  });
}

export async function loadLocalProject<T>(key: string): Promise<T | null> {
  return enqueueProjectWrite(key, async () => {
    const db = await openProjectDb();
    try {
      return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const request = tx.objectStore(STORE_NAME).get(key);
      request.onsuccess = () => resolve((request.result as T | undefined) ?? null);
      request.onerror = () => reject(request.error || new Error("Не удалось открыть автосохранение."));
      tx.onabort = () => reject(tx.error || new Error("Чтение хранилища отменено."));
    });
  } finally {
    db.close();
  }
}
/** Atomically reads and removes one record, optionally only when it matches a predicate. */
export async function takeLocalProject<T>(
  key: string,
  predicate: (value: T | null) => boolean = value => value !== null
): Promise<T | null> {
  const db = await openProjectDb();
  try {
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const request = store.get(key);
      let taken: T | null = null;
      request.onsuccess = () => {
        const current = (request.result as T | undefined) ?? null;
        try {
          if (predicate(current)) {
            taken = current;
            store.delete(key);
          }
        } catch (error) {
          try { tx.abort(); } catch { /* transaction may already be inactive */ }
          reject(error instanceof Error ? error : new Error("Не удалось проверить запись."));
        }
      };
      request.onerror = () => reject(request.error || new Error("Не удалось прочитать запись для передачи."));
      tx.oncomplete = () => resolve(taken);
      tx.onerror = () => reject(tx.error || new Error("Не удалось завершить передачу записи."));
      tx.onabort = () => reject(tx.error || new Error("Передача записи отменена."));
      });
    } finally {
      db.close();
    }
  });
}
