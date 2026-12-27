import type {
  CardSchedule,
  DayPlan,
  Deck,
  Exam,
  Glossary,
  GlossaryEntry,
  Id,
  IsoDateTime,
  Link,
  Note,
  OmitKnown,
  Preset,
  ReviewLog,
  Source,
  UserSettings,
} from '@kartei/core';
import type { PackageInfo } from './release.js';

/** How an existing note is treated when the file has another version (ADR 0016 section 5). */
export type UpdateRule =
  | 'always'
  | 'ifNewer'
  | 'ifSourceChanged'
  /** Compares every part with what the file said last time (ADR 0037). */
  | 'merge';

/** What happens to decks, presets, sources, glossaries and links that exist already. */
export type StructureRule = 'never' | 'always' | 'ifNewer' | 'merge';

/**
 * Origin data kept in the loose `import` field of a note. `importedAt` is stamped by
 * `applyImport` for `ifSourceChanged` notes: a note whose `updatedAt` still equals it has not been
 * edited locally since the last import (ADR 0015 section 9).
 */
export interface NoteImportMeta {
  origin?: string;
  ankiModified?: number;
  importedAt?: IsoDateTime;
  /**
   * Version of the text conversion that made the content (missing = 1). A newer one lets the same
   * file improve notes that are already there (ADR 0026).
   */
  converter?: number;
  /** Key of the package the note came from (`PackageInfo.key`, ADR 0037). */
  package?: Id;
  /** On a deck that stands for another deck of the file: that one's id. */
  deck?: Id;
  /** Hashes of what the file said last time, per part of the note (`NotePart`). */
  base?: Record<string, string>;
}

/** Note as translated from a file: timestamps optional, never deleted, local id already assigned. */
export type NoteInput = OmitKnown<Note, 'createdAt' | 'updatedAt' | 'deletedAt'> & {
  createdAt?: IsoDateTime;
  updatedAt?: IsoDateTime;
  import?: NoteImportMeta;
};

/** Card state from a file with progress. `key` is needed to map cards onto another note id. */
export interface BundleCard {
  /** Card id in the file; logs refer to it. */
  id: Id;
  key?: string;
  ordinal: number;
  position?: string;
  /** Informational: logs are authoritative (ADR 0007). */
  schedule?: CardSchedule;
  suspended?: boolean;
  buriedUntil?: IsoDateTime;
  flags?: string[];
  markNote?: string;
  createdAt?: IsoDateTime;
  updatedAt?: IsoDateTime;
  /**
   * Set in a backup for a soft-deleted card. `applyImport` recreates such a card soft-deleted
   * (with its logs) if the note no longer produces it and it does not exist locally.
   */
  deletedAt?: IsoDateTime | null;
}

/** Review log from a file; `scheduler` and the FSRS states may be missing and are filled in. */
export type BundleLog = OmitKnown<ReviewLog, 'fsrsBefore' | 'fsrsAfter' | 'scheduler'> &
  Partial<Pick<ReviewLog, 'fsrsBefore' | 'fsrsAfter' | 'scheduler'>>;

export interface BundleNote {
  note: NoteInput;
  update: UpdateRule;
  /**
   * This note is one part (one card) of a note our own export had to split (ADR 0021). It is left
   * out if that note is still here in its original form.
   */
  partOf?: Id;
  /** Only with progress; otherwise cards come from the card type. */
  cards?: BundleCard[];
  logs?: BundleLog[];
  /** Media ids that must be stored before the import. */
  media: string[];
}

export interface ImportBundle {
  origin: 'lernpaket' | 'anki';
  kind: 'share' | 'backup';
  presets: Preset[];
  sources: Source[];
  /** Parents before children. */
  decks: Deck[];
  /**
   * What happens to decks, presets and sources that exist already: 'never' keeps them (default, Anki), 'always' takes
   * name, colour, icon, description and overrides (presets and sources: the whole record), 'ifNewer'
   * only if the file's record is newer, 'merge' what only the file changed (ADR 0037). Parent and
   * position of existing decks always stay.
   */
  structureUpdate?: StructureRule;
  /** Shared `.lernpaket` only: which package this is. `markDecks`: decks that remember it. */
  package?: PackageInfo & { markDecks: Id[] };
  notes: BundleNote[];
  /**
   * Notes the file has but that cannot be imported (their image is unusable). Replacing a deck
   * leaves the local ones as they are, a broken image must not cost a note and its state.
   */
  lostNotes?: Pick<Note, 'id' | 'externalId'>[];
  settings?: Partial<UserSettings>;
  /** When the file was made, if it says so. */
  madeAt?: IsoDateTime;
  /** `updatedAt` given to records the file does not date: it says nothing about their age. */
  undatedStamp?: IsoDateTime;
  /**
   * Glossary, links, exams and day plans (ADR 0019 section 9). Records of the file, ids already
   * local; they follow `structureUpdate` like decks. Day plans and exams only come from backups.
   */
  glossaries?: Glossary[];
  glossaryEntries?: GlossaryEntry[];
  /** Name for a glossary that entries refer to but that exists neither in the file nor locally. */
  fallbackGlossaryName?: string;
  links?: Link[];
  exams?: Exam[];
  dayPlans?: DayPlan[];
  unsupported: Record<string, number>;
}

export interface ImportProgress {
  phase: 'notes';
  done: number;
  total: number;
}

/** Numbers only, never content (ADR 0016 section 5). */
export interface ImportReport {
  notes: {
    created: number;
    updated: number;
    unchanged: number;
    /** Locally deleted notes stay deleted. */
    skippedDeleted: number;
    /** Unknown deck or fields that do not fit the card type. */
    skippedInvalid: number;
    /** The note's deck was deleted locally and stays deleted. */
    skippedDeckDeleted: number;
    /** Left out because the user chose so in an update (ADR 0037). */
    declined?: number;
    /** Both sides changed: the local version stays. */
    conflicts: number;
    /** Deleted here, back again: when a deck was replaced (ADR 0027) or on request (ADR 0032). */
    restored?: number;
    /** Same content, moved into the replaced deck (this and the next only when one was). */
    moved?: number;
    /** In the replaced deck or from the package, but not in the file: soft-deleted. */
    removed?: number;
  };
  cards: {
    created: number;
    restored: number;
    removed: number;
    /** Brought back without their learning state (ADR 0032). */
    reset?: number;
  };
  logs: { added: number; existing: number; discarded: number };
  decks: {
    created: number;
    updated: number;
    /** Only when a deck was replaced. */
    removed?: number;
    /** Deleted here, back again: on request, or to hold a new deck (ADR 0032). */
    restored?: number;
  };
  /** The sections below are missing in reports stored by versions before ADR 0019 section 9. */
  glossaries?: { created: number; updated: number };
  glossaryEntries?: {
    created: number;
    updated: number;
    unchanged: number;
    /** The entry's glossary was deleted locally and stays deleted. */
    skippedDeleted: number;
  };
  links?: { created: number; updated: number; unchanged: number; discarded: number };
  exams?: { created: number; updated: number; discarded: number };
  dayPlans?: { created: number; updated: number };
  unsupported: Record<string, number>;
  /** Ids of updated notes, for marking changed cards later. */
  updatedNoteIds: Id[];
  /** True if the signal stopped the run between two blocks; run again to continue. */
  aborted: boolean;
}
