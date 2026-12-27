import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { I18nextProvider } from 'react-i18next';
import { createMemoryHistory } from '@tanstack/react-router';
import type { Deck, KarteiStore, Preset } from '@kartei/core';
import { openDexieStore, useIndexedDbGlobals } from '@kartei/storage-dexie';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { initI18n } from '../i18n';
import { AppRouter, createAppRouter } from '../router';
import { StoreProvider } from '../store/StoreProvider';
import { describeSource, FIELDS, parseDraft, toDraft } from './settingsMeta';

const def = (key: string) => {
  const found = FIELDS.find((f) => f.key === key);
  if (!found) throw new Error(key);
  return found;
};

describe('parseDraft', () => {
  it('maps the order for due cards to order and subdeckMode', () => {
    expect(parseDraft(def('orderDue'), 'fixed-sequential')).toEqual({
      ok: true,
      value: { order: 'fixed', subdeckMode: 'sequential' },
    });
    expect(parseDraft(def('orderDue'), 'zigzag-mixed').ok).toBe(false);
    // Stored by an earlier version, behaves the same, no longer a choice of its own.
    expect(toDraft(def('orderDue'), { order: 'fixed', subdeckMode: 'mixed' })).toBe(
      'interleaved-mixed',
    );
  });

  it('accepts valid learning steps and rejects malformed ones', () => {
    expect(parseDraft(def('learningSteps'), '1m, 10m, 1d')).toEqual({
      ok: true,
      value: ['1m', '10m', '1d'],
    });
    for (const bad of ['10', '0m', '5x', '1m, abc', 'm']) {
      expect(parseDraft(def('learningSteps'), bad)).toEqual({
        ok: false,
        error: 'presets.error.steps',
      });
    }
    expect(parseDraft(def('learningSteps'), '  ')).toEqual({
      ok: false,
      error: 'presets.error.stepsEmpty',
    });
  });

  it('checks retention in percent between 70 and 97', () => {
    expect(parseDraft(def('desiredRetention'), '90')).toEqual({ ok: true, value: 0.9 });
    expect(parseDraft(def('desiredRetention'), '97,0')).toEqual({ ok: true, value: 0.97 });
    for (const bad of ['69', '98', 'abc', '']) {
      expect(parseDraft(def('desiredRetention'), bad).ok).toBe(false);
    }
    expect(toDraft(def('desiredRetention'), 0.9)).toBe('90');
  });

  it('checks integers, zero and empty optional values', () => {
    expect(parseDraft(def('newPerDay'), '0')).toEqual({ ok: true, value: 0 });
    expect(parseDraft(def('failedAfterN'), '0')).toEqual({
      ok: false,
      error: 'presets.error.positive',
    });
    expect(parseDraft(def('newPerDay'), '1.5')).toEqual({ ok: false, error: 'presets.error.int' });
    expect(parseDraft(def('maxRetryRounds'), '')).toEqual({ ok: true, value: undefined });
    expect(parseDraft(def('maxRetryRounds'), '', false).ok).toBe(false);
  });

  it('builds the filter object without empty parts', () => {
    expect(parseDraft(def('filter'), { tags: 'a, b', tiers: [], cardTypes: [] })).toEqual({
      ok: true,
      value: { tags: ['a', 'b'] },
    });
  });
});

