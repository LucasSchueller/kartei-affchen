import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { I18nextProvider } from 'react-i18next';
import { createMemoryHistory } from '@tanstack/react-router';
import { newId, type Card, type Deck, type KarteiStore, type ReviewLog } from '@kartei/core';
import { openDexieStore, useIndexedDbGlobals } from '@kartei/storage-dexie';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { initI18n } from '../i18n';
import { AppRouter, createAppRouter } from '../router';
import { StoreProvider } from '../store/StoreProvider';

let restore: () => void;
let store: KarteiStore;

beforeEach(async () => {
  restore = useIndexedDbGlobals(new IDBFactory(), IDBKeyRange);
  store = await openDexieStore();
  // 12:00 in Berlin on 2026-03-10: study day 2026-03-10 with dayStartHour 4.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-03-10T11:00:00.000Z'));
  await store.settings.updateUser({ timezone: 'Europe/Berlin', dayStartHour: 4 });
});

afterEach(() => {
  vi.useRealTimers();
  store.close();
  restore();
});

async function renderStats() {
  const i18n = await initI18n();
  const router = createAppRouter(createMemoryHistory({ initialEntries: ['/statistik'] }));
  render(
    <I18nextProvider i18n={i18n}>
      <App>
        <StoreProvider store={store}>
          <AppRouter router={router} />
        </StoreProvider>
      </App>
    </I18nextProvider>,
  );
  return { router };
}

const SCHEDULER: ReviewLog['scheduler'] = {
  model: 'FSRS-6',
  adapter: 1,
  desiredRetention: 0.9,
  learningSteps: [],
  relearningSteps: [],
  maximumInterval: 36500,
  enableFuzz: false,
  weightsId: null,
};

async function answer(card: Card, at: string, rating: 1 | 3, state: 0 | 2) {
  const before = { ...card.schedule, state, status: state === 0 ? 'new' : 'review' } as const;
  await store.reviews.record(
    {
      id: newId(),
      cardId: card.id,
      at,
      rating,
      durationMs: 1000,
      mode: 'scheduled',
      countedForFsrs: true,
      kind: 'review',
      fsrsBefore: before,
      fsrsAfter: before,
      scheduler: SCHEDULER,
      deviceId: newId(),
    },
    card.schedule,
    card.schedule,
  );
}

async function note(deck: Deck, tier: 'kern' | 'vertiefung', front: string) {
  const created = await store.notes.create(
    {
      deckId: deck.id,
      type: 'basic',
      typeVersion: 1,
      fields: { front, back: 'B', reverse: false },
      tags: [],
      tier,
      sources: [],
    },
    [{ ordinal: 1, key: 'fwd' }],
  );
  return { note: created.note, card: created.cards[0]! };
}

describe('statistics page', () => {
  it('shows encouraging empty states and no streaks without any data', async () => {
    await renderStats();
    expect(
      await screen.findByText('Noch keine Wiederholungen. Leg los, wenn du magst.'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Noch keine Prüfung eingetragen/)).toBeInTheDocument();
    expect(screen.getByText(/Noch zu wenig Daten/)).toBeInTheDocument();
    expect(screen.queryByText(/streak|serie|verpasst/i)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Statistik' })).toBeInTheDocument();
  });

  it('shows the numbers of a fixed data set, days by study day, with table alternatives', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'Anatomie' });
    const a = await note(deck, 'kern', 'Herz');
    await note(deck, 'vertiefung', 'Niere');
    const learned = {
      ...a.card.schedule,
      state: 2 as const,
      status: 'review' as const,
      stability: 30,
      reps: 5,
      lastReview: '2026-03-09T09:00:00.000Z',
      due: '2026-03-13T10:00:00.000Z',
    };
    await store.cards.setSchedule(a.card.id, learned);
    await store.cards.update(a.card.id, { subItems: { form: { failCount: 3 } } });
    await store.exams.create({
      name: 'Klausur',
      date: '2026-03-20',
      scope: { deckIds: [deck.id] },
      targetRetention: 0.9,
    });
    const card = { ...a.card, schedule: learned };
    // 02:30 Berlin still belongs to the previous study day (03-09), 10:00 Berlin to 03-10.
    await answer(card, '2026-03-10T01:30:00.000Z', 3, 0);
    for (let i = 0; i < 20; i += 1) {
      await answer(card, `2026-03-10T09:${String(i).padStart(2, '0')}:00.000Z`, i < 5 ? 1 : 3, 2);
    }

    const { router } = await renderStats();
    const heat = await screen.findByTestId('heatmap');
    const cell = (day: string) => heat.querySelector(`[data-day="${day}"]`);
    expect(cell('2026-03-09')).toHaveAttribute('data-count', '1');
    expect(cell('2026-03-10')).toHaveAttribute('data-count', '20');
    expect(cell('2026-03-08')).toHaveAttribute('data-count', '0');
    expect(heat.querySelectorAll('[data-day]')).toHaveLength(365);
    expect(
      within(screen.getByTestId('heatmap-table')).getByRole('row', { name: /2026-03 21 2/ }),
    ).toBeInTheDocument();

    const perDay = within(screen.getByTestId('per-day-table'));
    const row = perDay.getByRole('row', { name: /2026-03-10/ });
    // new, review, retry
    expect(
      within(row)
        .getAllByRole('cell')
        .map((c) => c.textContent),
    ).toEqual(['0', '20', '0']);
    expect(
      within(perDay.getByRole('row', { name: /2026-03-09/ }))
        .getAllByRole('cell')
        .map((c) => c.textContent),
    ).toEqual(['1', '0', '0']);

    expect(screen.getByTestId('retention-overall')).toHaveTextContent('75 %');
    expect(screen.getByTestId('retention-overall')).toHaveTextContent('20 Antworten');

    const forecast = within(screen.getByTestId('forecast-table'));
    expect(
      within(forecast.getByRole('row', { name: /2026-03-13/ })).getByRole('cell'),
    ).toHaveTextContent('1');

    const progress = screen.getByTestId('progress-table');
    const kern = progress.querySelector('[data-tier="kern"]')!;
    expect([...kern.querySelectorAll('td')].map((c) => c.textContent)).toEqual([
      'Kern',
      '0',
      '0',
      '1',
    ]);
    const depth = progress.querySelector('[data-tier="vertiefung"]')!;
    expect([...depth.querySelectorAll('td')].map((c) => c.textContent)).toEqual([
      'Vertiefung',
      '1',
      '0',
      '0',
    ]);

    const exam = screen.getByText('Klausur').closest('li')!;
    expect(exam).toHaveTextContent('1 von 2 Karten schon gelernt');
    expect(exam).toHaveTextContent(/\d+ % bereit/);

    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const weak = screen.getByRole('link', { name: /Herz.*5 von 21 Antworten nicht gewusst/ });
    expect(
      screen.getByRole('link', { name: /Herz.*Feld form: 3 Mal nicht gewusst/ }),
    ).toBeInTheDocument();
    await user.click(weak);
    expect(router.state.location.pathname).toBe(`/notes/${a.note.id}`);
  });

  it('hides the retention rate below 20 answers with a friendly hint', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'Klein' });
    const a = await note(deck, 'kern', 'Eins');
    await answer(a.card, '2026-03-10T09:00:00.000Z', 3, 2);
    await renderStats();
    expect(await screen.findByTestId('retention-overall')).toHaveTextContent(
      'Noch zu wenig Daten für eine verlässliche Zahl',
    );
    expect(screen.queryByText(/Noch keine Wiederholungen/)).not.toBeInTheDocument();
  });
});
