import type { GlossaryEntry, NewEntity, Patch, SourceRef } from '@kartei/core';

export interface EntryFormValues {
  term: string;
  /** Comma or line separated. */
  synonyms: string;
  latin: string;
  short: string;
  long: string;
  sources: SourceRef[];
  image: string | undefined;
}

export const EMPTY_ENTRY_FORM: EntryFormValues = {
  term: '',
  synonyms: '',
  latin: '',
  short: '',
  long: '',
  sources: [],
  image: undefined,
};

export function formFromEntry(entry: GlossaryEntry): EntryFormValues {
  return {
    term: entry.term,
    synonyms: entry.synonyms.join(', '),
    latin: entry.latin ?? '',
    short: entry.short,
    long: entry.long ?? '',
    sources: [...entry.sources],
    image: entry.image,
  };
}

/** Splits a list typed as "a, b" or one per line; trims, drops empties and duplicates. */
export function splitList(text: string): string[] {
  return [
    ...new Set(
      text
        .split(/[,;\n]/)
        .map((s) => s.trim())
        .filter((s) => s !== ''),
    ),
  ];
}

export type EntryInput = Omit<NewEntity<GlossaryEntry>, 'glossaryId'>;

export type ParsedEntryForm =
  { ok: true; value: EntryInput } | { ok: false; errors: { term: 'termRequired' } };

export function parseEntryForm(values: EntryFormValues): ParsedEntryForm {
  const term = values.term.trim();
  if (term === '') return { ok: false, errors: { term: 'termRequired' } };
  const latin = values.latin.trim();
  const long = values.long.trim();
  return {
    ok: true,
    value: {
      term,
      synonyms: splitList(values.synonyms).filter((s) => s !== term),
      ...(latin !== '' ? { latin } : {}),
      short: values.short.trim(),
      ...(long !== '' ? { long } : {}),
      sources: values.sources,
      ...(values.image ? { image: values.image } : {}),
    },
  };
}

/** Patch that also clears optional fields the user emptied. */
export function entryPatch(value: EntryInput): Patch<GlossaryEntry> {
  const patch: Record<string, unknown> = { ...value };
  for (const key of ['latin', 'long', 'image'] as const) {
    if (!(key in value)) patch[key] = undefined;
  }
  return patch;
}

/** Whether the entry matches a search text (term, synonyms, Latin form, short explanation). */
export function entryMatches(entry: GlossaryEntry, query: string): boolean {
  const q = query.normalize('NFC').trim().toLowerCase();
  if (q === '') return true;
  return [entry.term, ...entry.synonyms, entry.latin ?? '', entry.short].some((s) =>
    s.normalize('NFC').toLowerCase().includes(q),
  );
}
