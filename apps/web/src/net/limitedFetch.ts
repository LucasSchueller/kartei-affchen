export interface FetchLimits {
  /** Until the answer starts. Covers the upload of the request body. */
  headersMs?: number;
  /** For the whole exchange including the answer body. */
  totalMs: number;
}

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

/**
 * `fetch` that gives up. A connection that hangs without closing (dead Wi-Fi, a proxy that
 * swallows packets) would otherwise keep its caller waiting forever. The request then rejects
 * like a network failure; `init.signal` still aborts it earlier.
 */
export function limitedFetch(
  limits: FetchLimits,
  fetchFn: FetchLike = (input, init) => fetch(input, init),
): FetchLike {
  return async (input, init = {}) => {
    const ctl = new AbortController();
    const outer = init.signal;
    const follow = (): void => ctl.abort(outer?.reason);
    if (outer?.aborted) follow();
    else outer?.addEventListener('abort', follow, { once: true });
    const total = setTimeout(() => {
      outer?.removeEventListener('abort', follow);
      ctl.abort();
    }, limits.totalMs);
    const headers =
      limits.headersMs === undefined ? undefined : setTimeout(() => ctl.abort(), limits.headersMs);
    try {
      // The total timer keeps running: the caller still has to read the body.
      return await fetchFn(input, { ...init, signal: ctl.signal });
    } catch (e) {
      clearTimeout(total);
      outer?.removeEventListener('abort', follow);
      throw e;
    } finally {
      clearTimeout(headers);
    }
  };
}
