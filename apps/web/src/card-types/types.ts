import type { ComponentType } from 'react';
import type { CardRef, FieldIssue, SuggestedRating } from '@kartei/card-types';
import type { ReviewMode } from '@kartei/session';

/** What a review view reports when the card is revealed (ADR 0010 section 2). */
export interface RevealDetail {
  suggested?: SuggestedRating;
  response?: Readonly<Record<string, unknown>>;
}

export interface ReviewProps<F> {
  fields: F;
  card: CardRef;
  mode: ReviewMode;
  revealed: boolean;
  /** Increments when the user triggers the primary action (dock button or space). */
  revealSignal: number;
  onReveal: (detail?: RevealDetail) => void;
  /** Sub-items marked as not known in this showing (image occlusion). */
  onFailedSubItemsChange?: (ids: readonly string[]) => void;
  /** Sub-items marked as not known in the latest effective log of this card. */
  previousFailedSubItems: readonly string[];
  resolveMedia: (id: string) => string | undefined;
}

export interface EditorProps<F> {
  fields: F;
  onChange: (fields: F) => void;
  /** Semantic issues from `def.validate`. */
  issues: readonly FieldIssue[];
}

/** Editor and review components of a card type (ADR 0010 section 2). */
export interface CardTypeView<F> {
  Editor: ComponentType<EditorProps<F>>;
  /** Missing = default text view from `faces` (basic, cloze). */
  Review?: ComponentType<ReviewProps<F>>;
  /** Limits `Review` to some cards of the type; missing = every card (others use the text view). */
  usesReview?: (card: CardRef) => boolean;
  /**
   * The pair quiz shows the solution through `Review` instead of the text faces (the faces would
   * not say which part of an image is asked).
   */
  solutionNeedsReview?: boolean;
  /**
   * `Review` has nothing to operate for this card, so tapping anywhere on it reveals it. Cards
   * without a `Review` always do (`study/useCardTap.ts`).
   */
  tapReveals?: (card: CardRef) => boolean;
  /** i18n key of the primary action before revealing (default `study.reveal`). */
  revealLabelKey?: string;
}
