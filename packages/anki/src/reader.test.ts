import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { zipSync } from 'fflate';
import { AnkiError, readAnkiPackage, type AnkiCollection, type AnkiVariant } from './index.js';
import { buildFixtures, EXPECTED, MEDIA_FILES, type VariantName } from './testing/fixtures.js';

let fixtures: Record<VariantName, Uint8Array>;
beforeAll(async () => {
  fixtures = await buildFixtures();
});

const READABLE: {
  name: VariantName;
  variant: AnkiVariant;
  dummy: boolean;
  schema: 'legacy' | 'v18';
}[] = [
  { name: 'apkg-anki21b', variant: 'anki21b', dummy: true, schema: 'v18' },
  { name: 'apkg-anki21', variant: 'anki21', dummy: true, schema: 'legacy' },
  { name: 'apkg-anki2', variant: 'anki2', dummy: false, schema: 'legacy' },
  { name: 'colpkg-anki21b', variant: 'anki21b', dummy: true, schema: 'v18' },
  { name: 'colpkg-anki2', variant: 'anki2', dummy: false, schema: 'legacy' },
];

describe.each(READABLE)('$name', ({ name, variant, dummy, schema }) => {
  let col: AnkiCollection;
  beforeAll(async () => {
    col = await readAnkiPackage(fixtures[name], {
      container: name.startsWith('colpkg') ? 'colpkg' : 'apkg',
    });
  });

  it('detects the variant and the placeholder', () => {
    expect(col.variant).toBe(variant);
    expect(col.dummyDetected).toBe(dummy);
    expect(col.schema).toBe(schema);
    expect(col.container).toBe(name.startsWith('colpkg') ? 'colpkg' : 'apkg');
  });

  it('returns the expected counts (not the placeholder card)', () => {
    expect(col.decks).toHaveLength(EXPECTED.decks);
    expect(col.notetypes).toHaveLength(EXPECTED.notetypes);
    expect(col.notes).toHaveLength(EXPECTED.notes);
    expect(col.cards).toHaveLength(EXPECTED.cards);
    expect(col.revlog).toHaveLength(EXPECTED.revlog);
    expect(col.media.names().sort()).toEqual(Object.keys(MEDIA_FILES).sort());
  });

  it('reads the deck hierarchy', () => {
    const byName = new Map(col.decks.map((d) => [d.name, d]));
    const organelles = byName.get('Biologie::Zelle::Organellen');
    expect(organelles?.path).toEqual(['Biologie', 'Zelle', 'Organellen']);
    expect(organelles?.parentId).toBe(byName.get('Biologie::Zelle')?.id);
    expect(byName.get('Biologie')?.parentId).toBeNull();
    expect(col.decks.every((d) => !d.isFiltered)).toBe(true);
  });

  it('reads notetypes with fields and templates', () => {
    const byName = new Map(col.notetypes.map((n) => [n.name, n]));
    const basic = byName.get('Basic');
    expect(basic?.kind).toBe('standard');
    expect(basic?.fields.map((f) => f.name)).toEqual(['Front', 'Back']);
    expect(basic?.templates[0]?.questionFormat).toBe('{{Front}}');
    expect(basic?.templates[0]?.answerFormat).toContain('{{Back}}');
    expect(basic?.css).toContain('arial');
    expect(byName.get('Basic (and reversed card)')?.templates).toHaveLength(2);
    expect(byName.get('Cloze')?.kind).toBe('cloze');
    const io = byName.get('Image Occlusion');
    expect(io?.kind).toBe('cloze');
    expect(io?.isImageOcclusion).toBe(true);
    expect(io?.fields.map((f) => f.name)).toContain('Occlusion');
    expect(col.notetypes.filter((n) => n.isImageOcclusion)).toHaveLength(1);
  });

  it('reads notes with fields and tags', () => {
    const n = col.notes.find((x) => x.guid === 'g-basic-1');
    expect(n?.tags).toEqual(['zelle', 'grundlagen']);
    expect(n?.fields).toEqual([
      'Wo entsteht ATP?<br><img src="zelle.png">',
      'In den Mitochondrien',
    ]);
    expect(col.notes.find((x) => x.guid === 'g-basic-3')?.tags).toEqual([]);
  });

  it('reads cards with scheduling data', () => {
    const ioNotetype = col.notetypes.find((n) => n.isImageOcclusion);
    const ioNoteIds = new Set(
      col.notes.filter((n) => n.notetypeId === ioNotetype?.id).map((n) => n.id),
    );
    expect(col.cards.filter((c) => ioNoteIds.has(c.noteId))).toHaveLength(
      EXPECTED.imageOcclusionCards,
    );
    const reviewed = col.cards.filter((c) => c.type === 2);
    expect(reviewed).toHaveLength(EXPECTED.reviewedCards);
    expect(reviewed.every((c) => c.queue === 2 && c.factor === 2500 && c.interval > 0)).toBe(true);
    expect(col.cards.filter((c) => c.type === 0)).toHaveLength(
      EXPECTED.cards - EXPECTED.reviewedCards,
    );
    expect(col.cards.reduce((n, c) => n + c.lapses, 0)).toBe(1);
    expect(col.created).toBe(1_700_000_000);
  });

  it('reads the review log', () => {
    expect(new Set(col.revlog.map((r) => r.cardId)).size).toBe(EXPECTED.reviewedCards);
    expect(
      col.revlog.filter((r) => r.type === 1).every((r) => r.ease === 3 && r.factor === 2500),
    ).toBe(true);
    const ids = col.revlog.map((r) => r.id);
    expect(ids).toEqual([...ids].sort((a, b) => a - b));
  });

  it('returns media bytes (decompressed)', () => {
    for (const [file, bytes] of Object.entries(MEDIA_FILES)) {
      expect(Array.from(col.media.get(file) ?? [])).toEqual(Array.from(bytes));
    }
    expect(col.media.get('missing.png')).toBeNull();
  });
});

