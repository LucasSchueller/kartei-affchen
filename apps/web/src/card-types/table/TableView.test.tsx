import { screen } from '@testing-library/react';
import type { TableFields } from '@kartei/card-types';
import { describe, expect, it } from 'vitest';
import { renderEditor, renderReview } from '../shared/testHarness';
import { tableView } from './TableView';

const fields: TableFields = {
  title: 'Der Mars',
  rows: [
    { id: 'x', label: 'Farbe', value: 'rot' },
    { id: 'y', label: 'Monde', value: 'zwei' },
  ],
  mode: 'explore',
};
const all = { key: 'all', ordinal: 1 };
const rows = () => screen.getAllByTestId('mark-row');

describe('table review (explore)', () => {
  it('opens rows one by one, a second tap marks, the last one reveals', async () => {
    const { onDetail, onFailed, user } = await renderReview(tableView, fields, { card: all });
    expect(screen.queryByText('rot')).not.toBeInTheDocument();
    await user.click(rows()[0]!);
    expect(screen.getByText('rot')).toBeVisible();
    await user.click(rows()[0]!);
    expect(rows()[0]).toHaveAttribute('data-state', 'failed');
    expect(onFailed).toHaveBeenLastCalledWith(['x']);
    expect(onDetail).not.toHaveBeenCalled();
    rows()[1]!.focus();
    await user.keyboard('{Enter}');
    expect(onDetail).toHaveBeenCalledWith({ suggested: 'fail' });
    // Unmarking after the reveal takes the recommendation back.
    await user.click(rows()[0]!);
    expect(onDetail).toHaveBeenLastCalledWith(undefined);
    expect(onFailed).toHaveBeenLastCalledWith([]);
  });

  it('highlights last time’s mistakes and the dock opens everything', async () => {
    const { onDetail, user } = await renderReview(tableView, fields, {
      card: all,
      previous: ['y'],
    });
    expect(rows()[1]).toHaveAttribute('data-previous', 'true');
    expect(rows()[0]).not.toHaveAttribute('data-previous');
    expect(rows()[1]).toHaveTextContent('zuletzt nicht gewusst');
    await user.click(screen.getByRole('button', { name: 'dock' }));
    expect(screen.getByText('zwei')).toBeVisible();
    expect(onDetail).toHaveBeenCalledWith(undefined);
  });
});

describe('table review (per row)', () => {
  it('shows the other rows and hides only the asked value', async () => {
    const { onDetail, user } = await renderReview(
      tableView,
      { ...fields, mode: 'perRow' as const },
      { card: { key: 'r:y', ordinal: 2 } },
    );
    expect(screen.getByText('rot')).toBeVisible();
    expect(screen.queryByText('zwei')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'dock' }));
    expect(screen.getByText('zwei')).toBeVisible();
    expect(onDetail).toHaveBeenCalledWith(undefined);
  });
});

describe('table editor', () => {
  it('switches the mode and keeps row ids when reordering', async () => {
    const { last, user } = await renderEditor(tableView, fields);
    await user.click(screen.getByLabelText('Eine Karte je Zeile'));
    await user.click(screen.getByRole('button', { name: 'Zeile 2 nach oben' }));
    await user.click(screen.getByRole('button', { name: 'Zeile hinzufügen' }));
    await user.type(screen.getByLabelText('Merkmal in Zeile 3'), 'Ringe');
    expect(last().mode).toBe('perRow');
    expect(last().rows.map((r) => r.label)).toEqual(['Monde', 'Farbe', 'Ringe']);
    expect(
      last()
        .rows.slice(0, 2)
        .map((r) => r.id),
    ).toEqual(['y', 'x']);
    expect(new Set(last().rows.map((r) => r.id)).size).toBe(3);
  });
});
