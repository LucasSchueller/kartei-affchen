import { builtinCardTypes, createRegistry } from '@kartei/card-types';
import { basicView } from './basic/BasicView';
import { clozeView } from './cloze/ClozeView';
import { choiceView } from './choice/ChoiceView';
import { ioView } from './image-occlusion/ioView';
import type { CardTypeView } from './types';

export type { CardTypeView, ReviewProps, RevealDetail } from './types';

export const cardTypeRegistry = createRegistry(builtinCardTypes());

const views = new Map<string, CardTypeView<unknown>>([
  ['basic', basicView as unknown as CardTypeView<unknown>],
  ['cloze', clozeView as unknown as CardTypeView<unknown>],
  ['choice', choiceView as unknown as CardTypeView<unknown>],
  ['image-occlusion', ioView as unknown as CardTypeView<unknown>],
]);

export function viewFor(typeId: string): CardTypeView<unknown> | undefined {
  return views.get(typeId);
}

/** Replaces the view of a type (tests); returns a function that restores the previous one. */
export function overrideView(typeId: string, view: CardTypeView<unknown>): () => void {
  const previous = views.get(typeId);
  views.set(typeId, view);
  return () => {
    if (previous) views.set(typeId, previous);
    else views.delete(typeId);
  };
}
