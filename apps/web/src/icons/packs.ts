import { useEffect, useState } from 'react';
import {
  createIconIndex,
  shardOf,
  type IconIndex,
  type IconIndexData,
  type IconRef,
} from '@kartei/icons';
import { logger } from '../errors/logger';

const log = logger.child({ scope: 'icons' });

/** Width, height and content of an `<svg>`, from the bundled packs. */
export type Drawing = readonly [width: number, height: number, body: string];
type Shard = Record<string, Drawing>;

// Every file becomes its own chunk. The service worker precaches them, so icons work offline.
const FILES = import.meta.glob<Shard>(
  ['../../../../packages/icons/data/*.json', '!**/index.json'],
  { import: 'default' },
);
const INDEX = import.meta.glob<IconIndexData>('../../../../packages/icons/data/index.json', {
  import: 'default',
});

const shards = new Map<string, Shard>();
const pending = new Map<string, Promise<Shard>>();

function fileOf(ref: IconRef): string {
  return `../../../../packages/icons/data/${ref.pack}-${shardOf(ref)}.json`;
}

/** A failed load is forgotten, so the next icon that needs the file tries again. */
function loadShard(file: string): Promise<Shard> {
  let promise = pending.get(file);
  if (!promise) {
    const load = FILES[file];
    promise = load ? load() : Promise.reject(new Error(`no icon file ${file}`));
    pending.set(file, promise);
    promise.then(
      (shard) => shards.set(file, shard),
      () => pending.delete(file),
    );
  }
  return promise;
}

export type DrawingState = Drawing | 'loading' | 'missing';

/** The drawing of an icon; `missing` for a name this version does not know or a failed load. */
export function useDrawing(ref: IconRef): DrawingState {
  const file = fileOf(ref);
  const [, update] = useState(0);
  const [failed, setFailed] = useState<string | null>(null);
  const shard = shards.get(file);
  useEffect(() => {
    // Not `shards.has(file)`: the file may have arrived since this render, which still shows nothing.
    if (shard) return;
    let live = true;
    loadShard(file).then(
      () => live && update((n) => n + 1),
      (err: unknown) => {
        log.warn('loading an icon file failed', { err });
        if (live) setFailed(file);
      },
    );
    return () => {
      live = false;
    };
  }, [file, shard]);
  if (shard) return Object.hasOwn(shard, ref.name) ? shard[ref.name]! : 'missing';
  return failed === file ? 'missing' : 'loading';
}

let index: Promise<IconIndex> | null = null;

/** Names and search terms, loaded when the picker opens for the first time. */
export function loadIconIndex(): Promise<IconIndex> {
  if (!index) {
    const loading = Object.values(INDEX)[0]!().then(createIconIndex);
    loading.catch(() => {
      index = null;
      return null;
    });
    index = loading;
  }
  return index;
}
