import type { MatchFields } from '@kartei/card-types';
import type { CardTypeView } from '../types';
import { MatchEditor } from './MatchEditor';
import { MatchReview } from './MatchReview';

export const matchView: CardTypeView<MatchFields> = {
  Editor: MatchEditor,
  Review: MatchReview,
  revealLabelKey: 'study.check',
};
