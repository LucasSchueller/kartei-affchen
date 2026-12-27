export interface Gate {
  /** Runs `job` when a slot is free; `null` if that takes too long or too many wait already. */
  run<T>(key: string, job: () => Promise<T>): Promise<T | null>;
}

interface Waiting {
  key: string;
  start(): void;
}

/**
 * Bounds concurrent work: one job per key at a time and `total` over all keys. Tool calls read
 * whole study histories and hold a database connection, so without it a single user could take
 * the pool and the memory from everybody else (ADR 0026 section 5).
 */
export function createGate(o: { total: number; waitingPerKey: number; waitMs: number }): Gate {
  const running = new Set<string>();
  let waiting: Waiting[] = [];

  const next = (): void => {
    while (running.size < o.total) {
      const free = waiting.find((w) => !running.has(w.key));
      if (!free) return;
      waiting = waiting.filter((w) => w !== free);
      running.add(free.key);
      free.start();
    }
  };

  /** Resolves to true once the key holds a slot. */
  const enter = (key: string): Promise<boolean> => {
    if (waiting.filter((w) => w.key === key).length >= o.waitingPerKey) {
      return Promise.resolve(false);
    }
    return new Promise((resolve) => {
      const entry: Waiting = {
        key,
        start: () => {
          clearTimeout(timer);
          resolve(true);
        },
      };
      const timer = setTimeout(() => {
        waiting = waiting.filter((w) => w !== entry);
        resolve(false);
      }, o.waitMs);
      waiting.push(entry);
      next();
    });
  };

  return {
    async run(key, job) {
      if (!(await enter(key))) return null;
      try {
        return await job();
      } finally {
        running.delete(key);
        next();
      }
    },
  };
}
