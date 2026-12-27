import { screen, within } from '@testing-library/react';
import type { MatchFields } from '@kartei/card-types';
import { describe, expect, it } from 'vitest';
import { renderEditor, renderReview } from '../shared/testHarness';
import { matchView } from './MatchView';

const fields: MatchFields = {
  prompt: 'Wer macht was?',
  pairs: [
    { id: 'k', left: 'Katze', right: 'miau' },
    { id: 'h', left: 'Hund', right: 'wuff' },
  ],
};

const left = (name: string) => screen.getByRole('button', { name: new RegExp(`\\d\\s*${name}`) });
const right = (name: string) =>
  screen.getAllByTestId('match-right').find((el) => el.textContent?.includes(name))!;

describe('match review', () => {
  it('assigns by tapping left then right, by keyboard too, and recommends pass', async () => {
    const { onDetail, user } = await renderReview(matchView, fields);
    await user.click(left('Katze'));
    await user.click(right('miau'));
    left('Hund').focus();
    await user.keyboard('{Enter}');
    right('wuff').focus();
    await user.keyboard(' ');
    await user.click(screen.getByRole('button', { name: 'dock' }));
    expect(onDetail).toHaveBeenCalledWith({
      suggested: 'pass',
      response: { pairs: { k: 'k', h: 'h' } },
    });
    expect(screen.queryByTestId('match-solution')).not.toBeInTheDocument();
  });

  it('unassigns again, moves a used right side and shows the solution', async () => {
    const { onDetail, user } = await renderReview(matchView, fields);
    await user.click(left('Katze'));
    await user.click(right('wuff'));
    await user.click(screen.getByRole('button', { name: 'Zuordnung 1 lösen' }));
    expect(screen.queryByTestId('match-assigned')).not.toBeInTheDocument();
    await user.click(left('Katze'));
    await user.click(right('wuff'));
    await user.click(left('Hund'));
    await user.click(right('wuff'));
    expect(screen.getAllByTestId('match-assigned')).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'dock' }));
    expect(onDetail).toHaveBeenCalledWith({ suggested: 'fail', response: { pairs: { h: 'h' } } });
    const results = screen.getAllByTestId('match-result');
    expect(results.map((r) => r.getAttribute('data-state'))).toEqual(['wrong', 'right']);
    expect(within(results[0]!).getByTestId('match-solution')).toHaveTextContent('miau');
  });
});

describe('match editor', () => {
  it('edits pairs and adds one with a fresh id', async () => {
    const { last, user } = await renderEditor(matchView, fields);
    await user.click(screen.getByRole('button', { name: 'Paar hinzufügen' }));
    await user.type(screen.getByLabelText('Links in Paar 3'), 'Kuh');
    await user.type(screen.getByLabelText('Rechts in Paar 3'), 'muh');
    expect(last().pairs[2]).toMatchObject({ left: 'Kuh', right: 'muh' });
    expect(['k', 'h']).not.toContain(last().pairs[2]!.id);
  });
});
