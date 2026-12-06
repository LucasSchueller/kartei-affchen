/** Error codes of reading a `.lernpaket` (ADR 0016 section 3). */
export type FormatErrorCode =
  'NOT_A_ZIP' | 'NOT_A_LERNPAKET' | 'UNSUPPORTED_VERSION' | 'BAD_JSON' | 'INVALID' | 'TOO_LARGE';

/** Thrown while reading a package; `path` points to the first invalid place. Never contains card content. */
export class FormatError extends Error {
  constructor(
    readonly code: FormatErrorCode,
    message: string,
    readonly path?: string,
  ) {
    super(message);
    this.name = 'FormatError';
  }
}
