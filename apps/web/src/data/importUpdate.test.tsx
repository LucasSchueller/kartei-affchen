import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { zipSync } from 'fflate';
import { I18nextProvider } from 'react-i18next';
import type { KarteiStore } from '@kartei/core';
import { createMemoryStore } from '@kartei/core/testing';
import { beforeEach, expect, it, vi } from 'vitest';
import { cardTypeRegistry } from '../card-types/registry';
import { initI18n } from '../i18n';
import type { ImportClient } from '../import/client';
import { analyseFile, runImport, type FlowEnv } from '../import/flow';
import { DEFAULT_IMPORT_OPTIONS } from '../import/protocol';
import { StoreProvider } from '../store/StoreProvider';
import { DataPage } from './DataPage';
import { ImportDialog } from './ImportDialog';

// ADR 0037: the dialog with the real analysis and the real import, only without the worker.

type Note = [id: string, back: string, tags?: string[]];

const pack = (
  packageVersion: string,
  notes: Note[],
  deck = 'Pflanzen',
  more: object[] = [],
): File => {
  const json = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));
  const zip = zipSync({
    'manifest.json': json({
      format: 'lernpaket',
      version: 1,
      kind: 'share',
      createdBy: 'test',
      packageVersion,
    }),
    'content.json': json({
      decks: [{ id: 'd', name: deck }],
      notes: [
        ...notes.map(([id, back, tags = []]) => ({
          id,
          deckId: 'd',
          type: 'basic',
          fields: { front: `Frage ${id}`, back },
          tags,
        })),
        ...more.map((n) => ({ deckId: 'd', tags: [], ...n })),
      ],
    }),
  });
  return new File([zip], 'pflanzen.lernpaket');
};

let store: KarteiStore;
let run: ReturnType<typeof vi.fn<ImportClient['run']>>;
beforeEach(() => {
  let tick = Date.parse('2030-01-01T00:00:00.000Z');
  store = createMemoryStore(() => new Date((tick += 1000)));
});

const env = (): FlowEnv => ({ store, registry: cardTypeRegistry, timezone: 'Europe/Berlin' });
const add = (file: File) => runImport(file, file.name, DEFAULT_IMPORT_OPTIONS, env());

const V1 = () =>
  pack('1.0.0', [
    ['n1', 'Sie ist grün.'],
    ['n2', 'Alt'],
    ['n3', 'Weg'],
  ]);
const V2 = () =>
  pack('1.1.0', [
    ['n1', 'Sie ist gelb.', ['farbe']],
    ['n2', 'Neu'],
    ['n4', 'Dazu'],
  ]);

async function open(file: File) {
  const i18n = await initI18n();
  run = vi.fn<ImportClient['run']>((f, options) => runImport(f, 'p.lernpaket', options, env()));
  const client: ImportClient = {
    analyse: (f) => analyseFile(f, 'p.lernpaket', env()),
    run,
  };
  render(
    <I18nextProvider i18n={i18n}>
      <StoreProvider store={store}>
        <DataPage client={client} />
      </StoreProvider>
    </I18nextProvider>,
  );
  await userEvent.click(await screen.findByTestId('import-open'));
  await userEvent.upload(screen.getByTestId('import-file'), file);
  await waitFor(() => expect(screen.getByTestId('import-start')).toBeEnabled());
}

async function start() {
  await userEvent.click(screen.getByTestId('import-start'));
  await userEvent.click(await screen.findByTestId('import-skip-backup'));
  await screen.findByTestId('import-report');
}

const noteOf = async (front: string) => {
  const decks = (await store.decks.list()).map((d) => d.id);
  return (await store.notes.listByDecks(decks)).find(
    (n) => (n.fields as { front: string }).front === front,
  );
};

async function editBack(front: string, back: string) {
  const n = (await noteOf(front))!;
  await store.notes.update(n.id, { fields: { ...(n.fields as object), back } }, [
    { ordinal: 1, key: 'fwd' },
  ]);
}

it('asks nothing when a package comes in for the first time', async () => {
  await open(V1());
  expect(screen.queryByTestId('import-update')).toBeNull();
  await userEvent.click(screen.getByTestId('import-start'));
  await screen.findByTestId('import-report');
  expect(await noteOf('Frage n1')).toBeDefined();
});

