/**
 * Shared helpers of the mapping tests: a fake media resolver and an import into the memory
 * store, so the checks are on what a user would actually get.
 */
import { createHash } from 'node:crypto';
import { builtinCardTypes, createRegistry } from '@kartei/card-types';
import { DEFAULT_SETTINGS, mediaIdFor, type KarteiStore } from '@kartei/core';
import { createMemoryStore } from '@kartei/core/testing';
import type { ApplyImportOptions } from '@kartei/format';
import type { AnkiCollection } from '../types.js';
import { mapAnkiCollection, type MediaResolver } from './index.js';

export const NOW = new Date('2030-03-01T08:00:00.000Z');
export const DAY = { timezone: 'Europe/Berlin', dayStartHour: 4 };

/** Fake of the worker resolver: id from the SHA-256 of the bytes, SVG refused, counts calls. */
export function resolverFor(c: AnkiCollection): MediaResolver & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    resolve(name) {
      calls.push(name);
      const bytes = c.media.get(name);
      if (!bytes || /\.svg$/i.test(name)) return Promise.resolve(null);
      const hash = createHash('sha256').update(bytes).digest('hex');
      const mime = name.endsWith('.mp3') ? 'audio/mpeg' : 'image/png';
      // PNG size from the IHDR chunk; stored as is (no scaling in the fake).
      const size =
        mime === 'image/png' && bytes.length > 24 && bytes[1] === 0x50
          ? (() => {
              const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
              const width = v.getUint32(16);
              const height = v.getUint32(20);
              return { width, height, originalWidth: width, originalHeight: height };
            })()
          : {};
      return Promise.resolve({ mediaId: mediaIdFor(hash), mime, ...size });
    },
  };
}

export const map = (c: AnkiCollection) =>
  mapAnkiCollection(c, { media: resolverFor(c), now: () => NOW });

export function opts(): ApplyImportOptions {
  return {
    dayFrame: DAY,
    registry: createRegistry(builtinCardTypes()),
    settingsFor: () => DEFAULT_SETTINGS,
    now: () => NOW,
  };
}

export const newStore = (): KarteiStore => createMemoryStore(() => NOW);

export async function dump(store: KarteiStore) {
  const r = store.exportReader;
  const notes = await r.pageNotes(null, 10_000);
  const cards = await r.listCardsByNotes(notes.map((n) => n.id));
  const logs = await r.pageLogs(null, 100_000);
  return { notes, cards, logs, decks: await r.listDecks() };
}
