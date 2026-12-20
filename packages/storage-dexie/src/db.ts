import { Dexie, type Table } from 'dexie';
import type {
  Card,
  DayPlan,
  Deck,
  Exam,
  Glossary,
  GlossaryEntry,
  Id,
  Link,
  Media,
  MediaUploadEntry,
  Note,
  OutboxTable,
  Preset,
  ReviewLog,
  Source,
  StoredSession,
} from '@kartei/core';
import type { FieldClocks } from '@kartei/core';

export interface MetaRow {
  key: string;
  value: unknown;
}

export interface MediaBlobRow {
  id: string;
  blob: Blob;
  /** SHA-256 of the bytes (ADR 0018 section 6); rows from before version 4 get it in the upgrade. */
  hash?: string;
}

export interface FieldClockRow {
  t: string;
  id: Id;
  clocks: FieldClocks;
  /** `updatedAt` of the record the clocks correspond to; absent in rows written before v4 fix. */
  updatedAt?: string | undefined;
}

export interface OutboxRow {
  t: OutboxTable;
  id: Id;
  paths: string[];
  seq: number;
  rev: number;
}

export interface QuarantineRow {
  n?: number;
  t: string;
  id: string;
  raw: unknown;
  reason: string;
  appVersion: string;
}

// `declare` is essential: a plain field would overwrite the table properties Dexie defines.
export class KarteiDb extends Dexie {
  declare meta: Table<MetaRow, string>;
  declare decks: Table<Deck, string>;
  declare presets: Table<Preset, string>;
  declare notes: Table<Note, string>;
  declare cards: Table<Card, string>;
  declare reviewLogs: Table<ReviewLog, string>;
  declare sessions: Table<StoredSession, string>;
  declare sources: Table<Source, string>;
  declare links: Table<Link, string>;
  declare glossaries: Table<Glossary, string>;
  declare glossaryEntries: Table<GlossaryEntry, string>;
  declare exams: Table<Exam, string>;
  declare dayPlans: Table<DayPlan, string>;
  declare media: Table<Media, string>;
  declare mediaBlobs: Table<MediaBlobRow, string>;
  declare mediaUploads: Table<MediaUploadEntry, string>;
  declare fieldClocks: Table<FieldClockRow, [string, string]>;
  declare outbox: Table<OutboxRow, [string, string]>;
  declare syncQuarantine: Table<QuarantineRow, number>;
}
