import type { Dexie } from 'dexie';
import type { Transaction } from 'dexie';

/** Database name; per-account names come with M5. */
export const DB_NAME = 'kartei-affchen';

export type StoreDefinition = Record<string, string>;

export interface Migration {
  /** Dexie version (integer). */
  version: number;
  /** Complete store definition of this version. */
  stores: StoreDefinition;
  /** Data migration; runs only when upgrading from an older version. */
  upgrade?: (tx: Transaction) => void | Promise<void>;
}

/**
 * Ordered schema versions (ADR 0006). A released entry is never changed. Never remove or
 * rename fields and tables the previous release still reads ("extend, then clean up"),
 * because older code opens a newer database.
 */
export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    stores: {
      meta: 'key',
      decks: 'id, parentId',
      presets: 'id',
      notes: 'id, deckId, externalId, *tags',
      // ADR 0006 writes `fsrs.due`; the field is called `schedule` in the model (ADR 0005).
      cards: 'id, noteId, schedule.due',
      reviewLogs: 'id, cardId, at, [cardId+at]',
      sources: 'id',
      links: 'id, fromNoteId',
      glossaries: 'id',
      glossaryEntries: 'id, glossaryId, term',
      exams: 'id, date',
      dayPlans: 'id, date',
      media: 'id, hash',
      mediaBlobs: 'id',
    },
  },
  {
    // new cards are appended after the last card position without scanning the table
    version: 2,
    stores: { cards: 'id, noteId, schedule.due, position' },
  },
  {
    // ADR 0008/0009: session id index on logs, local study sessions, error log (used from B11).
    // Only tables and indexes are added; no data migration, older code keeps working.
    version: 3,
    stores: {
      reviewLogs: 'id, cardId, at, [cardId+at], sessionId',
      sessions: 'rootDeckId',
      logs: '++seq',
    },
  },
  {
    // ADR 0017 section 2 and ADR 0018 section 6 in one version (no release lies between them).
    // Only tables and indexes are added. The upgrade derives data for old rows: blob hashes
    // from `media.hash` and a pending upload entry for each blob. Field clocks are not
    // written: missing rows derive their clocks from `updatedAt` on first use.
    version: 4,
    stores: {
      fieldClocks: '[t+id]',
      outbox: '[t+id], seq',
      syncQuarantine: '++n, [t+id]',
      mediaBlobs: 'id, hash',
      mediaUploads: 'hash, [state+nextAttemptAt]',
    },
    upgrade: async (tx) => {
      const records = await tx.table('media').toArray();
      const blobs = tx.table('mediaBlobs');
      for (const m of records as Array<{ id: string; hash: string }>) {
        const n = await blobs.where('id').equals(m.id).modify({ hash: m.hash });
        if (n > 0) {
          await tx
            .table('mediaUploads')
            .put({ hash: m.hash, mediaId: m.id, state: 'pending', attempts: 0, nextAttemptAt: 0 });
        }
      }
    },
  },
  {
    // ADR 0019 section 1: back references of links are read by target. Only an index is added
    // (the tables exist since version 1); no data migration.
    version: 5,
    stores: { links: 'id, fromNoteId, to.noteId, to.deckId, to.tag' },
  },
];

/** Registers all versions on a Dexie instance. */
export function applyMigrations(db: Dexie, migrations: readonly Migration[] = MIGRATIONS): void {
  const sorted = [...migrations].sort((a, b) => a.version - b.version);
  for (const m of sorted) {
    const v = db.version(m.version).stores(m.stores);
    if (m.upgrade) v.upgrade(m.upgrade);
  }
}
