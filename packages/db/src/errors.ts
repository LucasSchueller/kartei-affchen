/** Node socket errors and Postgres states that mean "not reachable right now", not "bad request". */
const UNAVAILABLE = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'EPIPE',
  'ETIMEDOUT',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ENOTFOUND',
  'EAI_AGAIN',
  '53300', // too_many_connections
  '57P01', // admin_shutdown
  '57P02', // crash_shutdown
  '57P03', // cannot_connect_now
]);

/** Failures `pg` reports with a plain message and no code. */
const UNAVAILABLE_MESSAGE =
  /^(Connection terminated|timeout exceeded when trying to connect|Client has encountered a connection error)/;

function* chain(err: unknown): Generator<Error> {
  let cur: unknown = err;
  for (let i = 0; i < 6 && cur instanceof Error; i++) {
    yield cur;
    // `connect` to a name with several addresses fails with an AggregateError
    cur = cur.cause ?? (cur instanceof AggregateError ? (cur.errors[0] as unknown) : undefined);
  }
}

/** First `code` in the error or its causes (Drizzle wraps the `pg` error). Codes hold no data. */
export function dbErrorCode(err: unknown): string | undefined {
  for (const e of chain(err)) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === 'string') return code;
  }
  return undefined;
}

/** True when the database is down, restarting or out of connections: trying again later helps. */
export function isDbUnavailable(err: unknown): boolean {
  for (const e of chain(err)) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === 'string' && (UNAVAILABLE.has(code) || code.startsWith('08'))) return true;
    if (UNAVAILABLE_MESSAGE.test(e.message)) return true;
  }
  return false;
}
