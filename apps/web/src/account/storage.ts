import { logger } from '../errors/logger';
import type { AuthUser } from './api';

const KEY = 'kartei.account';

/** Display copy of the sign-in status (ADR 0012 section 9). It never decides on rights. */
export interface AccountCopy extends AuthUser {
  checkedAt: string;
}

export function readCopy(): AccountCopy | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw === null) return null;
    const v = JSON.parse(raw) as Partial<AccountCopy>;
    if (typeof v.id !== 'string' || typeof v.email !== 'string' || typeof v.name !== 'string')
      return null;
    return {
      id: v.id,
      email: v.email,
      name: v.name,
      isAdmin: v.isAdmin === true,
      checkedAt: typeof v.checkedAt === 'string' ? v.checkedAt : '',
    };
  } catch {
    return null; // an unreadable copy counts as absent
  }
}

export function writeCopy(copy: AccountCopy): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(copy));
  } catch (e) {
    // Storage may be full or blocked; the copy is only a convenience.
    logger.warn('account copy not saved', { err: e });
  }
}

/** Removes the copy; the privacy policy promises this on every sign-out. */
export function clearCopy(): void {
  try {
    localStorage.removeItem(KEY);
  } catch (e) {
    logger.warn('account copy not removed', { err: e });
  }
}

const KNOWN_KEY = 'kartei.accountsKnown';

/** True once this server has answered with a valid auth response (no personal data stored). */
export function readAccountsKnown(): boolean {
  try {
    return localStorage.getItem(KNOWN_KEY) === '1';
  } catch (e) {
    logger.warn('accounts flag not readable', { err: e });
    return false;
  }
}

export function markAccountsKnown(): void {
  try {
    localStorage.setItem(KNOWN_KEY, '1');
  } catch (e) {
    logger.warn('accounts flag not saved', { err: e });
  }
}
