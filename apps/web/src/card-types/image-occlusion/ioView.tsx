import type { IoFields } from '@kartei/card-types';
import type { CardTypeView } from '../types';
import { IoReview } from './IoReview';

/**
 * View of image occlusion. The editor (C15, lazy Konva chunk) replaces the placeholder;
 * until then only the review side exists.
 */
export const ioView: CardTypeView<IoFields> = {
  Editor: () => null,
  Review: IoReview,
  revealLabelKey: 'study.revealAll',
};
