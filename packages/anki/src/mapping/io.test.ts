/**
 * Image occlusion from Anki (ADR 0015 section 5, plan F7b): native notes and the add-on
 * "Image Occlusion Enhanced", on generated packages only. Imports run through `applyImport`
 * into the memory store, so the checks are on what a user would actually get.
 */
import { imageOcclusionType, type IoFields, type Mask } from '@kartei/card-types';
import { cardIdFor, type KarteiStore, type Note } from '@kartei/core';
import { applyImport, type ImportBundle } from '@kartei/format';
import { beforeAll, describe, expect, it } from 'vitest';
import { readAnkiPackage, type AnkiCollection } from '../index.js';
import {
  buildRichFixtures,
  NOTE,
  RICH_VARIANTS,
  UUID_AO,
  UUID_BROKEN,
  UUID_OA,
  type RichVariantName,
} from '../testing/fixtures.rich.js';
import {
  addonExternalId,
  addonGroupId,
  nativeGroupId,
  noteExternalId,
  noteIdFor,
  parseOcclusions,
  readMaskItems,
  REVIEW_TAG,
  SvgError,
  templateExternalId,
} from './index.js';
import { dump, map, newStore, opts } from './testing.js';

// Stored coordinates are rounded to 1e-6.
const close = (a: number, b: number) => expect(a).toBeCloseTo(b, 5);
const revlogIdOf = (l: object): number | undefined =>
  (l as { import?: { revlogId?: number } }).import?.revlogId;
const box = (m: Mask | undefined) => [m?.x, m?.y, m?.w, m?.h];

describe('occlusion field', () => {
  it('reads shapes with escaped values and several cloze numbers (Anki source)', () => {
    const shapes = parseOcclusions(
      '{{c1::image-occlusion:rect:left=.1:top=.2:width=.3:height=.4:oi=1}}<br>' +
        '{{c2,3::image-occlusion:ellipse:left=.5:top=.5:rx=.1:ry=.1}}<br>' +
        String.raw`{{c0::image-occlusion:text:left=.1:top=.1:text=\:a\\b\}}:fs=12}}`,
    );
    expect(shapes.map((s) => [s.shape, s.ordinals])).toEqual([
      ['rect', [1]],
      ['ellipse', [2, 3]],
      ['text', [0]],
    ]);
    expect(shapes[0]?.props).toMatchObject({ left: '.1', height: '.4', oi: '1' });
    expect(shapes[2]?.props).toMatchObject({ text: ':a\\b}}', fs: '12' });
  });
});

describe('add-on mask file', () => {
  it('takes the last titled group as mask layer and resolves transforms', () => {
    const svg =
      '<svg width="100" height="50"><g><title>Bild</title><rect x="0" y="0" width="5" height="5"/></g>' +
      '<g><title>Masken</title><rect id="u-ao-1" x="10" y="10" width="20" height="10" transform="translate(5 0) scale(2 1)"/>' +
      '<g id="u-ao-2" transform="matrix(1 0 0 1 10 10)"><circle cx="50" cy="20" r="5"/><path d="M0 0"/></g></g></svg>';
    const masks = readMaskItems(svg);
    expect([masks.width, masks.height]).toEqual([100, 50]);
    expect(masks.items.map((i) => [i.id, i.shapes.length, i.skipped])).toEqual([
      ['u-ao-1', 1, 0],
      ['u-ao-2', 1, 1],
    ]);
    expect(masks.items[0]?.shapes[0]?.transform).toEqual([2, 0, 0, 1, 5, 0]);
  });

  it('counts text labels of the add-on apart from unknown shapes (real collection pattern)', () => {
    const svg =
      '<svg width="100" height="50"><g><title>Masken</title>' +
      '<rect id="u-ao-1" x="10" y="10" width="20" height="10"/>' +
      '<text id="u-ao-2" x="40" y="20" font-size="12">Beschriftung</text>' +
      '<g id="u-ao-3"><rect x="60" y="10" width="10" height="10"/><text x="60" y="30">B</text><path d="M0 0"/></g>' +
      '</g></svg>';
    expect(
      readMaskItems(svg).items.map((i) => [i.id, i.shapes.length, i.skipped, i.textSkipped]),
    ).toEqual([
      ['u-ao-1', 1, 0, 0],
      ['u-ao-2', 0, 0, 1],
      ['u-ao-3', 1, 1, 1],
    ]);
  });

  it('refuses a file that is not well-formed', () => {
    for (const bad of ['<svg><rect x="1"', '<svg><g></svg>', '<html></html>', 'kein svg']) {
      expect(() => readMaskItems(bad)).toThrow(SvgError);
    }
  });
});

