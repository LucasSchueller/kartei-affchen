export interface FetchLimits {
  /** Until the answer starts. Covers the upload of the request body. */
  headersMs?: number;
  /** For the whole exchange including the answer body. */
  totalMs?: number;
  /** Longest pause between two pieces of the answer body: slow is fine, stuck is not. */
  idleMs?: number;
}

/** Passes the body on and calls `giveUp` when nothing arrives for `ms`. */
function watchBody(res: Response, ms: number, giveUp: () => void, done: () => void): Response {
  // Nobody reads the body of an error, so there is nothing to wait for.
  if (!res.body || !res.ok) {
    done();
    return res;
  }
  const reader = res.body.getReader();
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const timer = setTimeout(giveUp, ms);
      try {
        const next = await reader.read();
        if (next.done) {
          done();
          controller.close();
        } else controller.enqueue(next.value);
      } catch (e) {
        done();
        controller.error(e);
      } finally {
        clearTimeout(timer);
      }
    },
    cancel(reason) {
      done();
      return reader.cancel(reason);
    },
  });
  return new Response(body, {
    status: res.status,
    statusText: res.statusText,
    headers: res.headers,
  });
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
    const release = (): void => outer?.removeEventListener('abort', follow);
    const total =
      limits.totalMs === undefined
        ? undefined
        : setTimeout(() => {
            release();
            ctl.abort();
          }, limits.totalMs);
    const headers =
      limits.headersMs === undefined ? undefined : setTimeout(() => ctl.abort(), limits.headersMs);
    try {
      // The total timer keeps running: the caller still has to read the body.
      const res = await fetchFn(input, { ...init, signal: ctl.signal });
      return limits.idleMs === undefined
        ? res
        : watchBody(res, limits.idleMs, () => ctl.abort(), release);
    } catch (e) {
      clearTimeout(total);
      release();
      throw e;
    } finally {
      clearTimeout(headers);
    }
  };
}
