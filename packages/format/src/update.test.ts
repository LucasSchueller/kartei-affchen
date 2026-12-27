import { builtinCardTypes, createRegistry } from '@kartei/card-types';
import { DEFAULT_SETTINGS, type Deck, type Id, type KarteiStore, type Source } from '@kartei/core';
import { createMemoryStore } from '@kartei/core/testing';
import { initialSchedule } from '@kartei/scheduler';
import { strToU8, zipSync } from 'fflate';
import { beforeEach, describe, expect, it } from 'vitest';
import { readPackageInfo } from './info.js';
import {
  applyImport,
  compareReleases,
  DEFAULT_UPDATE,
  exportLernpaket,
  locatePackage,
  installedRelease,
  KEEP_ALL,
  noteRef,
  packageScope,
  planReplace,
  cardsWithContent,
  previewUpdate,
  readLernpaket,
  relocate,
  relocateBundle,
  remapBundle,
  type ImportBundle,
  type UpdateChoices,
} from './index.js';

// ADR 0037: a newer version of a package on top of an older one. All content is made up.

const registry = createRegistry(builtinCardTypes());

let importTick = 0;
let userTick = 0;
beforeEach(() => {
  importTick = Date.parse('2030-04-01T08:00:00.000Z');
  userTick = Date.parse('2030-05-01T08:00:00.000Z');
});

const newStore = (): KarteiStore => createMemoryStore(() => new Date((userTick += 1000)));

interface FileNote {
  id: string;
  deckId?: string;
  front?: string;
  back?: string;
  tags?: string[];
}

interface FileOver {
  version?: string;
  packageId?: string;
  createdAt?: string;
  decks?: object[];
  content?: object;
}

const DECKS = [
  { id: 'root', name: 'Pflanzen' },
  { id: 'a', name: 'Blätter', parentId: 'root' },
  { id: 'b', name: 'Blüten', parentId: 'root' },
];

const fileBytes = (notes: FileNote[], o: FileOver = {}): Uint8Array =>
  zipSync({
    'manifest.json': strToU8(
      JSON.stringify({
        format: 'lernpaket',
        version: 1,
        kind: 'share',
        createdBy: 'test',
        ...(o.version ? { packageVersion: o.version } : {}),
        ...(o.packageId ? { packageId: o.packageId } : {}),
        ...(o.createdAt ? { createdAt: o.createdAt } : {}),
      }),
    ),
    'content.json': strToU8(
      JSON.stringify({
        decks: o.decks ?? DECKS,
        notes: notes.map((n) => ({
          id: n.id,
          deckId: n.deckId ?? 'a',
          type: 'basic',
          fields: { front: n.front ?? `Frage ${n.id}`, back: n.back ?? 'Antwort' },
          tags: n.tags ?? [],
        })),
        ...o.content,
      }),
    ),
  });

async function read(bytes: Uint8Array): Promise<ImportBundle> {
  const {
    media: _media,
    manifest: _manifest,
    ...bundle
  } = await readLernpaket(bytes, {
    registry,
    update: 'merge',
  });
  void _media;
  void _manifest;
  return bundle;
}

const clozeFile = (text: string, version: string, tags: string[] = []) =>
  file([], {
    version,
    content: { notes: [{ id: 'c', deckId: 'a', type: 'cloze', fields: { text }, tags }] },
  });

const file = (notes: FileNote[], o: FileOver = {}) => read(fileBytes(notes, o));

/** Like the app: follow the package, compare, apply. */
async function laid(s: KarteiStore, b: ImportBundle) {
  const live = await s.decks.list();
  const map = b.package
    ? await locatePackage(
        { decks: b.decks, notes: b.notes.map(noteRef), package: b.package },
        live,
        s.importWriter,
      )
    : null;
  return { live, bundle: relocateBundle(b, map) };
}

async function run(s: KarteiStore, b: ImportBundle, choices: Partial<UpdateChoices> = {}) {
  const { live, bundle } = await laid(s, b);
  return applyImport(bundle, s.importWriter, {
    dayFrame: { timezone: 'Europe/Berlin', dayStartHour: 4 },
    registry,
    settingsFor: () => DEFAULT_SETTINGS,
    now: () => new Date((importTick += 1000)),
    batchSize: 2,
    update: { ...DEFAULT_UPDATE, ...choices, scope: packageScope(bundle.decks, live) },
  });
}

