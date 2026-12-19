import { AnkiError, MediaResolveError } from '@kartei/anki';
import { isKarteiError } from '@kartei/core';
import type { ImportErrorCode } from './protocol';

/** A failure of the import flow with a translatable code (never content). */
export class ImportFlowError extends Error {
  constructor(readonly code: ImportErrorCode) {
    super(`import failed: ${code}`);
    this.name = 'ImportFlowError';
  }
}

/** Maps anything thrown inside the worker onto a code the dialog can translate. */
export function toImportErrorCode(e: unknown): ImportErrorCode {
  if (e instanceof ImportFlowError) return e.code;
  if (e instanceof AnkiError) return `anki_${e.code.toLowerCase()}` as ImportErrorCode;
  // Storage problems while storing media keep their database code; everything else is "media_failed".
  if (e instanceof MediaResolveError) {
    return isKarteiError(e.cause) ? e.cause.code : 'media_failed';
  }
  if (isKarteiError(e)) return e.code;
  return 'unknown';
}
