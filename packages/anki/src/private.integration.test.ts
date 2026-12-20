/**
 * Acceptance test on a real Anki collection (plan M4 F14). Runs only locally: set
 * `ANKI_PRIVATE_FIXTURE` to the path of a `.colpkg` or `.apkg`. Without the variable (and always
 * in CI) the suite is skipped. Output is numbers only, never content, names or paths.
 *
 * Media resolver without a browser: SHA-256 as id, no re-encoding, MIME from the file extension.
 * Image sizes come from the PNG or JPEG header. Other image types (GIF, WebP, ...) get a fixed
 * placeholder of 1000 x 1000, so occlusion masks stay valid but are not pixel-exact.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  builtinCardTypes,
  createRegistry,
  imageOcclusionType,
  type IoFields,
} from '@kartei/card-types';
import { DEFAULT_SETTINGS, mediaIdFor } from '@kartei/core';
import { createMemoryStore } from '@kartei/core/testing';
import { applyImport } from '@kartei/format';
import { recomputeSchedule } from '@kartei/scheduler';
import { describe, expect, it } from 'vitest';
import { readAnkiPackage, type AnkiCollection } from './index.js';
import {
  mapAnkiCollection,
  noteExternalId,
  type MediaResolver,
  type ResolvedMedia,
} from './mapping/index.js';

const path = process.env.ANKI_PRIVATE_FIXTURE;
const NOW = new Date('2030-03-01T08:00:00.000Z');
const PLACEHOLDER = 1000;

const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  mp4: 'video/mp4',
};

function pngSize(b: Uint8Array): [number, number] | null {
  if (b.length < 24 || b[1] !== 0x50 || b[2] !== 0x4e || b[3] !== 0x47) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return [v.getUint32(16), v.getUint32(20)];
}

function jpegSize(b: Uint8Array): [number, number] | null {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) {
      i++;
      continue;
    }
    const marker = b[i + 1] ?? 0;
    // Start-of-frame markers (not DHT 0xC4, JPG 0xC8, DAC 0xCC) carry the size.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return [v.getUint16(i + 7), v.getUint16(i + 5)];
    }
    i +=
      marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)
        ? 2
        : 2 + v.getUint16(i + 2);
  }
  return null;
}

function resolverFor(c: AnkiCollection): MediaResolver & { readonly absent: number } {
  const names = new Set<string>();
  const resolver = {
    get absent() {
      return names.size;
    },
    resolve(name: string): Promise<ResolvedMedia | null> {
      const bytes = c.media.get(name);
      if (!bytes) {
        names.add(name);
        return Promise.resolve(null);
      }
      const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
      if (ext === 'svg') return Promise.resolve(null);
      const mime = MIME[ext] ?? 'application/octet-stream';
      const mediaId = mediaIdFor(createHash('sha256').update(bytes).digest('hex'));
      if (!mime.startsWith('image/')) return Promise.resolve({ mediaId, mime });
      const [width, height] = pngSize(bytes) ?? jpegSize(bytes) ?? [PLACEHOLDER, PLACEHOLDER];
      return Promise.resolve({
        mediaId,
        mime,
        width,
        height,
        originalWidth: width,
        originalHeight: height,
      });
    },
  };
  return resolver;
}

describe.skipIf(!path || process.env.CI === 'true')(
  'private Anki collection (numbers only)',
  () => {
    it('imports completely, consistently and idempotently', async () => {
      const file = path ?? '';
      const col = await readAnkiPackage(new Uint8Array(readFileSync(file)), {
        container: file.endsWith('.colpkg') ? 'colpkg' : 'apkg',
      });
      const resolver = resolverFor(col);
      const { bundle, stats } = await mapAnkiCollection(col, { media: resolver, now: () => NOW });

      const store = createMemoryStore(() => NOW);
      const options = {
        dayFrame: { timezone: 'Europe/Berlin', dayStartHour: 4 },
        registry: createRegistry(builtinCardTypes()),
        settingsFor: () => DEFAULT_SETTINGS,
        now: () => NOW,
      };
      const report = await applyImport(bundle, store.importWriter, options);
      expect(report.aborted).toBe(false);

      const reader = store.exportReader;
      const notes = await reader.pageNotes(null, 1_000_000);
      const cards = await reader.listCardsByNotes(notes.map((n) => n.id));
      const logs = await reader.pageLogs(null, 10_000_000);

      // 1. Every Anki note is created, taken the fallback way, merged (add-on) or skipped with a reason.
      const externalIds = new Set(notes.map((n) => n.externalId));
      const direct = col.notes.filter((n) => externalIds.has(noteExternalId(n.guid))).length;
      const fallback = col.notes.filter((n) =>
        [...externalIds].some((e) => e?.startsWith(`${noteExternalId(n.guid)}:t`)),
      ).length;
      const skipped =
        stats.notes.skippedNoCards + stats.notes.skippedNoNotetype + stats.notes.skippedError;
      expect(direct + fallback + stats.io.addonNotes + skipped).toBe(col.notes.length);
      expect(stats.notes.skippedError).toBe(0);
      expect(stats.notes.skippedNoNotetype).toBe(0);

      // 2. Every revlog entry is a log or has a counted reason; per card all valid entries arrived.
      const counted =
        stats.logs.mapped +
        stats.logs.manual +
        stats.logs.unknown +
        stats.logs.ofEmptyCards +
        stats.logs.ofSkippedNotes +
        stats.logs.orphan;
      expect(counted).toBe(col.revlog.length);
      expect(logs.length).toBe(stats.logs.mapped);
      const valid = (e: { ease: number; type: number }) =>
        e.ease >= 1 && e.ease <= 4 && e.type >= 0 && e.type <= 3;
      const expectedByCard = new Map<number, number>();
      for (const e of col.revlog)
        if (valid(e)) expectedByCard.set(e.cardId, (expectedByCard.get(e.cardId) ?? 0) + 1);
      const ankiCardOf = new Map(col.revlog.map((e) => [e.id, e.cardId]));
      const gotByCard = new Map<number, number>();
      for (const l of logs) {
        const rid = (l as { import?: { revlogId?: number } }).import?.revlogId;
        const ankiCard = rid === undefined ? undefined : ankiCardOf.get(rid);
        expect(ankiCard).toBeDefined();
        gotByCard.set(ankiCard as number, (gotByCard.get(ankiCard as number) ?? 0) + 1);
      }
      let cardsWithLogs = 0;
      let cardsIncomplete = 0;
      for (const [ankiCard, got] of gotByCard) {
        cardsWithLogs++;
        if (got !== expectedByCard.get(ankiCard)) cardsIncomplete++;
      }
      expect(cardsIncomplete).toBe(0);

      // 3. The stored state of every card equals the state recomputed from its logs.
      const logsByCard = new Map<string, typeof logs>();
      for (const l of logs) logsByCard.set(l.cardId, [...(logsByCard.get(l.cardId) ?? []), l]);
      let scheduleMismatch = 0;
      for (const card of cards) {
        const again = await recomputeSchedule(card.id, logsByCard.get(card.id) ?? []);
        if (JSON.stringify(again) !== JSON.stringify(card.schedule)) scheduleMismatch++;
      }
      expect(scheduleMismatch).toBe(0);

      // 4. No occlusion note with validation errors.
      const io = notes.filter((n) => n.type === 'image-occlusion');
      const ioInvalid = io.filter(
        (n) => imageOcclusionType.validate(n.fields as IoFields).length > 0,
      ).length;
      expect(ioInvalid).toBe(0);

      // 5. Media: only files the Anki file itself lacks may be missing (SVG is counted apart).
      // Names of unreadable add-on groups are not counted as missing, hence <= and not ==.
      expect(stats.media.missing).toBeLessThanOrEqual(resolver.absent);

      // 6. Second import of the same file changes nothing.
      const again = await mapAnkiCollection(col, { media: resolverFor(col), now: () => NOW });
      const report2 = await applyImport(again.bundle, store.importWriter, options);
      expect(report2.notes.created).toBe(0);
      expect(report2.cards.created).toBe(0);
      expect(report2.logs.added).toBe(0);
      const notes2 = await reader.pageNotes(null, 1_000_000);
      const logs2 = await reader.pageLogs(null, 10_000_000);
      expect(notes2.length).toBe(notes.length);
      expect(logs2.length).toBe(logs.length);

      console.log(
        'ANKI_PRIVATE_FIXTURE import numbers',
        JSON.stringify({
          ankiNotes: col.notes.length,
          ankiCards: col.cards.length,
          ankiRevlog: col.revlog.length,
          notesCreated: report.notes.created,
          notesDirect: direct,
          notesFallback: fallback,
          notesMergedAddon: stats.io.addonNotes,
          notesSkipped: skipped,
          cardsCreated: report.cards.created,
          cardsWithLogs,
          logsAdded: report.logs.added,
          logsNotCounted: stats.logs.notCounted,
          logsManual: stats.logs.manual,
          occlusionNotes: io.length,
          occlusionInvalid: ioInvalid,
          mediaReferenced: stats.media.referenced,
          mediaMissing: stats.media.missing,
          mediaAbsentInFile: resolver.absent,
          mediaSvg: stats.media.svg,
          scheduleMismatch,
          secondImportNotesCreated: report2.notes.created,
          secondImportLogsAdded: report2.logs.added,
        }),
      );
    }, 600_000);
  },
);
