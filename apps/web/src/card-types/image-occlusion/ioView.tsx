import type { IoFields } from '@kartei/card-types';
import type { CardTypeView } from '../types';
import { imageOcclusionEditorView } from './ioEditorView';
import { IoReview } from './IoReview';

/** Image occlusion: SVG review in the study view, Konva editor as its own lazy chunk. */
export const ioView: CardTypeView<IoFields> = {
  Editor: imageOcclusionEditorView.Editor,
  Review: IoReview,
  revealLabelKey: 'study.revealAll',
  solutionNeedsReview: true,
};
