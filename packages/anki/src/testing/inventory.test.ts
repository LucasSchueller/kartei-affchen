import { beforeAll, describe, expect, it } from 'vitest';
import { readAnkiPackage, type AnkiCollection } from '../index.js';
import { buildFixtures, EXPECTED, MEDIA_FILES, type VariantName } from './fixtures.js';
import { formatInventory, inventory } from './inventory.js';

let fixtures: Record<VariantName, Uint8Array>;
beforeAll(async () => {
  fixtures = await buildFixtures();
});

async function read(name: VariantName): Promise<AnkiCollection> {
  return readAnkiPackage(fixtures[name], {
    container: name.startsWith('colpkg') ? 'colpkg' : 'apkg',
  });
}

describe.each(['apkg-anki21b', 'apkg-anki21', 'apkg-anki2'] as const)('inventory %s', (name) => {
  it('reports the known numbers', async () => {
    const inv = inventory(await read(name), fixtures[name].length);
    expect(inv['package.bytes']).toBe(fixtures[name].length);
    expect(inv.decks).toBe(EXPECTED.decks);
    expect(inv.notetypes).toBe(EXPECTED.notetypes);
    expect(inv.notes).toBe(EXPECTED.notes);
    expect(inv.cards).toBe(EXPECTED.cards);
    expect(inv.revlog).toBe(EXPECTED.revlog);
    expect(inv['revlog.cardsWith']).toBe(EXPECTED.reviewedCards);
    expect(inv['media.count']).toBe(EXPECTED.media);
    expect(inv['media.bytes']).toBe(Object.values(MEDIA_FILES).reduce((n, d) => n + d.length, 0));
    expect(inv['media.type.png.count']).toBe(1);
    expect(inv['media.type.mp3.count']).toBe(1);
    expect(inv['html.notesWith.sound']).toBe(1);
    expect(inv['html.notesWith.img']).toBe(3);
    expect(inv['notes.class.cloze:f2']).toBe(2);
    expect(inv['notes.class.standard:f2:t2']).toBe(2);
    expect(inv['notetype.class.standard:f2:t1']).toBe(1);
    const queueSum = Object.entries(inv)
      .filter(([k]) => k.startsWith('cards.queue.'))
      .reduce((n, [, v]) => n + Number(v), 0);
    expect(queueSum).toBe(EXPECTED.cards);
  });
});

describe('inventory of image occlusion', () => {
  it('counts native shapes and the oi distribution', async () => {
    const inv = inventory(await read('apkg-anki21b'), 0);
    expect(inv['notes.class.io-native']).toBe(2);
    expect(inv['io.native.shapes.rect']).toBe(5);
    expect(inv['io.native.oi.absent']).toBe(5);
  });
});

describe('inventory privacy', () => {
  it('never prints names or field text', async () => {
    const col = await read('apkg-anki21b');
    const marker = 'GEHEIM-MARKER-4711';
    col.decks.forEach((d) => (d.name = `${marker} deck`));
    col.notetypes.forEach((t) => {
      t.name = `${marker} type`;
      t.fields.forEach((f) => (f.name = `${marker} field`));
    });
    col.notes.forEach((n) => {
      n.fields = n.fields.map((f) => `${marker} ${f}`);
      n.tags = [marker];
    });
    const fieldTexts = col.notes.flatMap((n) => n.fields);
    const mediaNames = col.media.names();
    const text = formatInventory(inventory(col, 1));
    expect(text).not.toContain(marker);
    for (const t of fieldTexts) expect(text).not.toContain(t);
    for (const w of ['Mitochondri', 'Zellkern', 'Biologie', 'Sprachen', 'Hund', 'Default']) {
      expect(text).not.toContain(w);
    }
    for (const m of mediaNames) expect(text).not.toContain(m);
  });

  it('counts unknown occlusion shape kinds as other', async () => {
    const col = await read('apkg-anki21b');
    const io = col.notetypes.find((t) => t.isImageOcclusion);
    for (const n of col.notes) {
      if (n.notetypeId === io?.id) {
        n.fields[0] =
          '{{c1::image-occlusion:geheimform:left=.1}}{{c2::image-occlusion:rect:left=.1}}';
      }
    }
    const inv = inventory(col, 1);
    const text = formatInventory(inv);
    expect(text).not.toContain('geheimform');
    expect(inv['io.native.shapes.other']).toBe(2);
    expect(inv['io.native.shapes.rect']).toBe(2);
  });

  it('uses only numbers and short fixed strings as values', async () => {
    const inv = inventory(await read('apkg-anki21'), 1);
    for (const v of Object.values(inv)) {
      if (typeof v === 'string') expect(v.length).toBeLessThan(40);
    }
  });
});