describe('describeSource', () => {
  const deck = (id: string, presetId: string | null, parentId: string | null = null): Deck =>
    ({ id, name: `D${id}`, presetId, parentId }) as Deck;
  const preset = { id: 'p', name: 'P' } as Preset;
  const ctx = (d: Deck, defaultPresetId: string | null) => ({
    deck: d,
    decks: new Map([
      [d.id, d],
      ['r', deck('r', null)],
    ]),
    presets: new Map([['p', preset]]),
    defaultPresetId,
  });

  it('tells the default preset from the own preset when viaDeckId is null', () => {
    const source = { kind: 'preset', presetId: 'p', viaDeckId: null } as const;
    expect(describeSource(source, ctx(deck('a', null), 'p')).key).toBe(
      'presets.source.defaultPreset',
    );
    expect(describeSource(source, ctx(deck('a', 'p'), 'p')).key).toBe('presets.source.own');
    expect(describeSource(source, ctx(deck('a', 'p'), null)).key).toBe('presets.source.own');
  });

  it('describes defaults, inheritance and overrides', () => {
    const d = deck('a', null);
    expect(describeSource({ kind: 'default' }, ctx(d, null)).key).toBe('presets.source.default');
    expect(describeSource({ kind: 'preset', presetId: 'p', viaDeckId: 'r' }, ctx(d, null))).toEqual(
      { key: 'presets.source.inherited', params: { deck: 'Dr', preset: 'P' } },
    );
    expect(describeSource({ kind: 'override', deckId: 'a' }, ctx(d, null)).key).toBe(
      'presets.source.overrideHere',
    );
    expect(describeSource({ kind: 'override', deckId: 'r' }, ctx(d, null)).key).toBe(
      'presets.source.overrideAncestor',
    );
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

async function renderApp(path: string) {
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
  return { router };
}

describe('deck settings', () => {
  it('shows origin, sets and removes an override touching only that key', async () => {
    const user = userEvent.setup();
    const preset = await store.presets.create({ name: 'Intensiv', settings: { newPerDay: 5 } });
    const root = await store.decks.create({ parentId: null, name: 'Wurzel' });
    const child = await store.decks.create({ parentId: root.id, name: 'Kind' });
    await store.decks.update(root.id, { presetId: preset.id });

    await renderApp(`/decks/${child.id}?tab=einstellungen`);
    const source = await screen.findByTestId('source-newPerDay');
    await waitFor(() =>
      expect(source).toHaveTextContent('Vom Stapel „Wurzel“ übernommen (Vorlage „Intensiv“)'),
    );
    expect(screen.getByLabelText('Neue Karten pro Tag')).toHaveValue('5');
    // Built-in values show no origin line and offer no reset.
    expect(screen.queryByTestId('source-reviewLimitPerDay')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Neue Karten pro Tag zurücksetzen' }),
    ).not.toBeInTheDocument();

    const input = screen.getByLabelText('Neue Karten pro Tag');
    await user.clear(input);
    await user.type(input, '12');
    await waitFor(async () =>
      expect((await store.decks.get(child.id))?.overrides).toEqual({ newPerDay: 12 }),
    );
    expect((await store.decks.get(root.id))?.overrides).toBeUndefined();
    await waitFor(() =>
      expect(screen.getByTestId('source-newPerDay')).toHaveTextContent('Nur hier geändert'),
    );
    // Collapsed rows tell what is set inside and how much of it was changed here.
    expect(screen.getByTestId('summary-order')).toHaveTextContent('höchstens 200 Wiederholungen');
    fireEvent.change(screen.getByLabelText('Wiederholungen pro Tag'), { target: { value: '80' } });
    await waitFor(() =>
      expect(screen.getByTestId('settings-order')).toHaveTextContent('1 Wert angepasst'),
    );
    expect(screen.getByTestId('summary-order')).toHaveTextContent('höchstens 80 Wiederholungen');
    await user.click(screen.getByRole('button', { name: 'Wiederholungen pro Tag zurücksetzen' }));
    await waitFor(() =>
      expect(screen.queryByTestId('source-reviewLimitPerDay')).not.toBeInTheDocument(),
    );

    await user.click(screen.getByRole('button', { name: 'Neue Karten pro Tag zurücksetzen' }));
    await waitFor(async () => expect((await store.decks.get(child.id))?.overrides).toEqual({}));
    await waitFor(() => expect(screen.getByLabelText('Neue Karten pro Tag')).toHaveValue('5'));
  });

  it('rejects an invalid retention and shows the error at the field', async () => {
    const user = userEvent.setup();
    const deck = await store.decks.create({ parentId: null, name: 'Eins' });
    await store.decks.update(deck.id, { overrides: { desiredRetention: 0.85 } });
    await renderApp(`/decks/${deck.id}?tab=einstellungen`);
    const input = await screen.findByLabelText('Wie viel Prozent willst du behalten?');
    await user.clear(input);
    await user.type(input, '99');
    expect(await screen.findByText(/zwischen 70 und 97 Prozent/)).toBeInTheDocument();
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect((await store.decks.get(deck.id))?.overrides?.desiredRetention).toBe(0.85);
  });

  it('shows dependent fields only for the matching choice', async () => {
    const user = userEvent.setup();
    const deck = await store.decks.create({ parentId: null, name: 'Eins' });
    await renderApp(`/decks/${deck.id}?tab=einstellungen`);
    await screen.findByLabelText('Welche Karten kommen dran?');
    expect(screen.queryByLabelText('Abstände in der Sitzung')).not.toBeInTheDocument();
    const handling = screen.getByLabelText('Nicht gewusste Karten wiederholen');
    expect(handling).toHaveAccessibleDescription(/Erst alle Karten einmal/);
    await user.selectOptions(handling, 'learningSteps');
    const steps = await screen.findByLabelText('Abstände in der Sitzung');
    // The explanation follows the choice.
    expect(handling).toHaveAccessibleDescription(/nach festen Zeiten wieder/);
    await user.type(steps, 'abc');
    expect(await screen.findByText(/Bitte Zahl und Einheit eingeben/)).toBeVisible();
    await user.clear(steps);
    await user.type(steps, '2m, 1h');
    await waitFor(async () =>
      expect((await store.decks.get(deck.id))?.overrides?.sessionSteps).toEqual(['2m', '1h']),
    );
  });

  it('chooses the preset of a deck, or inherits again', async () => {
    const user = userEvent.setup();
    const preset = await store.presets.create({ name: 'Kurz', settings: { order: 'random' } });
    const root = await store.decks.create({ parentId: null, name: 'Wurzel' });
    const child = await store.decks.create({ parentId: root.id, name: 'Kind' });
    await renderApp(`/decks/${child.id}?tab=einstellungen`);
    const select = await screen.findByLabelText('Vorlage für diesen Stapel');
    await user.selectOptions(select, 'Kurz');
    await waitFor(async () => expect((await store.decks.get(child.id))?.presetId).toBe(preset.id));
    await waitFor(() =>
      expect(screen.getByTestId('source-order')).toHaveTextContent('Aus der Vorlage „Kurz“'),
    );
    await user.selectOptions(select, 'Vom Elternstapel übernehmen');
    await waitFor(async () => expect((await store.decks.get(child.id))?.presetId).toBeNull());
  });
});

describe('deck settings edge cases', () => {
  it('changes a number with the buttons and never goes below the smallest value', async () => {
    const user = userEvent.setup();
    const deck = await store.decks.create({ parentId: null, name: 'Eins' });
    await store.decks.update(deck.id, { overrides: { newPerDay: 3 } });
    await renderApp(`/decks/${deck.id}?tab=einstellungen`);
    await user.click(await screen.findByRole('button', { name: 'Neue Karten pro Tag erhöhen' }));
    await waitFor(async () =>
      expect((await store.decks.get(deck.id))?.overrides).toEqual({ newPerDay: 8 }),
    );
    const less = screen.getByRole('button', { name: 'Neue Karten pro Tag verringern' });
    await user.click(less);
    await user.click(less);
    await waitFor(async () =>
      expect((await store.decks.get(deck.id))?.overrides).toEqual({ newPerDay: 0 }),
    );
  });

  it('starts at 1, not at 0, when a limit is added to an unlimited value', async () => {
    const user = userEvent.setup();
    const deck = await store.decks.create({ parentId: null, name: 'Eins' });
    await renderApp(`/decks/${deck.id}?tab=einstellungen`);
    const field = 'Wie oft höchstens wiederholen?';
    expect(await screen.findByRole('button', { name: `${field} verringern` })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: `${field} erhöhen` }));
    await waitFor(async () =>
      expect((await store.decks.get(deck.id))?.overrides).toEqual({ maxRetryRounds: 1 }),
    );
  });

  it('shows the order of whole runs next to the choice only when it applies there', async () => {
    const user = userEvent.setup();
    const deck = await store.decks.create({ parentId: null, name: 'Eins' });
    await renderApp(`/decks/${deck.id}?tab=einstellungen`);
    const choice = await screen.findByLabelText('Welche Karten kommen dran?');
    const order = 'Reihenfolge beim Üben ganzer Stapel';
    expect(within(screen.getByTestId('settings-expert')).getByLabelText(order)).toBeInTheDocument();
    await user.selectOptions(choice, 'all');
    expect(
      await within(screen.getByTestId('settings-order')).findByLabelText(order),
    ).toBeInTheDocument();
  });

  it('picks card types by name and keeps a stored type it does not know', async () => {
    const user = userEvent.setup();
    const deck = await store.decks.create({ parentId: null, name: 'Eins' });
    await store.decks.update(deck.id, {
      overrides: { selection: 'filter', filter: { cardTypes: ['future-type'] } },
    });
    await renderApp(`/decks/${deck.id}?tab=einstellungen`);
    await user.click(await screen.findByRole('checkbox', { name: 'Lückentext' }));
    await waitFor(async () =>
      expect((await store.decks.get(deck.id))?.overrides?.filter).toEqual({
        cardTypes: ['future-type', 'cloze'],
      }),
    );
  });

  it('lets an inherited filter be overridden although no filter is set', async () => {
    const user = userEvent.setup();
    const preset = await store.presets.create({ name: 'F', settings: { selection: 'filter' } });
    const deck = await store.decks.create({ parentId: null, name: 'Eins' });
    await store.decks.update(deck.id, { presetId: preset.id });
    await renderApp(`/decks/${deck.id}?tab=einstellungen`);
    const tags = await screen.findByLabelText('Tags (mit Komma trennen)');
    await user.type(tags, 'herz, lunge');
    await waitFor(async () =>
      expect((await store.decks.get(deck.id))?.overrides).toEqual({
        filter: { tags: ['herz', 'lunge'] },
      }),
    );
  });

  it('treats a deleted preset as inherit and makes it explicit on the next change', async () => {
    const user = userEvent.setup();
    const preset = await store.presets.create({ name: 'Weg', settings: {} });
    const deck = await store.decks.create({ parentId: null, name: 'Eins' });
    await store.decks.update(deck.id, { presetId: preset.id });
    await store.presets.softDelete(preset.id);
    await renderApp(`/decks/${deck.id}?tab=einstellungen`);
    const select = await screen.findByLabelText('Vorlage für diesen Stapel');
    expect(select).toHaveDisplayValue('Gelöschte Vorlage (Werte werden übernommen)');
    const perDay = screen.getByLabelText('Neue Karten pro Tag');
    await user.clear(perDay);
    await user.type(perDay, '9');
    await waitFor(async () => {
      const d = await store.decks.get(deck.id);
      expect(d?.presetId).toBeNull();
      expect(d?.overrides).toEqual({ newPerDay: 9 });
    });
  });
});

describe('presets pages', () => {
  it('creates a preset, edits a value, sets it as default and deletes it', async () => {
    const user = userEvent.setup();
    await renderApp('/presets');
    await user.type(await screen.findByLabelText('Name der neuen Vorlage'), 'Prüfung');
    await user.click(screen.getByRole('button', { name: 'Vorlage anlegen' }));
    const link = await screen.findByRole('link', { name: 'Prüfung' });

    await user.selectOptions(screen.getByLabelText('Standardvorlage'), 'Prüfung');
    await waitFor(async () =>
      expect((await store.settings.getUser()).defaultPresetId).not.toBeNull(),
    );

    await user.click(link);
    const input = await screen.findByLabelText('Neue Karten pro Tag');
    await user.clear(input);
    await user.type(input, '7');
    await waitFor(async () =>
      expect((await store.presets.list())[0]?.settings).toEqual({ newPerDay: 7 }),
    );

    await user.click(screen.getByRole('link', { name: 'Zurück zu den Vorlagen' }));
    await user.click(await screen.findByRole('button', { name: 'Prüfung löschen' }));
    await user.click(screen.getByRole('button', { name: 'Löschen' }));
    await waitFor(async () => expect(await store.presets.list()).toEqual([]));
    expect((await store.settings.getUser()).defaultPresetId).toBeNull();
  });
});
