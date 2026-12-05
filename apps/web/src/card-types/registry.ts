import type { ComponentType } from 'react';
import { builtinCardTypes, createRegistry } from '@kartei/card-types';
import { basicView } from './basic/BasicView';

/** Editor component of a card type (ADR 0005); review views follow with the study UI. */
export interface CardTypeView<F> {
  Editor: ComponentType<{ fields: F; onChange: (fields: F) => void }>;
}

export const cardTypeRegistry = createRegistry(builtinCardTypes());

const views = new Map<string, CardTypeView<unknown>>([
  ['basic', basicView as unknown as CardTypeView<unknown>],
]);

export function viewFor(typeId: string): CardTypeView<unknown> | undefined {
  return views.get(typeId);
}
