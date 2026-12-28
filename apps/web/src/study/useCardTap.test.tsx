import { useState } from 'react';
import { createPortal } from 'react-dom';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveCard } from './resolveCard';
import { useCardTap } from './useCardTap';

const cards = {
  basic: { type: 'basic', fields: { front: 'Vorne', back: 'Hinten', reverse: false } },
  explain: { type: 'explain', fields: { prompt: 'Erkläre', answer: 'So', extra: '' } },
  choice: {
    type: 'choice',
    fields: {
      question: 'Was?',
      kind: 'single',
      negated: false,
      shuffle: false,
      options: [
        { id: 'a', text: 'Ja', correct: true },
        { id: 'b', text: 'Nein', correct: false },
      ],
    },
  },
};

function Card({ card, onReveal }: { card: keyof typeof cards; onReveal: () => void }) {
  const [open, setOpen] = useState(false);
  const { type, fields } = cards[card];
  const resolved = resolveCard({ note: { type, typeVersion: 1, fields }, card: { ordinal: 1 } });
  expect(resolved.kind).toBe('ok');
  const [revealed, setRevealed] = useState(false);
  const tap = useCardTap(resolved, revealed, () => {
    setRevealed(true);
    onReveal();
  });
  return (
    <div data-testid="card" tabIndex={-1} className={tap.className} {...tap.handlers}>
      <p>{'Text'}</p>
      <a href="#x">{'Link'}</a>
      <span tabIndex={0}>{'Begriff'}</span>
      <button type="button" onClick={() => setOpen(true)}>
        {'Mehr'}
      </button>
      {open &&
        createPortal(
          <div role="dialog">
            <p>{'Erklärung'}</p>
          </div>,
          document.body,
        )}
    </div>
  );
}

function setup(card: keyof typeof cards = 'basic') {
  const onReveal = vi.fn();
  render(<Card card={card} onReveal={onReveal} />);
  return { onReveal, user: userEvent.setup() };
}

afterEach(() => window.getSelection()?.removeAllRanges());

describe('tapping a card', () => {
  it.each(['basic', 'explain'] as const)('turns a %s card over, once', async (card) => {
    const { onReveal, user } = setup(card);
    expect(screen.getByTestId('card')).toHaveClass('ka-card-in', 'ka-card-tap');
    await user.click(screen.getByText('Text'));
    expect(screen.getByTestId('card')).toHaveClass('ka-card-flip');
    await user.click(screen.getByText('Text'));
    expect(onReveal).toHaveBeenCalledTimes(1);
  });

  it('leaves cards with fields to operate alone', async () => {
    const { onReveal, user } = setup('choice');
    await user.click(screen.getByText('Text'));
    expect(onReveal).not.toHaveBeenCalled();
    expect(screen.getByTestId('card')).not.toHaveClass('ka-card-tap');
  });

  it('does not take the tap from links, terms and open dialogs', async () => {
    const { onReveal, user } = setup();
    await user.click(screen.getByText('Link'));
    await user.click(screen.getByText('Begriff'));
    await user.click(screen.getByText('Mehr'));
    await user.click(screen.getByText('Erklärung'));
    // Tapping next to an open popup only closes the popup.
    await user.click(screen.getByText('Text'));
    expect(onReveal).not.toHaveBeenCalled();
  });

  it('does not reveal while text is being selected', async () => {
    const { onReveal, user } = setup();
    const text = screen.getByText('Text');
    await user.pointer([
      { keys: '[MouseLeft>]', target: text, offset: 0 },
      { target: text, offset: 3 },
      { keys: '[/MouseLeft]' },
    ]);
    expect(window.getSelection()?.toString()).toBe('Tex');
    expect(onReveal).not.toHaveBeenCalled();
  });
});
