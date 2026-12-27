import type { WorkerErrorDetail } from '../errors/workerError';
import type { AnkiMappingStats } from '@kartei/anki';
import type { Deck, Id, Preset } from '@kartei/core';
import type {
  ImportBundle,
  ImportReport,
  NoteOffer,
  NoteRef,
  PackageInfo,
  ReplaceSettings,
  RestoreDeleted,
  UpdateChoices,
} from '@kartei/format';
import type { LernpaketMediaStats } from './lernpaket';
import type { MediaResolverStats } from './mediaResolver';

/*
 * Messages between the main thread and the import worker (ADR 0015 section 10, plan M4 F11).
 * Only numbers, codes and notetype names travel, no note content. The one exception are the notes
 * of a shared package in the analysis, which the user compares with their own (ADR 0037).
 */

/** Name of the parent deck for "put everything below one deck" (user data, like the tag `Anki-Import::Prüfen`). */
export const ANKI_PARENT_DECK_NAME = 'Anki-Import';

/** Options the dialog collects before the import (plan M4 F12). */
export interface ImportOptions {
  /** Put all imported root decks below one new deck `ANKI_PARENT_DECK_NAME`. */
  underParentDeck: boolean;
  /**
   * Anki only. True: an edit made here wins over a changed source (rule `ifSourceChanged`); false:
   * the file always wins. A shared package is merged instead (`update`).
   */
  keepLocalChanges: boolean;
  /** Name (UI text) of the glossary that takes loose glossary entries of a Lernpaket. */
  fallbackGlossaryName?: string;
  /**
   * Replace this deck with the file (ADR 0027). The file always wins then, and the two options
   * above have no effect.
   */
  replaceDeckId?: Id;
  /** With `replaceDeckId`: whose name, look and study settings hold. Default 'keep'. */
  replaceSettings?: ReplaceSettings;
  /** Bring back what was deleted here (ADR 0032); missing: it stays deleted. */
  restoreDeleted?: RestoreChoice;
  /** Shared packages: what happens to each group of notes (ADR 0037). Default: `DEFAULT_UPDATE`. */
  update?: UpdateChoices;
}

/** With the learning state from before the deletion, or as new cards. */
export type RestoreChoice = RestoreDeleted['progress'];

export const DEFAULT_IMPORT_OPTIONS: ImportOptions = {
  underParentDeck: false,
  keepLocalChanges: true,
};

export type ImportFormat = 'anki' | 'lernpaket';

/** Main thread → import worker. */
export type ImportRequest =
  | { type: 'analyse'; file: Blob; name: string }
  | { type: 'import'; file: Blob; name: string; options: ImportOptions }
  /** Stops after the running block and answers with a report that has `aborted: true`. */
  | { type: 'cancel' };

/** Where the run is (ADR 0015 section 10). `done`/`total` count notes in `notes`, otherwise are 0 or 1. */
export interface ImportProgressMessage {
  phase: 'read' | 'analyse' | 'media' | 'notes' | 'finish';
  done: number;
  total: number;
}

/** A hint for the dialog: `code` is an i18n suffix (`import.hint.<code>`), `count` the number. */
export interface ImportHint {
  code:
    | 'unknownNotetype'
    | 'fallbackNotes'
    | 'imageOcclusionFallback'
    | 'imageOcclusionShapesLeftOut'
    | 'skippedNoCards'
    | 'skippedError'
    | 'mediaMissing'
    | 'mediaSvg'
    | 'stateWithoutHistory'
    | 'formattingSimplified'
    | 'mediaDiscarded'
    | 'unsupportedContent';
  count: number;
}

/** What a file contains and what would happen; nothing was written (ADR 0015 section 1). */
export interface ImportAnalysis {
  format: ImportFormat;
  /** `.lernpaket` only: a full backup (restore) or a shared package. */
  kind?: 'share' | 'backup';
  counts: {
    notes: number;
    cards: number;
    logs: number;
    media: number;
    decks: number;
    /** `.lernpaket` only; Anki files know neither sources nor a glossary. */
    sources?: number;
    glossaryEntries?: number;
  };
  hints: ImportHint[];
  /** Mapping numbers of an Anki file (notetype names only as keys of `fallbackByNotetype`). */
  anki?: AnkiMappingStats;
  /** Free space after the import would need `neededBytes`; `availableBytes` is null if the browser does not say. */
  space: { neededBytes: number; availableBytes: number | null };
  /**
   * Decks, presets and note ids of the file, to show what replacing a deck would do and what stays
   * deleted. Missing for a file without notes. Never logged or stored.
   */
  contents?: {
    decks: Deck[];
    presets: Preset[];
    notes: NoteRef[];
    lostNotes?: NonNullable<ImportBundle['lostNotes']>;
    /** Shared packages only: which package it is, and its notes to compare with the ones here. */
    offer?: { package: PackageInfo; notes: NoteOffer[] };
  };
}

/** Result of a run, also kept as the last report in `meta` (numbers only). */
export interface ImportRunReport {
  /** ISO time the run ended. */
  at: string;
  format: ImportFormat;
  report: Omit<ImportReport, 'updatedNoteIds'> & { updatedNotes: number };
  anki?: AnkiMappingStats;
  media?: MediaResolverStats;
  /** Media numbers of a `.lernpaket` run. */
  lernpaketMedia?: LernpaketMediaStats;
  /** True if the settings of a backup were taken over (only into an empty database). */
  settingsApplied?: boolean;
}

/**
 * Error codes the dialog translates (`import.error.<code>`): own codes, `anki_*` for reader errors
 * and `KarteiError` codes of the database.
 */
export const IMPORT_ERROR_CODES = [
  'unsupported_format',
  'not_enough_space',
  'unreadable',
  'media_failed',
  'lernpaket_not_a_zip',
  'lernpaket_not_a_lernpaket',
  'lernpaket_unsupported_version',
  'lernpaket_bad_json',
  'lernpaket_invalid',
  'lernpaket_too_large',
  'anki_not_a_zip',
  'anki_no_collection',
  'anki_dummy_only',
  'anki_bad_database',
  'anki_bad_media_list',
  'anki_bad_compression',
  'anki_bad_protobuf',
  'anki_bad_schema',
  'anki_bad_archive',
  'anki_too_large',
  'not_found',
  'gone',
  'stale',
  'validation',
  'storage_quota',
  'storage_unavailable',
  'storage_interrupted',
  'version_change',
  'blocked',
  'conflict',
  'network',
  'unknown',
] as const;

export type ImportErrorCode = (typeof IMPORT_ERROR_CODES)[number];

/** Import worker → main thread. */
export type ImportResponse =
  /** After each block of notes and at each phase change. The data is written when `phase` is `notes`. */
  | { type: 'progress'; progress: ImportProgressMessage }
  | { type: 'analysis'; analysis: ImportAnalysis }
  | { type: 'report'; report: ImportRunReport }
  | { type: 'error'; code: ImportErrorCode; detail?: WorkerErrorDetail };
