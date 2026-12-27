import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createAuthApi, isOutage, type AuthUser, type FetchLike } from './api';
import { AccountContext, type AccountState } from './context';
import { clearCopy, markAccountsKnown, readAccountsKnown, readCopy, writeCopy } from './storage';

/**
 * Holds the account state. The server is asked at start, when the network returns and when the
 * tab becomes visible. A network failure never signs anyone out and never touches local data.
 */
export function AccountProvider({
  children,
  fetchFn,
}: {
  children: ReactNode;
  fetchFn?: FetchLike;
}) {
  const api = useMemo(() => createAuthApi(fetchFn), [fetchFn]);
  const [state, setState] = useState<AccountState>({ status: 'unknown' });
  const generation = useRef(0);

  const refresh = useCallback(async () => {
    const mine = ++generation.current;
    // Servers without accounts (before K5) are not asked for /api/auth/me at all: it would 404.
    if (!readAccountsKnown()) {
      const probe = await api.health();
      if (mine !== generation.current) return;
      const noAccounts = probe.ok
        ? probe.data.accounts !== true
        : probe.kind === 'http' && !isOutage(probe);
      if (noAccounts) {
        clearCopy();
        setState({ status: 'signedOut', server: null, reason: 'unconfigured' });
        return;
      }
    }
    const result = await api.me();
    if (mine !== generation.current) return; // a newer check or a sign-in/out won
    const copy = readCopy();
    if (result.ok) {
      markAccountsKnown();
      const { user, server } = result.data;
      if (user) {
        const checkedAt = new Date().toISOString();
        writeCopy({ ...user, checkedAt });
        setState({ status: 'signedIn', user, checkedAt, offline: false, server });
      } else {
        clearCopy();
        setState({ status: 'signedOut', server });
      }
    } else if (
      result.kind === 'http' &&
      (result.status === 401 || result.error === 'unauthorized')
    ) {
      clearCopy();
      setState({ status: 'signedOut', server: null });
    } else if (
      result.kind === 'http' &&
      (result.error === 'auth_unconfigured' || result.status === 404) &&
      // Known account: a 200 page (Wi-Fi portal) or a bare 404 (proxy during an update) does not
      // come from our server, so it says nothing about the session.
      !(copy && (result.status === 200 || result.error === 'unknown'))
    ) {
      clearCopy();
      setState({ status: 'signedOut', server: null, reason: 'unconfigured' });
    } else if (copy) {
      // Offline or server trouble: keep showing the last known account, never sign out.
      const { checkedAt, ...user } = copy;
      setState({ status: 'signedIn', user, checkedAt, offline: true });
    } else {
      setState({ status: 'signedOut', server: null, reason: 'offline' });
    }
  }, [api]);

  const signOut = useCallback(async () => {
    generation.current++;
    clearCopy(); // the display copy goes first and always, even if the server cannot be reached
    const result = await api.signOut();
    setState({
      status: 'signedOut',
      server: null,
      ...(result.ok || result.kind === 'http' ? {} : { reason: 'offline' as const }),
    });
    if (result.ok || result.kind === 'http') await refresh();
  }, [api, refresh]);

  const adopt = useCallback((user: AuthUser) => {
    generation.current++;
    const checkedAt = new Date().toISOString();
    writeCopy({ ...user, checkedAt });
    setState({ status: 'signedIn', user, checkedAt, offline: false });
  }, []);

  useEffect(() => {
    void refresh();
    const onOnline = () => void refresh();
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh]);

  const value = useMemo(
    () => ({ state, api, refresh, signOut, adopt }),
    [state, api, refresh, signOut, adopt],
  );
  return <AccountContext.Provider value={value}>{children}</AccountContext.Provider>;
}
