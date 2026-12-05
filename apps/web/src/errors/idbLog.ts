import type { LogEntry, LogSink } from '@kartei/log';

const STORE = 'logs';

export interface LogMirror extends LogSink {
  /** Opens the existing database (never creates it), flushes `pending`, then mirrors writes. */
  attach(pending: readonly LogEntry[]): Promise<void>;
  /** Stored entries, oldest first; empty if the mirror is not attached. */
  readAll(): Promise<LogEntry[]>;
  /** Dexie schema version of the database, or null while not attached. */
  dbVersion(): number | null;
  /** Number of failed mirror writes (the mirror never throws and never logs itself). */
  failures(): number;
}

function wrap<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error ?? new Error('indexeddb request failed'));
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('indexeddb transaction aborted'));
    tx.onerror = () => reject(tx.error ?? new Error('indexeddb transaction failed'));
  });
}

/** Opens without a version, so a missing database is never created (the upgrade is aborted). */
function openExisting(idb: IDBFactory, name: string): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    let req: IDBOpenDBRequest;
    try {
      req = idb.open(name);
    } catch {
      resolve(null);
      return;
    }
    req.onupgradeneeded = () => req.transaction?.abort();
    req.onerror = () => {
      resolve(null);
    };
    req.onsuccess = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.close();
        resolve(null);
        return;
      }
      // another tab upgrades: step aside, mirroring stops (the in-memory ring buffer remains)
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

/**
 * Mirror of the log ring buffer in the Dexie table `logs` (ADR 0009 section 4), written with
 * plain IndexedDB so the web app needs no second Dexie instance. Keeps the newest `capacity`
 * entries; the report after a reload still contains the history before a crash.
 */
export function createLogMirror(
  o: { name?: string; idb?: IDBFactory | undefined; capacity?: number } = {},
): LogMirror {
  const name = o.name ?? 'kartei-affchen';
  const capacity = o.capacity ?? 200;
  let db: IDBDatabase | null = null;
  let failed = 0;
  let sinceTrim = 0;
  let opening = false;
  // entries written while the database is being opened; flushed after the pending ones
  let buffered: LogEntry[] = [];
  let queue: Promise<void> = Promise.resolve();

  const enqueue = (job: (conn: IDBDatabase) => Promise<void>): Promise<void> => {
    queue = queue
      .then(async () => {
        if (db) await job(db);
      })
      // a failing mirror must never break the app or log itself: only count
      .then(undefined, () => {
        failed += 1;
      });
    return queue;
  };

  const trim = async (conn: IDBDatabase): Promise<void> => {
    const tx = conn.transaction(STORE, 'readwrite');
    const os = tx.objectStore(STORE);
    const excess = (await wrap(os.count())) - capacity;
    if (excess > 0) {
      const keys = await wrap(os.getAllKeys(undefined, excess));
      for (const key of keys) os.delete(key);
    }
    await done(tx);
  };

  const add = async (conn: IDBDatabase, entries: readonly LogEntry[]): Promise<void> => {
    if (entries.length === 0) return;
    const tx = conn.transaction(STORE, 'readwrite');
    const os = tx.objectStore(STORE);
    for (const e of entries) os.add({ ...e });
    await done(tx);
    sinceTrim += entries.length;
    if (sinceTrim >= 50) {
      sinceTrim = 0;
      await trim(conn);
    }
  };

  return {
    write(e) {
      if (db) void enqueue((conn) => add(conn, [e]));
      else if (opening) {
        buffered.push(e);
        if (buffered.length > capacity) buffered = buffered.slice(-capacity);
      }
    },
    async attach(pending) {
      const idb = o.idb ?? (typeof indexedDB === 'undefined' ? undefined : indexedDB);
      if (!idb || db || opening) return;
      opening = true;
      const conn = await openExisting(idb, name);
      opening = false;
      if (!conn) {
        buffered = [];
        return;
      }
      db = conn;
      const early = buffered;
      buffered = [];
      await enqueue(async (c) => {
        await trim(c);
        await add(c, [...pending, ...early]);
        await trim(c);
      });
    },
    async readAll() {
      await queue;
      const conn = db;
      if (!conn) return [];
      try {
        const rows = await wrap(conn.transaction(STORE).objectStore(STORE).getAll());
        return (rows as (LogEntry & { seq?: number })[]).map((row) => {
          const entry = { ...row };
          delete entry.seq;
          return entry;
        });
      } catch (err) {
        failed += 1;
        throw err;
      }
    },
    dbVersion: () => (db ? Math.round(db.version / 10) : null),
    failures: () => failed,
  };
}
