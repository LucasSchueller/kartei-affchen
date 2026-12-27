import type { MnemonicFields } from '@kartei/card-types';
import type { CardTypeView } from '../types';
import { MnemonicEditor } from './MnemonicEditor';
import { MnemonicReview } from './MnemonicReview';

export const mnemonicView: CardTypeView<MnemonicFields> = {
  Editor: MnemonicEditor,
  Review: MnemonicReview,
  revealLabelKey: 'cardTypes.mnemonic.revealAll',
};
