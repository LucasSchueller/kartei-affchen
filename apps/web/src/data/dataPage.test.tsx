import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import type { KarteiStore } from '@kartei/core';
import { createMemoryStore } from '@kartei/core/testing';
import { describe, expect, it, vi, type Mock } from 'vitest';
import { initI18n } from '../i18n';
import { ImportFailedError, type ImportClient } from '../import/client';
import {
  IMPORT_ERROR_CODES,
  type ImportAnalysis,
  type ImportHint,
  type ImportRunReport,
} from '../import/protocol';
import { incomingFile } from '../platform/incomingFile';
import { StoreProvider } from '../store/StoreProvider';
import type { ShareEnv } from './backup';
import type { ExportRunner } from './client';
import { DataPage } from './DataPage';
import { RestoreSection } from './RestoreSection';

const COUNTS = { decks: 1, notes: 2, cards: 3, logs: 4, media: 0 };

function analysis(over: Partial<ImportAnalysis> = {}): ImportAnalysis {
  return {
    format: 'anki',
    counts: { notes: 12, cards: 20, logs: 300, media: 4, decks: 3 },
    hints: [],
    space: { neededBytes: 5 * 1024 * 1024, availableBytes: null },
    ...over,
  };
}

function runReport(over: { aborted?: boolean } = {}): ImportRunReport {
  return {
    at: '2030-01-02T10:00:00.000Z',
    format: 'anki',
    report: {
      notes: {
        created: 7,
        updated: 2,
        unchanged: 0,
        skippedDeleted: 0,
        skippedInvalid: 1,
        skippedDeckDeleted: 0,
        conflicts: 0,
      },
      cards: { created: 9, restored: 0, removed: 0 },
      logs: { added: 40, existing: 0, discarded: 0 },
      decks: { created: 2, updated: 0 },
      unsupported: {},
      updatedNotes: 2,
      aborted: over.aborted ?? false,
    },
  };
}

interface FakeClient extends ImportClient {
  analyse: Mock<ImportClient['analyse']>;
  run: Mock<ImportClient['run']>;
}

function fakeClient(
  over: { analyse?: ImportClient['analyse']; run?: ImportClient['run'] } = {},
): FakeClient {
  return {
    analyse: vi.fn<ImportClient['analyse']>(over.analyse ?? (() => Promise.resolve(analysis()))),
    run: vi.fn<ImportClient['run']>(
      over.run ??
        ((_f, _o, cb) => {
          cb?.onWritten?.();
          return Promise.resolve(runReport());
        }),
    ),
  };
}

function shareEnv(): ShareEnv & { download: ReturnType<typeof vi.fn> } {
  return { prefersShare: false, download: vi.fn() } as ShareEnv & {
    download: ReturnType<typeof vi.fn>;
  };
}

async function renderPage(
  store: KarteiStore,
  props: {
    client?: FakeClient;
    runExport?: ExportRunner;
    copy?: (t: string) => Promise<void>;
    env?: ShareEnv;
  } = {},
) {
  const i18n = await initI18n();
  const env = props.env ?? shareEnv();
  render(
    <I18nextProvider i18n={i18n}>
      <StoreProvider store={store}>
        <DataPage
          client={props.client ?? fakeClient()}
          runExport={
            props.runExport ?? (() => Promise.resolve({ blob: new Blob(['PK']), counts: COUNTS }))
          }
          shareEnv={env}
          {...(props.copy ? { copy: props.copy } : {})}
        />
      </StoreProvider>
    </I18nextProvider>,
  );
  return env;
}

const file = (name = 'x.apkg') => new File(['x'], name);

async function pick(name = 'x.apkg') {
  await userEvent.click(await screen.findByTestId('import-open'));
  await userEvent.upload(screen.getByTestId('import-file'), file(name));
}

