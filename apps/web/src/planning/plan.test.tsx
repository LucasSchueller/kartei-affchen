import { cleanup, configure, render, screen, waitFor, within } from '@testing-library/react';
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
import { addBasicNote } from '../study/testUtils';
import { weekStart } from './calendar';

configure({ asyncUtilTimeout: 5000 });

let restore: () => void;
let store: KarteiStore;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  // A Sunday.
  vi.setSystemTime(new Date('2026-12-20T12:00:00Z'));
  restore = useIndexedDbGlobals(new IDBFactory(), IDBKeyRange);
  store = await openDexieStore();
});
afterEach(() => {
  cleanup();
  store.close();
  restore();
  vi.useRealTimers();
});

async function renderPlan() {
  const i18n = await initI18n();
  const router = createAppRouter(createMemoryHistory({ initialEntries: ['/planung'] }));
  render(
    <I18nextProvider i18n={i18n}>
      <App>
        <StoreProvider store={store}>
          <AppRouter router={router} />
        </StoreProvider>
      </App>
    </I18nextProvider>,
  );
  return userEvent.setup();
}

async function addCards(deck: Deck, count: number, due?: string) {
  for (let i = 0; i < count; i += 1) {
    const { cards } = await addBasicNote(store, deck, `${deck.name} ${i}`, 'x');
    if (!due) continue;
    await store.cards.setSchedule(cards[0]!.id, {
      ...cards[0]!.schedule,
      state: 2,
      status: 'review',
      reps: 3,
      stability: 30,
      difficulty: 5,
      due: `${due}T10:00:00.000Z`,
      scheduledDays: 30,
      lastReview: '2026-11-20T08:00:00.000Z',
    });
  }
}

const schedules = async (deck: Deck) => {
  const notes = await store.notes.listByDecks([deck.id]);
  return (await store.cards.listByNotes(notes.map((n) => n.id))).map((c) => c.schedule);
};

const addExam = (name: string, date: string, deck: Deck) =>
  store.exams.create({ name, date, scope: { deckIds: [deck.id] }, targetRetention: 0.9 });

const dayRow = async (date: string) =>
  waitFor(() => {
    const row = screen.getAllByTestId('plan-day').find((el) => el.dataset['date'] === date);
    expect(row).toBeDefined();
    return row!;
  });

describe('study plan', () => {
  it('invites to start when there is nothing to plan', async () => {
    await renderPlan();
    expect(await screen.findByText(/Gerade steht nichts an/)).toBeInTheDocument();
  });

  it('shows what each day brings, by topic, and the exam on its day', async () => {
    const heart = await store.decks.create({ parentId: null, name: 'Herz' });
    await addCards(heart, 3, '2026-12-21');
    await addCards(heart, 2);
    await addExam('Klausur', '2026-12-30', heart);
    const user = await renderPlan();

    expect(await dayRow('2026-12-20')).toHaveTextContent(/Heute.*2 neu/);
    const monday = await dayRow('2026-12-21');
    expect(monday).toHaveTextContent(/3 wiederholen/);
    await user.click(within(monday).getByRole('button', { expanded: false }));
    expect(within(monday).getByText('Herz')).toBeInTheDocument();
    expect(await dayRow('2026-12-30')).toHaveTextContent('Prüfung Klausur');
    expect(screen.getByTestId('plan-outlook')).toHaveTextContent('Das reicht.');
  });

  it('shows the sub-decks of an exam as topics with their progress', async () => {
    const root = await store.decks.create({ parentId: null, name: 'Innere' });
    const heart = await store.decks.create({ parentId: root.id, name: 'Herz' });
    const lung = await store.decks.create({ parentId: root.id, name: 'Lunge' });
    await addCards(heart, 2, '2026-12-28');
    await addCards(lung, 4);
    await addExam('Klausur', '2026-12-30', root);
    await renderPlan();
    const exam = await screen.findByTestId('plan-exam');
    expect(within(exam).getByText('2 Themen')).toBeInTheDocument();
    expect(within(exam).getByText('2 von 2 Karten gelernt, 2 davon gefestigt')).toBeInTheDocument();
    expect(within(exam).getByText('0 von 4 Karten gelernt, 0 davon gefestigt')).toBeInTheDocument();
  });

  it('says what a missing day changes, and never moves a due date', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'Herz' });
    await addCards(deck, 6, '2026-12-22');
    await addExam('Klausur', '2026-12-30', deck);
    const before = await schedules(deck);
    const user = await renderPlan();
    const row = await dayRow('2026-12-22');
    await user.click(within(row).getByRole('button', { expanded: false }));
    const off = within(row).getByTestId('plan-day-off');
    expect(off).toHaveTextContent('Kein Problem, 6 Karten warten dann auf die nächsten Tage.');
    expect(off).toHaveTextContent('Am meisten kommt am Mittwoch dazu');
    expect(off).toHaveTextContent('Klausur: Es reicht trotzdem.');

    // Really taking the day off: the plan follows at once, the cards stay as they are.
    await user.click(within(row).getByRole('radio', { name: /Kein Lernen/ }));
    await waitFor(() =>
      expect(row).toHaveTextContent('6 weitere Karten warten auf den nächsten Tag'),
    );
    expect(within(row).queryByTestId('plan-day-off')).toBeNull();
    expect(await dayRow('2026-12-23')).toHaveTextContent('6 wiederholen');
    expect(await schedules(deck)).toEqual(before);
  });

  it('stays honest and calm when the time does not suffice', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'Herz' });
    await addCards(deck, 30);
    await store.settings.updateUser({ defaultDailyMinutes: 2 });
    await addExam('Klausur', '2026-12-30', deck);
    await renderPlan();
    const outlook = await screen.findByTestId('plan-outlook');
    expect(outlook).toHaveTextContent(/kommen etwa \d+ von 30 neuen Karten dran/);
    expect(outlook).toHaveTextContent(/Mit etwa \d+ Minuten mehr pro Lerntag passt alles/);
    expect(outlook.className).not.toMatch(/danger|error|warning/);
  });

  it('does not ask for cards when there are some that are due much later', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'Herz' });
    await addCards(deck, 1, '2027-03-01');
    await renderPlan();
    expect(await screen.findByText(/In den nächsten Wochen steht nichts an/)).toBeInTheDocument();
  });

  it('leaves out archived decks and past exams', async () => {
    const old = await store.decks.create({ parentId: null, name: 'Alt' });
    await addCards(old, 3, '2026-12-22');
    await store.decks.update(old.id, { archived: true });
    await addExam('Vorbei', '2026-12-10', old);
    await renderPlan();
    expect(await screen.findByText(/Gerade steht nichts an/)).toBeInTheDocument();
  });
});

describe('weekStart', () => {
  it('finds the Monday, also across a year', () => {
    expect(weekStart('2026-12-20')).toBe('2026-12-14');
    expect(weekStart('2026-12-21')).toBe('2026-12-21');
    expect(weekStart('2027-01-02')).toBe('2026-12-28');
  });
});
