import { builtinCardTypes, createRegistry } from '@kartei/card-types';
import { ICON_NAMES, type IconName } from '@kartei/ui';
import { basicView } from './basic/BasicView';
import { clozeView } from './cloze/ClozeView';
import { choiceView } from './choice/ChoiceView';
import { explainView } from './explain/ExplainView';
import { flowView } from './flow/FlowView';
import { freeTextView } from './free-text/FreeTextView';
import { ioView } from './image-occlusion/ioView';
import { matchView } from './match/MatchView';
import { mnemonicView } from './mnemonic/MnemonicView';
import { sequenceView } from './sequence/SequenceView';
import { tableView } from './table/TableView';
import type { CardTypeView } from './types';

export type { CardTypeView, ReviewProps, RevealDetail } from './types';

export const cardTypeRegistry = createRegistry(builtinCardTypes());

/** Icon of a card type; definitions name it as a plain string. */
export function cardTypeIcon(name: string): IconName {
  return (ICON_NAMES as readonly string[]).includes(name) ? (name as IconName) : 'fileText';
}

const views = new Map<string, CardTypeView<unknown>>([
  ['basic', basicView as unknown as CardTypeView<unknown>],
  ['cloze', clozeView as unknown as CardTypeView<unknown>],
  ['choice', choiceView as unknown as CardTypeView<unknown>],
  ['free-text', freeTextView as unknown as CardTypeView<unknown>],
  ['explain', explainView as unknown as CardTypeView<unknown>],
  ['image-occlusion', ioView as unknown as CardTypeView<unknown>],
  ['sequence', sequenceView as unknown as CardTypeView<unknown>],
  ['flow', flowView as unknown as CardTypeView<unknown>],
  ['table', tableView as unknown as CardTypeView<unknown>],
  ['mnemonic', mnemonicView as unknown as CardTypeView<unknown>],
  ['match', matchView as unknown as CardTypeView<unknown>],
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
