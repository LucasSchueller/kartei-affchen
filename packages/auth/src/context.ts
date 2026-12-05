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

/** Set around a password reset request to catch the link instead of sending it. */
export interface LinkSink {
  link: string | null;
}
export const linkSink = new AsyncLocalStorage<LinkSink>();
