import { render, screen, waitFor } from '@testing-library/react';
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
    expect(parseDraft(def('filter'), { tags: 'a, b', tiers: [], cardTypes: '' })).toEqual({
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

    await renderApp(`/decks/${child.id}`);
    const source = await screen.findByTestId('source-newPerDay');
    await waitFor(() =>
      expect(source).toHaveTextContent('geerbt von Stapel „Wurzel“ (Preset „Intensiv“)'),
    );
    expect(screen.getByLabelText('Neue Karten pro Tag')).toBeDisabled();
    expect(screen.getByLabelText('Neue Karten pro Tag')).toHaveValue('5');
    expect(screen.getByTestId('source-reviewLimitPerDay')).toHaveTextContent('vom Standard');

    await user.click(screen.getByLabelText('Neue Karten pro Tag für diesen Stapel überschreiben'));
    await waitFor(async () =>
      expect((await store.decks.get(child.id))?.overrides).toEqual({ newPerDay: 5 }),
    );
    await waitFor(() =>
      expect(screen.getByTestId('source-newPerDay')).toHaveTextContent(
        'für diesen Stapel überschrieben',
      ),
    );

    const input = screen.getByLabelText('Neue Karten pro Tag');
    await user.clear(input);
    await user.type(input, '12');
    await waitFor(async () =>
      expect((await store.decks.get(child.id))?.overrides).toEqual({ newPerDay: 12 }),
    );
    expect((await store.decks.get(root.id))?.overrides).toBeUndefined();

    await user.click(screen.getByLabelText('Neue Karten pro Tag für diesen Stapel überschreiben'));
    await waitFor(async () => expect((await store.decks.get(child.id))?.overrides).toEqual({}));
    await waitFor(() => expect(screen.getByLabelText('Neue Karten pro Tag')).toHaveValue('5'));
  });

  it('rejects an invalid retention and shows the error at the field', async () => {
    const user = userEvent.setup();
    const deck = await store.decks.create({ parentId: null, name: 'Eins' });
    await store.decks.update(deck.id, { overrides: { desiredRetention: 0.85 } });
    await renderApp(`/decks/${deck.id}`);
    const input = await screen.findByLabelText('Gewünschte Behaltensquote in Prozent');
    await user.clear(input);
    await user.type(input, '99');
    expect(await screen.findByText(/zwischen 70 und 97 Prozent/)).toBeInTheDocument();
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect((await store.decks.get(deck.id))?.overrides?.desiredRetention).toBe(0.85);
  });

  it('shows dependent fields only for the matching choice', async () => {
    const user = userEvent.setup();
    const deck = await store.decks.create({ parentId: null, name: 'Eins' });
    await renderApp(`/decks/${deck.id}`);
    await screen.findByLabelText('Auswahl der Karten');
    expect(screen.queryByLabelText('Lernschritte in der Sitzung')).not.toBeInTheDocument();
    await user.click(screen.getByLabelText('Umgang mit Fehlern für diesen Stapel überschreiben'));
    await waitFor(() => expect(screen.getByLabelText('Umgang mit Fehlern')).toBeEnabled());
    await user.selectOptions(screen.getByLabelText('Umgang mit Fehlern'), 'learningSteps');
    const steps = await screen.findByLabelText('Lernschritte in der Sitzung');
    await user.click(
      screen.getByLabelText('Lernschritte in der Sitzung für diesen Stapel überschreiben'),
    );
    await waitFor(() => expect(steps).toBeEnabled());
    await user.clear(steps);
    await user.type(steps, 'abc');
    expect(await screen.findByText(/Lernschritte bestehen aus Zahl und Einheit/)).toBeVisible();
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
    await renderApp(`/decks/${child.id}`);
    const select = await screen.findByLabelText('Preset für diesen Stapel');
    await user.selectOptions(select, 'Kurz');
    await waitFor(async () => expect((await store.decks.get(child.id))?.presetId).toBe(preset.id));
    await waitFor(() =>
      expect(screen.getByTestId('source-order')).toHaveTextContent('eigenes Preset „Kurz“'),
    );
    await user.selectOptions(select, 'Vom Elternstapel erben');
    await waitFor(async () => expect((await store.decks.get(child.id))?.presetId).toBeNull());
  });
});

describe('deck settings edge cases', () => {
  it('lets an inherited filter be overridden although no filter is set', async () => {
    const user = userEvent.setup();
    const preset = await store.presets.create({ name: 'F', settings: { selection: 'filter' } });
    const deck = await store.decks.create({ parentId: null, name: 'Eins' });
    await store.decks.update(deck.id, { presetId: preset.id });
    await renderApp(`/decks/${deck.id}`);
    const tags = await screen.findByLabelText('Tags (mit Komma trennen)');
    expect(tags).toBeDisabled();
    await user.click(screen.getByLabelText('Filter für diesen Stapel überschreiben'));
    await waitFor(async () =>
      expect((await store.decks.get(deck.id))?.overrides).toEqual({ filter: {} }),
    );
    await waitFor(() => expect(tags).toBeEnabled());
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
    await renderApp(`/decks/${deck.id}`);
    const select = await screen.findByLabelText('Preset für diesen Stapel');
    expect(select).toHaveDisplayValue('Gelöschtes Preset (wird wie erben behandelt)');
    await user.click(screen.getByLabelText('Neue Karten pro Tag für diesen Stapel überschreiben'));
    await waitFor(async () => {
      const d = await store.decks.get(deck.id);
      expect(d?.presetId).toBeNull();
      expect(d?.overrides).toEqual({ newPerDay: 20 });
    });
  });
});

describe('presets pages', () => {
  it('creates a preset, edits a value, sets it as default and deletes it', async () => {
    const user = userEvent.setup();
    await renderApp('/presets');
    await user.type(await screen.findByLabelText('Name des neuen Presets'), 'Prüfung');
    await user.click(screen.getByRole('button', { name: 'Preset anlegen' }));
    const link = await screen.findByRole('link', { name: 'Prüfung' });

    await user.selectOptions(screen.getByLabelText('Standard-Preset'), 'Prüfung');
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

    await user.click(screen.getByRole('link', { name: 'Zurück zu den Presets' }));
    await user.click(await screen.findByRole('button', { name: 'Prüfung löschen' }));
    await user.click(screen.getByRole('button', { name: 'Löschen' }));
    await waitFor(async () => expect(await store.presets.list()).toEqual([]));
    expect((await store.settings.getUser()).defaultPresetId).toBeNull();
  });
});