it('shows both versions, every group and a note old against new, then does what was chosen', async () => {
  await add(V1());
  await editBack('Frage n2', 'Meins');
  await open(V2());

  const release = screen.getByTestId('import-update-release');
  expect(release).toHaveTextContent('Bei dir: 1.0.0');
  expect(release).toHaveTextContent('In der Datei: 1.1.0');
  expect(screen.getByTestId('import-update-created')).toHaveTextContent('1 neue Notiz');
  expect(screen.getByTestId('import-update-changed-take')).toBeChecked();
  expect(screen.getByTestId('import-update-conflicts-mine')).toBeChecked();
  expect(screen.getByTestId('import-update-dropped-keep')).toBeChecked();

  const changed = screen.getByTestId('import-update-changed');
  await userEvent.click(within(changed).getByTestId('import-update-changed-list'));
  await userEvent.click(within(changed).getByText('Frage n1'));
  const [content, tags] = within(changed).getAllByTestId('note-change-before');
  expect(content).toHaveTextContent('Sie ist grün.');
  expect(tags).toHaveTextContent('leer');
  const after = within(changed).getAllByTestId('note-change-after');
  expect(after[0]).toHaveTextContent('Sie ist gelb.');
  expect(after[0]?.querySelector('mark')).toHaveTextContent('gelb.');
  expect(after[1]).toHaveTextContent('farbe');

  await userEvent.click(screen.getByTestId('import-update-conflicts-file'));
  await userEvent.click(screen.getByTestId('import-update-dropped-remove'));
  await start();
  expect((await noteOf('Frage n2'))?.fields).toMatchObject({ back: 'Neu' });
  expect(await noteOf('Frage n3')).toBeUndefined();
  expect(await noteOf('Frage n4')).toBeDefined();
});

it('warns about an older file and changes nothing unless wanted', async () => {
  await add(V2());
  await open(V1());
  expect(screen.getByTestId('import-update-older')).toHaveTextContent('Die Datei ist älter');
  expect(screen.getByTestId('import-update-changed-keep')).toBeChecked();
  expect(screen.getByTestId('import-update-created-skip')).toBeChecked();
  await start();
  expect((await noteOf('Frage n1'))?.fields).toMatchObject({ back: 'Sie ist gelb.' });
  expect(await noteOf('Frage n3')).toBeUndefined();
});

it('says when there is nothing to do', async () => {
  await add(V1());
  await open(V1());
  expect(screen.getByTestId('import-update')).toHaveTextContent(
    'Alle Karten sind schon auf dem Stand der Datei.',
  );
});

it('replacing the deck instead shows its own preview and sends no choices', async () => {
  await add(V1());
  await open(V2());
  await userEvent.click(screen.getByTestId('import-target-replace'));
  await screen.findByTestId('import-replace-preview');
  expect(screen.queryByTestId('import-update')).toBeNull();
  await start();
  expect(run.mock.calls[0]?.[1]).not.toHaveProperty('update');
});

it('keeps the choices when decks change meanwhile', async () => {
  await add(V1());
  await open(V2());
  await userEvent.click(screen.getByTestId('import-update-changed-keep'));
  await act(async () => {
    await store.decks.create({ parentId: null, name: 'Von einem anderen Gerät' });
  });
  await waitFor(() => expect(screen.getByTestId('import-start')).toBeEnabled());
  expect(screen.getByTestId('import-update-changed-keep')).toBeChecked();
});

it('a shared package under "Wiederherstellen" is looked up once, not forever', async () => {
  await add(V1());
  const i18n = await initI18n();
  const find = vi.spyOn(store.importWriter, 'findNotes');
  const client: ImportClient = {
    analyse: (f) => analyseFile(f, 'p.lernpaket', env()),
    run: vi.fn<ImportClient['run']>(),
  };
  render(
    <I18nextProvider i18n={i18n}>
      <StoreProvider store={store}>
        <ImportDialog
          client={client}
          mode="restore"
          hasData
          runExport={vi.fn()}
          onClose={() => undefined}
        />
      </StoreProvider>
    </I18nextProvider>,
  );
  await userEvent.upload(screen.getByTestId('import-file'), V2());
  await waitFor(() => expect(screen.getByTestId('import-start')).toBeEnabled());
  const calls = find.mock.calls.length;
  await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
  expect(find.mock.calls.length).toBe(calls);
});

it('names learned cards the new version does not have and own changes in what is dropped', async () => {
  const cloze = (version: string, text: string, rest: Note[]) =>
    pack(version, rest, 'Pflanzen', [{ id: 'c', type: 'cloze', fields: { text } }]);
  await add(cloze('1.0.0', '{{c1::Blatt}} und {{c2::Stiel}}', [['n1', 'Alt']]));
  await editBack('Frage n1', 'Meins');
  const decks = (await store.decks.list()).map((d) => d.id);
  const note = (await store.notes.listByDecks(decks)).find((n) => n.type === 'cloze')!;
  const cards = await store.importWriter.listCardsByNotes([note.id]);
  await store.importWriter.commit({
    cards: cards.map((c) => ({ ...c, schedule: { ...c.schedule, reps: 2 } })),
  });
  await open(cloze('1.1.0', '{{c1::Blatt}} und Stiel', []));

  const changed = screen.getByTestId('import-update-changed');
  expect(changed).toHaveTextContent('1 Karte, die du schon gelernt hast, gibt es');
  await userEvent.click(within(changed).getByTestId('import-update-changed-list'));
  expect(within(changed).getByTestId('note-change-mark')).toHaveTextContent(
    '1 gelernte Karte fiele mit der Fassung der Datei weg',
  );
  const dropped = screen.getByTestId('import-update-dropped');
  expect(dropped).toHaveTextContent('1 Notiz davon hast du selbst bearbeitet.');
  await userEvent.click(within(dropped).getByTestId('import-update-dropped-list'));
  expect(within(dropped).getByTestId('note-change-mark')).toHaveTextContent('Von dir bearbeitet');
});
