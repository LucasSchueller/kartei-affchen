/** Whether the overview of the keyboard shortcuts is open; any part of the app may open it. */
let open = false;
const listeners = new Set<() => void>();

export const shortcutsStore = {
  get: () => open,
  set(next: boolean): void {
    open = next;
    for (const listener of listeners) listener();
  },
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
