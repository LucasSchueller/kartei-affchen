import { FormatError } from './errors.js';

/** Current `.lernpaket` format version. Only incompatible changes raise it (ADR 0016 section 4). */
export const CURRENT_VERSION = 1;

/** Raw, not yet validated package parts. */
export interface RawPackage {
  manifest: unknown;
  content: unknown;
  /** Lines of `progress/cards.jsonl`, parsed. */
  cards?: unknown[];
  /** Lines of all `progress/logs-*.jsonl`, parsed. */
  logs?: unknown[];
}

/** Pure step from version n to n+1 on the raw JSON, applied before schema validation. */
export type Migration = (raw: RawPackage) => RawPackage;

/** `migrations[n]` migrates version n to n + 1. Empty while `CURRENT_VERSION` is 1. */
export const migrations: Record<number, Migration> = {};

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Checks `format` and `version` of a raw manifest and returns the version. Throws
 * `NOT_A_LERNPAKET` if it is not a lernpaket manifest, `INVALID` for a bad version number and
 * `UNSUPPORTED_VERSION` if the file is newer than this app. Cheap: readers call it before they
 * read anything else.
 */
export function checkManifestVersion(manifest: unknown): number {
  if (!isRecord(manifest) || manifest['format'] !== 'lernpaket') {
    throw new FormatError('NOT_A_LERNPAKET', 'manifest.json is not a lernpaket manifest', 'format');
  }
  const version = manifest['version'];
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new FormatError('INVALID', 'manifest version must be a positive integer', 'version');
  }
  if (version > CURRENT_VERSION) {
    throw new FormatError(
      'UNSUPPORTED_VERSION',
      `Package version ${String(version)} is newer than supported version ${String(CURRENT_VERSION)}`,
      'version',
    );
  }
  return version;
}

/**
 * Brings a raw package to `CURRENT_VERSION`. Throws `NOT_A_LERNPAKET` if the manifest
 * is not one, `UNSUPPORTED_VERSION` if the file is newer than this app (nothing is
 * imported partially).
 */
export function migrateRaw(raw: RawPackage): RawPackage {
  const version = checkManifestVersion(raw.manifest);
  let out = raw;
  for (let n = version; n < CURRENT_VERSION; n++) {
    const step = migrations[n];
    if (!step)
      throw new FormatError('UNSUPPORTED_VERSION', `No migration from version ${String(n)}`);
    out = step(out);
  }
  return out;
}
