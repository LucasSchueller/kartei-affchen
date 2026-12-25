import initSqlJs from 'sql.js';
import { unzipSync } from 'fflate';
import { builtinCardTypes, createRegistry, generateCardsChecked } from '@kartei/card-types';
import {
  cardIdFor,
  DEFAULT_USER_SETTINGS,
  newId,
  resolveSettings,
  type KarteiStore,
} from '@kartei/core';
import { createMemoryStore } from '@kartei/core/testing';
import { applyImport } from '@kartei/format';
import { initialSchedule, recomputeSchedule, snapshotFromSettings } from '@kartei/scheduler';
import { describe, expect, it } from 'vitest';
import { mapAnkiCollection } from '../mapping/index.js';
import { readAnkiPackage } from '../reader.js';
import { writeApkg } from './apkg.js';
import { ankiGuid, buildExportModel } from './model.js';
import { countLicensed, readExportSource } from './source.js';

const registry = createRegistry(builtinCardTypes());
const labels = {
  sources: 'Quellen',
  page: 'S.',
  annotation: 'Anmerkung',
  keywords: 'Stichworte',
  imageMissing: 'Bild fehlt',
  audioMissing: 'Audio fehlt',
};
const day = { timezone: 'Europe/Berlin', dayStartHour: DEFAULT_USER_SETTINGS.dayStartHour };
const IMAGE = '0a1b2c3d-0000-5000-8000-000000000001';
const AUDIO = '0a1b2c3d-0000-5000-8000-000000000002';

async function addNote(
  store: KarteiStore,
  deckId: string,
  type: string,
  fields: Record<string, unknown>,
  more: Record<string, unknown> = {},
) {
  const def = registry.get(type)!;
  return store.notes.create(
    {
      deckId,
      type,
      typeVersion: 1,
      fields,
      tags: [],
      tier: 'kern',
      sources: [],
      ...more,
    },
    generateCardsChecked(def, def.fieldsSchema.parse(fields)),
  );
}

async function sample() {
  const store = createMemoryStore();
  const top = await store.decks.create({ name: 'Medizin', parentId: null });
  const sub = await store.decks.create({ name: 'Herz', parentId: top.id });
  await store.media.put(
    { id: IMAGE, mime: 'image/png', hash: 'a', width: 100, height: 50, license: 'nur privat' },
    new Blob([Uint8Array.from([1, 2, 3])], { type: 'image/png' }),
  );
  await store.media.put(
    { id: AUDIO, mime: 'audio/mpeg', hash: 'b' },
    new Blob([Uint8Array.from([4, 5])], { type: 'audio/mpeg' }),
  );
  const source = await store.sources.create({ short: 'LB', title: 'Lehrbuch' });
  const basic = await addNote(
    store,
    top.id,
    'basic',
    {
      front: `**Herz** ![](media:${IMAGE})`,
      back: `Pumpe [Audio: ton.mp3](media:${AUDIO})`,
      reverse: true,
    },
    {
      tags: ['organ', 'zwei worte'],
      extra: 'Merke \\(a<b\\)',
      sources: [{ sourceId: source.id, page: '12' }],
    },
  );
  const cloze = await addNote(store, sub.id, 'cloze', {
    text: 'Das {{c1::Herz}} hat {{c2::**vier**::Zahl}} Höhlen',
    mode: 'perCloze',
  });
  const occlusion = await addNote(store, sub.id, 'image-occlusion', {
    image: { mediaId: IMAGE, width: 100, height: 50 },
    mode: 'guessOneHideAll',
    masks: [
      { id: 'm1', shape: 'rect', x: 0.1, y: 0.2, w: 0.3, h: 0.25, answer: 'Vorhof' },
      { id: 'm2', shape: 'ellipse', x: 0.5, y: 0.5, w: 0.2, h: 0.2 },
    ],
  });
  const choice = await addNote(store, sub.id, 'choice', {
    question: 'Wie viele Höhlen?',
    kind: 'single',
    negated: false,
    shuffle: true,
    options: [
      { id: 'a', text: 'vier', correct: true },
      { id: 'b', text: 'zwei', correct: false },
    ],
  });

  // One review on the first basic card.
  const card = basic.cards[0]!;
  const log = {
    id: newId(),
    cardId: card.id,
    at: '2026-03-01T10:00:00.000Z',
    rating: 3 as const,
    durationMs: 4200,
    mode: 'scheduled' as const,
    countedForFsrs: true,
    kind: 'review',
    deviceId: newId(),
    scheduler: snapshotFromSettings(resolveSettings(top.id, new Map(), new Map(), null), null, day),
    fsrsBefore: initialSchedule(),
    fsrsAfter: initialSchedule(),
  };
  const after = await recomputeSchedule(card.id, [log]);
  await store.reviews.record({ ...log, fsrsAfter: after }, after, card.schedule);
  return { store, top, sub, basic, cloze, occlusion, choice, after };
}

