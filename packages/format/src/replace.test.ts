import { builtinCardTypes, createRegistry } from '@kartei/card-types';
import {
  DEFAULT_SETTINGS,
  newId,
  type Deck,
  type Id,
  type KarteiStore,
  type Preset,
} from '@kartei/core';
import { createMemoryStore } from '@kartei/core/testing';
import { initialSchedule } from '@kartei/scheduler';
import { describe, expect, it } from 'vitest';
import {
  applyImport,
  noteRef,
  deckDifferences,
  planReplace,
  previewReplace,
  remapBundle,
  type BundleNote,
  type ImportBundle,
} from './index.js';

// ADR 0027: replacing a deck by an import.

const T0 = '2030-01-01T10:00:00.000Z';
const NOW = () => new Date('2030-03-01T08:00:00.000Z');
const uuid = (n: number): Id => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [X, X1, X2, OTHER, NEW] = [1, 2, 3, 4, 5].map(uuid) as [Id, Id, Id, Id, Id];

const deck = (
  id: Id,
  name: string,
  parentId: Id | null = null,
  over: Partial<Deck> = {},
): Deck => ({
  id,
  parentId,
  name,
  archived: false,
  position: 'a0',
  presetId: null,
  createdAt: T0,
  updatedAt: T0,
  deletedAt: null,
  ...over,
});

const note = (n: number, deckId: Id, front = `Frage ${String(n)}`): BundleNote => ({
  update: 'always',
  media: [],
  note: {
    id: uuid(100 + n),
    deckId,
    type: 'basic',
    typeVersion: 1,
    fields: { front, back: 'Antwort', reverse: false },
    tags: [],
    tier: 'kern',
    sources: [],
    externalId: `n${String(n)}`,
    createdAt: T0,
    updatedAt: T0,
  },
});

const bundle = (
  decks: Deck[],
  notes: BundleNote[],
  over: Partial<ImportBundle> = {},
): ImportBundle => ({
  origin: 'lernpaket',
  kind: 'share',
  presets: [],
  sources: [],
  decks,
  structureUpdate: 'always',
  notes,
  unsupported: {},
  ...over,
});

const OPTS = {
  dayFrame: { timezone: 'Europe/Berlin', dayStartHour: 4 },
  registry: createRegistry(builtinCardTypes()),
  settingsFor: () => DEFAULT_SETTINGS,
  now: NOW,
};

const add = (s: KarteiStore, b: ImportBundle) => applyImport(b, s.importWriter, OPTS);

async function replace(
  s: KarteiStore,
  b: ImportBundle,
  target: Id,
  signal?: AbortSignal,
  settings: 'keep' | 'file' = 'keep',
) {
  const local = await s.decks.list();
  const preview = await previewReplace(
    {
      decks: b.decks,
      notes: b.notes.map(noteRef),
      ...(b.lostNotes ? { lostNotes: b.lostNotes } : {}),
    },
    local,
    target,
    s.importWriter,
  );
  const base = planReplace(b.decks, local, target);
  const plan = base && { ...base, settings };
  if (!plan || !preview) throw new Error('no plan');
  const report = await applyImport(
    remapBundle(
      b,
      plan,
      { decks: local, presets: await s.presets.list(), defaultPresetId: null },
      target,
    ),
    s.importWriter,
    {
      ...OPTS,
      replace: plan,
      batchSize: 1,
      ...(signal ? { signal } : {}),
    },
  );
  return { preview, report };
}

/** Live decks as paths with the external ids of their notes. */
async function content(s: KarteiStore): Promise<Record<string, string[]>> {
  const decks = await s.decks.list();
  const path = (d: Deck): string => {
    const p = decks.find((x) => x.id === d.parentId);
    return p ? `${path(p)}/${d.name}` : d.name;
  };
  const out: Record<string, string[]> = {};
  for (const d of decks)
    out[path(d)] = (await s.notes.listByDecks([d.id])).map((n) => n.externalId ?? '?').sort();
  return out;
}

const learned = { ...initialSchedule(), reps: 4, state: 2 as const, status: 'review' as const };
async function cardOf(s: KarteiStore, n: number) {
  return (await s.cards.listByNotes([uuid(100 + n)]))[0];
}

