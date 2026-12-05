import type { ChoiceFields } from '@kartei/card-types';
import type { CardTypeView } from '../types';
import { ChoiceEditor } from './ChoiceEditor';
import { ChoiceReview } from './ChoiceReview';

export const choiceView: CardTypeView<ChoiceFields> = {
  Editor: ChoiceEditor,
  Review: ChoiceReview,
  revealLabelKey: 'study.check',
};
