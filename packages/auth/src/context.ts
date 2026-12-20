import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Set around `auth.api.signUpEmail` when an account may be created (ADR 0012 section 5).
 * The gatekeeper hook in `better-auth.ts` refuses new users in `invite` mode without it.
 */
export interface InvitationContext {
  invitationId: string;
  email: string;
}
export const invitationContext = new AsyncLocalStorage<InvitationContext>();

/**
 * Set around the Google callback (ADR 0020 section 3). Inside it a new account needs the
 * invitation of `invitation` (same address, address verified by Google), whatever the registration
 * mode is. `claimedId` and `userId` let the callback undo the claim if no account was created.
 */
export interface OAuthCallbackContext {
  invitation: InvitationContext | null;
  claimedId: string | null;
  userId: string | null;
  /** User row created in this callback, whose account row is still to follow. */
  pendingUserId?: string | null;
  /** True once this callback created the account (no "Google linked" mail then). */
  registered: boolean;
}
export const oauthCallbackContext = new AsyncLocalStorage<OAuthCallbackContext>();

/** Set around a password reset request to catch the link instead of sending it. */
export interface LinkSink {
  link: string | null;
}
export const linkSink = new AsyncLocalStorage<LinkSink>();
