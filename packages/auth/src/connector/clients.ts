/** Rights a connection can have (ADR 0026 section 2). */
export const CONNECTOR_SCOPES = ['cards:read', 'cards:propose'] as const;
export type ConnectorScope = (typeof CONNECTOR_SCOPES)[number];

export const isConnectorScope = (s: string): s is ConnectorScope =>
  (CONNECTOR_SCOPES as readonly string[]).includes(s);

export interface ConnectorClient {
  /** URL of the client's metadata document (Client ID Metadata Document). */
  id: string;
  name: string;
  /** Compared exactly, character by character. */
  redirectUris: readonly string[];
}

/**
 * The only clients that may connect. Built in on purpose: the server never fetches a client's
 * metadata document (no outgoing requests to addresses a stranger names) and offers no
 * registration. A further client needs an entry here.
 */
export const CONNECTOR_CLIENTS: readonly ConnectorClient[] = [
  {
    id: 'https://claude.ai/oauth/mcp-oauth-client-metadata',
    name: 'Claude',
    redirectUris: ['https://claude.ai/api/mcp/auth_callback'],
  },
];

export const findClient = (id: string | undefined): ConnectorClient | null =>
  CONNECTOR_CLIENTS.find((c) => c.id === id) ?? null;
