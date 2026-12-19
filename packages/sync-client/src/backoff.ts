export const BACKOFF_BASE_MS = 5_000;
export const BACKOFF_CAP_MS = 15 * 60_000;

/**
 * Full jitter backoff (ADR 0017 section 12): `random() * min(15 min, 5 s * 2^n)` for the n-th
 * consecutive failure (n starts at 0).
 */
export function backoffDelay(failures: number, random: () => number = Math.random): number {
  const n = Math.max(0, Math.min(failures, 30));
  return Math.floor(random() * Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** n));
}
