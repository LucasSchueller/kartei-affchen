import {
  cardRefFor,
  parseFields,
  type CardFaces,
  type CardRef,
  type CardTypeDefinition,
} from '@kartei/card-types';
import type { StudyEntry } from '@kartei/session';
import { cardTypeRegistry, viewFor } from '../card-types/registry';
import type { CardTypeView } from '../card-types/types';

export type ResolvedCard =
  | {
      kind: 'ok';
      def: CardTypeDefinition<unknown>;
      view: CardTypeView<unknown> | undefined;
      /** The type's own review component for this card, if it has one. */
      Review: CardTypeView<unknown>['Review'];
      fields: unknown;
      ref: CardRef;
      /** Text faces for the default view; undefined when the type brings its own `Review`. */
      faces: CardFaces | undefined;
    }
  | { kind: 'unknownType' }
  | { kind: 'invalidFields'; error: unknown }
  | { kind: 'missingCard' };

/** Looks up definition and view and parses the fields; never throws (the UI shows a notice). */
export function resolveCard(entry: {
  note: Pick<StudyEntry['note'], 'type' | 'fields' | 'typeVersion'>;
  card: Pick<StudyEntry['card'], 'ordinal'>;
}): ResolvedCard {
  const { note, card } = entry;
  const def = cardTypeRegistry.get(note.type);
  if (!def) return { kind: 'unknownType' };
  let fields: unknown;
  try {
    fields = parseFields(def, note.fields, note.typeVersion);
  } catch (error) {
    return { kind: 'invalidFields', error };
  }
  let ref: CardRef | undefined;
  try {
    ref = cardRefFor(def, fields, card.ordinal);
  } catch (error) {
    return { kind: 'invalidFields', error };
  }
  if (!ref) return { kind: 'missingCard' };
  const view = viewFor(note.type);
  let faces: CardFaces | undefined;
  const Review = view?.Review && (view.usesReview?.(ref) ?? true) ? view.Review : undefined;
  if (!Review) {
    try {
      faces = def.faces(fields, ref);
    } catch (error) {
      return { kind: 'invalidFields', error };
    }
  }
  return { kind: 'ok', def, view, Review, fields, ref, faces };
}

/** Value of the rating button a suggestion points to (`fail`: grade 1, `pass`: first grade 3). */
export function recommendedValue(
  buttons: readonly { value: number; grade: number }[],
  suggested: 'fail' | 'pass' | undefined,
): number | undefined {
  if (!suggested) return undefined;
  const grade = suggested === 'fail' ? 1 : 3;
  return buttons.find((b) => b.grade === grade)?.value;
}
