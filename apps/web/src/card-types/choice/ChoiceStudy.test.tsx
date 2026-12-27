import { configure, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { createMemoryHistory } from '@tanstack/react-router';
import { choiceType } from '@kartei/card-types';
import { createMemoryStore } from '@kartei/core/testing';
import { describe, expect, it } from 'vitest';
import { App } from '../../App';
import { initI18n } from '../../i18n';
import { AppRouter, createAppRouter } from '../../router';
import { StoreProvider } from '../../store/StoreProvider';

configure({ asyncUtilTimeout: 5000 });

describe('choice card in the study view', () => {
  it('checks, highlights the recommendation and logs the selection', async () => {
    const store = createMemoryStore();
    const preset = await store.presets.create({
      name: 'Alle',
      settings: { selection: 'all', order: 'fixed' },
    });
    const deck = await store.decks.create({ parentId: null, name: 'Reihe' });
    await store.decks.update(deck.id, { presetId: preset.id });
    const { cards } = await store.notes.create(
      {
        deckId: deck.id,
        type: 'choice',
        typeVersion: 1,
        fields: {
          question: 'Wähle',
          kind: 'single',
          negated: false,
          shuffle: false,
          options: [
            { id: 'a', text: 'Richtige Option', correct: true },
            { id: 'b', text: 'Falsche Option', correct: false, explanation: 'Darum nicht.' },
          ],
        },
        tags: [],
        tier: 'kern',
        sources: [],
      },
      choiceType.generateCards({ ...choiceType.emptyFields() }),
    );
    const i18n = await initI18n();
    const router = createAppRouter(createMemoryHistory({ initialEntries: [`/study/${deck.id}`] }));
    render(
      <I18nextProvider i18n={i18n}>
        <App>
          <StoreProvider store={store}>
            <AppRouter router={router} />
          </StoreProvider>
        </App>
      </I18nextProvider>,
    );
    const user = userEvent.setup();
    await user.click(await screen.findByRole('radio', { name: /Falsche Option/ }));
    expect(screen.queryByText('Darum nicht.')).not.toBeInTheDocument();
    // The clicked option keeps the focus; Enter has to check the card from there.
    await user.keyboard('{Enter}');
    expect(await screen.findByText('Darum nicht.')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /^Nicht gewusst/ })).toHaveClass(
      'ka-rate--recommended',
    );
    await user.keyboard('{Enter}');
    await waitFor(async () =>
      expect((await store.reviews.listByCard(cards[0]!.id))[0]?.response).toEqual({
        selected: ['b'],
      }),
    );
  });

  it('reminds to rate a lucky guess only after a right answer', async () => {
    for (const pick of ['Richtige Option', 'Falsche Option']) {
      const store = createMemoryStore();
      const preset = await store.presets.create({
        name: 'Alle',
        settings: { selection: 'all', order: 'fixed' },
      });
      const deck = await store.decks.create({ parentId: null, name: 'Reihe' });
      await store.decks.update(deck.id, { presetId: preset.id });
      await store.notes.create(
        {
          deckId: deck.id,
          type: 'choice',
          typeVersion: 1,
          fields: {
            question: 'Wähle',
            kind: 'single',
            negated: false,
            shuffle: false,
            options: [
              { id: 'a', text: 'Richtige Option', correct: true },
              { id: 'b', text: 'Falsche Option', correct: false },
            ],
          },
          tags: [],
          tier: 'kern',
          sources: [],
        },
        choiceType.generateCards({ ...choiceType.emptyFields() }),
      );
      const i18n = await initI18n();
      const router = createAppRouter(
        createMemoryHistory({ initialEntries: [`/study/${deck.id}`] }),
      );
      const { unmount } = render(
        <I18nextProvider i18n={i18n}>
          <App>
            <StoreProvider store={store}>
              <AppRouter router={router} />
            </StoreProvider>
          </App>
        </I18nextProvider>,
      );
      const user = userEvent.setup();
      await user.click(await screen.findByRole('radio', { name: new RegExp(pick) }));
      expect(screen.queryByTestId('choice-guess-hint')).not.toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Prüfen' }));
      await screen.findAllByTestId('choice-option');
      await waitFor(() =>
        pick === 'Richtige Option'
          ? expect(screen.getByTestId('choice-guess-hint')).toHaveTextContent('Geraten?')
          : expect(screen.queryByTestId('choice-guess-hint')).not.toBeInTheDocument(),
      );
      unmount();
    }
  });
});
