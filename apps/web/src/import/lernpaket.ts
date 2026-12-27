import type { CardTypeRegistry } from '@kartei/card-types';
import type { KarteiStore } from '@kartei/core';
import { FormatError, readLernpaket, type ImportBundle, type UpdateRule } from '@kartei/format';
import { ImportFlowError } from './errors';
import { browserIngestDeps, checkImage, ingestImage, type IngestDeps } from '../media/ingest';
import type { ImportErrorCode } from './protocol';

/*
 * The `.lernpaket` way of the import worker (ADR 0016 sections 3 and 6, plan M4 F10/F11):
 * read and check the whole file first, then store its media, then the caller runs `applyImport`.
 */

/** Media numbers of a `.lernpaket` run for the report (no content). */
export interface LernpaketMediaStats {
  /** Media with id and hash stored (or already there). */
  stored: number;
  discardedHash: number;
  discardedType: number;
  discardedMissing: number;
  pathsResolved: number;
  pathsDiscarded: number;
}

/** What the worker needs from a read `.lernpaket`. */
export interface LernpaketRead {
  bundle: ImportBundle;
  /** Media numbers; with `store: null` (analysis) `stored` is the number that would be stored. */
  media: LernpaketMediaStats;
}

const FORMAT_CODES: Record<FormatError['code'], ImportErrorCode> = {
  NOT_A_ZIP: 'lernpaket_not_a_zip',
  NOT_A_LERNPAKET: 'lernpaket_not_a_lernpaket',
  UNSUPPORTED_VERSION: 'lernpaket_unsupported_version',
  BAD_JSON: 'lernpaket_bad_json',
  INVALID: 'lernpaket_invalid',
  TOO_LARGE: 'lernpaket_too_large',
};

/** Maps a reader error onto a dialog code; anything else is rethrown unchanged. */
function rethrow(e: unknown): never {
  if (e instanceof FormatError) throw new ImportFlowError(FORMAT_CODES[e.code]);
  throw e;
}

/** Placeholder edge length of path images during the analysis. */
const ANALYSIS_IMAGE_EDGE = 1000;

const mimeOfPath = (path: string): string => {
  const ext = /\.([^.]+)$/.exec(path.toLowerCase())?.[1] ?? '';
  return (
    {
      png: 'image/png',
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      webp: 'image/webp',
      gif: 'image/gif',
    }[ext] ?? 'application/octet-stream'
  );
};

/**
 * Reads a `.lernpaket` into a bundle. With a `store` its media are stored (verified media
 * unchanged under their id, path media like an upload); without one (the analysis) nothing is
 * written. `update` overrides the rule of the file (`ifNewer` for backups, `always` for shares).
 */
export async function readLernpaketBundle(
  file: Blob,
  o: {
    store: Pick<KarteiStore, 'media'> | null;
    registry: CardTypeRegistry;
    update?: UpdateRule;
    fallbackGlossaryName?: string;
    ingestDeps?: IngestDeps;
    signal?: AbortSignal;
  },
): Promise<LernpaketRead> {
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    throw new ImportFlowError('unreadable');
  }
  const store = o.store;
  const read = await readLernpaket(bytes, {
    registry: o.registry,
    ...(o.update ? { update: o.update } : {}),
    ...(o.fallbackGlossaryName ? { fallbackGlossaryName: o.fallbackGlossaryName } : {}),
    ...(o.signal ? { signal: o.signal } : {}),
    ingestPath: async (path: string, data: Uint8Array) => {
      const blob = new Blob([data as BlobPart], { type: mimeOfPath(path) });
      try {
        if (!store) {
          // The analysis stores and decodes nothing, so the size is a placeholder.
          const id = await checkImage(blob, o.ingestDeps?.digest);
          return { id, width: ANALYSIS_IMAGE_EDGE, height: ANALYSIS_IMAGE_EDGE };
        }
        const m = await ingestImage(store, blob, o.ingestDeps ?? browserIngestDeps());
        return { id: m.id, width: m.width ?? 0, height: m.height ?? 0 };
      } catch (e) {
        // a rejected image (type, size, decode) is counted by the reader, storage errors end the run
        if (e instanceof Error && 'code' in e && e.code === 'validation') return null;
        throw e;
      }
    },
  }).catch(rethrow);

  const { media, manifest: _manifest, ...bundle } = read;
  void _manifest;
  if (store) {
    for (const item of media.items) {
      o.signal?.throwIfAborted();
      if (await store.media.get(item.meta.id)) continue;
      await store.media.put(
        item.meta,
        new Blob([item.bytes() as BlobPart], { type: item.meta.mime }),
      );
    }
  }
  return {
    bundle,
    media: {
      stored: media.items.length,
      discardedHash: media.counts.discardedHash,
      discardedType: media.counts.discardedType,
      discardedMissing: media.counts.discardedMissing,
      pathsResolved: media.counts.pathsResolved,
      pathsDiscarded: media.counts.pathsDiscarded,
    },
  };
}
