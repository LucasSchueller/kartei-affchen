import { LEECH_LAPSES, MARKED_FLAG, REVIEW_NEEDED_FLAG, type Card, type Note } from '@kartei/core';
import { initialSchedule } from '@kartei/scheduler';
import { describe, expect, it } from 'vitest';
import { findSnippet, matchCard, parseQuery, searchText, type SearchContext } from './index.js';

const stamps = {
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  deletedAt: null,
};

function note(over: Partial<Note> = {}): Note {
  return {
    id: 'n1',
    deckId: 'herz',
    type: 'basic',
    typeVersion: 1,
    fields: { front: 'Was ist Orthopnoe?', back: 'Atemnot im Liegen' },
    tags: ['Kardio::ACS'],
    tier: 'kern',
    sources: [{ sourceId: 'ns' }],
    ...stamps,
    ...over,
  };
}

function card(over: Partial<Card> = {}): Card {
  return {
    id: 'c1',
    noteId: 'n1',
    ordinal: 0,
    position: 'a0',
    schedule: initialSchedule(),
    suspended: false,
    ...stamps,
    ...over,
  };
}

it('finds words that are partly highlighted', () => {
  expect(searchText(note({ fields: { front: ':rot[A]temweg', back: '' } }))).toContain('atemweg');
});

const ctx: SearchContext = {
  now: '2026-12-10T12:00:00.000Z',
  day: { timezone: 'Europe/Berlin', dayStartHour: 4 },
  decks: new Map([
    ['innere', { name: 'Innere Medizin', parentId: null }],
    ['herz', { name: 'Herz', parentId: 'innere' }],
  ]),
  sources: new Map([['ns', { short: 'NS' }]]),
};

function matches(q: string, c: Card = card(), n: Note = note()): boolean {
  return matchCard(parseQuery(q), { card: c, note: n, text: searchText(n) }, ctx);
}

const due = (at: string, status: 'review' | 'learning' = 'review'): Card =>
  card({
    schedule: { ...initialSchedule(), state: status === 'review' ? 2 : 1, status, due: at },
  });

describe('free text', () => {
  it('needs all words, ignores case, and supports phrases and negation', () => {
    expect(matches('orthopnoe ATEMNOT')).toBe(true);
    expect(matches('orthopnoe husten')).toBe(false);
    expect(matches('"Atemnot im Liegen"')).toBe(true);
    expect(matches('"Liegen im Atemnot"')).toBe(false);
    expect(matches('-husten')).toBe(true);
    expect(matches('-orthopnoe')).toBe(false);
    expect(matches('-"im liegen"')).toBe(false);
  });

  it('keeps tag paths and numbers with colons as text', () => {
    expect(parseQuery('12:30 Kardio::ACS').problems).toEqual([]);
    expect(matches('Kardio::ACS')).toBe(true);
  });

  it('does not find media ids', () => {
    const n = note({ fields: { front: '![x](media:0190aaaa-0000-7000-8000-000000000abc)' } });
    expect(matches('abc', card(), n)).toBe(false);
  });
});

describe('texts of a picture', () => {
  const n = note({
    type: 'image-occlusion',
    fields: { mode: 'explore', masks: [{ id: 'abcdef', shape: 'rect', answer: 'Boden\nfeucht?' }] },
  });
  const texts = [
    '# **Welke** Blätter',
    '- Boden\n- feucht?',
    'Der alte Topf ohne Loch, das Wasser steht unten',
  ];

  it('looks only through the texts the card type names', () => {
    expect(searchText(n, texts)).toContain('boden feucht?');
    expect(searchText(n, texts)).not.toMatch(/rect|explore|abcdef/);
  });

  it('finds a phrase across a line break and across bold text', () => {
    expect(searchText(n, texts)).toContain('welke blätter');
  });

  it('shows the place that was found, unless the title has it', () => {
    const find = (q: string, title = 'Welke Blätter') =>
      findSnippet(parseQuery(q), n, title, texts);
    expect(find('FEUCHT')).toEqual({ before: 'Boden ', match: 'feucht', after: '?' });
    expect(find('welke wasser')).toEqual({
      before: '…alte Topf ohne Loch, das ',
      match: 'Wasser',
      after: ' steht unten',
    });
    expect(find('welke')).toBeUndefined();
    expect(find('-wasser')).toBeUndefined();
    expect(find('ebene:kern')).toBeUndefined();
  });

  it('shortens long texts at a space', () => {
    const long = `Anfang ${'wort '.repeat(40)}`.trim();
    const hit = findSnippet(parseQuery('anfang'), n, '', [long]);
    expect(hit?.after).toMatch(/ wort…$/);
    expect((hit?.after ?? '').length).toBeLessThanOrEqual(82);
  });
});

