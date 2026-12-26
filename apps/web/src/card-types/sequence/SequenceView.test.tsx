import { screen, within } from '@testing-library/react';
import type { SequenceFields } from '@kartei/card-types';
import { describe, expect, it } from 'vitest';
import { renderEditor, renderReview } from '../shared/testHarness';
import { sequenceView } from './SequenceView';

const fields: SequenceFields = {
  prompt: 'Sortiere die Mahlzeiten',
  steps: [
    { id: 'a', text: 'Frühstück' },
    { id: 'b', text: 'Mittagessen' },
  ],
  arrows: true,
};

const shown = () => screen.getAllByTestId('sequence-step').map((el) => el.textContent);

describe('sequence review', () => {
  it('offers a wrong order; checking it marks positions and shows the solution', async () => {
    const { onDetail, user } = await renderReview(sequenceView, fields);
    expect(shown()).toEqual(['Mittagessen', 'Frühstück']);
    expect(screen.getByTestId('sequence-arrow')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'dock' }));
    expect(onDetail).toHaveBeenCalledWith({ suggested: 'fail', response: { order: ['b', 'a'] } });
    for (const row of screen.getAllByTestId('sequence-answer')) {
      expect(row).toHaveAttribute('data-state', 'wrong');
    }
    const items = within(screen.getByTestId('sequence-solution')).getAllByRole('listitem');
    expect(items.map((i) => i.textContent?.trim())).toEqual(['Frühstück', 'Mittagessen']);
  });

  it('sorting with the buttons leads to a pass recommendation', async () => {
    const { onDetail, user } = await renderReview(sequenceView, fields);
    await user.click(screen.getByRole('button', { name: 'Schritt an Position 2 nach oben' }));
    await user.click(screen.getByRole('button', { name: 'dock' }));
    expect(onDetail).toHaveBeenCalledWith({ suggested: 'pass', response: { order: ['a', 'b'] } });
    expect(screen.queryByTestId('sequence-solution')).not.toBeInTheDocument();
  });
});

describe('sequence editor', () => {
  it('adds, reorders and removes steps without reusing ids', async () => {
    const { last, user } = await renderEditor(sequenceView, fields);
    await user.click(screen.getByRole('button', { name: 'Schritt 2 entfernen' }));
    await user.click(screen.getByRole('button', { name: 'Schritt hinzufügen' }));
    await user.type(screen.getByLabelText('Text von Schritt 2'), 'Abendessen');
    await user.click(screen.getByRole('button', { name: 'Schritt 2 nach oben' }));
    expect(last().steps.map((s) => s.text)).toEqual(['Abendessen', 'Frühstück']);
    expect(last().steps[0]!.id).not.toBe('b');
    expect(last().steps[1]!.id).toBe('a');
  });
});
