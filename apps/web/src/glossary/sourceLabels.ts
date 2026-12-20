import type { TFunction } from 'i18next';
import type { Glossary, GlossaryEntry, Source } from '@kartei/core';

/** Source labels of an entry; without own sources the glossary's default source is cited. */
export function entrySourceLabels(
  t: TFunction,
  entry: GlossaryEntry,
  glossary: Glossary | undefined,
  sources: readonly Source[],
): string[] {
  const byId = new Map(sources.map((s) => [s.id, s]));
  if (entry.sources.length === 0) {
    const fallback = glossary?.defaultSourceId ? byId.get(glossary.defaultSourceId) : undefined;
    return fallback ? [fallback.short] : [];
  }
  return entry.sources.map((ref) => {
    const source = byId.get(ref.sourceId);
    const page = ref.page?.trim();
    const head = source
      ? page
        ? t('study.evidence.withPage', { source: source.short, page })
        : source.short
      : page
        ? t('study.evidence.removedWithPage', { page })
        : t('study.evidence.removed');
    const section = ref.section?.trim();
    return section ? `${head} · ${section}` : head;
  });
}