describe('import dialog: analysis', () => {
  it('shows the numbers and the translated hints of an analysed Anki file', async () => {
    const hints: ImportHint[] = [
      { code: 'mediaMissing', count: 1 },
      { code: 'stateWithoutHistory', count: 5 },
    ];
    const client = fakeClient({ analyse: () => Promise.resolve(analysis({ hints })) });
    await renderPage(createMemoryStore(), { client });
    await pick();

    expect(await screen.findByTestId('import-count-notes')).toHaveTextContent('12');
    expect(screen.getByTestId('import-count-cards')).toHaveTextContent('20');
    expect(screen.getByTestId('import-count-logs')).toHaveTextContent('300');
    expect(screen.getByTestId('import-hints')).toHaveTextContent('1 Medium fehlt in der Datei');
    expect(screen.getByTestId('import-hints')).toHaveTextContent('5 Karten haben');
    expect(screen.getByTestId('import-analysis')).toHaveTextContent('Platzbedarf: etwa 5 MB');
    expect(screen.getByTestId('import-option-parent')).not.toBeChecked();
    expect(screen.getByTestId('import-option-keep')).toBeChecked();
  });

  it('has a translated text for every hint code', async () => {
    const codes: ImportHint['code'][] = [
      'unknownNotetype',
      'fallbackNotes',
      'imageOcclusionFallback',
      'imageOcclusionShapesLeftOut',
      'skippedNoCards',
      'skippedError',
      'mediaMissing',
      'mediaSvg',
      'stateWithoutHistory',
      'formattingSimplified',
      'mediaDiscarded',
      'unsupportedContent',
    ];
    const client = fakeClient({
      analyse: () =>
        Promise.resolve(analysis({ hints: codes.map((code) => ({ code, count: 2 })) })),
    });
    await renderPage(createMemoryStore(), { client });
    await pick();
    const list = await screen.findByTestId('import-hints');
    expect(within(list).getAllByRole('listitem')).toHaveLength(codes.length);
    expect(list.textContent).not.toContain('import.hint');
  });

  it('labels a backup file "Sicherung wiederherstellen" and hides the Anki options', async () => {
    const client = fakeClient({
      analyse: () => Promise.resolve(analysis({ format: 'lernpaket', kind: 'backup' })),
    });
    await renderPage(createMemoryStore(), { client });
    await pick('s.lernpaket');
    expect(
      await screen.findByRole('heading', { name: 'Sicherung wiederherstellen' }),
    ).toBeVisible();
    expect(screen.queryByTestId('import-option-parent')).toBeNull();
    expect(screen.queryByTestId('import-option-keep')).toBeNull();
  });

  it('has no options for a shared package: it is compared instead (ADR 0037)', async () => {
    const client = fakeClient({
      analyse: () => Promise.resolve(analysis({ format: 'lernpaket', kind: 'share' })),
    });
    await renderPage(createMemoryStore(), { client });
    await pick('p.lernpaket');
    await screen.findByTestId('import-analysis');
    expect(screen.queryByTestId('import-option-keep')).toBeNull();
    expect(screen.queryByTestId('import-option-parent')).toBeNull();
  });
});

describe('a file handed over by another app', () => {
  it('starts its analysis at once, and a second file starts over with that one', async () => {
    const client = fakeClient();
    incomingFile.offer(new File(['a'], 'a.lernpaket'));
    await renderPage(createMemoryStore(), { client });
    await screen.findByTestId('import-analysis');
    expect(client.analyse.mock.calls.at(-1)?.[0]).toMatchObject({ name: 'a.lernpaket' });
    expect(incomingFile.get()).toBeNull();

    act(() => incomingFile.offer(new File(['b'], 'b.apkg')));
    await waitFor(() =>
      expect(client.analyse.mock.calls.at(-1)?.[0]).toMatchObject({ name: 'b.apkg' }),
    );
    expect(screen.getAllByTestId('import-dialog')).toHaveLength(1);
  });
});

describe('import dialog: errors', () => {
  it('shows a worker error code as translated text', async () => {
    const client = fakeClient({
      analyse: () => Promise.reject(new ImportFailedError('anki_dummy_only')),
    });
    await renderPage(createMemoryStore(), { client });
    await pick();
    expect(await screen.findByTestId('import-error')).toHaveTextContent(
      'Das Paket wurde ohne die neueste Anki-Version exportiert',
    );
  });

  it('has a translation for every error code', async () => {
    const i18n = await initI18n();
    for (const code of IMPORT_ERROR_CODES) {
      expect(i18n.exists(`import.error.${code}`), code).toBe(true);
    }
  });

  it('shows an error of the run and allows choosing another file', async () => {
    const client = fakeClient({
      run: () => Promise.reject(new ImportFailedError('storage_quota')),
    });
    await renderPage(createMemoryStore(), { client });
    await pick();
    await userEvent.click(await screen.findByTestId('import-start'));
    expect(await screen.findByTestId('import-error')).toHaveTextContent(
      'Der Speicher des Browsers ist voll.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Andere Datei wählen' }));
    expect(screen.getByTestId('import-file')).toBeVisible();
  });
});