async function preview(s: KarteiStore, b: ImportBundle) {
  const { live, bundle } = await laid(s, b);
  if (!bundle.package) throw new Error('no package');
  const p = await previewUpdate(
    {
      decks: bundle.decks,
      notes: bundle.notes.map((n) => ({ ...noteRef(n), note: n.note })),
      package: bundle.package,
      ...(bundle.lostNotes ? { lostNotes: bundle.lostNotes } : {}),
    },
    live,
    s.importWriter,
    cardsWithContent(registry),
  );
  const front = (n: { fields: unknown }) => (n.fields as { front: string }).front;
  return {
    ...p,
    created: p.created.map(front),
    changed: p.changed.map((c) => front(c.file)),
    conflicts: p.conflicts.map((c) => front(c.file)),
    unsure: p.conflicts.some((c) => c.comparison.unsure),
    dropped: p.dropped.map((d) => front(d.note)),
    learned: p.dropped.reduce((n, d) => n + d.learned, 0),
    edited: p.dropped.filter((d) => d.edited === 'yes').map((d) => front(d.note)),
    maybeEdited: p.dropped.filter((d) => d.edited === 'maybe').map((d) => front(d.note)),
    lost: [...p.changed, ...p.conflicts].reduce((n, c) => n + c.comparison.lost, 0),
  };
}

const allNotes = async (s: KarteiStore) =>
  s.notes.listByDecks((await s.decks.list()).map((d) => d.id));

async function find(s: KarteiStore, id: string) {
  const { notes } = await file([{ id }]);
  const n = (await allNotes(s)).find((x) => x.id === notes[0]?.note.id);
  if (!n) throw new Error(`note ${id} is not here`);
  return n;
}

/** Front, back and tags of all live notes, by the name of their deck. */
async function content(s: KarteiStore): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  for (const d of await s.decks.list())
    out[d.name] = (await s.notes.listByDecks([d.id]))
      .map((n) => {
        const f = n.fields as { front: string; back: string };
        return [f.front, f.back, ...n.tags].join('|');
      })
      .sort();
  return out;
}

const deckNamed = async (s: KarteiStore, name: string): Promise<Deck> => {
  const d = (await s.decks.list()).find((x) => x.name === name);
  if (!d) throw new Error(`deck ${name} is not here`);
  return d;
};

const SPECS = [{ ordinal: 1, key: 'fwd' }];

const edit = async (s: KarteiStore, id: string, patch: { back?: string; tags?: string[] }) => {
  const n = await find(s, id);
  await s.notes.update(
    n.id,
    {
      ...(patch.back === undefined
        ? {}
        : { fields: { ...(n.fields as object), back: patch.back } }),
      ...(patch.tags ? { tags: patch.tags } : {}),
    },
    SPECS,
  );
};

/** As imported before the app remembered anything. */
async function forgetMarks(s: KarteiStore) {
  const strip = <T extends object>(x: T): T => {
    const { import: _i, packages: _p, ...rest } = x as T & Record<string, unknown>;
    void _i;
    void _p;
    return rest as unknown as T;
  };
  await s.importWriter.commit({
    decks: (await s.decks.list()).map(strip),
    notes: (await allNotes(s)).map(strip),
  });
}

const V1 = () => file([{ id: 'n1' }, { id: 'n2' }, { id: 'n3' }], { version: '1.0.0' });

describe('comparing versions', () => {
  it.each([
    ['1.10.0', '1.9.0', 'newer'],
    ['1.0', '1.0.0', 'unknown'],
    ['v2', '1.9', 'newer'],
    ['1.0.0-beta.2', '1.0.0', 'older'],
    ['1.0.0-beta.10', '1.0.0-beta.2', 'newer'],
    ['Herbst', 'Sommer', 'unknown'],
    ['1.2.0', '1.2.0', 'same'],
  ] as const)('%s after %s is %s', (a, b, expected) => {
    const relation = compareReleases({ version: a }, { version: b });
    expect(relation === 'same' && a !== b ? 'unknown' : relation).toBe(expected);
  });

  it('uses the time the package was made if the version does not decide', () => {
    const [early, late] = ['2030-01-01T00:00:00.000Z', '2030-02-01T00:00:00.000Z'];
    expect(compareReleases({ createdAt: late }, { createdAt: early })).toBe('newer');
    expect(
      compareReleases(
        { version: '1.0.0', createdAt: early },
        { version: '1.0.0', createdAt: late },
      ),
    ).toBe('older');
    // the version decides first
    expect(
      compareReleases(
        { version: '1.1.0', createdAt: early },
        { version: '1.0.0', createdAt: late },
      ),
    ).toBe('newer');
    expect(compareReleases({}, { version: '1.0.0' })).toBe('unknown');
  });
});