describe('filters', () => {
  it('matches tags including sub-tags only', () => {
    expect(matches('tag:kardio')).toBe(true);
    expect(matches('tag:Kardio::ACS')).toBe(true);
    expect(matches('tag:Kard')).toBe(false);
    expect(matches('-tag:Kardio')).toBe(false);
  });

  it('matches tier, type aliases and unknown type ids', () => {
    expect(matches('ebene:kern')).toBe(true);
    expect(matches('ebene:vertiefung')).toBe(false);
    expect(matches('typ:Basis')).toBe(true);
    expect(matches('typ:bildverdeckung')).toBe(false);
    expect(matches('typ:future-type', card(), note({ type: 'future-type' }))).toBe(true);
  });

  it('matches a deck with its sub-decks, by name or path, and the source', () => {
    expect(matches('stapel:"Innere Medizin"')).toBe(true);
    expect(matches('stapel:herz')).toBe(true);
    expect(matches('stapel:"innere medizin::herz"')).toBe(true);
    expect(matches('stapel:Innere')).toBe(false);
    expect(matches('quelle:ns')).toBe(true);
    expect(matches('quelle:LPN')).toBe(false);
  });

  it('uses the study day for fällig:heute', () => {
    // 2026-12-11 03:00 Berlin still belongs to the study day of the 10th
    expect(matches('fällig:heute', due('2026-12-11T02:00:00.000Z'))).toBe(true);
    expect(matches('faellig:heute', due('2026-12-11T03:00:00.000Z'))).toBe(false);
    expect(matches('fällig:heute', due('2026-12-01T10:00:00.000Z'))).toBe(true);
    expect(matches('fällig:heute')).toBe(false);
    expect(matches('fällig:heute', { ...due('2026-12-01T10:00:00.000Z'), suspended: true })).toBe(
      false,
    );
  });

  it('matches the states', () => {
    expect(matches('ist:neu')).toBe(true);
    expect(matches('ist:lernen', due('2026-12-10T10:00:00.000Z', 'learning'))).toBe(true);
    expect(matches('ist:wiederholung', due('2026-12-10T10:00:00.000Z'))).toBe(true);
    expect(matches('ist:ausgesetzt', card({ suspended: true }))).toBe(true);
    expect(matches('ist:zurückgestellt', card({ buriedUntil: '2026-12-11T03:00:00.000Z' }))).toBe(
      true,
    );
    expect(matches('ist:zurückgestellt', card({ buriedUntil: '2026-12-10T03:00:00.000Z' }))).toBe(
      false,
    );
    const lapses = (n: number): Card => card({ schedule: { ...initialSchedule(), lapses: n } });
    expect(matches('ist:problemkarte', lapses(LEECH_LAPSES))).toBe(true);
    expect(matches('ist:problemkarte', lapses(LEECH_LAPSES - 1))).toBe(false);
    expect(matches('ist:prüfen', card({ flags: [REVIEW_NEEDED_FLAG] }))).toBe(true);
    expect(matches('ist:prüfen')).toBe(false);
    expect(matches('ist:markiert', card({ flags: [MARKED_FLAG] }))).toBe(true);
    expect(matches('ist:markiert', card({ flags: ['anki:green'] }))).toBe(true);
    expect(matches('ist:markiert', card({ flags: [REVIEW_NEEDED_FLAG] }))).toBe(false);
    expect(matches('ist:prüfen', card({ flags: [MARKED_FLAG] }))).toBe(false);
  });
});

describe('problems', () => {
  it('reports broken tokens and ignores them', () => {
    const q = parseQuery('foo:bar tag: ebene:x ist:y fällig:morgen "offen');
    expect(q.problems.map((p) => [p.token, p.reason])).toEqual([
      ['foo:bar', 'unknownKey'],
      ['tag:', 'emptyValue'],
      ['ebene:x', 'unknownTier'],
      ['ist:y', 'unknownState'],
      ['fällig:morgen', 'unknownDue'],
      ['"offen', 'unterminatedQuote'],
    ]);
    expect(q.terms).toEqual([{ negated: false, kind: 'text', value: 'offen' }]);
  });
});
