/** Whether something failed that no view could show (App displays a dismissible hint). */
let failed = false;
const listeners = new Set<() => void>();

function set(next: boolean): void {
  if (failed === next) return;
  failed = next;
  for (const l of [...listeners]) l();
}

export const backgroundError = {
  raise: (): void => set(true),
  dismiss: (): void => set(false),
  get: (): boolean => failed,
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
};
