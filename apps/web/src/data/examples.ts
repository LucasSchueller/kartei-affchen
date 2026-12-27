import { serverFetch } from '../platform/serverFetch';
import { useEffect, useState } from 'react';
import { z } from 'zod';
import { useAccount } from '../account/useAccount';

const listSchema = z.object({
  examples: z.array(z.object({ file: z.string(), name: z.string(), size: z.number() })),
});

export type Example = z.infer<typeof listSchema>['examples'][number];

const TIMEOUT_MS = 30_000;
const NONE: readonly Example[] = [];

/** Downloads the package; the import dialog treats it like a file the user picked. */
export async function loadExample(example: Example): Promise<File> {
  const response = await serverFetch(`/api/examples/${encodeURIComponent(example.file)}`, {
    credentials: 'same-origin',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`example deck: HTTP ${response.status}`);
  return new File([await response.blob()], example.file);
}

/**
 * Example decks the server offers to signed-in users (ADR 0025). An extra: signed out, offline or
 * on a server without examples the list is simply empty.
 */
export function useExamples(): readonly Example[] {
  const { state } = useAccount();
  const userId = state.status === 'signedIn' && !state.offline ? state.user.id : null;
  const [found, setFound] = useState<{ userId: string; examples: readonly Example[] } | null>(null);
  useEffect(() => {
    if (userId === null) return;
    const ctl = new AbortController();
    serverFetch('/api/examples', { credentials: 'same-origin', signal: ctl.signal })
      .then(async (r) => (r.ok ? listSchema.parse(await r.json()).examples : NONE))
      .then(
        (examples) => {
          if (!ctl.signal.aborted) setFound({ userId, examples });
        },
        () => undefined, // offline or an older server: nothing to offer
      );
    return () => ctl.abort();
  }, [userId]);
  return found !== null && found.userId === userId ? found.examples : NONE;
}
