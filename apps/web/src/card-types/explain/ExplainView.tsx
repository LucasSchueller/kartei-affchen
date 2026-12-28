import type { ExplainFields } from '@kartei/card-types';
import type { CardTypeView } from '../types';
import { ExplainEditor } from './ExplainEditor';
import { ExplainReview } from './ExplainReview';

export const explainView: CardTypeView<ExplainFields> = {
  Editor: ExplainEditor,
  Review: ExplainReview,
  tapReveals: () => true,
};
