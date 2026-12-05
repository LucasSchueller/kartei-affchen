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
];

/** Registers all versions on a Dexie instance. */
export function applyMigrations(db: Dexie, migrations: readonly Migration[] = MIGRATIONS): void {
  const sorted = [...migrations].sort((a, b) => a.version - b.version);
  for (const m of sorted) {
    const v = db.version(m.version).stores(m.stores);
    if (m.upgrade) v.upgrade(m.upgrade);
  }
}