describe('replacing a deck (ADR 0027)', () => {
  it('leaves a note alone whose image in the file is unusable', async () => {
    const s = createMemoryStore(NOW);
    await add(s, bundle([deck(X, 'Bio')], [note(1, X), note(2, X), note(3, X)]));
    const { preview, report } = await replace(
      s,
      bundle([deck(X, 'Bio')], [note(1, X)], { lostNotes: [{ id: uuid(900), externalId: 'n2' }] }),
      X,
    );
    expect(preview.removed).toBe(1);
    expect(report.notes.removed).toBe(1);
    expect(await content(s)).toEqual({ Bio: ['n1', 'n2'] });
    expect(await cardOf(s, 2)).toBeDefined();
  });

  it('a corrected file replaces its deck: same notes keep the learning state, missing ones go, others stay', async () => {
    const s = createMemoryStore(NOW);
    await add(
      s,
      bundle(
        [deck(X, 'X'), deck(X1, 'Alt', X), deck(OTHER, 'Y')],
        [note(1, X), note(2, X1), note(9, OTHER)],
      ),
    );
    const card = await cardOf(s, 1);
    await s.cards.setSchedule(card!.id, learned);

    const { preview, report } = await replace(
      s,
      bundle([deck(X, 'X')], [note(1, X, 'korrigiert'), note(3, X)]),
      X,
    );
    expect(await content(s)).toEqual({ X: ['n1', 'n3'], Y: ['n9'] });
    expect((await s.notes.get(uuid(101)))?.fields).toMatchObject({ front: 'korrigiert' });
    expect((await cardOf(s, 1))?.schedule).toEqual(learned);
    expect(preview).toEqual({ kept: 1, created: 1, moved: 0, restored: 0, removed: 1 });
    expect(report.notes).toMatchObject({ created: 1, updated: 1, removed: 1 });
    expect(report.decks.removed).toBe(1);
  });

  it('a file with another root deck is laid onto the chosen deck, which keeps its name and place', async () => {
    const s = createMemoryStore(NOW);
    await add(
      s,
      bundle(
        [deck(OTHER, 'Eltern'), deck(X, 'Mein X', OTHER), deck(X1, 'Kapitel', X)],
        [note(1, X1)],
      ),
    );
    await replace(
      s,
      bundle([deck(NEW, 'Datei'), deck(X2, 'Kapitel', NEW)], [note(5, NEW), note(6, X2)]),
      X,
    );
    expect(await content(s)).toEqual({
      Eltern: [],
      'Eltern/Mein X': ['n5'],
      'Eltern/Mein X/Kapitel': ['n6'],
    });
    // the sub-deck of the same name is the same deck, with its settings
    expect((await s.decks.get(X1))?.name).toBe('Kapitel');
  });

  describe('settings of a deck that exists', () => {
    const preset = (name: string, newPerDay: number): Preset => ({
      id: uuid(40),
      name,
      settings: { ...DEFAULT_SETTINGS, newPerDay },
      createdAt: T0,
      updatedAt: T0,
      deletedAt: null,
    });
    const file = bundle(
      [deck(NEW, 'Datei', null, { color: '#112233', presetId: uuid(40) })],
      [note(5, NEW)],
      { presets: [preset('P', 5)] },
    );
    async function start() {
      const s = createMemoryStore(NOW);
      await add(
        s,
        bundle(
          [deck(X, 'Mein X', null, { color: '#445566', icon: 'x', presetId: uuid(40) })],
          [note(1, X)],
          {
            presets: [preset('P', 30)],
          },
        ),
      );
      return s;
    }
    const differences = async (
      s: KarteiStore,
      f: ImportBundle,
      defaultPresetId: Id | null = null,
    ) =>
      deckDifferences(
        f,
        { decks: await s.decks.list(), presets: await s.presets.list(), defaultPresetId },
        X,
      );

    it('names the differences; keeping them changes neither the deck nor its preset', async () => {
      const s = await start();
      expect(await differences(s, file)).toEqual(['name', 'color', 'study']);
      await replace(s, file, X);
      expect(await s.decks.get(X)).toMatchObject({ name: 'Mein X', color: '#445566', icon: 'x' });
      expect((await s.presets.get(uuid(40)))?.settings).toMatchObject({ newPerDay: 30 });
    });

    it('taking them from the file leaves alone what the file does not state', async () => {
      const s = await start();
      await replace(s, file, X, undefined, 'file');
      expect(await s.decks.get(X)).toMatchObject({ name: 'Datei', color: '#112233', icon: 'x' });
      expect((await s.presets.get(uuid(40)))?.settings).toMatchObject({ newPerDay: 5 });
      expect(await differences(s, file)).toEqual([]);
    });

    it('a preset other decks use as well stays, the replaced deck gets its own copy', async () => {
      const s = await start();
      await add(s, bundle([deck(OTHER, 'Y', null, { presetId: uuid(40) })], []));
      await replace(s, file, X, undefined, 'file');
      expect((await s.presets.get(uuid(40)))?.settings).toMatchObject({ newPerDay: 30 });
      const own = await s.presets.get((await s.decks.get(X))?.presetId ?? '');
      expect(own).toMatchObject({ name: 'P (Mein X)', settings: { newPerDay: 5 } });
      expect(await differences(s, file)).toEqual([]);
    });

    it('a preset the shared deck only inherited from the default is no difference', async () => {
      const s = createMemoryStore(NOW);
      await add(s, bundle([deck(X, 'X')], [note(1, X)], { presets: [preset('P', 30)] }));
      const shared = bundle([deck(X, 'X', null, { presetId: uuid(40) })], [note(1, X)], {
        presets: [preset('P', 30)],
      });
      expect(await differences(s, shared, uuid(40))).toEqual([]);
      expect(await differences(s, shared)).toEqual(['study']);
    });
  });

  it('several root decks become sub-decks', async () => {
    const s = createMemoryStore(NOW);
    await add(s, bundle([deck(X, 'X')], [note(1, X)]));
    await replace(s, bundle([deck(X1, 'A'), deck(X2, 'B')], [note(5, X1), note(6, X2)]), X);
    expect(await content(s)).toEqual({ X: [], 'X/A': ['n5'], 'X/B': ['n6'] });
  });

  it('a file with more decks replaces only the chosen one, the rest is imported as usual', async () => {
    const s = createMemoryStore(NOW);
    await add(s, bundle([deck(X, 'X'), deck(OTHER, 'Y')], [note(1, X), note(2, OTHER)]));
    await replace(s, bundle([deck(X, 'X'), deck(OTHER, 'Y')], [note(3, X), note(4, OTHER)]), X);
    expect(await content(s)).toEqual({ X: ['n3'], Y: ['n2', 'n4'] });
  });

  it('the new version was already imported next to the old deck: its notes move over with their state', async () => {
    const s = createMemoryStore(NOW);
    const file = bundle([deck(NEW, 'X neu'), deck(X2, 'Teil', NEW)], [note(5, NEW), note(6, X2)]);
    await add(s, bundle([deck(X, 'X')], [note(1, X)]));
    await add(s, file);
    await s.cards.setSchedule((await cardOf(s, 6))!.id, learned);
    const { preview, report } = await replace(s, file, X);
    expect(await content(s)).toEqual({
      X: ['n5'],
      'X/Teil': ['n6'],
      'X neu': [],
      'X neu/Teil': [],
    });
    expect((await cardOf(s, 6))?.schedule).toEqual(learned);
    expect(preview).toEqual({ kept: 2, created: 0, moved: 2, restored: 0, removed: 1 });
    expect(report.notes).toMatchObject({ moved: 2, removed: 1 });
  });

  it('going back to the first version brings notes, sub-decks, links and learning state back', async () => {
    const s = createMemoryStore(NOW);
    const first = bundle([deck(X, 'X'), deck(X1, 'Teil', X)], [note(1, X), note(2, X1)], {
      links: [
        {
          id: uuid(50),
          fromNoteId: uuid(102),
          to: { noteId: uuid(101) },
          kind: 'related',
          createdAt: T0,
          updatedAt: T0,
          deletedAt: null,
        },
      ],
    });
    await add(s, first);
    await s.cards.setSchedule((await cardOf(s, 2))!.id, learned);
    await replace(s, bundle([deck(X, 'X')], [note(3, X)]), X);
    expect(await content(s)).toEqual({ X: ['n3'] });

    const { preview, report } = await replace(s, first, X);
    expect(await content(s)).toEqual({ X: ['n1'], 'X/Teil': ['n2'] });
    expect((await cardOf(s, 2))?.schedule).toEqual(learned);
    expect(await s.links.get(uuid(50))).toBeDefined();
    expect(preview).toEqual({ kept: 2, created: 0, moved: 0, restored: 2, removed: 1 });
    expect(report.notes).toMatchObject({ restored: 2, removed: 1 });
  });

  it('an aborted run that already revived the notes is completed by the next one, links included', async () => {
    const s = createMemoryStore(NOW);
    const link = {
      id: uuid(50),
      fromNoteId: uuid(101),
      to: { noteId: uuid(102) },
      kind: 'related',
      createdAt: T0,
      updatedAt: T0,
      deletedAt: null,
    };
    const first = bundle([deck(X, 'X')], [note(1, X), note(2, X)], { links: [link] });
    await add(s, first);
    await replace(s, bundle([deck(X, 'X')], [note(3, X)]), X);
    const plan = planReplace(first.decks, await s.decks.list(), X)!;
    const ctl = new AbortController();
    const stopped = await applyImport(first, s.importWriter, {
      ...OPTS,
      replace: plan,
      batchSize: 1,
      signal: ctl.signal,
      onProgress: (p) => p.done === 1 && ctl.abort(),
    });
    expect(stopped.aborted).toBe(true);
    expect(await content(s)).toEqual({ X: ['n1', 'n3'] });
    await replace(s, first, X);
    expect(await content(s)).toEqual({ X: ['n1', 'n2'] });
    expect(await s.links.get(uuid(50))).toBeDefined();
  });

  it('parts of a split note imported before count as they are treated', async () => {
    const s = createMemoryStore(NOW);
    const part = (n: number): BundleNote => {
      const p = note(n, X);
      return { ...p, partOf: uuid(101), note: { ...p.note, externalId: `g~${String(n)}` } };
    };
    const whole = note(1, X);
    whole.note.externalId = 'g';
    // on this device the first part has the id of the original
    await add(
      s,
      bundle(
        [deck(X, 'X')],
        [whole, part(2), part(3)].map(({ note: n, update, media }) => ({ note: n, update, media })),
      ),
    );
    const file = bundle([deck(X, 'X')], [{ ...part(1), partOf: uuid(101) }, part(2), part(3)]);
    const { preview, report } = await replace(s, file, X);
    expect(preview).toMatchObject({ kept: 3, removed: 0 });
    expect(report.notes.removed).toBe(0);
  });

  it('the same file again changes nothing', async () => {
    const s = createMemoryStore(NOW);
    await add(s, bundle([deck(X, 'X')], [note(1, X)]));
    const file = bundle([deck(NEW, 'Datei'), deck(X2, 'Teil', NEW)], [note(5, NEW), note(6, X2)]);
    await replace(s, file, X);
    const before = JSON.stringify([
      await s.exportReader.listDecks(),
      await s.exportReader.pageNotes(null, 99),
    ]);
    const { report } = await replace(s, file, X);
    expect(
      JSON.stringify([await s.exportReader.listDecks(), await s.exportReader.pageNotes(null, 99)]),
    ).toBe(before);
    expect(report.notes).toMatchObject({ unchanged: 2, removed: 0 });
  });

  it('an aborted run and a file without usable notes remove nothing', async () => {
    const s = createMemoryStore(NOW);
    await add(s, bundle([deck(X, 'X')], [note(1, X), note(2, X)]));
    const ctl = new AbortController();
    ctl.abort();
    const { report } = await replace(s, bundle([deck(X, 'X')], [note(3, X)]), X, ctl.signal);
    expect(report.aborted).toBe(true);
    const broken = note(4, X);
    broken.note.fields = { front: 7 };
    await replace(s, bundle([deck(X, 'X')], [broken]), X);
    expect(await content(s)).toEqual({ X: ['n1', 'n2'] });
  });

  it('a note our Anki export had to split stays the original and is not removed', async () => {
    const s = createMemoryStore(NOW);
    await add(s, bundle([deck(X, 'X')], [note(1, X), note(2, X)]));
    const part = (n: number): BundleNote => {
      const p = note(n, X);
      return { ...p, partOf: uuid(101), note: { ...p.note, externalId: `part-${String(n)}` } };
    };
    const { preview } = await replace(
      s,
      bundle([deck(X, 'X')], [part(7), part(8)], { origin: 'anki', structureUpdate: 'never' }),
      X,
    );
    expect(await content(s)).toEqual({ X: ['n1'] });
    expect(preview).toMatchObject({ kept: 1, removed: 1 });
  });

  it('a deck that no longer exists yields no plan', () => {
    expect(planReplace([deck(X, 'X')], [deck(OTHER, 'Y')], newId())).toBeNull();
  });
});