describe('what the app remembers', () => {
  it('marks the root deck with the version, only after a complete run', async () => {
    const s = newStore();
    const v1 = await V1();
    const info = v1.package!;
    expect(installedRelease(info, await s.decks.list())).toBeNull();
    const ctl = new AbortController();
    const live = await s.decks.list();
    const aborted = await applyImport(v1, s.importWriter, {
      dayFrame: { timezone: 'Europe/Berlin', dayStartHour: 4 },
      registry,
      settingsFor: () => DEFAULT_SETTINGS,
      batchSize: 1,
      signal: ctl.signal,
      onProgress: () => ctl.abort(),
      update: { ...DEFAULT_UPDATE, scope: packageScope(v1.decks, live) },
    });
    expect(aborted.aborted).toBe(true);
    expect(installedRelease(info, await s.decks.list())).toBe('unmarked');
    await run(s, v1);
    expect(installedRelease(info, await s.decks.list())).toMatchObject({ version: '1.0.0' });
  });

  it('finds the package again after it gets a packageId', async () => {
    const s = newStore();
    await run(s, await V1());
    const v2 = await file([{ id: 'n1' }], { version: '1.1.0', packageId: 'org.example/pflanzen' });
    expect(await preview(s, v2)).toMatchObject({
      known: true,
      relation: 'newer',
      here: { version: '1.0.0' },
      dropped: ['Frage n2', 'Frage n3'],
    });
    await run(s, v2);
    const root = await deckNamed(s, 'Pflanzen');
    expect(Object.keys((root as { packages?: object }).packages ?? {})).toEqual([v2.package!.key]);
  });

  it('a useless packageId or packageVersion never makes a file unreadable', async () => {
    const bytes = zipSync({
      'manifest.json': strToU8(
        JSON.stringify({
          format: 'lernpaket',
          version: 1,
          kind: 'share',
          createdBy: 'test',
          packageId: 7,
          packageVersion: { major: 1 },
        }),
      ),
      'content.json': strToU8(JSON.stringify({ decks: DECKS, notes: [] })),
    });
    const { package: info } = await read(bytes);
    expect(info?.version).toBeUndefined();
    expect(info?.key).toBe(info?.rootDeckIds[0]);
    expect(readPackageInfo(bytes)).toEqual({ key: info?.key, rootDeckIds: info?.rootDeckIds });
    expect(readPackageInfo(strToU8('kaputt'))).toBeNull();
  });

  it('keeps the marks out of shared files, but in backups', async () => {
    const s = newStore();
    await run(s, await V1());
    const text = async (kind: 'share' | 'backup') => {
      const parts: Uint8Array[] = [];
      const o = { createdBy: 'test', includeProgress: kind === 'backup' };
      for await (const c of exportLernpaket(
        s,
        kind === 'share'
          ? { ...o, kind, deckIds: [(await deckNamed(s, 'Pflanzen')).id] }
          : { ...o, kind },
      ))
        parts.push(c);
      const { unzipSync } = await import('fflate');
      const files = unzipSync(new Uint8Array(await new Blob(parts).arrayBuffer()));
      return new TextDecoder().decode(files['content.json']);
    };
    expect(await text('share')).not.toMatch(/"packages"|"base"/);
    expect(await text('backup')).toMatch(/"packages"/);
    expect(await text('backup')).toMatch(/"base"/);
  });
});