describe('import dialog: backup first', () => {
  it('does not offer "Vorher sichern" for an empty database', async () => {
    const client = fakeClient();
    await renderPage(createMemoryStore(), { client });
    await pick();
    await userEvent.click(await screen.findByTestId('import-start'));
    expect(await screen.findByTestId('import-report')).toBeVisible();
    expect(screen.queryByTestId('import-backup-first')).toBeNull();
    expect(client.run).toHaveBeenCalledTimes(1);
  });

  it('offers "Vorher sichern" for a database with data, backs up, then imports', async () => {
    const store = createMemoryStore();
    await store.decks.create({ name: 'Vorhanden', parentId: null });
    const client = fakeClient();
    const runExport = vi.fn<ExportRunner>(() =>
      Promise.resolve({ blob: new Blob(['PK']), counts: COUNTS }),
    );
    const env = await renderPage(store, { client, runExport });
    await pick();
    await userEvent.click(await screen.findByTestId('import-start'));
    expect(client.run).not.toHaveBeenCalled();

    await userEvent.click(await screen.findByTestId('import-backup-first'));
    expect(await screen.findByTestId('import-report')).toBeVisible();
    expect(runExport.mock.calls[0]?.[0]).toMatchObject({ kind: 'backup', includeProgress: true });
    expect(env.download).toHaveBeenCalledTimes(1);
    expect(await store.settings.getLastBackupAt()).not.toBeNull();
    expect(client.run).toHaveBeenCalledTimes(1);
  });

  it('lets the user skip the backup', async () => {
    const store = createMemoryStore();
    await store.decks.create({ name: 'Vorhanden', parentId: null });
    const client = fakeClient();
    const runExport = vi.fn<ExportRunner>();
    await renderPage(store, { client, runExport });
    await pick();
    await userEvent.click(await screen.findByTestId('import-start'));
    await userEvent.click(await screen.findByTestId('import-skip-backup'));
    expect(await screen.findByTestId('import-report')).toBeVisible();
    expect(runExport).not.toHaveBeenCalled();
  });

  it('passes the chosen options to the run', async () => {
    const client = fakeClient();
    await renderPage(createMemoryStore(), { client });
    await pick();
    await userEvent.click(await screen.findByTestId('import-option-parent'));
    await userEvent.click(screen.getByTestId('import-option-keep'));
    await userEvent.click(screen.getByTestId('import-start'));
    await screen.findByTestId('import-report');
    expect(client.run.mock.calls[0]?.[1]).toEqual({
      underParentDeck: true,
      keepLocalChanges: false,
      fallbackGlossaryName: 'Importiert',
    });
  });
});

describe('import dialog: deleted before (ADR 0032)', () => {
  /** A deck with one learned note, and an analysed file that has both. */
  async function setup() {
    const store = createMemoryStore();
    const deck = await store.decks.create({ parentId: null, name: 'Pharma' });
    const { note, cards } = await store.notes.create(
      {
        deckId: deck.id,
        type: 'basic',
        typeVersion: 1,
        fields: { front: 'a', back: 'b' },
        tags: [],
        tier: 'kern',
        sources: [],
      },
      [{ ordinal: 1, key: 'fwd' }],
    );
    const card = cards[0]!;
    await store.cards.setSchedule(card.id, { ...card.schedule, reps: 3 });
    const contents = {
      decks: [deck],
      presets: [],
      notes: [{ id: note.id, deckId: deck.id }],
    };
    const client = fakeClient({ analyse: () => Promise.resolve(analysis({ contents })) });
    return { store, deck, note, client };
  }

  async function start(client: FakeClient) {
    await userEvent.click(screen.getByTestId('import-start'));
    const skip = screen.queryByTestId('import-skip-backup');
    if (skip) await userEvent.click(skip);
    await screen.findByTestId('import-report');
    return client.run.mock.calls[0]?.[1];
  }

  it('names a deleted deck and brings it back with its learning state by default', async () => {
    const { store, deck, client } = await setup();
    await store.decks.softDelete(deck.id);
    await renderPage(store, { client });
    await pick();
    const box = await screen.findByTestId('import-deleted');
    expect(box).toHaveTextContent('1 Notiz aus der Datei würde fehlen');
    expect(box).toHaveTextContent('Betroffen ist der Stapel „Pharma“.');
    expect(screen.getByTestId('import-deleted-keep')).toBeChecked();
    expect(await start(client)).toMatchObject({ restoreDeleted: 'keep' });
  });

  it('says what starting over costs before it is chosen', async () => {
    const { store, deck, client } = await setup();
    await store.decks.softDelete(deck.id);
    await renderPage(store, { client });
    await pick();
    const box = await screen.findByTestId('import-deleted');
    expect(box).toHaveTextContent('Der alte Lernstand von 1 Karte geht verloren');
    await userEvent.click(screen.getByTestId('import-deleted-discard'));
    // another option does not undo the choice
    await userEvent.click(screen.getByTestId('import-option-keep'));
    expect(await start(client)).toMatchObject({
      restoreDeleted: 'discard',
      keepLocalChanges: false,
    });
  });

  it('leaves a single deleted note deleted unless the user wants it back', async () => {
    const { store, note, client } = await setup();
    await store.notes.softDelete(note.id);
    await renderPage(store, { client });
    await pick();
    await screen.findByTestId('import-deleted');
    expect(screen.getByTestId('import-deleted-leave')).toBeChecked();
    expect(await start(client)).not.toHaveProperty('restoreDeleted');
  });

  it('asks nothing if nothing was deleted', async () => {
    const { store, client } = await setup();
    await renderPage(store, { client });
    await pick();
    await waitFor(() => expect(screen.getByTestId('import-start')).toBeEnabled());
    expect(screen.queryByTestId('import-deleted')).toBeNull();
  });
});

