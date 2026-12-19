import type { KarteiStore } from '@kartei/core';
import type { ImportBundle } from '@kartei/format';
import { ImportFlowError } from './errors';
import type { MediaResolverStats } from './mediaResolver';

/*
 * The `.lernpaket` way of the import worker (ADR 0016). F10 builds `readLernpaket` in
 * `@kartei/format`; the coordinator connects it here after the merge. Until then every
 * `.lernpaket` is answered with `unsupported_format`.
 */

/** What the worker needs from a read `.lernpaket`. */
export interface LernpaketRead {
  bundle: ImportBundle;
  /** Counts of path media stored while reading, for the report. */
  media?: MediaResolverStats;
}

/**
 * Reads a `.lernpaket` into a bundle. With a `store` its path media are stored; without one (the
 * analysis) nothing is written. Not yet connected.
 */
export function readLernpaketBundle(
  file: Blob,
  o: { store: Pick<KarteiStore, 'media'> | null },
): Promise<LernpaketRead> {
  void file;
  void o;
  return Promise.reject(new ImportFlowError('unsupported_format'));
}