describe('updating to a newer version', () => {
  const V2 = () =>
    file(
      [
        { id: 'n1', back: 'Neue Antwort' },
        { id: 'n2', back: 'Neue Antwort', tags: ['neu'] },
        { id: 'n4', deckId: 'b' },
      ],
      { version: '1.1.0' },
    );

  it('shows the groups, and writes nothing for that', async () => {
    const s = newStore();
    await run(s, await V1());
    await edit(s, 'n2', { back: 'Meine Antwort' });
    const before = await content(s);
    expect(await preview(s, await V2())).toMatchObject({
      known: true,
      relation: 'newer',
      created: ['Frage n4'],
      changed: ['Frage n1'],
      conflicts: ['Frage n2'],
      unsure: false,
      dropped: ['Frage n3'],
      learned: 0,
      unchanged: 0,
    });
    expect(await content(s)).toEqual(before);
  });

  it('takes the changes of the author, keeps own ones, and does not ask again', async () => {
    const s = newStore();
    await run(s, await V1());
    await edit(s, 'n2', { back: 'Meine Antwort' });
    const report = await run(s, await V2());
    expect(report.notes).toMatchObject({ created: 1, updated: 1, conflicts: 1 });
    expect(report.notes.removed ?? 0).toBe(0);
    expect(await content(s)).toEqual({
      Pflanzen: [],
      // the new tag of n2 is taken although its text stays
      Blätter: ['Frage n1|Neue Antwort', 'Frage n2|Meine Antwort|neu', 'Frage n3|Antwort'],
      Blüten: ['Frage n4|Antwort'],
    });
    expect(await preview(s, await V2())).toMatchObject({
      relation: 'same',
      created: [],
      changed: [],
      conflicts: [],
      dropped: ['Frage n3'],
    });
    const again = await run(s, await V2());
    expect(again.notes).toMatchObject({ created: 0, updated: 0, conflicts: 0, unchanged: 3 });
    // only when the author changes the same place once more
    const v3 = await file([{ id: 'n2', back: 'Dritte Antwort' }], { version: '1.2.0' });
    expect((await preview(s, v3)).conflicts).toEqual(['Frage n2']);
  });

  it('an own change in another part than the author is no conflict', async () => {
    const s = newStore();
    await run(s, await V1());
    await edit(s, 'n1', { tags: ['schwer'] });
    const report = await run(s, await V2());
    expect(report.notes.conflicts).toBe(0);
    expect((await content(s))['Blätter']).toContain('Frage n1|Neue Antwort|schwer');
  });

  it('overwrites own changes and removes dropped notes only on request', async () => {
    const s = newStore();
    await run(s, await V1());
    await edit(s, 'n2', { back: 'Meine Antwort' });
    const own = await s.notes.create(
      {
        deckId: (await deckNamed(s, 'Blätter')).id,
        type: 'basic',
        typeVersion: 1,
        fields: { front: 'Eigene', back: 'x', reverse: false },
        tags: [],
        tier: 'kern',
        sources: [],
      },
      [{ ordinal: 1, key: 'fwd' }],
    );
    const report = await run(s, await V2(), { conflicts: 'file', dropped: 'remove' });
    expect(report.notes).toMatchObject({ updated: 2, conflicts: 0, removed: 1 });
    expect((await content(s))['Blätter']).toEqual([
      'Eigene|x',
      'Frage n1|Neue Antwort',
      'Frage n2|Neue Antwort|neu',
    ]);
    expect(await s.notes.get(own.note.id)).toBeDefined();
  });

  it('removes a deck that got empty by it, but no own one', async () => {
    const s = newStore();
    await run(s, await file([{ id: 'n1' }, { id: 'n2', deckId: 'b' }], { version: '1' }));
    const mine = await s.decks.create({
      name: 'Meins',
      parentId: (await deckNamed(s, 'Blätter')).id,
    });
    const v2 = await file([{ id: 'n1' }], { version: '2', decks: DECKS.slice(0, 2) });
    await run(s, v2, { dropped: 'remove' });
    expect((await s.decks.list()).map((d) => d.name).sort()).toEqual([
      'Blätter',
      'Meins',
      'Pflanzen',
    ]);
    expect(await s.decks.get(mine.id)).toBeDefined();
  });

  it('what is left out is offered again, and leaves nothing half done', async () => {
    const s = newStore();
    await run(s, await V1());
    await edit(s, 'n2', { back: 'Meine Antwort' });
    const before = await content(s);
    const report = await run(s, await V2(), KEEP_ALL);
    expect(report.notes).toMatchObject({ created: 0, updated: 0 });
    expect(report.notes.declined).toBeGreaterThan(0);
    expect(await content(s)).toEqual(before);
    expect(await preview(s, await V2())).toMatchObject({
      created: ['Frage n4'],
      changed: ['Frage n1'],
      conflicts: ['Frage n2'],
    });
  });

  it('never touches annotation, flags and learning state', async () => {
    const s = newStore();
    await run(s, await V1());
    const n = await find(s, 'n1');
    await s.notes.update(n.id, { annotation: 'Merken' }, SPECS);
    const [card] = await s.cards.listByNotes([n.id]);
    const schedule = { ...initialSchedule(), reps: 4 };
    await s.importWriter.commit({
      cards: [{ ...card!, schedule, suspended: true, flags: ['rot'] }],
    });
    await run(s, await V2());
    expect(await s.notes.get(n.id)).toMatchObject({
      annotation: 'Merken',
      fields: { back: 'Neue Antwort' },
    });
    expect((await s.cards.listByNotes([n.id]))[0]).toMatchObject({
      schedule,
      suspended: true,
      flags: ['rot'],
    });
    expect((await preview(s, await file([{ id: 'n2' }], { version: '3' }))).learned).toBe(1);
  });

  it('compares decks and sources the same way', async () => {
    const s = newStore();
    const source = (title: string) => ({ sources: [{ id: 's', short: 'PB', title }] });
    const decks = (name: string, color: string) => [{ id: 'root', name, color }, ...DECKS.slice(1)];
    await run(s, await file([], { decks: decks('Alt', '#111111'), content: source('Eins') }));
    await s.decks.update((await deckNamed(s, 'Alt')).id, { name: 'Mein Name' });
    await run(s, await file([], { decks: decks('Neu', '#222222'), content: source('Zwei') }));
    expect(await deckNamed(s, 'Mein Name')).toMatchObject({ color: '#222222' });
    const [first] = await s.sources.list();
    expect(first?.title).toBe('Zwei');
    await s.sources.update(first!.id, { title: 'Meiner' });
    await run(s, await file([], { content: source('Drei') }));
    expect((await s.sources.list())[0]?.title).toBe('Meiner');
  });
});

