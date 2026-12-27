import { IS_APP } from '../platform/shell';
import type { ApiResult, AuthApi, AuthUser } from './api';

type Failure = Extract<ApiResult<unknown>, { ok: false }>;

/**
 * Outcome of a WebAuthn ceremony: done, stopped by the person or the browser (no error text
 * needed), refused by this browser, or refused by the server.
 */
export type CeremonyResult<T> =
  | { ok: true; data: T }
  | { ok: false; reason: 'cancelled' | 'unsupported' | 'duplicate' | 'browser' }
  | { ok: false; reason: 'server'; failure: Failure };

/** Whether this browser can do passkeys at all (checked without loading the library). */
export function passkeysSupported(): boolean {
  // The packaged app's WebView is not on the server's domain (ADR 0032).
  if (IS_APP) return false;
  return typeof window !== 'undefined' && typeof window.PublicKeyCredential === 'function';
}

/** Whether the browser can offer passkeys inside the e-mail field (Conditional UI). */
export async function conditionalUiAvailable(): Promise<boolean> {
  if (!passkeysSupported()) return false;
  const probe = (
    window.PublicKeyCredential as unknown as {
      isConditionalMediationAvailable?: () => Promise<boolean>;
    }
  ).isConditionalMediationAvailable;
  if (typeof probe !== 'function') return false;
  try {
    return await probe.call(window.PublicKeyCredential);
  } catch {
    return false;
  }
}

// The library is only needed on the account pages: it stays out of the main bundle.
let libraryLoaded = false;
const loadLibrary = async () => {
  const library = await import('@simplewebauthn/browser');
  libraryLoaded = true;
  return library;
};

function mapBrowserError(error: unknown): 'cancelled' | 'duplicate' | 'browser' {
  const name = (error as { name?: unknown } | null)?.name;
  const code = (error as { code?: unknown } | null)?.code;
  if (name === 'AbortError' || name === 'NotAllowedError') return 'cancelled';
  if (code === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED' || name === 'InvalidStateError') {
    return 'duplicate';
  }
  return 'browser';
}

/** Adds a passkey to the signed-in account. `name` empty: the server picks one. */
export async function addPasskey(api: AuthApi, name: string): Promise<CeremonyResult<null>> {
  if (!passkeysSupported()) return { ok: false, reason: 'unsupported' };
  const options = await api.passkeyRegisterOptions();
  if (!options.ok) return { ok: false, reason: 'server', failure: options };
  let response: unknown;
  try {
    const { startRegistration } = await loadLibrary();
    response = await startRegistration({ optionsJSON: options.data as never });
  } catch (error) {
    return { ok: false, reason: mapBrowserError(error) };
  }
  const trimmed = name.trim();
  const verified = await api.passkeyVerifyRegistration(response, trimmed === '' ? null : trimmed);
  return verified.ok
    ? { ok: true, data: null }
    : { ok: false, reason: 'server', failure: verified };
}

/**
 * Signs in with a passkey. `conditional` waits inside the e-mail field's autofill list (the field
 * must carry `autocomplete="... webauthn"`); a later call cancels an earlier waiting one.
 */
export async function signInWithPasskey(
  api: AuthApi,
  conditional: boolean,
): Promise<CeremonyResult<AuthUser>> {
  if (!passkeysSupported()) return { ok: false, reason: 'unsupported' };
  const options = await api.passkeyAuthOptions();
  if (!options.ok) return { ok: false, reason: 'server', failure: options };
  let response: unknown;
  try {
    const { startAuthentication } = await loadLibrary();
    response = await startAuthentication({
      optionsJSON: options.data as never,
      useBrowserAutofill: conditional,
    });
  } catch (error) {
    return { ok: false, reason: mapBrowserError(error) };
  }
  const verified = await api.passkeyVerifyAuthentication(response);
  if (!verified.ok) return { ok: false, reason: 'server', failure: verified };
  // The cookie is set; the account view (with the admin flag) comes from the usual endpoint.
  const me = await api.me();
  if (!me.ok) return { ok: false, reason: 'server', failure: me };
  if (!me.data.user) {
    return {
      ok: false,
      reason: 'server',
      failure: { ok: false, kind: 'http', status: 401, error: 'unauthorized' },
    };
  }
  return { ok: true, data: me.data.user };
}

/** Stops a waiting Conditional UI ceremony (page left, or the person chose another way). */
export async function cancelPasskeyCeremony(): Promise<boolean> {
  if (!libraryLoaded) return false; // nothing was started, nothing to stop
  const { WebAuthnAbortService } = await loadLibrary();
  WebAuthnAbortService.cancelCeremony();
  return true;
}
