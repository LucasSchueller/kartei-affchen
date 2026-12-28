import type { TFunction } from 'i18next';
import type { Source, SourceRef } from '@kartei/core';
import { webUrl } from './webUrl';

/** Title and edition of a source, e.g. "Lehrbuch, 3. Auflage". */
export function sourceTitle(source: Pick<Source, 'title' | 'edition'>): string {
  const title = source.title.trim();
  const edition = source.edition?.trim();
  return edition ? (title ? `${title}, ${edition}` : edition) : title;
}

/** One line of evidence: what it says and, if the source has an address, where it leads. */
export interface Evidence {
  label: string;
  href?: string;
  /** Full title and host, so it is visible where a link from someone else's package goes. */
  title?: string;
}

/** Evidence without page and section, e.g. the default source of a glossary. */
export function sourceEvidence(source: Source, label: string = source.short): Evidence {
  const href = webUrl(source.url);
  if (href === undefined) return { label };
  return { label, href, title: sourceTooltip(source) };
}

/** Title, edition and, with an address, its host: "Lehrbuch, 3. Auflage · example.org". */
export function sourceTooltip(source: Source): string {
  const href = webUrl(source.url);
  return [sourceTitle(source), href === undefined ? '' : new URL(href).host]
    .filter((x) => x !== '')
    .join(' · ');
}

/** "NS S. 529 · Atemwege" for a reference; a deleted source keeps its page. */
export function refEvidence(
  t: TFunction,
  source: Source | undefined,
  ref: Pick<SourceRef, 'page' | 'section'>,
): Evidence {
  const page = ref.page?.trim();
  const head = source
    ? page
      ? t('study.evidence.withPage', { source: source.short, page })
      : source.short
    : page
      ? t('study.evidence.removedWithPage', { page })
      : t('study.evidence.removed');
  const section = ref.section?.trim();
  const label = section ? `${head} · ${section}` : head;
  return source ? sourceEvidence(source, label) : { label };
}