describe('own content stays own', () => {
  it('a deck that comes back from someone else: my notes are asked about and never dropped', async () => {
    const s = newStore();
    const deck = await s.decks.create({ name: 'Mein Stapel', parentId: null });
    const { note } = await s.notes.create(
      {
        deckId: deck.id,
        type: 'basic',
        typeVersion: 1,
        fields: { front: 'Meine Frage', back: 'Meins', reverse: false },
        tags: [],
        tier: 'kern',
        sources: [],
      },
      SPECS,
    );
    const back = (notes: FileNote[], version: string) =>
      file(notes, { version, decks: [{ id: deck.id, name: 'Mein Stapel' }] });
    const theirs = { id: note.id, deckId: deck.id, front: 'Meine Frage', back: 'Anders' };
    const first = await back([theirs, { id: 'x', deckId: deck.id }], '1');
    expect(await preview(s, first)).toMatchObject({ conflicts: ['Meine Frage'], unsure: true });
    await run(s, first);
    const second = await back([], '2');
    expect((await preview(s, second)).dropped).toEqual(['Frage x']);
    await run(s, second, { dropped: 'remove' });
    expect((await s.notes.get(note.id))?.fields).toMatchObject({ back: 'Meins' });
    expect(await s.decks.get(deck.id)).toBeDefined();
  });

  it('notes from Anki or a CSV file count as own ones when they come back', async () => {
    const s = newStore();
    await run(s, await V1());
    await forgetMarks(s);
    const own = await find(s, 'n1');
    const row = await find(s, 'n2');
    await s.importWriter.commit({
      notes: [
        { ...own, import: { origin: 'anki', ankiModified: 1 } },
        { ...row, externalId: 'csv:1' },
      ],
    });
    const back = await file([{ id: 'n1', back: 'Anders' }, { id: 'n2' }, { id: 'n3' }]);
    expect(await preview(s, back)).toMatchObject({ changed: [], conflicts: ['Frage n1'] });
    await run(s, back);
    expect((await preview(s, await file([{ id: 'n3' }]))).dropped).toEqual([]);
  });

  it('an older file that changes nothing does not turn an own edit into an old text', async () => {
    const s = newStore();
    await run(s, await V1());
    const v2 = await file([{ id: 'n1', back: 'Neu' }], { version: '2' });
    await run(s, v2);
    await edit(s, 'n1', { back: 'Antwort' });
    await run(s, await V1(), KEEP_ALL);
    expect(await preview(s, v2)).toMatchObject({ changed: [], conflicts: [] });
    await run(s, v2);
    expect((await content(s))['Blätter']).toContain('Frage n1|Antwort');
  });

  it('a newer version left out completely is still to come', async () => {
    const s = newStore();
    await run(s, await V1());
    const v2 = await file([{ id: 'n1', back: 'Neu' }], { version: '2' });
    await run(s, v2, KEEP_ALL);
    expect(await preview(s, v2)).toMatchObject({ relation: 'newer', changed: ['Frage n1'] });
  });
});

it('sources with times of their own keep following the file, also without marks', async () => {
  const s = newStore();
  const source = (title: string, day: number) =>
    file([], {
      content: {
        sources: [
          {
            id: 's',
            short: 'PB',
            title,
            createdAt: '2030-01-01T00:00:00.000Z',
            updatedAt: `2030-01-0${String(day)}T00:00:00.000Z`,
          },
        ],
      },
    });
  const title = async () => (await s.sources.list())[0]?.title;
  await run(s, await source('Eins', 2));
  const [{ import: _marks, ...plain }] = (await s.sources.list()) as [Source & { import?: object }];
  void _marks;
  await s.importWriter.commit({ sources: [plain] });
  await run(s, await source('Zwei', 3));
  expect(await title()).toBe('Zwei');
  await run(s, await source('Drei', 4));
  expect(await title()).toBe('Drei');
  // left out changes do not cut later ones off
  await run(s, await source('Vier', 5), { changed: 'keep' });
  await run(s, await source('Fünf', 6));
  expect(await title()).toBe('Fünf');
});