describe('import dialog: replace a deck (ADR 0027)', () => {
  it('shows what would be removed, needs a chosen deck and passes it to the run', async () => {
    const store = createMemoryStore();
    const deck = await store.decks.create({ parentId: null, name: 'Pharma' });
    await store.decks.create({ parentId: null, name: 'Anderer' });
    for (let i = 0; i < 2; i++)
      await store.notes.create(
        {
          deckId: deck.id,
          type: 'basic',
          typeVersion: 1,
          fields: { front: 'a', back: 'b' },
          tags: [],
          tier: 'kern',
          sources: [],
          externalId: `ext-${String(i)}`,
        },
        [{ ordinal: 1, key: 'fwd' }],
      );
    const root = '00000000-0000-4000-8000-000000000001';
    const contents = {
      decks: [{ ...deck, id: root, name: 'Unbekannt' }],
      presets: [],
      notes: [
        { id: '00000000-0000-4000-8000-000000000002', deckId: root, externalId: 'ext-0' },
        { id: '00000000-0000-4000-8000-000000000003', deckId: root },
      ],
    };
    const client = fakeClient({ analyse: () => Promise.resolve(analysis({ contents })) });
    await renderPage(store, { client });
    await pick();
    expect(await screen.findByTestId('import-target-add')).toBeChecked();
    await userEvent.click(screen.getByTestId('import-target-replace'));
    expect(screen.getByTestId('import-start')).toBeDisabled();
    expect(screen.queryByTestId('import-option-keep')).toBeNull();
    await userEvent.selectOptions(screen.getByTestId('import-replace-deck'), 'Pharma');
    const preview = await screen.findByTestId('import-replace-preview');
    expect(preview).toHaveTextContent('1 Notiz wird wiedererkannt');
    expect(preview).toHaveTextContent('1 Notiz ist neu');
    expect(preview).toHaveTextContent('1 Notiz fehlt in der Datei');
    // the deck has another name than in the file: the user decides, the old settings are the default
    expect(screen.getByTestId('import-replace-settings')).toHaveTextContent('hier: Name.');
    expect(screen.getByTestId('import-settings-keep')).toBeChecked();
    await userEvent.click(screen.getByTestId('import-settings-file'));
    await userEvent.click(screen.getByRole('button', { name: 'Stapel überschreiben' }));
    await userEvent.click(await screen.findByTestId('import-skip-backup'));
    await screen.findByTestId('import-report');
    expect(client.run.mock.calls[0]?.[1]).toMatchObject({
      replaceDeckId: deck.id,
      replaceSettings: 'file',
    });
  });

  it('going back to adding drops the chosen deck', async () => {
    const store = createMemoryStore();
    const deck = await store.decks.create({ parentId: null, name: 'Pharma' });
    const contents = {
      decks: [deck],
      presets: [],
      notes: [{ id: '00000000-0000-4000-8000-000000000003', deckId: deck.id }],
    };
    const client = fakeClient({ analyse: () => Promise.resolve(analysis({ contents })) });
    await renderPage(store, { client });
    await pick();
    await userEvent.click(await screen.findByTestId('import-target-replace'));
    // the deck of the file is suggested
    expect(screen.getByTestId('import-replace-deck')).toHaveValue(deck.id);
    await screen.findByTestId('import-replace-preview');
    // nothing differs, nothing to ask
    expect(screen.queryByTestId('import-replace-settings')).toBeNull();
    await userEvent.click(screen.getByTestId('import-target-add'));
    await userEvent.click(screen.getByTestId('import-start'));
    await userEvent.click(await screen.findByTestId('import-skip-backup'));
    await screen.findByTestId('import-report');
    expect(client.run.mock.calls[0]?.[1]).not.toHaveProperty('replaceDeckId');
  });
});

