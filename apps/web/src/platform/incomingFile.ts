/** A file another app handed over ("Teilen" or "Öffnen mit"), until the import page takes it. */
let pending: File | null = null;
const listeners = new Set<() => void>();

export const incomingFile = {
  get(this: void): File | null {
    return pending;
  },
  offer(file: File): void {
    pending = file;
    for (const l of listeners) l();
  },
  clear(): void {
    pending = null;
    for (const l of listeners) l();
  },
  subscribe(this: void, listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
