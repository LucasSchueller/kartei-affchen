import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { newId, type CardSchedule, type KarteiStore, type ReviewLog } from '@kartei/core';
import { createMemoryStore } from '@kartei/core/testing';
import { describe, expect, it } from 'vitest';
import { initI18n } from '../i18n';
import { StoreProvider } from '../store/StoreProvider';
import { backupReminderDue } from './backupReminder';
import { BackupReminder } from './BackupReminder';
import { BackupSection } from './BackupSection';

const DAY = 86_400_000;
const T0 = new Date('2030-03-01T10:00:00.000Z');
const at = (days: number): string => new Date(T0.getTime() + days * DAY).toISOString();

/** One card and one review at the given time. */
async function review(store: KarteiStore, when: string): Promise<void> {
  const deck =
    (await store.decks.list())[0] ?? (await store.decks.create({ name: 'Test', parentId: null }));
  const { cards } = await store.notes.create(
    {
      deckId: deck.id,
      type: 'basic',
      typeVersion: 1,
      fields: { front: when, back: 'b' },
      tags: [],
      tier: 'kern',
      sources: [],
    },
    [{ ordinal: 1, key: 'fwd' }],
  );
  const card = cards[0]!;
  const before = card.schedule;
  const after: CardSchedule = { ...before, reps: 1, status: 'review', state: 2, lastReview: when };
  const log: ReviewLog = {
    id: newId(),
    cardId: card.id,
    at: when,
    rating: 3,
    durationMs: 1000,
    mode: 'scheduled',
    countedForFsrs: true,
    kind: 'review',
    fsrsBefore: before,
    fsrsAfter: after,
    scheduler: {
      model: 'FSRS-6',
      adapter: 1,
      desiredRetention: 0.9,
      learningSteps: [],
      relearningSteps: [],
      maximumInterval: 36500,
      enableFuzz: false,
      weightsId: null,
    },
    deviceId: newId(),
  };
  await store.reviews.record(log, after, before);
}

describe('backupReminderDue (ADR 0016 section 6)', () => {
  it('is quiet without reviews', async () => {
    const store = createMemoryStore();
    expect(await backupReminderDue(store, T0)).toBe(false);
  });

  it('never backed up: reminds once the first review is old enough', async () => {
    const store = createMemoryStore();
    await review(store, at(0));
    expect(await backupReminderDue(store, new Date(at(2)))).toBe(false);
    expect(await backupReminderDue(store, new Date(at(3)))).toBe(true);
  });

  it('backed up and reviewed after the backup: reminds after the period', async () => {
    const store = createMemoryStore();
    await review(store, at(0));
    await store.settings.setLastBackupAt(at(1));
    await review(store, at(2));
    expect(await backupReminderDue(store, new Date(at(3.9)))).toBe(false);
    expect(await backupReminderDue(store, new Date(at(4)))).toBe(true);
  });

  it('backed up and nothing reviewed since: stays quiet however old the backup is', async () => {
    const store = createMemoryStore();
    await review(store, at(0));
    await store.settings.setLastBackupAt(at(1));
    expect(await backupReminderDue(store, new Date(at(60)))).toBe(false);
  });

  it('0 turns it off, a custom number moves the limit', async () => {
    const store = createMemoryStore();
    await review(store, at(0));
    await store.settings.updateUser({ backupReminderDays: 0 });
    expect(await backupReminderDue(store, new Date(at(30)))).toBe(false);
    await store.settings.updateUser({ backupReminderDays: 7 });
    expect(await backupReminderDue(store, new Date(at(6)))).toBe(false);
    expect(await backupReminderDue(store, new Date(at(7)))).toBe(true);
  });
});

async function renderWith(ui: React.ReactNode, store: KarteiStore) {
  const i18n = await initI18n();
  const root = createRootRoute({ component: () => ui });
  const daten = createRoute({
    getParentRoute: () => root,
    path: '/einstellungen/sicherung',
    component: () => null,
  });
  const router = createRouter({
    routeTree: root.addChildren([daten]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  render(
    <I18nextProvider i18n={i18n}>
      <StoreProvider store={store}>
        <RouterProvider router={router} />
      </StoreProvider>
    </I18nextProvider>,
  );
}

describe('BackupReminder', () => {
  it('shows the hint with a link to /einstellungen/sicherung and hides it after a backup', async () => {
    const store = createMemoryStore();
    await review(store, new Date(Date.now() - 5 * DAY).toISOString());
    await renderWith(<BackupReminder />, store);
    const link = await screen.findByRole('link', { name: 'Jetzt sichern' });
    expect(link).toHaveAttribute('href', '/einstellungen/sicherung');
    await store.settings.setLastBackupAt(new Date().toISOString());
    await waitFor(() => expect(screen.queryByTestId('backup-reminder')).toBeNull());
  });

  it('shows nothing for fresh data', async () => {
    const store = createMemoryStore();
    await review(store, new Date().toISOString());
    await renderWith(<BackupReminder />, store);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByTestId('backup-reminder')).toBeNull();
  });
});

describe('reminder setting in BackupSection', () => {
  it('stores the number of days and shows the default', async () => {
    const store = createMemoryStore();
    await renderWith(
      <BackupSection runExport={() => Promise.reject(new Error('unused'))} />,
      store,
    );
    const input = await screen.findByTestId('backup-reminder-days');
    expect(input).toHaveValue(3);
    const user = userEvent.setup();
    await user.clear(input);
    await user.type(input, '0');
    await waitFor(async () => expect((await store.settings.getUser()).backupReminderDays).toBe(0));
  });
});
