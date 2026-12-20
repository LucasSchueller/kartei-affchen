import { createHmac, hkdfSync } from 'node:crypto';

export type KeyPurpose = 'limits' | 'log' | 'oauth';

/** Derives a 32-byte purpose key from AUTH_SECRET (HKDF-SHA256), so one secret serves several HMAC uses. */
export function deriveKey(secret: string, purpose: KeyPurpose): Buffer {
  if (secret.length === 0) throw new Error('deriveKey: secret must not be empty');
  return Buffer.from(hkdfSync('sha256', secret, 'kartei-auth', `kartei-auth/${purpose}`, 32));
}

/** Hex HMAC-SHA256 of a value. */
export function hmacHex(key: Buffer, value: string): string {
  return createHmac('sha256', key).update(value).digest('hex');
}
