/** Neutral intermediate representation of an Anki collection (no mapping to our own model). */

export type AnkiVariant = 'anki21b' | 'anki21' | 'anki2';
export type AnkiContainer = 'apkg' | 'colpkg';
export type AnkiSchema = 'legacy' | 'v18';

export interface AnkiDeck {
  id: number;
  /** Full name with `::` as separator (Anki's internal 0x1f is normalised). */
  name: string;
  /** Name split into hierarchy levels. */
  path: string[];
  /** Id of the parent deck if it exists in the collection. */
  parentId: number | null;
  description: string;
  isFiltered: boolean;
}

export interface AnkiField {
  ord: number;
  name: string;
  sticky: boolean;
  rtl: boolean;
  description: string;
  /** Anki's field tag (`config.tag`), e.g. the role of an image occlusion field; null if unset. */
  tag: number | null;
}

export interface AnkiTemplate {
  ord: number;
  name: string;
  questionFormat: string;
  answerFormat: string;
}

export interface AnkiNotetype {
  id: number;
  name: string;
  kind: 'standard' | 'cloze';
  /** Anki's `original_stock_kind` (v18 only, 6 = image occlusion), otherwise null. */
  stockKind: number | null;
  /** True for the stock image occlusion notetype (or a copy of it). */
  isImageOcclusion: boolean;
  css: string;
  sortFieldIndex: number;
  fields: AnkiField[];
  templates: AnkiTemplate[];
}

export interface AnkiNote {
  id: number;
  guid: string;
  notetypeId: number;
  /** Seconds since epoch. */
  modified: number;
  tags: string[];
  /** Field values in notetype field order. */
  fields: string[];
}

export interface AnkiCard {
  id: number;
  noteId: number;
  deckId: number;
  /** Template index (or cloze number minus one). */
  ord: number;
  modified: number;
  /** 0 new, 1 learning, 2 review, 3 relearning. */
  type: number;
  /** -3..-1 suspended/buried, 0 new, 1 learn, 2 review, 3 day-learn, 4 preview. */
  queue: number;
  /** Meaning depends on `type` (position, seconds, or days since collection creation). */
  due: number;
  /** Positive days or negative seconds. */
  interval: number;
  /** Ease factor in permille (2500 = 250 %). */
  factor: number;
  reps: number;
  lapses: number;
  left: number;
  originalDue: number;
  originalDeckId: number;
  flags: number;
  /** Raw `data` column (JSON with FSRS memory state in newer versions). */
  data: string;
}

export interface AnkiRevlogEntry {
  /** Review time in milliseconds since epoch, doubles as the id. */
  id: number;
  cardId: number;
  /** 1 again, 2 hard, 3 good, 4 easy (0 for manual entries). */
  ease: number;
  interval: number;
  lastInterval: number;
  factor: number;
  /** Time spent in milliseconds. */
  time: number;
  /** 0 learn, 1 review, 2 relearn, 3 filtered, 4 manual, 5 reschedule. */
  type: number;
}

export interface AnkiMedia {
  /** Media file names (as referenced from note fields). */
  names(): string[];
  /** Loads one file on demand, returns null for unknown names. Decompresses where needed. */
  get(name: string): Uint8Array | null;
}

export interface AnkiCollection {
  variant: AnkiVariant;
  container: AnkiContainer;
  schema: AnkiSchema;
  /** True if the package carried the "please update Anki" placeholder `collection.anki2`. */
  dummyDetected: boolean;
  /** Collection creation time in seconds (basis for day-based `due`). */
  created: number;
  decks: AnkiDeck[];
  notetypes: AnkiNotetype[];
  notes: AnkiNote[];
  cards: AnkiCard[];
  revlog: AnkiRevlogEntry[];
  media: AnkiMedia;
}

export type AnkiErrorCode =
  | 'NOT_A_ZIP'
  | 'NO_COLLECTION'
  | 'DUMMY_ONLY'
  | 'BAD_DATABASE'
  | 'BAD_MEDIA_LIST'
  | 'BAD_COMPRESSION'
  | 'BAD_PROTOBUF'
  | 'BAD_SCHEMA'
  | 'BAD_ARCHIVE'
  | 'TOO_LARGE';

export class AnkiError extends Error {
  readonly code: AnkiErrorCode;
  constructor(code: AnkiErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'AnkiError';
    this.code = code;
  }
}

/** Upper bounds against decompression bombs. Sizes are in bytes. */
export interface ReadLimits {
  /** Largest single zip entry or zstd output (default 256 MiB; lower it on mobile devices). */
  maxEntryBytes?: number;
  /** Sum of the declared uncompressed sizes of all zip entries (default 8 GiB; a plausibility bound, not a memory guard). */
  maxTotalBytes?: number;
}

export interface ReadOptions {
  limits?: ReadLimits;
  /**
   * Forwarded to sql.js, needed in browsers to locate `sql-wasm.wasm`. sql.js is initialised once
   * per options object (identity), so pass the same object on every call to reuse the instance.
   */
  sqlJs?: {
    locateFile?: (file: string) => string;
    wasmBinary?: ArrayBuffer;
  };
  /** Container kind, usually derived from the file extension. Defaults to `apkg`. */
  container?: AnkiContainer;
}
