import type { FreeTextFields } from '@kartei/card-types';
import type { CardTypeView } from '../types';
import { FreeTextEditor } from './FreeTextEditor';
import { FreeTextReview } from './FreeTextReview';

export const freeTextView: CardTypeView<FreeTextFields> = {
  Editor: FreeTextEditor,
  Review: FreeTextReview,
};