async function exportApkg(store: KarteiStore, includeProgress: boolean, deckIds?: string[]) {
  const source = await readExportSource(store, { includeProgress, deckIds });
  const model = buildExportModel(source, { includeProgress, labels });
  const chunks = await writeApkg(model, { getMedia: (id) => source.getMedia(id) });
  return {
    source,
    model,
    bytes: new Uint8Array(await new Blob(chunks as BlobPart[]).arrayBuffer()),
  };
}

async function readBack(bytes: Uint8Array) {
  const collection = await readAnkiPackage(bytes);
  const mapped = await mapAnkiCollection(collection, {
    now: () => new Date('2026-04-01T00:00:00Z'),
    media: {
      resolve: (name) => {
        const id = /^ka-([0-9a-f-]{36})\./.exec(name)?.[1];
        return Promise.resolve(
          id && collection.media.get(name)
            ? {
                mediaId: id,
                mime: name.endsWith('.png') ? 'image/png' : 'audio/mpeg',
                width: 100,
                height: 50,
              }
            : null,
        );
      },
    },
  });
  return { collection, ...mapped };
}

const importInto = (store: KarteiStore, bundle: Parameters<typeof applyImport>[0]) =>
  applyImport(bundle, store.importWriter, {
    registry,
    dayFrame: day,
    settingsFor: (id) => resolveSettings(id, new Map(), new Map(), null),
  });

