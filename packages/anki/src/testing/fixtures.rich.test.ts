import { beforeAll, describe, expect, it } from 'vitest';
import { readAnkiPackage, type AnkiCollection } from '../index.js';
import {
  buildRichFixtures,
  DECK,
  MISSING_MEDIA,
  NOTE,
  NT,
  RICH_MEDIA,
  RICH_SPECS,
  RICH_VARIANTS,
  type RichVariantName,
} from './fixtures.rich.js';

let packages: Record<RichVariantName, Uint8Array>;
beforeAll(async () => {
  packages = await buildRichFixtures();
});

const SCHEMA: Record<RichVariantName, 'legacy' | 'v18'> = {
  'colpkg-rich-anki2': 'legacy',
  'colpkg-rich-anki21b': 'v18',
};

describe.each(RICH_VARIANTS)('%s', (name) => {
  const withDefaultCards = name === 'colpkg-rich-anki2';
  let col: AnkiCollection;
  beforeAll(async () => {
    col = await readAnkiPackage(packages[name], { container: 'colpkg' });
  });

  const noteByRole = (id: number) => {
    const n = col.notes.find((x) => x.id === id);
    if (!n) throw new Error(`note ${id} missing`);
    return n;
  };
  const cardsOf = (noteId: number) =>
    col.cards.filter((c) => c.noteId === noteId).sort((a, b) => a.ord - b.ord);
  const revlogOf = (noteId: number) => {
    const ids = new Set(cardsOf(noteId).map((c) => c.id));
    return col.revlog.filter((r) => ids.has(r.cardId));
  };

  it('is read without error and has the expected totals', () => {
    expect(col.schema).toBe(SCHEMA[name]);
    expect(col.decks).toHaveLength(9);
    expect(col.notetypes).toHaveLength(7);
    expect(col.notes).toHaveLength(withDefaultCards ? 37 : 36);
    expect(col.cards).toHaveLength(withDefaultCards ? 46 : 45);
    expect(col.revlog).toHaveLength(38);
    expect(col.media.names()).toHaveLength(Object.keys(RICH_MEDIA).length);
    const spec = RICH_SPECS[name];
    expect(col.notes).toHaveLength(spec.notes.length);
    expect(col.cards).toHaveLength(spec.cards.length);
  });

  it('keeps German notetype names and structure', () => {
    const byId = new Map(col.notetypes.map((n) => [n.id, n]));
    expect(byId.get(NT.basic)?.name).toBe('Einfach');
    expect(byId.get(NT.optionalReverse)?.templates).toHaveLength(2);
    expect(byId.get(NT.optionalReverse)?.templates[1]?.questionFormat).toContain(
      '{{#Umgekehrt hinzufügen}}',
    );
    expect(byId.get(NT.typing)?.templates[0]?.questionFormat).toContain('{{type:Rückseite}}');
    expect(byId.get(NT.cloze)?.kind).toBe('cloze');
    expect(byId.get(NT.threeTemplates)?.templates).toHaveLength(3);
    expect(col.notetypes.filter((n) => n.isImageOcclusion).map((n) => n.id)).toEqual([
      NT.occlusion,
    ]);
    const addon = byId.get(NT.occlusionAddon);
    expect(addon?.kind).toBe('standard');
    expect(addon?.fields.map((f) => f.name)).toEqual(
      expect.arrayContaining(['ID (hidden)', 'Question Mask', 'Original Mask']),
    );
  });

  it('builds the deck hierarchy including filtered, empty and orphaned decks', () => {
    const byId = new Map(col.decks.map((d) => [d.id, d]));
    expect(byId.get(DECK.organelles)?.path).toEqual(['Biologie', 'Zelle', 'Organellen']);
    expect(byId.get(DECK.latin)?.parentId).toBe(DECK.languages);
    expect(byId.get(DECK.orphan)?.path).toEqual(['Prüfung', 'Woche 1']);
    expect(byId.get(DECK.orphan)?.parentId).toBeNull();
    expect(col.decks.filter((d) => d.isFiltered).map((d) => d.id)).toEqual([DECK.filtered]);
    const used = new Set(col.cards.map((c) => c.deckId));
    expect(used.has(DECK.empty)).toBe(false);
    expect(used.has(DECK.default)).toBe(withDefaultCards);
  });

  it('covers the HTML features', () => {
    const [sub, styles, math] = [NOTE.htmlSubSup, NOTE.htmlStyles, NOTE.mathAndEntities].map((id) =>
      noteByRole(id).fields.join('\n'),
    );
    expect(sub).toContain('H<sub>2</sub>O');
    expect(sub).toContain('Na<sup>+</sup>');
    expect(styles).toContain('style="color:#ff0000"');
    expect(styles).toContain('<font color="blue">');
    expect(styles).toContain('<u>unterstrichen</u>');
    expect(styles).toContain('<table>');
    expect(styles).toContain('javascript:alert(1)');
    expect(math).toContain('\\(E=mc^2\\)');
    expect(math).toContain('\\[x^2 + y^2\\]');
    expect(math).toContain('&nbsp;');
    expect(math).toContain('<script>');
    expect(math).toContain('&lt;c&gt;');
  });

  it('covers media cases: sound, missing file, same image twice, SVG, encoded name', () => {
    const names = new Set(col.media.names());
    const media = noteByRole(NOTE.mediaCases).fields.join('\n');
    expect(media).toContain('src="zelle.png"');
    expect(media).toContain('src="zelle-kopie.png"');
    expect(media).toContain('src="mitose%20bild.png"');
    expect(names.has('mitose bild.png')).toBe(true);
    expect(media).toContain(`src="${MISSING_MEDIA}"`);
    expect(names.has(MISSING_MEDIA)).toBe(false);
    expect(Array.from(col.media.get('zelle.png') ?? [])).toEqual(
      Array.from(col.media.get('zelle-kopie.png') ?? [0]),
    );
    expect(col.media.get('zelle.png')).toEqual(RICH_MEDIA['zelle.png']);
    const sound = noteByRole(NOTE.soundAndSvg).fields.join('\n');
    expect(sound).toContain('[sound:aussprache.mp3]');
    expect(sound).toContain('src="schema.svg"');
    expect(new TextDecoder().decode(col.media.get('schema.svg') ?? new Uint8Array())).toContain(
      '<svg',
    );
    // Unused media stays in the package, the mapping decides to count it.
    expect(names.has('unbenutzt.png')).toBe(true);
  });

  it('reads real, decodable PNG bytes', () => {
    const png = col.media.get('raster.png') ?? new Uint8Array();
    expect(Array.from(png.subarray(0, 8))).toEqual([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
    expect([view.getUint32(16), view.getUint32(20)]).toEqual([200, 100]);
  });

  it('creates card sets per notetype structure', () => {
    expect(cardsOf(NOTE.optionalWith).map((c) => c.ord)).toEqual([0, 1]);
    expect(cardsOf(NOTE.optionalWithout).map((c) => c.ord)).toEqual([0]);
    expect(noteByRole(NOTE.optionalWithout).fields[2]).toBe('');
    expect(cardsOf(NOTE.typing)).toHaveLength(1);
    expect(cardsOf(NOTE.threeTemplates).map((c) => c.ord)).toEqual([0, 1, 2]);
    expect(cardsOf(NOTE.threeTemplatesNoExample).map((c) => c.ord)).toEqual([0, 1]);
  });

  it('has an empty cloze card', () => {
    const note = noteByRole(NOTE.clozeEmptyCard);
    expect(note.fields[0]).not.toContain('{{c3::');
    expect(cardsOf(NOTE.clozeEmptyCard).map((c) => c.ord)).toEqual([0, 2]);
    expect(noteByRole(NOTE.clozeHint).fields[0]).toContain('{{c1::Chloroplast::Organell}}');
  });

  it('has native image occlusion with every shape, oi, angle, text and pixel coordinates', () => {
    const all = noteByRole(NOTE.ioAll).fields[0] ?? '';
    for (const part of [
      ':rect:',
      ':ellipse:',
      ':polygon:points=',
      ':text:text=',
      ':angle=833',
      ':oi=1',
    ]) {
      expect(all).toContain(part);
    }
    expect(cardsOf(NOTE.ioAll).map((c) => c.ord)).toEqual([0, 1, 2]);
    expect(noteByRole(NOTE.ioPixels).fields[0]).toContain('left=40:top=20:width=60:height=30');
    expect(cardsOf(NOTE.ioPixels)).toHaveLength(1);
    const rest = noteByRole(NOTE.ioShowRest).fields[0] ?? '';
    expect(rest).not.toContain('oi=1');
    expect(cardsOf(NOTE.ioShowRest)).toHaveLength(2);
    const io = col.notes.filter((n) => n.notetypeId === NT.occlusion);
    expect(io).toHaveLength(3);
  });

  it('has add-on image occlusion groups with SVG masks', () => {
    const addon = col.notes.filter((n) => n.notetypeId === NT.occlusionAddon);
    expect(addon).toHaveLength(7);
    const ids = addon.map((n) => n.fields[0] ?? '');
    const groups = new Map<string, string[]>();
    for (const id of ids) {
      const m = /^(.+)-(ao|oa)-(\d+)$/.exec(id);
      expect(m).not.toBeNull();
      groups.set(`${m?.[1]}-${m?.[2]}`, [
        ...(groups.get(`${m?.[1]}-${m?.[2]}`) ?? []),
        m?.[3] ?? '',
      ]);
    }
    expect([...groups.values()].map((g) => g.length).sort()).toEqual([2, 2, 3]);
    expect(addon[0]?.fields[10]).toContain('gehirn-ao-O.svg');
    const svg = new TextDecoder().decode(col.media.get('gehirn-O.svg') ?? new Uint8Array());
    for (const tag of ['<rect', '<ellipse', '<polygon', '<g ', 'translate(', 'matrix(']) {
      expect(svg).toContain(tag);
    }
    // Tags differ inside a group, the mapping has to merge them.
    expect(noteByRole(NOTE.ioAddonA2).tags).toEqual(['gehirn', 'lappen']);
  });

  it('has the review history of every kind', () => {
    const count = (f: (r: AnkiCollection['revlog'][number]) => boolean) =>
      col.revlog.filter(f).length;
    expect([0, 1, 2, 3, 4, 5].map((t) => count((r) => r.type === t))).toEqual([16, 15, 1, 3, 2, 1]);
    expect(count((r) => r.type === 3 && r.factor === 0)).toBe(2);
    expect(count((r) => r.type === 3 && r.factor !== 0)).toBe(1);
    // "Forget": manual entry, ease 0, interval 0, card reset to new.
    expect(count((r) => r.type === 4 && r.ease === 0 && r.interval === 0)).toBe(1);
    expect(revlogOf(NOTE.forgotten).map((r) => r.type)).toEqual([0, 1, 4]);
    expect(cardsOf(NOTE.forgotten)[0]?.type).toBe(0);
    expect(revlogOf(NOTE.relearning).map((r) => r.type)).toEqual([0, 1, 1, 2]);
    expect(count((r) => r.type === 5 && r.ease === 0)).toBe(1);
    const ids = col.revlog.map((r) => r.id);
    expect(ids).toEqual([...ids].sort((a, b) => a - b));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('has a card with state but no review log', () => {
    const logged = new Set(col.revlog.map((r) => r.cardId));
    const stateOnly = col.cards.filter((c) => c.type !== 0 && !logged.has(c.id));
    expect(stateOnly.map((c) => c.noteId)).toEqual([NOTE.stateWithoutLog]);
    expect(stateOnly[0]?.interval).toBeGreaterThan(0);
  });

  it('has suspended, buried, flagged and marked cards', () => {
    expect(
      col.cards
        .filter((c) => c.queue === -1)
        .map((c) => c.noteId)
        .sort(),
    ).toEqual([NOTE.suspended, NOTE.leech].sort());
    expect(col.cards.filter((c) => c.queue === -2).map((c) => c.noteId)).toEqual([
      NOTE.buriedScheduler,
    ]);
    expect(col.cards.filter((c) => c.queue === -3).map((c) => c.noteId)).toEqual([NOTE.buriedUser]);
    expect(col.cards.filter((c) => c.flags !== 0).map((c) => [c.noteId, c.flags])).toEqual([
      [NOTE.flagged, 3],
    ]);
    expect(noteByRole(NOTE.flagged).tags).toEqual(['marked']);
    expect(noteByRole(NOTE.leech).tags).toEqual(['leech']);
    expect(cardsOf(NOTE.leech)[0]?.lapses).toBe(8);
  });

  it('has filtered-deck cards with their original deck', () => {
    const filtered = col.cards.filter((c) => c.deckId === DECK.filtered);
    expect(filtered.map((c) => c.noteId).sort()).toEqual(
      [NOTE.filteredResched, NOTE.filteredPreview].sort(),
    );
    expect(filtered.every((c) => c.originalDeckId === DECK.cell && c.originalDue > 0)).toBe(true);
    expect(filtered.filter((c) => c.queue === 4)).toHaveLength(1);
    expect(col.cards.filter((c) => c.originalDeckId === 0).length).toBe(col.cards.length - 2);
  });
});
