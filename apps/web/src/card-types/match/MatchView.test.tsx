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

const term = (name: string) =>
  screen.getByRole('button', { name: new RegExp(`^Zuordn.*: ?${name}`) });
const answer = (name: string) =>
  screen.getAllByTestId('match-right').find((el) => el.textContent?.includes(name))!;
const states = () => screen.getAllByTestId('match-left').map((el) => el.dataset['state']);
const check = () => screen.getByRole('button', { name: 'dock' });

describe('match review', () => {
  it('needs one tap per pair and recommends pass', async () => {
    const { onDetail, user } = await renderReview(matchView, fields);
    expect(states()).toEqual(['open', 'idle']);
    await user.click(answer('miau'));
    expect(states()).toEqual(['joined', 'open']);
    expect(screen.getAllByTestId('match-right')).toHaveLength(1);
    await user.click(answer('wuff'));
    expect(states()).toEqual(['joined', 'joined']);
    await user.click(check());
    expect(onDetail).toHaveBeenCalledWith({
      suggested: 'pass',
      response: { pairs: { k: 'k', h: 'h' } },
    });
    expect(screen.getByTestId('match-summary')).toHaveTextContent('Alle Paare richtig!');
    expect(screen.queryByTestId('match-solution')).not.toBeInTheDocument();
  });

  it('starts with any term, takes a pair apart by tapping it and shows what was wrong', async () => {
    const { onDetail, user } = await renderReview(matchView, fields);
    await user.click(term('Hund'));
    await user.click(answer('miau'));
    expect(states()).toEqual(['open', 'joined']);
    await user.click(term('Hund'));
    expect(states()).toEqual(['idle', 'open']);
    await user.click(answer('miau'));
    await user.click(check());
    expect(onDetail).toHaveBeenCalledWith({ suggested: 'fail', response: { pairs: { h: 'k' } } });
    expect(screen.getByTestId('match-summary')).toHaveTextContent('0 von 2 Paaren richtig');
    const results = screen.getAllByTestId('match-result');
    expect(results.map((r) => r.dataset['state'])).toEqual(['wrong', 'wrong']);
    expect(results[0]).toHaveTextContent('Du hast nichts zugeordnet.');
    expect(within(results[1]!).getByTestId('match-solution')).toHaveTextContent('wuff');
    expect(within(results[1]!).getByTestId('match-own')).toHaveTextContent('miau');
  });

  it('works by digits and Enter, Backspace takes back the last pair', async () => {
    const { user } = await renderReview(matchView, fields);
    const first = screen.getAllByTestId('match-right')[0]!.textContent;
    await user.keyboard('1');
    expect(screen.getByTestId('match-assigned').textContent).toBe(first!.replace(/^1/, ''));
    expect(answer('')).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(states()).toEqual(['joined', 'joined']);
    // Nothing is focused now, so Enter reaches the study view and checks the card.
    expect(document.body).toHaveFocus();
    await user.keyboard('{Backspace}');
    expect(states()).toEqual(['joined', 'open']);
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

  it('goes on with Enter and adds a pair after the last field', async () => {
    const { last, user } = await renderEditor(matchView, fields);
    await user.click(screen.getByLabelText('Links in Paar 2'));
    await user.keyboard('{Enter}');
    expect(screen.getByLabelText('Rechts in Paar 2')).toHaveFocus();
    await user.keyboard('{Enter}Kuh{Enter}muh');
    expect(last().pairs).toHaveLength(3);
    expect(last().pairs[1]).toMatchObject({ left: 'Hund', right: 'wuff' });
    expect(last().pairs[2]).toMatchObject({ left: 'Kuh', right: 'muh' });
  });
});
