import { act, cleanup, configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { I18nextProvider } from 'react-i18next';
import { createMemoryHistory } from '@tanstack/react-router';
import type { Deck, KarteiStore } from '@kartei/core';
import { openDexieStore, useIndexedDbGlobals } from '@kartei/storage-dexie';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { initI18n } from '../i18n';
import { AppRouter, createAppRouter } from '../router';
import { StoreProvider } from '../store/StoreProvider';
import { parseSetup } from './mockSetup';

configure({ asyncUtilTimeout: 5000 });

let restore: () => void;
let store: KarteiStore;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-20T12:00:00Z'));
  restore = useIndexedDbGlobals(new IDBFactory(), IDBKeyRange);
  store = await openDexieStore();
});
afterEach(() => {
  cleanup();
  store.close();
  restore();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function renderAt(path: string) {
  const i18n = await initI18n();
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  render(
    <I18nextProvider i18n={i18n}>
      <App>
        <StoreProvider store={store}>
          <AppRouter router={router} />
        </StoreProvider>
      </App>
    </I18nextProvider>,
  );
  return router;
}

async function add(deck: Deck, type: string, fields: Record<string, unknown>) {
  return store.notes.create(
    { deckId: deck.id, type, typeVersion: 1, fields, tags: [], tier: 'kern', sources: [] },
    [{ ordinal: 1, key: 'q' }],
  );
}

async function seed() {
  const deck = await store.decks.create({ parentId: null, name: 'Anatomie' });
  const choice = await add(deck, 'choice', {
    question: 'Welches Organ pumpt Blut?',
    kind: 'single',
    negated: false,
    shuffle: true,
    options: [
      { id: 'a', text: 'Herz', correct: true, explanation: 'Geheime Erklärung' },
      { id: 'b', text: 'Leber', correct: false },
    ],
  });
  const free = await add(deck, 'free-text', {
    prompt: 'Erkläre COPD.',
    answer: 'Geheime Musterlösung',
    keywords: [],
    extra: '',
  });
  return { deck, choice: choice.cards[0]!.id, free: free.cards[0]!.id };
}

const score = () => screen.findByTestId('mock-score');

describe('mock exam', () => {
  it('asks without revealing, evaluates at the end and keeps the planning unchanged', async () => {
    const { choice, free } = await seed();
    const router = await renderAt('/probeklausur');
    const user = userEvent.setup();
    expect(await screen.findByText('2 passende Fragen')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Probeklausur starten' }));

    for (let i = 0; i < 2; i++) {
      const question = await screen.findByTestId('mock-question');
      expect(screen.queryByText(/Geheime/)).not.toBeInTheDocument();
      if (within(question).queryByRole('radio', { name: 'Leber' }))
        await user.click(within(question).getByRole('radio', { name: 'Leber' }));
      else await user.type(within(question).getByLabelText('Deine Antwort'), 'Atemnot');
      if (i === 0) await user.click(screen.getByRole('button', { name: 'Weiter' }));
    }
    // Back and forth keeps the answers.
    await user.click(screen.getByRole('button', { name: 'Zurück' }));
    await user.click(screen.getByRole('button', { name: 'Weiter' }));
    expect(await store.reviews.listByCard(choice)).toHaveLength(0);

    // Leaving asks first.
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    act(() => {
      void router.navigate({ to: '/decks' });
    });
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(router.state.location.pathname).toBe('/probeklausur');

    await user.click(screen.getByRole('button', { name: 'Abgeben' }));
    expect(await screen.findByText('Geheime Musterlösung')).toBeInTheDocument();
    const done = screen.getByRole('button', { name: 'Auswertung ansehen' });
    expect(done).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Gewusst' }));
    await user.click(done);

    expect(await score()).toHaveTextContent('50 %');
    expect(screen.getByTestId('mock-deck')).toHaveTextContent('Anatomie: 1 von 2 (50 %)');
    expect(screen.getByTestId('mock-review')).toHaveTextContent('Herz');
    expect(await screen.findByRole('link', { name: 'Falsche jetzt üben' })).toBeInTheDocument();
    for (const [id, rating] of [
      [choice, 1],
      [free, 3],
    ] as const) {
      const logs = await store.reviews.listByCard(id);
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({ mode: 'exam', countedForFsrs: false, rating });
      expect((await store.cards.get(id))!.schedule.status).toBe('new');
    }
    expect((await store.reviews.listByCard(free))[0]).not.toHaveProperty('response');

    await user.click(screen.getByRole('link', { name: 'Falsche jetzt üben' }));
    expect(await screen.findByTestId('study-progress')).toHaveTextContent('Karte 1 von 1');
  });

  it('assigns pairs as in the study view, reveals nothing and keeps them when going back', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'Tiere' });
    const pairs = (names: string[]) => names.map((n) => ({ id: n, left: n, right: `${n} rechts` }));
    const ids: string[] = [];
    for (const names of [
      ['A1', 'A2'],
      ['B1', 'B2'],
    ])
      ids.push((await add(deck, 'match', { prompt: names[0], pairs: pairs(names) })).cards[0]!.id);
    await renderAt('/probeklausur');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('checkbox', { name: 'Zuordnen' }));
    await user.click(screen.getByRole('button', { name: 'Probeklausur starten' }));
    const states = () => screen.getAllByTestId('match-left').map((el) => el.dataset['state']);

    // First question: both pairs swapped, so both are wrong.
    await screen.findByTestId('mock-question');
    const first = screen.getAllByTestId('match-left')[0]!.textContent.slice(0, 1);
    await user.click(
      screen.getAllByTestId('match-right').find((el) => el.textContent.includes(`${first}2`))!,
    );
    await user.click(screen.getByTestId('match-right'));
    expect(states()).toEqual(['joined', 'joined']);
    expect(screen.queryByText(/Richtig|Falsch/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Weiter' }));
    expect(states()).toEqual(['open', 'idle']);
    await user.click(screen.getByRole('button', { name: 'Zurück' }));
    expect(states()).toEqual(['joined', 'joined']);
    expect(screen.getAllByTestId('match-assigned')[0]).toHaveTextContent(`${first}2 rechts`);
    await user.click(screen.getByRole('button', { name: 'Weiter' }));

    const second = first === 'A' ? 'B' : 'A';
    await user.click(
      screen.getAllByTestId('match-right').find((el) => el.textContent.includes(`${second}1`))!,
    );
    await user.click(screen.getByTestId('match-right'));
    await user.click(screen.getByRole('button', { name: 'Abgeben' }));
    expect(await score()).toHaveTextContent('50 %');
    await screen.findByText('Gespeichert. Deine Planung bleibt unverändert.');
    const logs = (await Promise.all(ids.map((id) => store.reviews.listByCard(id)))).flat();
    expect(logs.map((l) => l.rating).sort()).toEqual([1, 3]);
  });

  it('hands in when the time is over, counts and can save again after a failure', async () => {
    const { choice, free } = await seed();
    await renderAt('/probeklausur');
    const user = userEvent.setup();
    await screen.findByText('2 passende Fragen');
    await user.click(screen.getByRole('checkbox', { name: 'Freitext' }));
    await user.type(screen.getByLabelText(/Zeitlimit/), '5');
    await user.click(screen.getByRole('checkbox', { name: 'Zählt für die Planung' }));
    await user.click(screen.getByRole('button', { name: 'Probeklausur starten' }));
    expect(await screen.findByTestId('mock-time')).toHaveTextContent('Noch 5 Minuten');
    await user.click(screen.getByRole('radio', { name: 'Herz' }));

    const record = vi.spyOn(store.reviews, 'record').mockRejectedValueOnce(new Error('disk'));
    // The device slept: only the clock tells.
    vi.setSystemTime(new Date('2026-12-20T12:06:00Z'));
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(await score()).toHaveTextContent('100 %');
    await screen.findByText('Die Ergebnisse konnten noch nicht gespeichert werden.');
    record.mockRestore();
    await user.click(screen.getByRole('button', { name: 'Erneut speichern' }));
    await screen.findByText(/zählen für deine Planung/);

    const logs = await store.reviews.listByCard(choice);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ mode: 'exam', countedForFsrs: true });
    expect((await store.cards.get(choice))!.schedule.status).not.toBe('new');
    expect(await store.reviews.listByCard(free)).toHaveLength(0);
  });

  it('is preset with an exam from the search parameter', async () => {
    const { deck } = await seed();
    const exam = await store.exams.create({
      name: 'Blockklausur',
      date: '2026-12-30',
      scope: { deckIds: [deck.id] },
      targetRetention: 0.9,
      shortTerm: false,
    });
    await renderAt(`/probeklausur?pruefung=${exam.id}`);
    expect(await screen.findByRole('radio', { name: 'Eine Prüfung' })).toBeChecked();
    expect(screen.getByLabelText('Prüfung')).toHaveValue(exam.id);
  });

  it('validates count and time limit', () => {
    expect(parseSetup('10', '')).toEqual({ count: 10, limitMinutes: null });
    expect(parseSetup('0', '')).toBe('count');
    expect(parseSetup('5', 'x')).toBe('limit');
  });
});
