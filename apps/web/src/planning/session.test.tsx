import { cleanup, configure, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { I18nextProvider } from 'react-i18next';
import { createMemoryHistory } from '@tanstack/react-router';
import type { KarteiStore } from '@kartei/core';
import { openDexieStore, useIndexedDbGlobals } from '@kartei/storage-dexie';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { initI18n } from '../i18n';
import { AppRouter, createAppRouter } from '../router';
import { StoreProvider } from '../store/StoreProvider';
import { addBasicNote } from '../study/testUtils';
import { logReview } from './testLogs';

configure({ asyncUtilTimeout: 5000 });

const NOON = new Date('2026-12-20T12:00:00Z');
let restore: () => void;
let store: KarteiStore;

beforeEach(async () => {
  // Only the date is faked, timers stay real (IndexedDB and React need them).
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOON);
  restore = useIndexedDbGlobals(new IDBFactory(), IDBKeyRange);
  store = await openDexieStore();
  window.localStorage.clear();
});
afterEach(() => {
  cleanup();
  store.close();
  restore();
  vi.useRealTimers();
});

async function renderAt(path: string) {
  const i18n = await initI18n();
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  return render(
    <I18nextProvider i18n={i18n}>
      <App>
        <StoreProvider store={store}>
          <AppRouter router={router} />
        </StoreProvider>
      </App>
    </I18nextProvider>,
  );
}

/** Deck that studies all cards in fixed order with four buttons. */
async function studyDeck(settings: Record<string, unknown> = {}) {
  const preset = await store.presets.create({
    name: 'Alle',
    settings: { selection: 'all', order: 'fixed', ratingScheme: 'four', ...settings },
  });
  const deck = await store.decks.create({ parentId: null, name: 'Reihe' });
  await store.decks.update(deck.id, { presetId: preset.id });
  return deck;
}

async function oneMinuteToday() {
  await store.settings.updateUser({ dayKinds: [{ key: 'one', label: 'Eine Minute', minutes: 1 }] });
  await store.dayPlans.create({ date: '2026-12-20', kind: 'one', minutes: 1 });
}

