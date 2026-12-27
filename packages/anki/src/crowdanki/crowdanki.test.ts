import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import type { ExportModel } from '../export/types.js';
import { mapAnkiCollection } from '../mapping/index.js';
import { readCrowdAnki } from './read.js';
import { writeCrowdAnki } from './write.js';

const card = (ord: number) => ({ ord, position: '', suspended: false, logs: [] });

function model(back = 'Pumpe'): ExportModel {
  const base = { modified: 1, createdMs: 0, tags: ['organ'] };
  return {
    decks: ['Medizin', 'Medizin::Herz'],
    notes: [
      {
        ...base,
        guid: 'g-basic',
        notetype: 'basicReversed',
        fields: ['Herz <img src="a.png">', back, 'Zusatztext'],
        deck: 'Medizin',
        cards: [card(0), card(1)],
      },
      {
        ...base,
        guid: 'g-cloze',
        notetype: 'cloze',
        fields: ['{{c1::Vorhof}} und {{c3::Kammer}}', ''],
        deck: 'Medizin::Herz',
        cards: [card(0), card(2)],
      },
    ],
    media: new Map([['a.png', '0a1b2c3d-0000-5000-8000-000000000001']]),
    report: {
      decks: 2,
      notes: 2,
      cards: 4,
      reviews: 0,
      media: 1,
      asBasic: 0,
      missingMedia: 0,
    },
  };
}

async function zipped(m: ExportModel) {
  const chunks = await writeCrowdAnki(m, {
    getMedia: () => Promise.resolve(Uint8Array.from([1, 2, 3])),
  });
  return new Uint8Array(await new Blob(chunks as BlobPart[]).arrayBuffer());
}

const map = async (bytes: Uint8Array) =>
  mapAnkiCollection(await readCrowdAnki(bytes), {
    now: () => new Date('2026-04-01T00:00:00Z'),
    media: {
      resolve: (name) =>
        Promise.resolve(name === 'a.png' ? { mediaId: 'm-a', mime: 'image/png' } : null),
    },
  });

describe('CrowdAnki', () => {
  it('writes the folder layout with deck.json and media', async () => {
    const files = unzipSync(await zipped(model()));
    expect(Object.keys(files).sort()).toEqual(['Medizin/deck.json', 'Medizin/media/a.png']);
    const deck = JSON.parse(strFromU8(files['Medizin/deck.json']!)) as {
      __type__: string;
      media_files: string[];
      children: { name: string; notes: unknown[] }[];
      note_models: unknown[];
    };
    expect(deck.__type__).toBe('Deck');
    expect(deck.media_files).toEqual(['a.png']);
    expect(deck.note_models).toHaveLength(2);
    expect(deck.children).toMatchObject([{ name: 'Herz', notes: [{ guid: 'g-cloze' }] }]);
  });

  it('round-trips through the reader and the Anki mapping', async () => {
    const bytes = await zipped(model());
    const collection = await readCrowdAnki(bytes);
    expect(collection.decks.map((d) => d.name)).toEqual(['Medizin', 'Medizin::Herz']);
    expect(collection.media.get('a.png')).toEqual(Uint8Array.from([1, 2, 3]));
    const { bundle, stats } = await map(bytes);
    expect(stats.notes).toMatchObject({ basic: 1, cloze: 1, fallback: 0 });
    expect(stats.cards.mapped).toBe(4);
    expect(bundle.notes[0]?.note).toMatchObject({
      externalId: 'anki:g-basic',
      fields: { front: 'Herz ![](media:m-a)', back: 'Pumpe', reverse: true },
      extra: 'Zusatztext',
      tags: ['organ'],
    });
    expect(bundle.notes[1]?.note.fields['text']).toBe('{{c1::Vorhof}} und {{c3::Kammer}}');
    // Same note ids again; a changed content shows as a changed source.
    const again = await map(await zipped(model('Muskel')));
    expect(again.bundle.notes.map((n) => n.note.id)).toEqual(bundle.notes.map((n) => n.note.id));
    const stamp = (n: unknown) => (n as { import: { ankiModified: number } }).import.ankiModified;
    expect(stamp(again.bundle.notes[0]?.note)).not.toBe(stamp(bundle.notes[0]?.note));
  });

  it('keeps cloze notes whose fields carry the tags of the stock cloze type', async () => {
    // Anki tags text and back extra with 0 and 1, the same numbers as its occlusion fields.
    const files = unzipSync(await zipped(model()));
    const deck = JSON.parse(strFromU8(files['Medizin/deck.json']!)) as {
      note_models: { type: number; flds: { tag?: number }[] }[];
    };
    const cloze = deck.note_models.find((m) => m.type === 1)!;
    cloze.flds.forEach((f, i) => (f.tag = i));
    files['Medizin/deck.json'] = strToU8(JSON.stringify(deck));
    const { bundle, stats } = await map(zipSync(files));
    expect(stats.notes).toMatchObject({ basic: 1, cloze: 1, imageOcclusion: 0, fallback: 0 });
    expect(bundle.notes[1]?.note.fields['text']).toBe('{{c1::Vorhof}} und {{c3::Kammer}}');
  });

  it('rejects what is not a CrowdAnki archive and keeps the limits', async () => {
    await expect(readCrowdAnki(strToU8('nope'))).rejects.toMatchObject({ code: 'NOT_A_ZIP' });
    await expect(readCrowdAnki(zipSync({ 'x.txt': strToU8('x') }))).rejects.toMatchObject({
      code: 'NO_COLLECTION',
    });
    await expect(
      readCrowdAnki(await zipped(model()), { limits: { maxEntryBytes: 100 } }),
    ).rejects.toMatchObject({ code: 'TOO_LARGE' });
  });

  it('never resolves media outside the media folder', async () => {
    const bytes = zipSync({
      'deck.json': strToU8(JSON.stringify({ name: 'D', note_models: [] })),
      'media/../../evil': strToU8('x'),
      'media/sub/deep': strToU8('x'),
      'media/ok.png': strToU8('x'),
      '../media/up.png': strToU8('x'),
    });
    const collection = await readCrowdAnki(bytes);
    expect(collection.media.names()).toEqual(['ok.png']);
    expect(collection.media.get('../../evil')).toBeNull();
  });
});