describe('import dialog: cancel and report', () => {
  it('shows a report marked "abgebrochen" after cancelling and allows importing again', async () => {
    let first = true;
    const client = fakeClient({
      run: (_f, _o, cb) => {
        if (!first) return Promise.resolve(runReport());
        first = false;
        cb?.onProgress?.({ phase: 'notes', done: 3, total: 12 });
        return new Promise<ImportRunReport>((resolve) => {
          cb?.signal?.addEventListener('abort', () => resolve(runReport({ aborted: true })));
        });
      },
    });
    await renderPage(createMemoryStore(), { client });
    await pick();
    await userEvent.click(await screen.findByTestId('import-start'));
    expect(await screen.findByTestId('import-progress')).toHaveTextContent(
      '3 von 12 Notizen gespeichert',
    );
    await userEvent.click(screen.getByTestId('import-cancel'));
    expect(await screen.findByTestId('import-report')).toHaveTextContent('abgebrochen');

    await userEvent.click(screen.getByTestId('import-again'));
    await userEvent.upload(screen.getByTestId('import-file'), file());
    await userEvent.click(await screen.findByTestId('import-start'));
    expect(await screen.findByTestId('import-report')).toHaveTextContent('Der Import ist fertig.');
    expect(client.run).toHaveBeenCalledTimes(2);
  });

  it('copies the report as plain numbers without any content', async () => {
    const copy = vi.fn(() => Promise.resolve());
    await renderPage(createMemoryStore(), { copy });
    await pick();
    await userEvent.click(await screen.findByTestId('import-start'));
    await userEvent.click(await screen.findByRole('button', { name: 'Bericht kopieren' }));
    expect(copy).toHaveBeenCalledTimes(1);
    const text = (copy.mock.calls[0] as unknown as [string])[0];
    const [title, ...lines] = text.split('\n');
    expect(title).toBe('Importbericht');
    expect(lines).toContain('Notizen neu: 7');
    expect(lines).toContain('Bewertungen neu: 40');
    for (const line of lines) expect(line).toMatch(/^[^:]+: \d+$/);
    expect(await screen.findByText('Bericht kopiert.')).toBeVisible();
  });

  it('shows the last report from the settings on the page', async () => {
    const store = createMemoryStore();
    await store.settings.setLastImportReport({ ...runReport() });
    await renderPage(store);
    const last = await screen.findByTestId('import-last');
    expect(within(last).getByText('Notizen neu')).not.toBeVisible();
    await userEvent.click(within(last).getByText(/^Letzter Import am/));
    expect(within(last).getByText('Notizen neu')).toBeVisible();
  });

  it('shows the last report on the page again after closing the dialog', async () => {
    const store = createMemoryStore();
    const client = fakeClient();
    await renderPage(store, { client });
    await pick();
    await userEvent.click(await screen.findByTestId('import-start'));
    await screen.findByTestId('import-report');
    // the fake client called onWritten; the page re-reads the last report from the store
    await store.settings.setLastImportReport({ ...runReport() });
    await userEvent.click(screen.getByTestId('import-done'));
    // The folded report itself counts as hidden, its heading does not.
    await waitFor(() => expect(screen.getByText(/^Letzter Import am/)).toBeVisible());
  });
});

describe('restore', () => {
  it('imports a backup file through the same dialog', async () => {
    const client = fakeClient({
      analyse: () =>
        Promise.resolve(
          analysis({
            format: 'lernpaket',
            kind: 'backup',
            // as in every real file: the dialog first counts what was deleted here
            contents: { decks: [], presets: [], notes: [] },
          }),
        ),
    });
    const store = createMemoryStore();
    const count = vi.spyOn(store.importWriter, 'findDecks');
    const i18n = await initI18n();
    render(
      <I18nextProvider i18n={i18n}>
        <StoreProvider store={store}>
          <RestoreSection client={client} shareEnv={shareEnv()} />
        </StoreProvider>
      </I18nextProvider>,
    );
    await userEvent.click(await screen.findByTestId('restore-open'));
    expect(screen.getByTestId('import-file')).toHaveAttribute('accept', '.lernpaket');
    await userEvent.upload(screen.getByTestId('import-file'), file('s.lernpaket'));
    const start = await screen.findByRole('button', { name: 'Wiederherstellen' });
    await waitFor(() => expect(start).toBeEnabled());
    // It counts once. Counting on every render kept the button locked for good.
    const counted = count.mock.calls.length;
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(count.mock.calls.length).toBe(counted);
    await userEvent.click(start);
    expect(await screen.findByTestId('import-report')).toBeVisible();
    expect(client.run).toHaveBeenCalledTimes(1);
  });
});