describe('error handling', () => {
  it('rejects a package that only holds the placeholder', async () => {
    await expect(readAnkiPackage(fixtures['apkg-dummy-only'])).rejects.toMatchObject({
      name: 'AnkiError',
      code: 'DUMMY_ONLY',
    });
  });

  it('rejects non-zip data', async () => {
    await expect(readAnkiPackage(new Uint8Array([1, 2, 3, 4]))).rejects.toMatchObject({
      code: 'NOT_A_ZIP',
    });
  });

  it('rejects a zip without a collection', async () => {
    const zip = zipSync({ media: new TextEncoder().encode('{}') });
    await expect(readAnkiPackage(zip)).rejects.toBeInstanceOf(AnkiError);
    await expect(readAnkiPackage(zip)).rejects.toMatchObject({ code: 'NO_COLLECTION' });
  });

  it('rejects a corrupt database', async () => {
    const zip = zipSync({
      'collection.anki2': new Uint8Array(200).fill(7),
      media: new TextEncoder().encode('{}'),
    });
    await expect(readAnkiPackage(zip)).rejects.toMatchObject({ code: 'BAD_DATABASE' });
  });
});

// Real collection, only locally and never in CI. Prints numbers only, never content.
const privateFixture = process.env.ANKI_PRIVATE_FIXTURE;
describe.skipIf(!privateFixture || process.env.CI === 'true')('private collection', () => {
  it('reads completely', async () => {
    const path = privateFixture ?? '';
    const col = await readAnkiPackage(new Uint8Array(readFileSync(path)), {
      container: path.endsWith('.colpkg') ? 'colpkg' : 'apkg',
    });
    const io = new Set(col.notetypes.filter((n) => n.isImageOcclusion).map((n) => n.id));
    const stats = {
      variant: col.variant,
      dummyDetected: col.dummyDetected,
      decks: col.decks.length,
      notetypes: col.notetypes.length,
      notes: col.notes.length,
      imageOcclusionNotes: col.notes.filter((n) => io.has(n.notetypeId)).length,
      cards: col.cards.length,
      revlog: col.revlog.length,
      media: col.media.names().length,
    };
    console.log('ANKI_PRIVATE_FIXTURE numbers', JSON.stringify(stats));
    expect(col.notes.length).toBeGreaterThan(1);
    const noteIds = new Set(col.notes.map((n) => n.id));
    expect(col.cards.every((c) => noteIds.has(c.noteId))).toBe(true);
  });
});
