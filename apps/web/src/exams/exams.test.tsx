import { cleanup, configure, render, screen, waitFor, within } from '@testing-library/react';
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

describe('exams page', () => {
  it('creates an exam in short-term mode with "Prüfung in 7 Tagen"', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'Anatomie' });
    await addBasicNote(store, deck, 'a', 'b');
    await renderAt('/pruefungen');
    const user = userEvent.setup();
    expect(await screen.findByText(/Noch keine Prüfung eingetragen/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Neue Prüfung' }));
    const dialog = await screen.findByRole('dialog', { name: 'Neue Prüfung' });
    await user.type(within(dialog).getByLabelText('Name'), 'Zwischenprüfung');
    await user.click(within(dialog).getByRole('button', { name: 'Prüfung in 7 Tagen' }));
    expect(within(dialog).getByLabelText('Datum')).toHaveValue('2026-12-27');
    expect(within(dialog).getByRole('checkbox', { name: /Kurzfrist-Modus/ })).toBeChecked();
    await user.click(within(dialog).getByRole('checkbox', { name: 'Anatomie' }));
    await user.click(within(dialog).getByRole('button', { name: 'Speichern' }));

    const exams = await waitFor(async () => {
      const list = await store.exams.list();
      expect(list).toHaveLength(1);
      return list;
    });
    expect(exams[0]).toMatchObject({
      name: 'Zwischenprüfung',
      date: '2026-12-27',
      shortTerm: true,
      targetRetention: 0.9,
      scope: { deckIds: [deck.id] },
    });
    const card = await screen.findByTestId('exam-card');
    expect(within(card).getByText(/in 7 Tagen/)).toBeInTheDocument();
    expect(within(card).getByText(/Kurzfrist-Modus/)).toBeInTheDocument();
  });

  it('turns off short-term mode when the date is picked by hand', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'Anatomie' });
    await renderAt('/pruefungen');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Neue Prüfung' }));
    const dialog = await screen.findByRole('dialog', { name: 'Neue Prüfung' });
    await user.click(within(dialog).getByRole('button', { name: 'Prüfung in 7 Tagen' }));
    await user.clear(within(dialog).getByLabelText('Datum'));
    await user.type(within(dialog).getByLabelText('Datum'), '2027-01-15');
    expect(within(dialog).getByRole('checkbox', { name: /Kurzfrist-Modus/ })).not.toBeChecked();
    expect(deck.id).toBeTruthy();
  });

  it('rejects an exam without name, date or scope with a friendly note', async () => {
    await renderAt('/pruefungen');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Neue Prüfung' }));
    const dialog = await screen.findByRole('dialog', { name: 'Neue Prüfung' });
    await user.click(within(dialog).getByRole('button', { name: 'Speichern' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Bitte gib einen Namen ein.',
    );
    expect(await store.exams.list()).toHaveLength(0);
  });

  it('shows honest readiness and how many new cards are feasible, without alarms', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'Pharma' });
    for (let i = 0; i < 6; i += 1) await addBasicNote(store, deck, `K${i}`, 'x');
    // 1 minute a day holds one new card with its learning step. Of the 3 days until two days before
    // the exam, the last one is taken by the first repetition (ADR 0034).
    await store.settings.updateUser({ defaultDailyMinutes: 1 });
    await store.exams.create({
      name: 'Klausur',
      date: '2026-12-25',
      scope: { deckIds: [deck.id] },
      targetRetention: 0.9,
    });
    await renderAt('/pruefungen');
    expect(await screen.findByTestId('exam-readiness')).toHaveTextContent('Bereitschaft: 0 %');
    expect(screen.getByText('0 von 6 Karten schon einmal gelernt')).toBeInTheDocument();
    expect(screen.getByTestId('exam-feasible')).toHaveTextContent(
      'Mit deinem Budget schaffst du bis zur Prüfung etwa 2 von 6 neuen Karten.',
    );
    expect(screen.getByText(/Kurzfrist-Modus können helfen/)).toBeInTheDocument();
    // No alarm styles on the numbers.
    expect(screen.getByTestId('exam-feasible').className).not.toMatch(/danger|error|red/);
  });

  it('starts an exam session with exactly the planned cards', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'Pharma' });
    const other = await store.decks.create({ parentId: null, name: 'Anderes' });
    for (const f of ['Pharma A', 'Pharma B']) await addBasicNote(store, deck, f, 'x');
    await addBasicNote(store, other, 'Fremd', 'x');
    await store.exams.create({
      name: 'Klausur',
      date: '2026-12-27',
      scope: { deckIds: [deck.id] },
      targetRetention: 0.9,
      shortTerm: true,
    });
    await renderAt('/pruefungen');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('link', { name: '2 Karten lernen' }));
    expect(await screen.findByTestId('study-progress')).toHaveTextContent('Karte 1 von 2');
    expect(screen.queryByText('Fremd')).not.toBeInTheDocument();
  });

  it('includes cards of notes that carry an exam tag, from any deck', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'Pharma' });
    const other = await store.decks.create({ parentId: null, name: 'Anderes' });
    await addBasicNote(store, deck, 'Im Stapel', 'x');
    await store.notes.create(
      {
        deckId: other.id,
        type: 'basic',
        typeVersion: 1,
        fields: { front: 'Mit Tag', back: 'x', reverse: false },
        tags: ['Pruefung'],
        tier: 'kern',
        sources: [],
      },
      [{ ordinal: 1, key: 'fwd' }],
    );
    await addBasicNote(store, other, 'Ohne Tag', 'x');
    await store.exams.create({
      name: 'Klausur',
      date: '2026-12-27',
      scope: { deckIds: [deck.id], tags: ['pruefung'] },
      targetRetention: 0.9,
    });
    await renderAt('/pruefungen');
    expect(await screen.findByText('0 von 2 Karten schon einmal gelernt')).toBeInTheDocument();
  });

  it('deletes an exam after confirmation', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'Pharma' });
    await store.exams.create({
      name: 'Klausur',
      date: '2026-12-27',
      scope: { deckIds: [deck.id] },
      targetRetention: 0.9,
    });
    await renderAt('/pruefungen');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Prüfung Klausur bearbeiten' }));
    await user.click(await screen.findByRole('button', { name: 'Prüfung löschen' }));
    await user.click(await screen.findByRole('button', { name: 'Löschen' }));
    await waitFor(async () => expect(await store.exams.list()).toHaveLength(0));
  });
});

describe('exam hint on the deck page', () => {
  it('shows the upcoming exam on a deck it covers, also from a parent deck', async () => {
    const parent = await store.decks.create({ parentId: null, name: 'Fach' });
    const child = await store.decks.create({ parentId: parent.id, name: 'Kapitel' });
    const outside = await store.decks.create({ parentId: null, name: 'Draußen' });
    await store.exams.create({
      name: 'Klausur',
      date: '2026-12-27',
      scope: { deckIds: [parent.id] },
      targetRetention: 0.9,
    });
    await renderAt(`/decks/${child.id}`);
    expect(await screen.findByTestId('exam-hint')).toHaveTextContent(
      'Für „Klausur“ am 27. Dezember wird dieser Stapel mitgeplant.',
    );
    cleanup();
    await renderAt(`/decks/${outside.id}`);
    expect(await screen.findByRole('heading', { name: 'Draußen' })).toBeInTheDocument();
    expect(screen.queryByTestId('exam-hint')).not.toBeInTheDocument();
  });
});
