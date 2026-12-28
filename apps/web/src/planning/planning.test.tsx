import i18nText from '../i18n/de.json';
import { configure, render, screen, waitFor, within } from '@testing-library/react';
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
  // Only the date is faked, timers stay real (IndexedDB and React need them).
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-20T12:00:00Z'));
  restore = useIndexedDbGlobals(new IDBFactory(), IDBKeyRange);
  store = await openDexieStore();
  window.localStorage.clear();
});
afterEach(() => {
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

describe('planning calendar', () => {
  it('sets and changes the day kind of a tapped day, one record per date', async () => {
    await renderAt('/planung?tab=kalender');
    const user = userEvent.setup();
    expect(await screen.findByRole('heading', { name: 'Dezember 2026' })).toBeInTheDocument();

    await user.click(await screen.findByRole('button', { name: '24. Dezember' }));
    await user.click(screen.getByRole('radio', { name: /Wenig Zeit/ }));
    await waitFor(async () =>
      expect(await store.dayPlans.getForDate('2026-12-24')).toMatchObject({
        kind: 'short',
        minutes: 15,
      }),
    );
    // The calendar shows the kind by name, not by color alone.
    expect(
      await screen.findByRole('button', { name: '24. Dezember, Wenig Zeit' }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: /Kein Lernen/ }));
    await waitFor(async () =>
      expect(await store.dayPlans.getForDate('2026-12-24')).toMatchObject({
        kind: 'none',
        minutes: 0,
      }),
    );
    expect(await store.dayPlans.listRange('2026-12-01', '2026-12-31')).toHaveLength(1);

    await user.click(screen.getByRole('radio', { name: 'Keine Tagesart (normale Lernzeit)' }));
    await waitFor(async () =>
      expect(await store.dayPlans.getForDate('2026-12-24')).toBeUndefined(),
    );
  });

  it('moves between months', async () => {
    await renderAt('/planung?tab=kalender');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Nächster Monat' }));
    expect(await screen.findByRole('heading', { name: 'Januar 2027' })).toBeInTheDocument();
  });

  it('changes minutes of a kind, adds an own kind and sets the default budget', async () => {
    await renderAt('/einstellungen/lerntag');
    const user = userEvent.setup();
    const section = (await screen.findByRole('heading', { name: 'Tagesarten' })).closest(
      'section',
    )!;
    const rows = within(section).getAllByRole('listitem');
    const minutes = within(rows[1]!).getByLabelText('Minuten');
    await user.clear(minutes);
    await user.type(minutes, '25');
    await user.tab();
    await waitFor(async () => {
      const kinds = (await store.settings.getUser()).dayKinds;
      expect(kinds?.find((k) => k.key === 'short')?.minutes).toBe(25);
    });
    // Untouched defaults stay translated (empty label in storage).
    expect((await store.settings.getUser()).dayKinds?.find((k) => k.key === 'normal')?.label).toBe(
      '',
    );

    await user.type(within(section).getByLabelText('Neue Tagesart'), 'Schule');
    await user.type(within(section).getAllByLabelText('Minuten').at(-1)!, '10');
    await user.click(within(section).getByRole('button', { name: 'Hinzufügen' }));
    await waitFor(async () =>
      expect((await store.settings.getUser()).dayKinds?.at(-1)).toMatchObject({
        label: 'Schule',
        minutes: 10,
      }),
    );

    // Own kinds can go again, the built-in ones stay.
    expect(
      screen.queryByRole('button', { name: 'Tagesart Wenig Zeit entfernen' }),
    ).not.toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Tagesart Schule entfernen' }));
    await waitFor(async () =>
      expect((await store.settings.getUser()).dayKinds?.some((k) => k.label === 'Schule')).toBe(
        false,
      ),
    );

    const standard = screen.getByLabelText('Minuten pro Tag');
    await user.type(standard, '30');
    await user.tab();
    await waitFor(async () =>
      expect((await store.settings.getUser()).defaultDailyMinutes).toBe(30),
    );
  });
});

describe('start of the study day', () => {
  it('stores the hour and shows it on the settings overview', async () => {
    await renderAt('/einstellungen/lerntag');
    const user = userEvent.setup();
    const select = await screen.findByLabelText('Neuer Lerntag beginnt um');
    expect(select).toHaveDisplayValue('4 Uhr');
    await user.selectOptions(select, '14 Uhr');
    await waitFor(async () => expect((await store.settings.getUser()).dayStartHour).toBe(14));
    await user.click(screen.getByRole('link', { name: 'Zurück zu den Einstellungen' }));
    expect(await screen.findByText('Dein Tag beginnt um 14 Uhr')).toBeInTheDocument();
  });
});

describe('a failed save in the planning', () => {
  it('says that saving failed and keeps the new kind in the fields', async () => {
    store.settings.updateUser = () => Promise.reject(new Error('disk'));
    await renderAt('/einstellungen/lerntag');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Neue Tagesart'), 'Schule');
    await user.click(screen.getByRole('button', { name: 'Hinzufügen' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(i18nText.planning.error);
    expect(screen.getByLabelText('Neue Tagesart')).toHaveValue('Schule');
  });
});

describe('today on the deck page', () => {
  it('shows the minutes of today from the day plan, kind label included', async () => {
    await store.dayPlans.create({ date: '2026-12-20', kind: 'short', minutes: 15 });
    await renderAt('/decks');
    expect(await screen.findByTestId('today-budget')).toHaveTextContent(
      'Heute: 15 Minuten · Wenig Zeit',
    );
  });

  it('stays quiet when nothing is planned', async () => {
    // The line is there first, so its absence later is no matter of loading.
    const plan = await store.dayPlans.create({ date: '2026-12-20', kind: 'short', minutes: 15 });
    await renderAt('/decks');
    expect(await screen.findByTestId('today-budget')).toBeVisible();
    await store.dayPlans.softDelete(plan.id);
    await waitFor(() => expect(screen.queryByTestId('today-budget')).toBeNull());
  });

  it('suggests prework when a coming day is too tight, and studies a card list', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'Vorrat' });
    // 3 cards due on Monday 2026-12-21, which has a budget of 0 minutes.
    for (const n of ['a', 'b', 'c']) {
      const { cards } = await addBasicNote(store, deck, n, n);
      await store.cards.setSchedule(cards[0]!.id, {
        ...cards[0]!.schedule,
        state: 2,
        status: 'review',
        reps: 3,
        stability: 5,
        due: '2026-12-21T10:00:00.000Z',
        scheduledDays: 1,
        lastReview: '2026-12-20T08:00:00.000Z',
      });
    }
    await store.dayPlans.create({ date: '2026-12-21', kind: 'none', minutes: 0 });
    await renderAt('/decks');
    expect(
      await screen.findByText(/Vorarbeiten für Montag: heute passen noch 3 Karten dazu/),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Vorarbeiten starten' })).toHaveAttribute(
      'href',
      expect.stringContaining('list=prework'),
    );
  });
});
