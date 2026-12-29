import type { FlowFields } from '@kartei/card-types';
import type { CardTypeView } from '../types';
import { FlowEditor } from './FlowEditor';
import { FlowReview } from './FlowReview';

export const flowView: CardTypeView<FlowFields> = {
  Editor: FlowEditor,
  Review: FlowReview,
  revealLabelKey: 'cardTypes.mnemonic.revealAll',
};