describe('older files', () => {
  it('are recognised; keeping everything leaves the mark', async () => {
    const s = newStore();
    const v2 = await file([{ id: 'n1', back: 'Neu' }], { version: '2.0.0' });
    await run(s, v2);
    const v1 = await V1();
    expect(await preview(s, v1)).toMatchObject({ relation: 'older', changed: ['Frage n1'] });
    await run(s, v1, KEEP_ALL);
    expect(installedRelease(v2.package!, await s.decks.list())).toMatchObject({ version: '2.0.0' });
    await run(s, v1);
    expect(installedRelease(v2.package!, await s.decks.list())).toMatchObject({ version: '1.0.0' });
    expect((await content(s))['Blätter']).toContain('Frage n1|Antwort');
  });
});

describe('decks imported before the app remembered versions', () => {
  it('takes changes of untouched notes and asks about the others', async () => {
    const s = newStore();
    await run(s, await V1());
    await forgetMarks(s);
    await edit(s, 'n2', { back: 'Meine Antwort' });
    const v2 = await file(
      [
        { id: 'n1', back: 'Neue Antwort' },
        { id: 'n2', back: 'Neue Antwort' },
      ],
      { version: '1.1.0' },
    );
    expect(await preview(s, v2)).toMatchObject({
      known: true,
      here: null,
      relation: 'unknown',
      changed: ['Frage n1'],
      conflicts: ['Frage n2'],
      unsure: true,
      dropped: ['Frage n3'],
    });
    await run(s, v2);
    expect((await content(s))['Blätter']).toEqual([
      'Frage n1|Neue Antwort',
      'Frage n2|Meine Antwort',
      'Frage n3|Antwort',
    ]);
    expect(await preview(s, v2)).toMatchObject({ relation: 'same', changed: [], conflicts: [] });
  });

  it('preview and import agree after an older file was declined', async () => {
    const s = newStore();
    await run(s, await V1());
    await forgetMarks(s);
    await run(s, await file([{ id: 'n1', back: 'Alt' }]), KEEP_ALL);
    const v3 = await file([{ id: 'n1', back: 'Drei' }], { version: '3' });
    const { changed, conflicts } = await preview(s, v3);
    const report = await run(s, v3);
    expect(report.notes).toMatchObject({ updated: changed.length, conflicts: conflicts.length });
  });

  it.each([true, false])('names dropped notes that were changed here, marks: %s', async (marks) => {
    const s = newStore();
    await run(s, await V1());
    if (!marks) await forgetMarks(s);
    const n2 = await find(s, 'n2');
    await s.notes.update(n2.id, { fields: { ...(n2.fields as object), back: 'Meins' } }, [
      { ordinal: 1, key: 'fwd' },
    ]);
    const p = await preview(s, await file([{ id: 'n1' }]));
    expect(p.dropped).toHaveLength(2);
    expect(marks ? p.edited : p.maybeEdited).toEqual(['Frage n2']);
    expect(marks ? p.maybeEdited : p.edited).toEqual([]);
    const { id } = await find(s, 'n3');
    await s.importWriter.commit({
      notes: [{ ...(await find(s, 'n3')), id, annotation: 'Merken' }],
    });
    expect((await preview(s, await file([{ id: 'n1' }]))).edited).toContain('Frage n3');
  });

  it('keeping the own version of a note never costs a learned card', async () => {
    const s = newStore();
    await run(s, await clozeFile('{{c1::Blatt}}, {{c2::Stiel}}', '1', ['alt']));
    const [note] = await allNotes(s);
    const cards = async () =>
      (await s.importWriter.listCardsByNotes([note!.id])).filter((c) => c.deletedAt === null);
    await s.importWriter.commit({
      cards: (await cards()).map((c) => ({ ...c, schedule: { ...initialSchedule(), reps: 3 } })),
    });
    // only the tags were changed on both sides, the text by the author alone
    const specs = [1, 2].map((n) => ({ ordinal: n, key: `c${n}` }));
    await s.notes.update(note!.id, { tags: ['meins'] }, specs);
    expect(await cards()).toHaveLength(2);
    const next = await clozeFile('{{c1::Blatt}}, Stiel', '2', ['neu']);
    expect(await preview(s, next)).toMatchObject({ conflicts: [undefined], lost: 1 });
    await run(s, next);
    expect(await cards()).toHaveLength(2);
    await run(s, await clozeFile('{{c1::Blatt}}, Stiele', '3', ['neu']), { conflicts: 'file' });
    expect(await cards()).toHaveLength(1);
  });

  it('counts learned cards that the new text does not have, and only those go', async () => {
    const s = newStore();
    await run(s, await clozeFile('{{c1::Blatt}}, {{c2::Stiel}}, {{c3::Ader}}', '1'));
    const [note] = await allNotes(s);
    const cards = async () =>
      (await s.importWriter.listCardsByNotes([note!.id])).filter((c) => c.deletedAt === null);
    // the first and the second gap were learned, the third was not
    const learned = (await cards())
      .filter((c) => c.ordinal <= 2)
      .map((c) => ({ ...c, schedule: { ...initialSchedule(), reps: 3 } }));
    expect(learned).toHaveLength(2);
    await s.importWriter.commit({ cards: learned });

    const same = await clozeFile('{{c1::Blatt}}, {{c2::Stiel}}, {{c3::Adern}}', '2');
    expect(await preview(s, same)).toMatchObject({ changed: [undefined], lost: 0 });
    const next = await clozeFile('{{c1::Blatt}}, Stiel, Ader', '3');
    expect(await preview(s, next)).toMatchObject({ changed: [undefined], lost: 1 });
    await run(s, next);
    expect(await cards()).toMatchObject([{ schedule: { reps: 3 } }]);
  });

  it('never counts own notes as dropped', async () => {
    const s = newStore();
    await run(s, await V1());
    await forgetMarks(s);
    await s.notes.create(
      {
        deckId: (await deckNamed(s, 'Blätter')).id,
        type: 'basic',
        typeVersion: 1,
        fields: { front: 'Eigene', back: 'x', reverse: false },
        tags: [],
        tier: 'kern',
        sources: [],
      },
      [{ ordinal: 1, key: 'fwd' }],
    );
    expect((await preview(s, await V1())).dropped).toEqual([]);
  });
});

