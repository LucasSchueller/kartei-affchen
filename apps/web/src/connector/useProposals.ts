import { useCallback, useEffect, useState } from 'react';
import type { ApiResult } from '../account/api';
import { useAccountContext } from '../account/useAccount';
import type { ProposalSummary } from './api';

/**
 * Proposals of the signed-in account, asked again whenever the account state was checked (start,
 * back online, tab visible). Null while nothing is known; `failure` tells the page why.
 */
export function useProposals(): {
  proposals: ProposalSummary[] | null;
  failure: Extract<ApiResult<unknown>, { ok: false }> | null;
} {
  const { state, api } = useAccountContext();
  const accountId = state.status === 'signedIn' ? state.user.id : null;
  const checkedAt = state.status === 'signedIn' ? state.checkedAt : null;
  const offline = state.status === 'signedIn' && state.offline;
  const off = state.status === 'signedIn' && state.server?.connector === false;
  const [result, setResult] = useState<{
    accountId: string;
    answer: ApiResult<{ proposals: ProposalSummary[] }>;
  } | null>(null);

  const load = useCallback(
    async (id: string) => ({ accountId: id, answer: await api.connector.proposals(id) }),
    [api],
  );
  useEffect(() => {
    if (accountId === null || offline || off) return;
    let live = true;
    void load(accountId).then((r) => {
      if (live) setResult(r);
    });
    return () => {
      live = false;
    };
  }, [accountId, checkedAt, offline, off, load]);

  if (offline) return { proposals: null, failure: { ok: false, kind: 'network' } };
  if (result === null || result.accountId !== accountId) return { proposals: null, failure: null };
  const { answer } = result;
  return answer.ok
    ? { proposals: answer.data.proposals, failure: null }
    : { proposals: null, failure: answer };
}
