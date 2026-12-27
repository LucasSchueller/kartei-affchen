import { createContext } from 'react';
import { createAuthApi, type AuthApi, type AuthUser, type ServerInfo } from './api';

export type AccountState =
  | { status: 'unknown' }
  | {
      status: 'signedOut';
      /** `null` while the server has not answered (offline) or accounts are not set up. */
      server: ServerInfo | null;
      /** Why `server` is `null`. */
      reason?: 'offline' | 'unconfigured';
    }
  | {
      status: 'signedIn';
      user: AuthUser;
      checkedAt: string;
      offline: boolean;
      /** What the server offers; missing until it has answered (offline, right after signing in). */
      server?: ServerInfo;
    };

export interface AccountContextValue {
  state: AccountState;
  api: AuthApi;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
  /** Called by the forms after a successful sign-in or registration (the cookie is already set). */
  adopt: (user: AuthUser) => void;
}

const defaultApi = createAuthApi();

/** Without a provider (isolated views, tests) the account stays `unknown` and nothing is fetched. */
export const AccountContext = createContext<AccountContextValue>({
  state: { status: 'unknown' },
  api: defaultApi,
  refresh: () => Promise.resolve(),
  signOut: () => Promise.resolve(),
  adopt: () => undefined,
});