describe('a package that was laid onto another deck', () => {
  async function replaced(s: KarteiStore, v1?: ImportBundle) {
    v1 ??= await V1();
    const own = await s.decks.create({ name: 'Mein Stapel', parentId: null });
    const live = await s.decks.list();
    const plan = planReplace(v1.decks, live, own.id)!;
    const setup = { decks: live, presets: [], defaultPresetId: null };
    await applyImport(remapBundle(v1, plan, setup, own.id), s.importWriter, {
      dayFrame: { timezone: 'Europe/Berlin', dayStartHour: 4 },
      registry,
      settingsFor: () => DEFAULT_SETTINGS,
      now: () => new Date((importTick += 1000)),
      replace: { ...plan, settings: 'keep' },
    });
    return own.id;
  }

  const roots = async (s: KarteiStore) =>
    (await s.decks.list()).filter((d) => d.parentId === null).map((d) => d.name);

  it.each([
    ['with', false],
    ['without', true],
  ])('is updated there, %s a remembered version', async (_name, forget) => {
    const s = newStore();
    const own: Id = await replaced(s);
    if (forget) await forgetMarks(s);
    const v2 = await file(
      [
        { id: 'n1', back: 'Neu' },
        { id: 'n5', deckId: 'root' },
      ],
      {
        version: '2',
      },
    );
    expect(await preview(s, v2)).toMatchObject({ known: true, created: ['Frage n5'] });
    await run(s, v2);
    expect(await roots(s)).toEqual(['Mein Stapel']);
    expect((await s.notes.listByDecks([own])).length).toBe(1);
    expect(installedRelease(v2.package!, await s.decks.list())).toMatchObject({ version: '2' });
  });

  it.each([
    ['with', false, false],
    ['without', true, false],
    ['with the old tree still there, with', false, true],
    ['with the old tree still there, without', true, true],
  ])('leftover decks do not attract it, %s marks', async (_name, forget, keepRoot) => {
    const s = newStore();
    await run(s, await V1());
    const stray = await deckNamed(s, 'Blätter');
    if (!keepRoot) {
      await s.decks.move(stray.id, null, 'a9');
      await s.decks.softDelete((await deckNamed(s, 'Pflanzen')).id);
    }
    const own = await replaced(s);
    if (forget) await forgetMarks(s);
    expect(await s.notes.listByDecks([stray.id])).toEqual([]);
    const v3 = await file([{ id: 'n1' }, { id: 'n6' }], { version: '3' });
    expect(await preview(s, v3)).toMatchObject({
      created: ['Frage n6'],
      dropped: ['Frage n2', 'Frage n3'],
    });
    await run(s, v3);
    expect(await s.notes.listByDecks([stray.id])).toEqual([]);
    const target = (await s.decks.list()).find((d) => d.parentId === own && d.name === 'Blätter');
    expect(await s.notes.listByDecks([target!.id])).toHaveLength(4);
    // and once more, now that the decks are marked
    const v4 = await file([{ id: 'n1' }, { id: 'n6' }, { id: 'n7' }], { version: '4' });
    await run(s, v4);
    expect(await s.notes.listByDecks([target!.id])).toHaveLength(5);
  });

  it('never renames a deck of another package that holds the notes now', async () => {
    const s = newStore();
    const one = (name: string, version: string) =>
      file([{ id: 'n1', deckId: 'one' }], { version, decks: [{ id: 'one', name }] });
    await run(s, await one('Eins', '1'));
    const other = await file([], { decks: [{ id: 'other', name: 'Andere', color: '#111111' }] });
    await run(s, other);
    const target = await deckNamed(s, 'Andere');
    await s.importWriter.commit({ notes: [{ ...(await find(s, 'n1')), deckId: target.id }] });
    await s.decks.softDelete((await deckNamed(s, 'Eins')).id);
    await run(s, await one('Eins neu', '2'));
    expect(await s.decks.get(target.id)).toMatchObject({
      name: 'Andere',
      color: '#111111',
      import: (target as { import?: object }).import,
    });
  });

  it.each([false, true])('finds every root of the package again, order reversed: %s', async (r) => {
    const s = newStore();
    const two = [
      { id: 'r1', name: 'R1' },
      { id: 'r2', name: 'R2' },
    ];
    const pack = (notes: FileNote[], version: string) =>
      file(notes, { version, packageId: 'zwei', decks: r ? [...two].reverse() : two });
    const notes = [
      { id: 'a', deckId: 'r1' },
      { id: 'b', deckId: 'r2' },
    ];
    await run(s, await pack(notes, '1'));
    const old = await deckNamed(s, 'R2');
    const own = await replaced(s, await pack(notes, '1'));
    await s.notes.softDelete((await find(s, 'b')).id);
    await run(s, await pack([...notes, { id: 'c', deckId: 'r2' }], '2'));
    expect(await s.notes.listByDecks([old.id])).toEqual([]);
    const home = (await s.decks.list()).find((d) => d.parentId === own && d.name === 'R2');
    expect(await s.notes.listByDecks([home!.id])).toHaveLength(1);
  });

  it('notes the user moved elsewhere do not move the package', async () => {
    const s = newStore();
    await run(s, await V1());
    const mine = await s.decks.create({ name: 'Schwer', parentId: null });
    for (const id of ['n1', 'n2', 'n3'])
      await s.importWriter.commit({ notes: [{ ...(await find(s, id)), deckId: mine.id }] });
    await run(s, await file([{ id: 'n1' }, { id: 'n8' }], { version: '2' }));
    expect((await content(s))['Blätter']).toEqual(['Frage n8|Antwort']);
  });

  it('leaves a file alone whose decks are where they belong', async () => {
    const s = newStore();
    const v1 = await V1();
    await run(s, v1);
    expect((await laid(s, v1)).bundle).toBe(v1);
    const same = { decks: v1.decks, notes: [] };
    expect(relocate(same, null)).toBe(same);
  });
});

