import { useEffect, useState } from 'react';
import type { Deck } from '@kartei/core';
import { locatePackage, relocate } from '@kartei/format';
import { logger } from '../errors/logger';
import type { ImportAnalysis } from '../import/protocol';
import { useStore } from '../store/StoreProvider';

type Contents = NonNullable<ImportAnalysis['contents']>;

/**
 * The contents of the file laid onto the decks where the package lives here (ADR 0032), like the
 * import does it. Undefined while that is looked up, and for a file without contents.
 */
export function useLocalContents(
  { contents }: ImportAnalysis,
  decks: readonly Deck[],
): Contents | undefined {
  const store = useStore();
  const [found, setFound] = useState<{ of: Contents; decks: readonly Deck[]; laid: Contents }>();
  const offer = contents?.offer;
  useEffect(() => {
    if (!contents || !offer) return;
    let stale = false;
    const { decks: fileDecks, notes } = contents;
    locatePackage({ decks: fileDecks, notes, package: offer.package }, decks, store.importWriter)
      .catch((e: unknown) => {
        // the comparison that follows reads the same data and tells the user
        logger.error('package could not be located', { err: e });
        return null;
      })
      .then(
        (map) => {
          if (stale) return;
          const laid = map
            ? {
                ...relocate(contents, map),
                offer: { ...offer, notes: relocate({ decks: [], notes: offer.notes }, map).notes },
              }
            : contents;
          setFound({ of: contents, decks, laid });
        },
        () => undefined,
      );
    return () => {
      stale = true;
    };
  }, [contents, offer, decks, store]);
  if (!offer) return contents;
  return found?.of === contents && found?.decks === decks ? found.laid : undefined;
}
