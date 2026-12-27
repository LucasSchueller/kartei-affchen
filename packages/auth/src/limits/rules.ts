export interface LimitRule {
  name: string;
  limit: number;
  windowSeconds: number;
}

export type LimitResult = { allowed: true } | { allowed: false; retryAfterSeconds: number };

/** Fixed-window limits, ADR 0012 section 4. */
export const RULES = {
  signInIp: { name: 'sign_in_ip', limit: 20, windowSeconds: 600 },
  registerIp: { name: 'register_ip', limit: 10, windowSeconds: 3600 },
  forgotIp: { name: 'forgot_ip', limit: 5, windowSeconds: 3600 },
  forgotAccount: { name: 'forgot_account', limit: 3, windowSeconds: 3600 },
  passkeyOptionsIp: { name: 'passkey_options_ip', limit: 30, windowSeconds: 60 },
  googleStartIp: { name: 'google_start_ip', limit: 10, windowSeconds: 60 },
  appLoginIp: { name: 'app_login_ip', limit: 20, windowSeconds: 600 },
  authIp: { name: 'auth_ip', limit: 120, windowSeconds: 60 },
  /** Status reads every app start makes (`GET /me`, `GET /meta`); cheap and not guessable. */
  authReadIp: { name: 'auth_read_ip', limit: 600, windowSeconds: 60 },
  /**
   * Connector (ADR 0029 section 5). Everyone using Claude shares its few addresses, so the limits
   * per IP only stop floods; the real limit is per user.
   */
  connectorTokenIp: { name: 'connector_token_ip', limit: 300, windowSeconds: 60 },
  connectorBadTokenIp: { name: 'connector_bad_token_ip', limit: 60, windowSeconds: 60 },
  connectorUser: { name: 'connector_user', limit: 120, windowSeconds: 60 },
  /** The app's own pages for connections and proposals. */
  connectorAppUser: { name: 'connector_app_user', limit: 120, windowSeconds: 60 },
  connectorProposalUser: { name: 'connector_proposal_user', limit: 30, windowSeconds: 3600 },
} as const satisfies Record<string, LimitRule>;
