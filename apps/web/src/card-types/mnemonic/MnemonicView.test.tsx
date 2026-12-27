import { screen } from '@testing-library/react';
import type { MnemonicFields } from '@kartei/card-types';
import { describe, expect, it } from 'vitest';
import { renderEditor, renderReview } from '../shared/testHarness';
import { mnemonicView } from './MnemonicView';

const fields: MnemonicFields = {
  word: 'NO',
  prompt: 'Himmelsrichtungen',
  letters: [
    { id: 'n', letter: 'N', meaning: 'Norden' },
    { id: 'o', letter: 'O', meaning: 'Osten' },
  ],
};

describe('mnemonic review', () => {
  it('uncovers letter by letter and marks a gap', async () => {
    const { onDetail, onFailed, user } = await renderReview(mnemonicView, fields, {
      card: { key: 'all', ordinal: 1 },
    });
    const rows = screen.getAllByTestId('mark-row');
    await user.click(rows[0]!);
    expect(screen.getByText('Norden')).toBeVisible();
    expect(screen.queryByText('Osten')).not.toBeInTheDocument();
    await user.click(rows[1]!);
    expect(onDetail).toHaveBeenCalledWith(undefined);
    await user.click(rows[1]!);
    expect(onFailed).toHaveBeenLastCalledWith(['o']);
    expect(onDetail).toHaveBeenLastCalledWith({ suggested: 'fail' });
  });
});

describe('mnemonic editor', () => {
  it('builds the rows from the word only while they are empty', async () => {
    const { last, user } = await renderEditor(mnemonicView, {
      word: '',
      prompt: '',
      letters: [{ id: 'a', letter: '', meaning: '' }],
    });
    await user.type(screen.getByLabelText('Merkwort'), 'ab c');
    await user.click(screen.getByRole('button', { name: 'Buchstaben aus dem Wort übernehmen' }));
    expect(last().letters.map((l) => l.letter)).toEqual(['a', 'b', 'c']);
    expect(new Set(last().letters.map((l) => l.id)).size).toBe(3);
    expect(
      screen.queryByRole('button', { name: 'Buchstaben aus dem Wort übernehmen' }),
    ).not.toBeInTheDocument();
  });
});
