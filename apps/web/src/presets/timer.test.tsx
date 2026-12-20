import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { I18nextProvider } from 'react-i18next';
import { createMemoryHistory } from '@tanstack/react-router';
import type { KarteiStore } from '@kartei/core';
import { openDexieStore, useIndexedDbGlobals } from '@kartei/storage-dexie';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { initI18n } from '../i18n';
import { AppRouter, createAppRouter } from '../router';
import { StoreProvider } from '../store/StoreProvider';
import { FIELDS, parseDraft, toDraft, type TimerDraft } from './settingsMeta';

const def = FIELDS.find((f) => f.key === 'timer')!;

describe('timer draft', () => {
  it('suggests 50/20 when switched on and checks the ranges 5 to 120 and 1 to 60', () => {
    expect(toDraft(def, null)).toEqual({ on: false, work: '50', rest: '20' });
    const on = (work: string, rest: string): TimerDraft => ({ on: true, work, rest });
    expect(parseDraft(def, on('50', '20'))).toEqual({
      ok: true,
      value: { pomodoroWork: 50, pomodoroBreak: 20 },
    });
    expect(parseDraft(def, on('5', '1')).ok).toBe(true);
    expect(parseDraft(def, on('120', '60')).ok).toBe(true);
    expect(parseDraft(def, on('4', '20'))).toEqual({ ok: false, error: 'presets.error.timerWork' });
    expect(parseDraft(def, on('121', '20')).ok).toBe(false);
    expect(parseDraft(def, on('50', '0'))).toEqual({
      ok: false,
      error: 'presets.error.timerBreak',
    });
    expect(parseDraft(def, on('50', '61')).ok).toBe(false);
    expect(parseDraft(def, on('abc', '20')).ok).toBe(false);
    expect(parseDraft(def, { on: false, work: 'x', rest: 'y' })).toEqual({ ok: true, value: null });
  });
});

let restore: () => void;
let store: KarteiStore;
beforeEach(async () => {
  restore = useIndexedDbGlobals(new IDBFactory(), IDBKeyRange);
  store = await openDexieStore();
});
afterEach(() => {
  store.close();
  restore();
});

describe('timer setting in a preset', () => {
  it('switches the timer on with the suggestion, changes it and switches it off', async () => {
    const preset = await store.presets.create({ name: 'Lang', settings: {} });
    const i18n = await initI18n();
    const router = createAppRouter(
      createMemoryHistory({ initialEntries: [`/presets/${preset.id}`] }),
    );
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
    const toggle = await screen.findByRole('checkbox', { name: 'Lernzeit mit Pausen (Pomodoro)' });
    expect(toggle).not.toBeChecked();
    await user.click(toggle);
    await waitFor(async () =>
      expect((await store.presets.get(preset.id))?.settings.timer).toEqual({
        pomodoroWork: 50,
        pomodoroBreak: 20,
      }),
    );

    const work = await screen.findByLabelText(/^Lernzeit in Minuten/);
    await user.clear(work);
    await user.type(work, '3');
    expect(await screen.findByRole('alert')).toHaveTextContent(/zwischen 5 und 120 Minuten/);
    expect((await store.presets.get(preset.id))?.settings.timer).toMatchObject({
      pomodoroWork: 50,
    });
    await user.clear(work);
    await user.type(work, '45');
    await waitFor(async () =>
      expect((await store.presets.get(preset.id))?.settings.timer).toEqual({
        pomodoroWork: 45,
        pomodoroBreak: 20,
      }),
    );

    await user.click(screen.getByRole('checkbox', { name: 'Lernzeit mit Pausen (Pomodoro)' }));
    await waitFor(async () =>
      expect((await store.presets.get(preset.id))?.settings.timer).toBeNull(),
    );
  });
});
