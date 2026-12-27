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

const item = (side: 'left' | 'right', name: string) =>
  screen.getAllByTestId(`match-${side}`).find((el) => el.textContent.includes(name))!;
const tap = (side: 'left' | 'right', name: string) => within(item(side, name)).getByRole('button');
const states = (side: 'left' | 'right' = 'left') =>
  screen.getAllByTestId(`match-${side}`).map((el) => el.dataset['state']);
const check = () => screen.getByRole('button', { name: 'dock' });
const order = () => screen.getAllByTestId(/^match-(left|right)$/).map((el) => el.dataset['id']);

describe('match review', () => {
  it('joins with one tap per pair, moves nothing and recommends pass', async () => {
    const { onDetail, user } = await renderReview(matchView, fields);
    const before = order();
    expect(states()).toEqual(['open', 'idle']);
    await user.click(tap('right', 'miau'));
    expect(states()).toEqual(['joined', 'open']);
    expect(tap('left', 'Katze')).toHaveAccessibleDescription('Verbunden mit miau');
    expect(tap('right', 'miau')).toHaveAccessibleDescription('Verbunden mit Katze');
    await user.click(tap('right', 'wuff'));
    expect(states()).toEqual(['joined', 'joined']);
    await user.click(check());
    expect(onDetail).toHaveBeenCalledWith({
      suggested: 'pass',
      response: { pairs: { k: 'k', h: 'h' } },
    });
    expect(order()).toEqual(before);
    expect(screen.getByTestId('match-status')).toHaveTextContent('Alle Paare richtig!');
    expect(screen.queryByTestId('match-solution')).not.toBeInTheDocument();
  });

  it('lets an answer change its term, loosens a line and shows what was wrong', async () => {
    const { onDetail, user } = await renderReview(matchView, fields);
    await user.click(tap('right', 'wuff'));
    // Hund is open now and takes the answer away from Katze.
    await user.click(tap('right', 'wuff'));
    expect(states()).toEqual(['open', 'joined']);
    await user.click(tap('right', 'miau'));
    // Everything is joined: a tap on an answer loosens its line.
    await user.click(tap('right', 'miau'));
    expect(states()).toEqual(['open', 'joined']);
    await user.click(tap('left', 'Hund'));
    expect(states()).toEqual(['idle', 'open']);
    await user.click(tap('right', 'miau'));
    await user.click(check());
    expect(onDetail).toHaveBeenCalledWith({ suggested: 'fail', response: { pairs: { h: 'k' } } });
    expect(screen.getByTestId('match-status')).toHaveTextContent('0 von 2 Paaren richtig');
    expect(states()).toEqual(['wrong', 'wrong']);
    expect(item('right', 'miau').dataset['state']).toBe('wrong');
    expect(item('right', 'wuff').dataset['state']).toBe('idle');
    expect(screen.getByTestId('match-solution')).toHaveTextContent(/Katze.*miau.*Hund.*wuff/);
  });

  it('leaves the focus nowhere after the mouse, so Space checks instead of loosening', async () => {
    const { user } = await renderReview(matchView, fields);
    await user.click(tap('right', 'miau'));
    await user.click(tap('right', 'wuff'));
    expect(document.body).toHaveFocus();
    await user.keyboard(' ');
    expect(states()).toEqual(['joined', 'joined']);
    await user.click(check());
    expect(item('left', 'Katze')).toHaveTextContent('Verbunden mit miau');
  });

  it('works by digits and Enter, Backspace takes back the last line', async () => {
    const { user } = await renderReview(matchView, fields);
    await user.keyboard('1');
    expect(states()).toEqual(['joined', 'open']);
    expect(states('right')).toEqual(['joined', 'idle']);
    expect(within(screen.getAllByTestId('match-right')[1]!).getByRole('button')).toHaveFocus();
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
