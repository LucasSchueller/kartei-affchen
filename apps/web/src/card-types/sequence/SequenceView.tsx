import type { SequenceFields } from '@kartei/card-types';
import type { CardTypeView } from '../types';
import { SequenceEditor } from './SequenceEditor';
import { SequenceReview } from './SequenceReview';

export const sequenceView: CardTypeView<SequenceFields> = {
  Editor: SequenceEditor,
  Review: SequenceReview,
  revealLabelKey: 'study.check',
};
