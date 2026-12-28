import type { TableFields } from '@kartei/card-types';
import type { CardTypeView } from '../types';
import { TableEditor } from './TableEditor';
import { TableReview } from './TableReview';

export const tableView: CardTypeView<TableFields> = {
  Editor: TableEditor,
  Review: TableReview,
  // The whole table is uncovered row by row.
  tapReveals: (card) => card.key !== 'all',
};
