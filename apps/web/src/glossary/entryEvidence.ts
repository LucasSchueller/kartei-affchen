import type { TFunction } from 'i18next';
import type { Glossary, GlossaryEntry, Source } from '@kartei/core';
import { refEvidence, sourceEvidence, type Evidence } from '../sources/evidence';

/** Evidence of an entry; without own sources the glossary's default source is cited. */
export function entryEvidence(
  t: TFunction,
  entry: GlossaryEntry,
  glossary: Glossary | undefined,
  sources: readonly Source[],
): Evidence[] {
  const byId = new Map(sources.map((s) => [s.id, s]));
  if (entry.sources.length === 0) {
    const fallback = glossary?.defaultSourceId ? byId.get(glossary.defaultSourceId) : undefined;
    return fallback ? [sourceEvidence(fallback)] : [];
  }
  return entry.sources.map((ref) => refEvidence(t, byId.get(ref.sourceId), ref));
}
