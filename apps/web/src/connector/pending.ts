import { logger } from '../errors/logger';
import type { ConnectParams } from './api';

const KEY = 'kartei.connect';
/** Long enough to sign in first, short enough not to surprise anyone later. */
const MAX_AGE_MS = 10 * 60_000;
export const CONNECT_PATH = '/verbinden';

interface Pending {
  at: number;
  params: ConnectParams;
}

/** Copy in memory for browsers that block storage; a sign-in without Google survives with it. */
let memory: Pending | null = null;

function read(): Pending | null {
  let found = memory;
  try {
    const raw = sessionStorage.getItem(KEY);
    if (raw !== null) found = JSON.parse(raw) as Pending;
  } catch (err) {
    logger.warn('connect request not readable', { err });
  }
  if (found === null || typeof found.at !== 'number') return null;
  return Date.now() - found.at > MAX_AGE_MS ? null : found;
}

/**
 * Keeps the request Claude opened `/verbinden` with (OAuth parameters) for this tab, so it is
 * still there after signing in, and takes it out of the address bar.
 */
export function captureConnectRequest(
  location: Pick<Location, 'pathname' | 'search'>,
  history: Pick<History, 'replaceState' | 'state'>,
): void {
  if (location.pathname !== CONNECT_PATH || location.search === '') return;
  // Google's round trip may come back with `?error=`; that is not a new request.
  const params = new URLSearchParams(location.search);
  if (!params.has('client_id')) return;
  memory = { at: Date.now(), params: Object.fromEntries(params) };
  try {
    sessionStorage.setItem(KEY, JSON.stringify(memory));
  } catch (err) {
    logger.warn('connect request not saved', { err });
  }
  history.replaceState(history.state, '', CONNECT_PATH);
}

export const connectRequest = (): ConnectParams | null => read()?.params ?? null;
export const hasConnectRequest = (): boolean => read() !== null;

export function clearConnectRequest(): void {
  memory = null;
  try {
    sessionStorage.removeItem(KEY);
  } catch (err) {
    logger.warn('connect request not removed', { err });
  }
}