describe('export dialog', () => {
  async function openExport(store: KarteiStore, runExport: ExportRunner) {
    const env = await renderPage(store, { runExport });
    await userEvent.click(await screen.findByTestId('export-open'));
    return env;
  }

  it('exports everything without progress by default', async () => {
    const runExport = vi.fn<ExportRunner>(() =>
      Promise.resolve({ blob: new Blob(['PK']), counts: COUNTS }),
    );
    const env = await openExport(createMemoryStore(), runExport);
    await userEvent.click(screen.getByTestId('export-start'));
    expect(await screen.findByTestId('export-done')).toBeVisible();
    const job = runExport.mock.calls[0]?.[0];
    expect(job).toMatchObject({ kind: 'share', includeProgress: false });
    expect(job).not.toHaveProperty('deckIds');
    expect(env.download).toHaveBeenCalledWith(
      expect.any(Blob),
      expect.stringMatching(/^kartei-affchen-alles-\d{4}-\d{2}-\d{2}\.lernpaket$/),
    );
  });

  it('says how many notes on marked cards go along and can leave them out', async () => {
    const store = createMemoryStore();
    const deck = await store.decks.create({ name: 'Anatomie', parentId: null });
    const { cards } = await store.notes.create(
      {
        deckId: deck.id,
        type: 'basic',
        typeVersion: 1,
        fields: { front: 'Frage', back: 'Antwort', reverse: false },
        tags: [],
        tier: 'kern',
        sources: [],
      },
      [{ ordinal: 1, key: 'fwd' }],
    );
    await store.cards.update(cards[0]!.id, { flags: ['marked'], markNote: 'Stimmt das?' });
    const runExport = vi.fn<ExportRunner>(() =>
      Promise.resolve({ blob: new Blob(['PK']), counts: COUNTS }),
    );
    await openExport(store, runExport);
    const option = await screen.findByLabelText('1 Notiz zu einer markierten Karte mitgeben');
    expect(option).toBeChecked();
    await userEvent.click(screen.getByTestId('export-start'));
    await waitFor(() => expect(runExport).toHaveBeenCalledTimes(1));
    expect(runExport.mock.calls[0]?.[0]).toMatchObject({ includeMarkNotes: true });
    await userEvent.click(option);
    await userEvent.click(await screen.findByTestId('export-start'));
    await waitFor(() => expect(runExport).toHaveBeenCalledTimes(2));
    expect(runExport.mock.calls[1]?.[0]).toMatchObject({ includeMarkNotes: false });
  });

  it('passes the chosen deck and the progress option to the export', async () => {
    const store = createMemoryStore();
    await store.decks.create({ name: 'Anatomie', parentId: null });
    const b = await store.decks.create({ name: 'Pharmakologie', parentId: null });
    const runExport = vi.fn<ExportRunner>(() =>
      Promise.resolve({ blob: new Blob(['PK']), counts: COUNTS }),
    );
    const env = await openExport(store, runExport);
    await userEvent.click(await screen.findByTestId('export-scope-deck'));
    await userEvent.selectOptions(screen.getByTestId('export-deck'), b.id);
    await userEvent.click(screen.getByTestId('export-progress-option'));
    await userEvent.click(screen.getByTestId('export-start'));
    expect(await screen.findByTestId('export-done')).toBeVisible();
    expect(runExport.mock.calls[0]?.[0]).toMatchObject({
      kind: 'share',
      deckIds: [b.id],
      includeProgress: true,
    });
    expect(env.download).toHaveBeenCalledWith(
      expect.any(Blob),
      expect.stringMatching(/^kartei-affchen-stapel-\d{4}-\d{2}-\d{2}\.lernpaket$/),
    );
    // a shared package is no backup
    expect(await store.settings.getLastBackupAt()).toBeNull();
  });
});
