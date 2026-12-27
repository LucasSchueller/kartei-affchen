import type { ApiResult } from '../account/api';
import { SYNC_ACCOUNT_HEADER } from '@kartei/sync-protocol';

/** Rights of a connection (`CONNECTOR_SCOPES` on the server). */
export const RIGHTS = ['cards:read', 'cards:propose'] as const;
export type Right = (typeof RIGHTS)[number];

export interface ConnectionView {
  id: string;
  name: string;
  scopes: Right[];
  createdAt: string;
  lastUsedAt: string | null;
}

export type ProposalStatus = 'open' | 'accepted' | 'rejected';

export interface ProposalSummary {
  id: string;
  title: string;
  status: ProposalStatus;
  noteCount: number;
  acceptedCount: number | null;
  createdAt: string;
  decidedAt: string | null;
}

export type ConnectParams = Record<string, string>;

export interface ConnectRequestView {
  client: { name: string; host: string };
  scopes: Right[];
  /** Address that tells Claude the person said no. */
  deniedTo: string;
}

export type ApiCall = <T>(
  method: string,
  path: string,
  options?: { body?: unknown; expectJson?: boolean; headers?: Record<string, string> },
) => Promise<ApiResult<T>>;

/** `/api/connector/*` (ADR 0026, docs/konnektor.md). */
export interface ConnectorApi {
  connections(): Promise<ApiResult<{ url: string; connections: ConnectionView[] }>>;
  disconnect(id: string): Promise<ApiResult<null>>;
  /** Checks the request Claude sent the person with. */
  check(accountId: string, params: ConnectParams): Promise<ApiResult<ConnectRequestView>>;
  approve(
    accountId: string,
    params: ConnectParams,
    scopes: readonly Right[],
  ): Promise<ApiResult<{ redirectTo: string }>>;
  proposals(accountId: string): Promise<ApiResult<{ proposals: ProposalSummary[] }>>;
  /** `payload` is checked with `ProposalPayloadSchema` before use. */
  proposal(
    accountId: string,
    id: string,
  ): Promise<ApiResult<ProposalSummary & { payload: unknown }>>;
  decide(
    accountId: string,
    id: string,
    decision: { status: 'accepted' | 'rejected'; acceptedCount: number },
  ): Promise<ApiResult<null>>;
}

const BASE = '/api/connector';

export function createConnectorApi(call: ApiCall): ConnectorApi {
  // The cookie may switch to another account while a tab is open, so the server compares.
  const account = (id: string) => ({ headers: { [SYNC_ACCOUNT_HEADER]: id } });
  const proposal = (id: string) => `${BASE}/proposals/${encodeURIComponent(id)}`;
  return {
    connections: () => call('GET', `${BASE}/connections`, { expectJson: true }),
    disconnect: (id) => call('DELETE', `${BASE}/connections/${encodeURIComponent(id)}`),
    check: (accountId, params) =>
      call('POST', `${BASE}/authorize/check`, {
        body: params,
        expectJson: true,
        ...account(accountId),
      }),
    approve: (accountId, params, scopes) =>
      call('POST', `${BASE}/authorize`, {
        body: { params, scopes },
        expectJson: true,
        ...account(accountId),
      }),
    proposals: (accountId) =>
      call('GET', `${BASE}/proposals`, { expectJson: true, ...account(accountId) }),
    proposal: (accountId, id) =>
      call('GET', proposal(id), { expectJson: true, ...account(accountId) }),
    decide: (accountId, id, decision) =>
      call('POST', `${proposal(id)}/decision`, { body: decision, ...account(accountId) }),
  };
}