describe.each(RICH_VARIANTS)('rich package %s', (variant: RichVariantName) => {
  let col: AnkiCollection;
  let bundle: ImportBundle;
  let stats: Awaited<ReturnType<typeof map>>['stats'];
  let store: KarteiStore;
  let db: Awaited<ReturnType<typeof dump>>;

  beforeAll(async () => {
    const files = await buildRichFixtures();
    col = await readAnkiPackage(files[variant], { container: 'colpkg' });
    ({ bundle, stats } = await map(col));
    store = newStore();
    const report = await applyImport(bundle, store.importWriter, opts());
    expect(report.notes.skippedInvalid).toBe(0);
    db = await dump(store);
  });

  const guidOf = (id: number) => (col.notes.find((n) => n.id === id) as { guid: string }).guid;
  const noteOf = (ext: string): Note => {
    const n = db.notes.find((x) => x.externalId === ext);
    if (!n) throw new Error(`no note ${ext}`);
    return n;
  };
  const native = (id: number) => noteOf(noteExternalId(guidOf(id)));
  const fieldsOf = (n: Note) => n.fields as IoFields;
  const cardsOf = (n: Note) => db.cards.filter((c) => c.noteId === n.id);
  const logsOf = (cardId: string) => db.logs.filter((l) => l.cardId === cardId);
  const ankiCard = (noteId: number, ord = 0) =>
    col.cards.find((c) => c.noteId === noteId && c.ord === ord) as { id: number };

  it('every imported occlusion note passes validate', () => {
    const io = db.notes.filter((n) => n.type === 'image-occlusion');
    expect(io).toHaveLength(5);
    for (const n of io) expect(imageOcclusionType.validate(fieldsOf(n))).toEqual([]);
    expect(stats.notes.imageOcclusion).toBe(5);
    expect(stats.io).toMatchObject({ native: 3, addonGroups: 2, addonNotes: 5 });
  });

  it('maps rect, ellipse and polygon; shapes of one number form one group; text is left out', () => {
    const note = native(NOTE.ioAll);
    const f = fieldsOf(note);
    const id = note.id;
    const groups = [1, 2, 3].map((n) => f.masks.filter((m) => m.group === nativeGroupId(id, n)));
    expect(groups.map((g) => g.map((m) => m.shape))).toEqual([
      ['rect', 'ellipse'],
      ['polygon'],
      ['polygon'],
    ]);
    box(groups[0]?.[0]).forEach((v, i) => close(v as number, [0.1, 0.2, 0.2, 0.1][i] as number));
    // Ellipse: left/top is the corner of its box, rx/ry the radii.
    box(groups[0]?.[1]).forEach((v, i) => close(v as number, [0.5, 0.5, 0.2, 0.1][i] as number));
    expect(groups[1]?.[0]?.points).toEqual([
      [0.6, 0.1],
      [0.8, 0.1],
      [0.7, 0.3],
    ]);
    expect(stats.io.textSkipped).toBe(1);
    expect(f.header).toBe('Zelle');
    // Back Extra and Comments stay with their (German) field names.
    expect(note.extra).toBe('**Rückseite Extra:** Zusatz\n\n**Kommentare:** Anmerkung');
    expect(f.mode).toBe('guessOneHideAll');
  });

  it('turns a rotated shape into a polygon around its top-left corner in pixels', () => {
    const note = native(NOTE.ioAll);
    const rotated = fieldsOf(note).masks.find((m) => m.group === nativeGroupId(note.id, 3));
    // 833 steps of 1/10000 turn = 30 degrees; the image is 8 x 6 pixels.
    const deg = (833 / 10_000) * 2 * Math.PI;
    const [p0, p1] = rotated?.points ?? [];
    close(p0?.[0] as number, 0.2);
    close(p0?.[1] as number, 0.4);
    close(p1?.[0] as number, 0.2 + (1.6 * Math.cos(deg)) / 8);
    close(p1?.[1] as number, 0.4 + (1.6 * Math.sin(deg)) / 6);
    expect(stats.io.rotated).toBeGreaterThanOrEqual(1);
  });

  it('converts pixel coordinates to fractions of the original image', () => {
    const m = fieldsOf(native(NOTE.ioPixels)).masks[0];
    box(m).forEach((v, i) => close(v as number, [0.2, 0.2, 0.3, 0.3][i] as number));
    expect(stats.io.pixelNotes).toBe(1);
  });

  it('without oi the other fields stay visible', () => {
    expect(fieldsOf(native(NOTE.ioShowRest)).mode).toBe('guessOneShowRest');
  });

  it('one card per Anki card with its own history, keyed by the group', () => {
    const note = native(NOTE.ioAll);
    const keys = [1, 2, 3].map((n) => `s:${nativeGroupId(note.id, n)}`);
    const ids = keys.map((k) => cardIdFor(note.id, k));
    expect(
      cardsOf(note)
        .map((c) => c.id)
        .sort(),
    ).toEqual([...ids].sort());
    const second = cardIdFor(note.id, keys[1] as string);
    expect(logsOf(second)).toHaveLength(2);
    expect(logsOf(second).every((l) => revlogIdOf(l) !== undefined)).toBe(true);
    expect(logsOf(cardIdFor(note.id, keys[0] as string))).toHaveLength(0);
  });

  it('keeps keys and history when a shape is added in Anki and the file is imported again', async () => {
    const extended: AnkiCollection = {
      ...col,
      notes: col.notes.map((n) =>
        n.id === NOTE.ioAll
          ? {
              ...n,
              modified: n.modified + 100,
              fields: n.fields.map((f, i) =>
                i === 0
                  ? `{{c1::image-occlusion:rect:left=.7:top=.7:width=.1:height=.1:oi=1}}${f}` +
                    '{{c4::image-occlusion:rect:left=.0:top=.8:width=.1:height=.1:oi=1}}'
                  : f,
              ),
            }
          : n,
      ),
    };
    const { bundle: again } = await map(extended);
    const before = bundle.notes.find((n) => n.note.id === native(NOTE.ioAll).id);
    const after = again.notes.find((n) => n.note.id === native(NOTE.ioAll).id);
    expect(after?.cards?.map((c) => c.id)).toEqual(before?.cards?.map((c) => c.id));
    const f = after?.note.fields as IoFields;
    expect(f.masks.filter((m) => m.group === nativeGroupId(native(NOTE.ioAll).id, 1))).toHaveLength(
      3,
    );
    // The existing note is kept with its history; the new field becomes a new card.
    const report = await applyImport(again, store.importWriter, opts());
    expect(report.notes.skippedInvalid).toBe(0);
    const now = await dump(store);
    const io = now.notes.find((n) => n.id === native(NOTE.ioAll).id) as Note;
    expect(now.cards.filter((c) => c.noteId === io.id)).toHaveLength(4);
    expect(now.logs.length).toBe(db.logs.length);
  });

  it('merges the add-on notes of one id into one note with one card per field and its history', () => {
    const note = noteOf(addonExternalId(UUID_AO));
    expect(note.id).toBe(noteIdFor(addonExternalId(UUID_AO)));
    const f = fieldsOf(note);
    expect(f.mode).toBe('guessOneHideAll');
    expect(f.header).toBe('Gehirn');
    const group = (n: number) => f.masks.filter((m) => m.group === addonGroupId(note.id, n));
    // Field numbers come from the ids in the mask file, not from its order.
    box(group(2)[0]).forEach((v, i) => close(v as number, [0.5, 0.5, 0.2, 0.2][i] as number));
    expect(group(1).map((m) => m.shape)).toEqual(['polygon']);
    expect(group(3).map((m) => m.shape)).toEqual(['ellipse', 'ellipse']);
    box(group(3)[1]).forEach((v, i) =>
      close(v as number, [110 / 320, 170 / 240, 20 / 320, 20 / 240][i] as number),
    );
    expect(note.tags).toEqual(['gehirn', 'lappen']);
    // Equal extra fields of the three Anki notes appear once.
    expect(note.extra).toBe('**Footer:** Fußzeile\n\n**Remarks:** Hinweis');
    const card2 = cardIdFor(note.id, `s:${addonGroupId(note.id, 2)}`);
    expect(cardsOf(note)).toHaveLength(3);
    expect(logsOf(card2)).toHaveLength(1);
    // The single review of the second Anki note is the history of field 2.
    const anki = col.revlog.filter((r) => r.cardId === ankiCard(NOTE.ioAddonA2).id);
    expect(logsOf(card2).map(revlogIdOf)).toEqual(anki.map((r) => r.id));
  });

  it('maps "hide one, guess one" and numbers nodes without ids by position', () => {
    const note = noteOf(addonExternalId(UUID_OA));
    const f = fieldsOf(note);
    expect(f.mode).toBe('guessOneShowRest');
    const groups = new Set(f.masks.map((m) => m.group));
    expect(groups.size).toBe(4);
    // translate(10,20) on the first group: rect 10,10 → 20,30 on a 320 x 240 canvas.
    const first = f.masks.find((m) => m.group === addonGroupId(note.id, 1));
    box(first).forEach((v, i) =>
      close(v as number, [20 / 320, 30 / 240, 50 / 320, 30 / 240][i] as number),
    );
    // Two Anki notes, four fields: the two fields without a note become new cards.
    expect(cardsOf(note)).toHaveLength(4);
  });

  it('an unreadable mask file sends the notes the fallback way with image and history', () => {
    expect(db.notes.some((n) => n.externalId === addonExternalId(UUID_BROKEN))).toBe(false);
    const c1 = noteOf(templateExternalId(guidOf(NOTE.ioAddonC1), 0));
    const c2 = noteOf(templateExternalId(guidOf(NOTE.ioAddonC2), 0));
    for (const n of [c1, c2]) {
      expect(n.type).toBe('basic');
      expect(n.tags).toContain(REVIEW_TAG);
      expect(String(n.fields.front)).toMatch(/^Gehirn\n\n!\[\]\(media:/);
    }
    expect([c1.fields.back, c2.fields.back]).toEqual(['Feld 1', 'Feld 2']);
    const [card] = cardsOf(c1);
    expect(logsOf(card?.id as string)).toHaveLength(1);
    expect(stats.io).toMatchObject({ svgUnreadable: 1, fallback: 2 });
  });

  it('counts image occlusion details without content', () => {
    expect(stats.notes.skippedError).toBe(0);
    expect(stats.notes.errors).toBe(0);
    expect(bundle.unsupported).toMatchObject({ 'anki.ioTextLabels': 1 });
    expect(stats.logs.ofSkippedNotes).toBe(0);
  });
});
