import { useContext } from 'react';
import { AccountContext, type AccountContextValue, type AccountState } from './context';

/** Account state plus the two actions views need; the learning UI never depends on it. */
export function useAccount(): {
  state: AccountState;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
} {
  const { state, refresh, signOut } = useContext(AccountContext);
  return { state, refresh, signOut };
}

/** Full context for the account forms (API client and `adopt`). */
export function useAccountContext(): AccountContextValue {
  return useContext(AccountContext);
}
