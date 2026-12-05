import type { AccountState } from './context';
import { readAccountsKnown } from './storage';

/**
 * True while there is nothing to offer: the server has no accounts (or has not been seen
 * with accounts yet while unreachable). Then no account entry is shown at all.
 */
export function accountsHidden(state: AccountState): boolean {
  return state.status === 'signedOut' && state.server === null && !readAccountsKnown();
}
