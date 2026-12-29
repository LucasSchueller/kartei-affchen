import type { NewEntity, Patch, Source } from '@kartei/core';
import { webUrl } from './webUrl';

export interface SourceFormValues {
  short: string;
  title: string;
  edition: string;
  year: string;
  pageOffset: string;
  version: string;
  license: string;
  url: string;
}

export const EMPTY_SOURCE_FORM: SourceFormValues = {
  short: '',
  title: '',
  edition: '',
  year: '',
  pageOffset: '',
  version: '',
  license: '',
  url: '',
};

export function formFromSource(source: Source): SourceFormValues {
  return {
    short: source.short,
    title: source.title,
    edition: source.edition ?? '',
    year: source.year === undefined ? '' : String(source.year),
    pageOffset: source.pageOffset === undefined ? '' : String(source.pageOffset),
    version: source.version ?? '',
    license: source.license ?? '',
    url: source.url ?? '',
  };
}

export type SourceFormField = 'short' | 'year' | 'pageOffset' | 'url';
/** i18n keys below `sources.errors.` per invalid field. */
export type SourceFormErrors = Partial<
  Record<
    SourceFormField,
    'shortRequired' | 'shortChars' | 'shortTaken' | 'year' | 'pageOffset' | 'url'
  >
>;

const INTEGER = /^[+-]?\d+$/;
const YEAR = /^\d{4}$/;
/** Characters the inline citation `[SHORT 12]` cannot carry. */
const BAD_SHORT = /[\s[\]\u{E000}-\u{E0FF}]/u;

export type SourceInput = NewEntity<Source>;

export type ParsedSourceForm =
  { ok: true; value: SourceInput } | { ok: false; errors: SourceFormErrors };

/** Validates the form; `others` are the existing sources (short names must stay unique). */
export function parseSourceForm(
  values: SourceFormValues,
  others: readonly Pick<Source, 'short'>[],
): ParsedSourceForm {
  const errors: SourceFormErrors = {};
  const short = values.short.trim();
  if (short === '') errors.short = 'shortRequired';
  else if (BAD_SHORT.test(short)) errors.short = 'shortChars';
  else if (others.some((o) => o.short === short)) errors.short = 'shortTaken';
  const year = values.year.trim();
  if (year !== '' && !YEAR.test(year)) errors.year = 'year';
  const offset = values.pageOffset.trim();
  if (offset !== '' && !INTEGER.test(offset)) errors.pageOffset = 'pageOffset';
  const url = webUrl(values.url);
  if (values.url.trim() !== '' && url === undefined) errors.url = 'url';
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  const text = (v: string) => {
    const trimmed = v.trim();
    return trimmed === '' ? {} : { v: trimmed };
  };
  const edition = text(values.edition).v;
  const version = text(values.version).v;
  const license = text(values.license).v;
  return {
    ok: true,
    value: {
      short,
      title: values.title.trim(),
      ...(edition !== undefined ? { edition } : {}),
      ...(year !== '' ? { year: Number(year) } : {}),
      ...(offset !== '' ? { pageOffset: Number(offset) } : {}),
      ...(version !== undefined ? { version } : {}),
      ...(license !== undefined ? { license } : {}),
      ...(url !== undefined ? { url } : {}),
    },
  };
}

/** Patch that also clears optional fields the user emptied (stored as absent). */
export function sourcePatch(value: SourceInput): Patch<Source> {
  const patch: Record<string, unknown> = { ...value };
  for (const key of ['edition', 'year', 'pageOffset', 'version', 'license', 'url'] as const) {
    if (!(key in value)) patch[key] = undefined;
  }
  return patch;
}