describe('apkg export', () => {
  it('writes every table and column of schema 11', async () => {
    const { store } = await sample();
    const { bytes } = await exportApkg(store, true);
    const SQL = await initSqlJs();
    const db = new SQL.Database(unzipSync(bytes)['collection.anki2']);
    const columns = (table: string) =>
      db.exec(`pragma table_info(${table})`)[0]!.values.map((v) => v[1]);
    expect(columns('col').join()).toBe(
      'id,crt,mod,scm,ver,dty,usn,ls,conf,models,decks,dconf,tags',
    );
    expect(columns('notes').join()).toBe('id,guid,mid,mod,usn,tags,flds,sfld,csum,flags,data');
    expect(columns('cards').join()).toBe(
      'id,nid,did,ord,mod,usn,type,queue,due,ivl,factor,reps,lapses,left,odue,odid,flags,data',
    );
    expect(columns('revlog').join()).toBe('id,cid,usn,ease,ivl,lastIvl,factor,time,type');
    expect(columns('graves').join()).toBe('usn,oid,type');
    expect(db.exec('select ver from col')[0]!.values[0]![0]).toBe(11);
    expect(db.exec('pragma integrity_check')[0]!.values[0]![0]).toBe('ok');
    db.close();
  });

  it('round-trips contents, deck tree, media and guids through our own reader', async () => {
    const s = await sample();
    const { bytes, model } = await exportApkg(s.store, false);
    expect(model.report).toMatchObject({ notes: 4, asBasic: 1, media: 2, missingMedia: 0 });
    const { collection, bundle, stats } = await readBack(bytes);

    expect(collection.decks.map((d) => d.name)).toEqual(
      expect.arrayContaining(['Medizin', 'Medizin::Herz']),
    );
    expect(collection.media.names()).toHaveLength(2);
    expect(stats.notes).toMatchObject({ basic: 2, cloze: 1, imageOcclusion: 1, fallback: 0 });
    expect(collection.cards.every((c) => c.type === 0 && c.queue === 0)).toBe(true);
    expect(collection.revlog).toHaveLength(0);

    const byGuid = new Map(bundle.notes.map((n) => [n.note.externalId, n.note]));
    const note = (n: { note: { id: string } }) => byGuid.get(`anki:ka~${n.note.id}`)!;
    const basic = note(s.basic);
    expect(basic.id).toBe(s.basic.note.id);
    expect(basic.fields).toMatchObject({ reverse: true });
    expect(basic.fields['front']).toBe(`**Herz** ![](media:${IMAGE})`);
    expect(basic.fields['back']).toBe(`Pumpe [Audio: ka-${AUDIO}.mp3](media:${AUDIO})`);
    expect(basic.tags).toEqual(['organ', 'zwei_worte']);
    // The import escapes `<` inside math for Markdown; it renders as typed.
    expect(basic.extra).toContain('\\(a\\<b\\)');
    expect(collection.notes.some((n) => n.fields[2]?.includes('\\(a&lt;b\\)'))).toBe(true);
    expect(basic.extra).toContain('Quellen: LB, S. 12');
    expect(note(s.cloze).fields['text']).toBe(s.cloze.note.fields['text']);
    const io = note(s.occlusion);
    expect(io.type).toBe('image-occlusion');
    expect(io.fields['mode']).toBe('guessOneHideAll');
    const near = (n: number) => expect.closeTo(n, 4) as number;
    expect(io.fields['masks']).toMatchObject([
      { shape: 'rect', x: near(0.1), y: near(0.2), w: near(0.3), h: near(0.25) },
      { shape: 'ellipse', x: near(0.5), y: near(0.5), w: near(0.2), h: near(0.2) },
    ]);
    expect(io.extra).toContain('Vorhof');
    expect(note(s.choice).fields['back']).toContain('✔ vier');
    expect(note(s.choice).fields['back']).toContain('✘ zwei');
  });

  it('keeps the learning state with progress and adds nothing on re-import', async () => {
    const s = await sample();
    const { bytes } = await exportApkg(s.store, true);
    const { collection, bundle } = await readBack(bytes);
    expect(collection.revlog).toHaveLength(1);
    const reviewed = collection.cards.filter((c) => c.type !== 0);
    expect(reviewed).toHaveLength(1);
    expect(JSON.parse(reviewed[0]!.data)).toMatchObject({
      s: expect.closeTo(s.after.stability, 3) as number,
    });

    const before = await s.store.cards.listByNotes([s.basic.note.id]);
    const report = await importInto(s.store, bundle);
    expect(report.notes.created).toBe(0);
    expect(report.logs.added).toBe(0);
    expect(await s.store.cards.listByNotes([s.basic.note.id])).toEqual(before);
    expect(before[0]?.id).toBe(cardIdFor(s.basic.note.id, 'fwd'));

    // Into an empty store the history arrives.
    const fresh = createMemoryStore();
    expect((await importInto(fresh, bundle)).logs.added).toBe(1);
  });

  it('never turns own card types into plain cards when their export comes back', async () => {
    const store = createMemoryStore();
    const deck = await store.decks.create({ name: 'Eigene', parentId: null });
    const table = await addNote(store, deck.id, 'table', {
      title: 'Werte',
      rows: [
        { id: 'r1', label: 'Puls', value: '60' },
        { id: 'r2', label: 'SpO2', value: '98' },
      ],
      mode: 'perRow',
    });
    const sequence = await addNote(store, deck.id, 'sequence', {
      prompt: 'Reihenfolge',
      steps: [
        { id: 'a', text: 'eins' },
        { id: 'b', text: 'zwei' },
      ],
    });
    const { bundle } = await readBack((await exportApkg(store, true)).bytes);
    for (const note of [table, sequence]) {
      // edited since the export, so the content differs in any case
      await store.notes.update(
        note.note.id,
        { tags: ['neu'] },
        generateCardsChecked(registry.get(note.note.type)!, note.note.fields as never),
      );
    }
    const before = await store.notes.listByDecks([deck.id]);
    const cards = await store.cards.listByNotes(before.map((n) => n.id));
    // 'always' is what the import dialog sets for "replace my changes"
    for (const update of ['ifSourceChanged', 'always'] as const) {
      const report = await importInto(store, {
        ...bundle,
        notes: bundle.notes.map((n) => ({ ...n, update })),
      });
      expect(report.notes).toMatchObject({ created: 0, updated: 0 });
      expect(await store.notes.listByDecks([deck.id])).toEqual(before);
      expect(await store.cards.listByNotes(before.map((n) => n.id))).toEqual(cards);
    }

    // Another device without the originals still gets every part.
    const fresh = createMemoryStore();
    expect((await importInto(fresh, bundle)).notes.created).toBe(bundle.notes.length);
    expect(bundle.notes.length).toBeGreaterThanOrEqual(3);

    // Deleted in the app stays deleted, for every part.
    await store.notes.softDelete(table.note.id);
    await store.notes.softDelete(sequence.note.id);
    const afterDelete = await importInto(store, bundle);
    expect(afterDelete.notes).toMatchObject({
      created: 0,
      skippedDeleted: bundle.notes.length,
    });
  });

  it('exports one deck with its sub-decks and full names', async () => {
    const s = await sample();
    const { model } = await exportApkg(s.store, false, [s.sub.id]);
    expect(model.decks).toEqual(['Medizin', 'Medizin::Herz']);
    expect(model.notes).toHaveLength(3);
  });

  it('keeps the Anki guid of imported notes and counts licensed content', async () => {
    expect(ankiGuid({ id: 'x', externalId: 'anki:Ab1$%' })).toBe('Ab1$%');
    expect(ankiGuid({ id: 'x', externalId: 'anki:Ab1:t0' })).toBe('ka~x');
    expect(ankiGuid({ id: 'x' })).toBe('ka~x');
    const s = await sample();
    const source = await readExportSource(s.store, { includeProgress: false });
    expect(countLicensed(source)).toEqual({ notes: 0, sources: 0, media: 1 });
  });
});
