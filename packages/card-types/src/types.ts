import type { z } from 'zod';

/** Stored identity of a card inside a note: stable key plus its ordinal. */
export interface CardRef {
  key: string;
  ordinal: number;
}

export interface CardSpec {
  ordinal: number;
  key: string;
}

/** Markdown of both sides with render hints; text fallback for every type. */
export interface CardFaces {
  front: string;
  back: string;
  /** Cloze rendering: which cloze numbers are active on this card. */
  cloze?: { active: readonly number[] | 'all' };
}

/** Separately markable part of a card (image occlusion); ids go into `failedSubItems`. */
export interface SubItem {
  id: string;
  label: string;
}

/** Semantic problem of a note's fields; `messageKey` is an i18n key. */
export interface FieldIssue {
  path: string;
  messageKey: string;
  params?: Record<string, string | number>;
}

export type SuggestedRating = 'fail' | 'pass';

export interface GradeResult {
  correct: boolean;
  suggested: SuggestedRating;
  detail?: Readonly<Record<string, unknown>>;
}

/** Something a note contains that `CardTypeDefinition.faces` leaves out. */
export interface HiddenContent {
  /** i18n key of the name or statement. */
  labelKey: string;
  /** Content of the note, if the label alone does not say it. */
  text?: string;
}

/** Pure definition of a card type. Views (editor, review) live in the web app. */
export interface CardTypeDefinition<F> {
  id: string;
  version: number;
  /** i18n key of the type's display name. */
  labelKey: string;
  /** Icon name from `@kartei/ui` `IconName` (plain string, no UI dependency). */
  icon: string;
  fieldsSchema: z.ZodType<F>;
  emptyFields(): F;
  generateCards(fields: F): CardSpec[];
  /**
   * Short plain title for lists. `repeated` holds titles many notes share (a topic above every
   * question): the title then comes from what follows, if there is anything.
   */
  summary(fields: F, repeated?: ReadonlySet<string>): string;
  /**
   * Texts a search looks through, as Markdown. Without it every string in the fields counts, also
   * ids and settings, which only fits types whose fields hold nothing but text.
   */
  searchTexts?(fields: F): string[];
  /** Text faces of one card (list preview, default review view, later Anki export). */
  faces(fields: F, card: CardRef): CardFaces;
  /** What the faces do not show, for places where a person approves a note by its faces. */
  hidden?(fields: F): HiddenContent[];
  /** Semantic checks beyond the schema; an empty array means savable. */
  validate(fields: F): FieldIssue[];
  /** Media ids referenced by the note (default: `media:<id>` in all string fields). */
  mediaIds?(fields: F): string[];
  /** Separately markable parts of a card. */
  subItems?(fields: F, card: CardRef): SubItem[];
  /** Automatic check of an answer. */
  grade?(fields: F, card: CardRef, response: unknown): GradeResult;
  migrate?(old: unknown, fromVersion: number): F;
}
