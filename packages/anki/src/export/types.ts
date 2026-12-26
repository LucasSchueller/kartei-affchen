import type { Card, CardSchedule, Deck, Id, Media, Note, ReviewLog, Source } from '@kartei/core';

/** Everything an export reads from the store, already limited to the chosen decks. */
export interface ExportSource {
  /** All live decks (ancestors of chosen decks are needed for the names). */
  decks: Deck[];
  notes: Note[];
  cardsByNote: Map<Id, Card[]>;
  /** Only filled for an export with learning progress. */
  logsByCard: Map<Id, ReviewLog[]>;
  sources: Source[];
  media: Map<Id, Media>;
  getMedia(id: Id): Promise<Uint8Array | null>;
}

/** Words the export writes into the cards themselves; they come from the UI's translations. */
export interface ExportLabels {
  sources: string;
  page: string;
  annotation: string;
  keywords: string;
  /** Placeholders for media that are not on this device. */
  imageMissing: string;
  audioMissing: string;
}

export type NotetypeKey = 'basic' | 'basicReversed' | 'cloze' | 'imageOcclusion';

export interface ExportCard {
  /** Template index, or cloze number minus one. */
  ord: number;
  position: string;
  suspended: boolean;
  /** Only with learning progress. */
  schedule?: CardSchedule;
  logs: ReviewLog[];
}

/** One note in Anki's terms: field HTML, GUID, deck name with `::`. */
export interface ExportNote {
  guid: string;
  notetype: NotetypeKey;
  fields: string[];
  tags: string[];
  /** Seconds since epoch; Anki updates an existing note only if this grew. */
  modified: number;
  createdMs: number;
  deck: string;
  cards: ExportCard[];
}

/** Numbers only, never content. */
export interface ExportReport {
  decks: number;
  notes: number;
  cards: number;
  reviews: number;
  media: number;
  /** Notes of other card types, written as "Basic" with rendered sides. */
  asBasic: number;
  /** Referenced media without a stored file. */
  missingMedia: number;
}

export interface ExportModel {
  /** Full deck names, parents before children. */
  decks: string[];
  notes: ExportNote[];
  /** File name in the package → media id. */
  media: Map<string, Id>;
  report: ExportReport;
}