it('a note that was purged comes back with the state its reviews give', async () => {
  const s = newStore();
  const v1 = await V1();
  await run(s, v1);
  const n = await find(s, 'n1');
  const [card] = await s.cards.listByNotes([n.id]);
  const log = {
    id: '00000000-0000-4000-8000-000000000501',
    cardId: card!.id,
    at: '2030-03-01T08:00:00.000Z',
    rating: 3 as const,
    durationMs: 1000,
    mode: 'scheduled' as const,
    countedForFsrs: true,
    kind: 'review' as const,
    deviceId: '00000000-0000-4000-8000-000000000900',
  };
  const learned = v1.notes.map((x) =>
    x.note.id === n.id
      ? { ...x, cards: [{ id: card!.id, key: 'fwd', ordinal: 1 }], logs: [log] }
      : x,
  );
  await run(s, { ...v1, kind: 'backup', notes: learned });
  const logs = await s.importWriter.listLogsByCards([card!.id]);
  expect(logs).toHaveLength(1);
  // the reviews are kept for good, only note and card are gone
  const other = newStore();
  await other.importWriter.commit({ logs });
  await run(other, v1);
  const [again] = await other.cards.listByNotes([n.id]);
  expect(again).toMatchObject({ id: card!.id, schedule: { reps: 1 } });
});
