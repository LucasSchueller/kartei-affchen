import { serverFetch } from '../platform/serverFetch';
import { useEffect, useState } from 'react';
import { z } from 'zod';
import type { Deck } from '@kartei/core';
import {
  compareReleases,
  installedRelease,
  type InstalledRelease,
  type ReleaseRelation,
} from '@kartei/format';
import { logger } from '../errors/logger';
import { useAccount } from '../account/useAccount';

const listSchema = z.object({
  examples: z.array(
    z.object({
      file: z.string(),
      name: z.string(),
      size: z.number(),
      // which package it is (ADR 0037); missing on an older server or for a damaged file
      packageKey: z.string().optional().catch(undefined),
      rootDeckIds: z.array(z.string()).optional().catch(undefined),
      version: z.string().optional().catch(undefined),
      createdAt: z.string().optional().catch(undefined),
    }),
  ),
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

/** How an example relates to the decks that are here; null if it is not here. */
export function exampleStatus(
  example: Example,
  decks: readonly Deck[],
): { relation: ReleaseRelation; here: InstalledRelease | null } | null {
  const { packageKey: key, rootDeckIds = [] } = example;
  if (key === undefined) return null;
  const here = installedRelease({ key, rootDeckIds }, decks);
  if (here === null) return null;
  if (here === 'unmarked') return { relation: 'unknown', here: null };
  return { relation: compareReleases(example, here), here };
}

const DISMISSED = 'kartei.exampleUpdates';

/** Names a version of an example on this device. */
const versionKey = (e: Example): string => [e.packageKey, e.version, e.createdAt].join('|');

function dismissed(): string[] {
  try {
    const list: unknown = JSON.parse(window.localStorage.getItem(DISMISSED) ?? '[]');
    return Array.isArray(list) ? list.filter((x) => typeof x === 'string') : [];
  } catch (err) {
    logger.warn('dismissed example updates not readable', { err });
    return [];
  }
}

export const isDismissed = (example: Example): boolean => dismissed().includes(versionKey(example));

/** Not mentioned again on the home page until the next version. */
export function dismissUpdate(example: Example): void {
  try {
    const others = dismissed().filter((k) => !k.startsWith(`${example.packageKey ?? ''}|`));
    window.localStorage.setItem(DISMISSED, JSON.stringify([...others, versionKey(example)]));
  } catch (err) {
    // Without storage the hint comes back; that is harmless.
    logger.warn('dismissed example update not saved', { err });
  }
}
