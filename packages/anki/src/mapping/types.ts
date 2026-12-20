import type { Clock, Id } from '@kartei/core';
import type { HtmlDropped } from '@kartei/content';
import type { RevlogStats } from './revlog.js';

/** One media file as stored by the resolver (ADR 0015 section 6). */
export interface ResolvedMedia {
  mediaId: Id;
  mime: string;
  /** Stored size (images only). */
  width?: number;
  height?: number;
  /** Size of the original file before scaling (images only), for pixel coordinates. */
  originalWidth?: number;
  originalHeight?: number;
}

/**
 * Stores (or finds) the media file an Anki note refers to by name. Injected so the mapping stays
 * free of DOM and storage (worker: hash, dedupe, WebP; tests: a fake). `null` = missing or not
 * accepted (SVG). Called at most once per name and mapping run. A thrown error stops the run.
 */
export interface MediaResolver {
  resolve(name: string): Promise<ResolvedMedia | null>;
}

export interface MapAnkiOptions {
  media: MediaResolver;
  now: Clock;
  /** Put all imported root decks below one new deck with this name (default: no). */
  rootDeck?: { name: string };
}

/** Numbers for the analysis and the import report; never content (notetype names only). */
export interface AnkiMappingStats {
  notes: {
    /** Anki notes in the collection. */
    total: number;
    /** Created notes per target type. */
    basic: number;
    cloze: number;
    /** Notes created the fallback way (one per template with a card). */
    fallback: number;
    /** Anki notes without any card. */
    skippedNoCards: number;
    /** Anki notes of an unknown notetype. */
    skippedNoNotetype: number;
    /** Image occlusion notes created (native notes and merged add-on groups). */
    imageOcclusion: number;
    /** Regular mapping failed, the note went the fallback way. */
    errors: number;
    /** Even the fallback failed: the note is missing. */
    skippedError: number;
  };
  /** Image occlusion details (ADR 0015 section 5). */
  io: {
    /** Native notes taken over as image occlusion. */
    native: number;
    /** Add-on groups merged into one note each, and the Anki notes they came from. */
    addonGroups: number;
    addonNotes: number;
    /** Masks created. */
    shapes: number;
    /** Text labels (no occlusion) left out. */
    textSkipped: number;
    /** Shapes left out: unknown kind (path, line …), invalid or too small. */
    unsupportedShapes: number;
    /** Rotated or skewed shapes turned into polygons. */
    rotated: number;
    /** Native notes with pixel coordinates (converted to fractions). */
    pixelNotes: number;
    /** Masks with a coordinate outside the image (clamped). */
    clamped: number;
    /** Add-on groups whose mask file could not be read. */
    svgUnreadable: number;
    /** Occlusion notes (native) or add-on notes that went the fallback way. */
    fallback: number;
  };
  /** Anki notes that went the fallback way, per notetype name. */
  fallbackByNotetype: Record<string, number>;
  cards: {
    total: number;
    mapped: number;
    /** Anki cards without a counterpart (e.g. `c3` with no `{{c3::…}}`): not created. */
    empty: number;
    suspended: number;
    flagged: number;
    /** Buried in Anki: not taken over (only lasts a day there). */
    buriedIgnored: number;
    /** Learning state in Anki but no review in the revlog: imported as new. */
    stateWithoutHistory: number;
    /** New in Anki but with counted reviews (old "forget" without a revlog entry): will not be new here. */
    newWithHistory: number;
    /** In a filtered deck: imported into their original deck. */
    fromFilteredDeck: number;
    /** In another deck than the first card of their note: the note keeps one deck. */
    otherDeck: number;
    /** Deck missing in the collection: imported into the default deck. */
    deckMissing: number;
  };
  logs: RevlogStats & {
    total: number;
    /** Entries of cards that were not created (empty cards, skipped notes). */
    ofEmptyCards: number;
    ofSkippedNotes: number;
    /** Entries whose card does not exist in the collection. */
    orphan: number;
  };
  media: {
    referenced: number;
    resolved: number;
    missing: number;
    /** SVG files are never taken over. */
    svg: number;
    /** Files in the collection no imported note refers to. */
    unused: number;
  };
  decks: { created: number; filteredSkipped: number; parentsCreated: number };
  /** Simplified formatting (colour, font, underline …) summed over all fields. */
  html: HtmlDropped;
}