describe('gentle end', () => {
  it('is offered once a day when the budget is used up, and studying on stays possible', async () => {
    await oneMinuteToday();
    const deck = await studyDeck();
    const { cards: done } = await addBasicNote(store, deck, 'Fertig', 'x');
    await addBasicNote(store, deck, 'Eins', 'x');
    await addBasicNote(store, deck, 'Zwei', 'x');
    // One full minute already learned today (one answer counts 60 s at most).
    await logReview(store, done[0]!, '2026-12-20T08:00:00.000Z', 120_000);
    await store.cards.update(done[0]!.id, { suspended: true });

    await renderAt(`/study/${deck.id}`);
    const user = userEvent.setup();
    expect(
      await screen.findByRole('dialog', { name: 'Dein Ziel für heute ist geschafft' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Eins')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Weiterlernen' }));
    expect(
      screen.queryByRole('dialog', { name: 'Dein Ziel für heute ist geschafft' }),
    ).not.toBeInTheDocument();

    await user.keyboard(' 3');
    expect(await screen.findByText('Zwei')).toBeInTheDocument();
    await user.keyboard(' ');
    // Not offered again on the same day.
    expect(
      screen.queryByRole('dialog', { name: 'Dein Ziel für heute ist geschafft' }),
    ).not.toBeInTheDocument();

    cleanup();
    await renderAt(`/study/${deck.id}`);
    expect(
      await screen.findByRole('button', { name: /Weitermachen|Aufdecken/ }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('dialog', { name: 'Dein Ziel für heute ist geschafft' }),
    ).not.toBeInTheDocument();
  });

  it('ends the session on request', async () => {
    await oneMinuteToday();
    const deck = await studyDeck();
    const { cards: done } = await addBasicNote(store, deck, 'Fertig', 'x');
    await addBasicNote(store, deck, 'Eins', 'x');
    await logReview(store, done[0]!, '2026-12-20T08:00:00.000Z', 60_000);
    await store.cards.update(done[0]!.id, { suspended: true });
    await renderAt(`/study/${deck.id}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Für heute aufhören' }));
    expect(await screen.findByText('Bis zum nächsten Mal')).toBeInTheDocument();
  });

  it('stays quiet while time is left or without a budget', async () => {
    const deck = await studyDeck();
    await addBasicNote(store, deck, 'Eins', 'x');
    await renderAt(`/study/${deck.id}`);
    expect(await screen.findByText('Eins')).toBeInTheDocument();
    expect(
      screen.queryByRole('dialog', { name: 'Dein Ziel für heute ist geschafft' }),
    ).not.toBeInTheDocument();
  });
});

describe('day budget limits new cards', () => {
  async function newDeck(count: number) {
    const preset = await store.presets.create({
      name: 'Neu',
      settings: { selection: 'due', ratingScheme: 'four', newPerDay: 20 },
    });
    const deck = await store.decks.create({ parentId: null, name: 'Neu' });
    await store.decks.update(deck.id, { presetId: preset.id });
    for (let i = 0; i < count; i += 1) await addBasicNote(store, deck, `K${i}`, 'x');
    return deck;
  }

  it('offers only as many new cards as the budget allows (40 s each by default)', async () => {
    await oneMinuteToday();
    const deck = await newDeck(5);
    await renderAt(`/study/${deck.id}`);
    expect(await screen.findByTestId('study-progress')).toHaveTextContent('Karte 1 von 1');
  });

  it('offers none when the day is marked as no learning', async () => {
    await store.dayPlans.create({ date: '2026-12-20', kind: 'none', minutes: 0 });
    const deck = await newDeck(3);
    await renderAt(`/study/${deck.id}`);
    expect(await screen.findByText('Alles erledigt')).toBeInTheDocument();
  });

  it('keeps the preset limit without a budget', async () => {
    const deck = await newDeck(5);
    await renderAt(`/study/${deck.id}`);
    expect(await screen.findByTestId('study-progress')).toHaveTextContent('Karte 1 von 5');
  });
});

describe('Pomodoro timer', () => {
  it('pauses the session after the work time, survives a reload and can be skipped or extended', async () => {
    const deck = await studyDeck({ timer: { pomodoroWork: 5, pomodoroBreak: 1 } });
    await addBasicNote(store, deck, 'Eins', 'x');
    await addBasicNote(store, deck, 'Zwei', 'x');
    await renderAt(`/study/${deck.id}`);
    const user = userEvent.setup();
    expect(await screen.findByText('Eins')).toBeInTheDocument();
    expect(await screen.findByTestId('pomodoro-clock')).toHaveTextContent('Lernzeit: noch 5:00');

    // Six minutes later the work time is over: the card in hand is rated, then the break starts.
    vi.setSystemTime(new Date(NOON.getTime() + 6 * 60_000));
    await user.keyboard(' 3');
    expect(await screen.findByRole('dialog', { name: 'Zeit für eine Pause' })).toBeInTheDocument();
    expect(screen.getByTestId('pomodoro-remaining')).toHaveTextContent('1:00');
    expect(screen.queryByText('Zwei')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '5 Minuten länger' }));
    await waitFor(() => expect(screen.getByTestId('pomodoro-remaining')).toHaveTextContent('6:00'));

    // Reload half a minute later: the break is still running, with the time that is left.
    cleanup();
    vi.setSystemTime(new Date(NOON.getTime() + 6 * 60_000 + 30_000));
    await renderAt(`/study/${deck.id}`);
    await user.click(await screen.findByRole('button', { name: /^Weitermachen/ }));
    expect(await screen.findByRole('dialog', { name: 'Zeit für eine Pause' })).toBeInTheDocument();
    expect(screen.getByTestId('pomodoro-remaining')).toHaveTextContent('5:30');

    await user.click(screen.getByRole('button', { name: 'Pause überspringen' }));
    expect(await screen.findByText('Zwei')).toBeInTheDocument();
    expect(screen.getByTestId('pomodoro-clock')).toHaveTextContent('Lernzeit: noch 5:00');
  });

  it('shows no timer when the preset has none', async () => {
    const deck = await studyDeck();
    await addBasicNote(store, deck, 'Eins', 'x');
    await renderAt(`/study/${deck.id}`);
    expect(await screen.findByText('Eins')).toBeInTheDocument();
    expect(screen.queryByTestId('pomodoro-clock')).not.toBeInTheDocument();
  });
});
