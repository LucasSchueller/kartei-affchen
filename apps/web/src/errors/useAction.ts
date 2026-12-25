import { useCallback, useState } from 'react';
import { toKarteiError, type KarteiError } from '@kartei/core';
import { logActionError } from './logAction';

export interface Action {
  /** The last failure, for {@link ActionErrorNotice}; `null` while all is well. */
  error: KarteiError | null;
  /** Runs a user action. Logs and keeps a failure; answers whether it worked. Never rejects. */
  run: (action: () => Promise<unknown>) => Promise<boolean>;
  clear: () => void;
}

/**
 * One way to run writes behind buttons (ADR 0009): the failure is logged with its area and shown
 * with its reason. Close dialogs and empty inputs only when `run` answered `true`.
 */
export function useAction(area: string): Action {
  const [error, setError] = useState<KarteiError | null>(null);
  const run = useCallback(
    async (action: () => Promise<unknown>): Promise<boolean> => {
      setError(null);
      try {
        await action();
        return true;
      } catch (err) {
        logActionError(area, err);
        setError(toKarteiError(err));
        return false;
      }
    },
    [area],
  );
  const clear = useCallback(() => setError(null), []);
  return { error, run, clear };
}
