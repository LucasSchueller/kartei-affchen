import { logger } from '../errors/logger';

const KEY = 'session';

/** Where the session token of the packaged app survives a restart. */
export interface TokenVault {
  read(): Promise<string | null>;
  write(token: string | null): Promise<void>;
}

/** Session token of the packaged app (ADR 0028): in memory for requests, in the vault for later. */
export interface AppSession {
  current(): string | null;
  /** `usedToken` is the token of the request that brought `next` (`null`: the session ended). */
  replace(usedToken: string | null, next: string | null): void;
}

export function createAppSession(initial: string | null, vault: TokenVault): AppSession {
  let token = initial;
  let writing: Promise<void> = Promise.resolve();
  return {
    current: () => token,
    replace(usedToken, next) {
      // A slow answer to an older session must not bring that session back or end the new one.
      if (usedToken !== token || next === token) return;
      token = next;
      writing = writing
        .then(() => vault.write(next))
        // The session still works until the app restarts; then the person signs in again.
        .catch((e: unknown) => logger.warn('storing the session failed', { err: e }));
    },
  };
}

/** Android Keystore or iOS keychain. */
export async function openSecureVault(): Promise<TokenVault> {
  const { SecureStorage } = await import('@aparajita/capacitor-secure-storage');
  return {
    read: async () => {
      const value = await SecureStorage.get(KEY);
      return typeof value === 'string' ? value : null;
    },
    write: async (token) => {
      if (token === null) await SecureStorage.remove(KEY);
      else await SecureStorage.set(KEY, token);
    },
  };
}
