import { builtinCardTypes, createRegistry } from '@kartei/card-types';
import { newId, type Deck } from '@kartei/core';
import { createMemoryStore } from '@kartei/core/testing';
import { describe, expect, it } from 'vitest';
import {
  acceptProposal,
  buildProposal,
  clip,
  deckPaths,
  noteText,
  PROPOSABLE_TYPES,
  ProposalPayloadSchema,
  ProposeInputSchema,
  studyOverview,
  subtreeIds,
  weakest,
  type CardInput,
  type LogRow,
  type ProposalPayload,
} from './index.js';

const registry = createRegistry(builtinCardTypes());
const T = '2026-12-01T10:00:00.000Z';
const deck = (name: string, parentId: string | null = null): Deck => ({
  id: newId(),
  parentId,
  name,
  position: 'a0',
  presetId: null,
  archived: false,
  createdAt: T,
  updatedAt: T,
  deletedAt: null,
});

const one: Record<CardInput['type'], CardInput> = {
  basic: { type: 'basic', front: 'Q', back: 'A' },
  cloze: { type: 'cloze', text: 'Water freezes at {{c1::0 °C}} and boils at {{c2::100 °C}}.' },
  choice: {
    type: 'choice',
    question: 'Q',
    options: [
      { text: 'a', correct: true },
      { text: 'b', correct: true, explanation: 'why' },
      { text: 'c', correct: false },
    ],
  },
  'free-text': { type: 'free-text', prompt: 'Q', answer: 'A', keywords: ['k'] },
  explain: { type: 'explain', prompt: 'Q', answer: 'A' },
  sequence: { type: 'sequence', prompt: 'Q', steps: ['1', '2', '3'] },
  flow: {
    type: 'flow',
    prompt: 'Q',
    boxes: [
      { text: '1', given: true, next: [{ box: 2, label: 'yes' }, { box: 3 }] },
      { text: '2', color: '#2F855A' },
      { text: '3', next: [] },
    ],
  },
  table: { type: 'table', title: 'T', rows: [{ label: 'l', value: 'v' }] },
  mnemonic: { type: 'mnemonic', word: 'AB', prompt: 'P', letters: [{ letter: 'A', meaning: 'x' }] },
  match: {
    type: 'match',
    prompt: 'Q',
    pairs: [
      { left: 'a', right: '1' },
      { left: 'b', right: '2' },
    ],
  },
};

const build = (input: object, decks: readonly Deck[] = []) =>
  buildProposal(ProposeInputSchema.parse(input), { registry, decks, newId });

function payloadOf(input: object, decks: readonly Deck[] = []): ProposalPayload {
  const built = build(input, decks);
  if (!built.ok) throw new Error(built.problems.join('\n'));
  return built.payload;
}

describe('proposals', () => {
  it('covers every built-in card type except those that need an image', () => {
    const missing = builtinCardTypes()
      .map((d) => d.id)
      .filter((id) => !(PROPOSABLE_TYPES as readonly string[]).includes(id));
    expect(missing).toEqual(['image-occlusion']);
  });

  it('builds a valid note for every card type', () => {
    const built = build({ title: 'All', cards: Object.values(one) });
    if (!built.ok) throw new Error(built.problems.join('\n'));
    expect(ProposalPayloadSchema.parse(built.payload)).toEqual(built.payload);
    expect(built.payload.notes.map((n) => n.type)).toEqual(Object.keys(one));
    expect(built.payload.deck).toBeNull();
    // Two gaps make two cards.
    expect(built.cardCount).toBe(11);
    expect(built.payload.notes[2]?.fields['kind']).toBe('multiple');
  });

  it('names every wrong card and builds nothing', () => {
    const built = build({
      title: 'T',
      cards: [
        one.basic,
        { type: 'cloze', text: 'no gap' },
        {
          type: 'choice',
          question: 'Q',
          options: [
            { text: 'a', correct: false },
            { text: 'b', correct: false },
          ],
        },
      ],
    });
    expect(built).toEqual({
      ok: false,
      problems: ['cards[1] (cloze): text: noCloze', 'cards[2] (choice): options: noCorrect'],
    });
  });

  const BIO = { short: 'BIO', title: 'Biology', url: 'https://example.org/bio.pdf' };

  it('links citations to the works of the proposal and reports unknown ones', () => {
    const cite = (source: string) => ({
      ...one.basic,
      extra: 'More',
      sources: [{ source, page: '7' }],
    });
    const sources = [BIO, { short: 'UNUSED', title: 'x' }];
    const payload = payloadOf({ title: 'T', sources, cards: [cite('BIO'), one.basic] });
    expect(payload.sources).toEqual([{ ...BIO, id: expect.any(String) as string }]);
    expect(payload.notes[0]).toMatchObject({
      extra: 'More',
      sources: [{ sourceId: payload.sources![0]!.id, page: '7' }],
    });
    expect(payload.notes[1]).not.toHaveProperty('sources');
    expect(ProposalPayloadSchema.parse(payload)).toEqual(payload);
    expect(build({ title: 'T', sources: [BIO, BIO], cards: [cite('NOPE')] })).toEqual({
      ok: false,
      problems: [
        'sources: "BIO" is listed twice',
        'cards[0] (basic): sources: "NOPE" is not in the top-level sources',
      ],
    });
    for (const bad of [
      { ...BIO, short: 'B IO' },
      { ...BIO, url: 'javascript:alert(1)' },
    ]) {
      const input = { title: 'T', sources: [bad], cards: [one.basic] };
      expect(ProposeInputSchema.safeParse(input).success).toBe(false);
    }
  });

  it('takes over the places of an original', () => {
    const at = { x: 0, y: 0, w: 100, h: 40 };
    const payload = payloadOf({
      title: 'T',
      cards: [
        {
          type: 'flow',
          prompt: 'Q',
          original: { w: 400, h: 300, text_size: 20, line_width: 2 },
          boxes: [
            { text: '1', kind: 'decision', at, next: [{ box: 2, via: [], label_at: [50, 80] }] },
            { text: '2', at, border_color: '#000000' },
          ],
        },
      ],
    });
    expect(payload.notes[0]!.fields).toEqual({
      prompt: 'Q',
      original: { w: 400, h: 300, textSize: 20, lineWidth: 2 },
      boxes: [
        {
          id: 'b1',
          text: '1',
          kind: 'decision',
          at,
          next: [{ to: 'b2', via: [], labelAt: [50, 80] }],
        },
        { id: 'b2', text: '2', at, border: '#000000' },
      ],
    });
    const boxes = [{ text: '1', at }, { text: '2' }];
    const original = { w: 400, h: 300 };
    expect(build({ title: 'T', cards: [{ type: 'flow', prompt: 'Q', original, boxes }] })).toEqual({
      ok: false,
      problems: ['cards[0] (flow): boxes.1.at: placeMissing'],
    });
  });

  it('names a way of a flow chart that leads nowhere', () => {
    const boxes = [{ text: '1', next: [{ box: 9 }] }, { text: '2' }];
    expect(build({ title: 'T', cards: [{ type: 'flow', prompt: 'Q', boxes }] })).toEqual({
      ok: false,
      problems: ['cards[0] (flow): boxes.0.next: targetInvalid'],
    });
  });

  it('refuses unknown decks, contradictory targets and unknown fields', () => {
    const cards = [one.basic];
    expect(build({ title: 'T', deck_id: newId(), cards }).ok).toBe(false);
    expect(build({ title: 'T', parent_deck_id: newId(), cards }).ok).toBe(false);
    const d = deck('Bio');
    expect(build({ title: 'T', deck_id: d.id, new_deck_name: 'x', cards }, [d]).ok).toBe(false);
    expect(ProposeInputSchema.safeParse({ title: 'T', cards, userId: newId() }).success).toBe(
      false,
    );
  });

  it('uses an existing deck of the same name instead of a second one', () => {
    const bio = deck('Bio');
    const cells = deck('Cells', bio.id);
    const input = { title: 'T', parent_deck_id: bio.id, cards: [one.basic] };
    expect(payloadOf({ ...input, new_deck_name: 'cells' }, [bio, cells]).deck).toEqual({
      kind: 'existing',
      id: cells.id,
      name: 'Bio / Cells',
    });
    expect(payloadOf({ ...input, new_deck_name: 'Genes' }, [bio, cells]).deck).toMatchObject({
      kind: 'new',
      name: 'Genes',
      parentId: bio.id,
    });
  });
});

describe('accepting', () => {
  const store = () => createMemoryStore();

  it('adds only the chosen notes, new and unlearned, and nothing twice', async () => {
    const s = store();
    const payload = payloadOf({ title: 'T', new_deck_name: 'New', cards: [one.basic, one.cloze] });
    const [first] = payload.notes;
    const noteIds = new Set([first!.id]);
    const res = await acceptProposal(s, registry, payload, { target: 'new', noteIds });
    expect(res).toEqual({ deckId: payload.deck!.id, added: 1, skipped: 0, deleted: 0 });
    const again = await acceptProposal(s, registry, payload, {
      target: 'new',
      noteIds: new Set(payload.notes.map((n) => n.id)),
    });
    expect(again.added).toBe(2);
    const notes = await s.notes.listByDecks([res.deckId!]);
    expect(notes).toHaveLength(2);
    const cards = await s.cards.listByNotes(notes.map((n) => n.id));
    expect(cards).toHaveLength(3);
    expect(cards.every((c) => c.schedule.state === 0)).toBe(true);
    expect(await s.decks.list()).toHaveLength(1);
  });

  it('creates a cited work once, uses a known one and never doubles an abbreviation', async () => {
    const s = store();
    const cards = [1, 2].map(() => ({ ...one.basic, sources: [{ source: 'BIO', page: '7' }] }));
    const propose = (title: string) =>
      payloadOf({ title: 'T', new_deck_name: 'N', sources: [{ short: 'BIO', title }], cards });
    const accept = async (p: ProposalPayload) => {
      const noteIds = new Set(p.notes.map((n) => n.id));
      await acceptProposal(s, registry, p, { target: 'new', noteIds });
      return Promise.all(p.notes.map(async (n) => (await s.notes.get(n.id))!.sources));
    };
    const first = await accept(propose('Biology'));
    const [bio] = await s.sources.list();
    expect(bio).toMatchObject({ short: 'BIO', title: 'Biology' });
    const ref = { sourceId: bio!.id, page: '7' };
    expect(first).toEqual([[ref], [ref]]);
    // The same work again, then another one that happens to have the same abbreviation.
    expect(await accept(propose('biology'))).toEqual([[ref], [ref]]);
    expect(await s.sources.list()).toHaveLength(1);
    await accept(propose('Biography'));
    expect((await s.sources.list()).map((x) => x.short).sort()).toEqual(['BIO', 'BIO-2']);
    // Known under its new abbreviation from now on, also in the texts.
    cards[0] = { ...cards[0]!, ...{ type: 'basic', front: 'Q', back: 'A [BIO 7]' } };
    const last = propose('Biography');
    await accept(last);
    expect(await s.sources.list()).toHaveLength(2);
    expect((await s.notes.get(last.notes[0]!.id))!.fields['back']).toBe('A [BIO-2 7]');
  });

  it('leaves existing notes and their learning state alone', async () => {
    const s = store();
    const payload = payloadOf({ title: 'T', new_deck_name: 'New', cards: [one.basic] });
    const noteIds = new Set(payload.notes.map((n) => n.id));
    const { deckId } = await acceptProposal(s, registry, payload, { target: 'new', noteIds });
    const [note] = await s.notes.listByDecks([deckId!]);
    const [card] = await s.cards.listByNotes([note!.id]);
    const learned = { ...card!.schedule, state: 2, stability: 30, reps: 4 };
    await s.cards.setSchedule(card!.id, learned);
    await s.notes.update(note!.id, { fields: { front: 'mine', back: 'A', reverse: false } }, [
      { ordinal: 1, key: 'fwd' },
    ]);
    await acceptProposal(s, registry, payload, { target: 'new', noteIds });
    expect((await s.notes.get(note!.id))?.fields['front']).toBe('mine');
    expect((await s.cards.get(card!.id))?.schedule).toEqual(learned);
  });

  it('shares a new deck between proposals and survives a deleted parent', async () => {
    const s = store();
    const parent = await s.decks.create({ parentId: null, name: 'P' });
    const input = { title: 'T', new_deck_name: 'N', parent_deck_id: parent.id, cards: [one.basic] };
    const a = payloadOf(input, [parent]);
    const b = payloadOf(input, [parent]);
    await s.decks.softDelete(parent.id);
    const all = (p: ProposalPayload) => ({
      target: 'new' as const,
      noteIds: new Set(p.notes.map((n) => n.id)),
    });
    const ra = await acceptProposal(s, registry, a, all(a));
    const rb = await acceptProposal(s, registry, b, all(b));
    expect(rb.deckId).toBe(ra.deckId);
    expect((await s.decks.get(ra.deckId!))?.parentId).toBeNull();
  });

  it('skips notes of a card type this app version does not know', async () => {
    const s = store();
    const d = await s.decks.create({ parentId: null, name: 'D' });
    const payload = payloadOf({ title: 'T', cards: [one.basic, one.basic] });
    payload.notes[0] = { ...payload.notes[0]!, type: 'from-the-future' };
    payload.notes[1] = { ...payload.notes[1]!, typeVersion: 99 };
    const res = await acceptProposal(s, registry, payload, {
      target: { deckId: d.id },
      noteIds: new Set(payload.notes.map((n) => n.id)),
    });
    expect(res).toMatchObject({ added: 0, skipped: 2 });
  });

  it('leaves notes deleted since an earlier attempt deleted and still adds the rest', async () => {
    const s = store();
    const payload = payloadOf({ title: 'T', new_deck_name: 'New', cards: [one.basic, one.cloze] });
    const [first, second] = payload.notes.map((n) => n.id);
    await acceptProposal(s, registry, payload, { target: 'new', noteIds: new Set([first!]) });
    await s.notes.softDelete(first!);
    const both = { target: 'new' as const, noteIds: new Set([first!, second!]) };
    expect(await acceptProposal(s, registry, payload, both)).toMatchObject({
      added: 1,
      deleted: 1,
    });
    expect(await s.notes.get(first!)).toBeUndefined();
    expect(await s.notes.get(second!)).toBeDefined();
  });

  it('makes a new deck if the first one was deleted, but none without notes to add', async () => {
    const s = store();
    const payload = payloadOf({ title: 'T', new_deck_name: 'New', cards: [one.basic, one.cloze] });
    const [first, second] = payload.notes.map((n) => n.id);
    const accept = (id: string) =>
      acceptProposal(s, registry, payload, { target: 'new', noteIds: new Set([id]) });
    const { deckId } = await accept(first!);
    await s.decks.softDelete(deckId!);
    expect(await accept(first!)).toEqual({ deckId: null, added: 0, skipped: 0, deleted: 1 });
    expect(await s.decks.list()).toHaveLength(0);
    const again = await accept(second!);
    expect(again.added).toBe(1);
    expect(again.deckId).not.toBe(deckId);
    expect(await s.decks.get(again.deckId!)).toMatchObject({ name: 'New' });
  });
});

describe('reading', () => {
  const ctx = { now: '2026-12-10T12:00:00.000Z', timezone: 'Europe/Berlin', dayStartHour: 4 };
  const log = (cardId: string, day: string, rating: 1 | 3, more: Partial<LogRow> = {}): LogRow => ({
    id: newId(),
    cardId,
    at: `${day}T10:00:00.000Z`,
    rating,
    kind: 'review',
    undoes: null,
    mode: 'scheduled',
    countedForFsrs: true,
    stateBefore: 2,
    ...more,
  });

  it('builds deck paths and subtrees', () => {
    const a = deck('A');
    const b = deck('B', a.id);
    const c = deck('C', b.id);
    const other = deck('X', newId());
    const decks = [c, other, b, a];
    expect(deckPaths(decks).get(c.id)).toBe('A / B / C');
    expect(deckPaths(decks).get(other.id)).toBe('X');
    expect(subtreeIds(decks, b.id)).toEqual(new Set([b.id, c.id]));
    expect(subtreeIds(decks, newId()).size).toBe(0);
  });

  it('shows text of a note once and clips it', () => {
    expect(
      noteText(registry, { type: 'basic', fields: { front: 'F', back: 'B', reverse: false } }),
    ).toEqual({ front: 'F', back: 'B' });
    expect(noteText(registry, { type: 'cloze', fields: { text: 'x {{c1::y}}' } })?.back).toBe('');
    expect(noteText(registry, { type: 'basic', fields: {} })).toBeNull();
    expect(noteText(registry, { type: 'nope', fields: {} })).toBeNull();
    expect([...clip('😀'.repeat(20), 10)]).toHaveLength(10);
  });

  it('ranks weak cards, ignoring undone answers and perfect cards', () => {
    const d = deck('D');
    const [bad, good, undone] = [newId(), newId(), newId()] as [string, string, string];
    const cards = [bad, good, undone].map((id) => ({
      id,
      deckId: d.id,
      tier: 'kern' as const,
      suspended: false,
    }));
    const days = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'];
    const slips = days.map((day) => log(undone, day, 1));
    const logs = [
      ...days.map((day, i) => log(bad, day, i < 3 ? 1 : 3)),
      ...days.map((day) => log(good, day, 3)),
      ...slips,
      ...slips.map((l) => log(undone, '2026-12-05', 1, { kind: 'undo', undoes: l.id })),
    ];
    const res = weakest({ cards, logs, states: [] }, ctx);
    expect(res).toEqual([{ cardId: bad, answers: 4, failed: 3, failRatePercent: 75, lapses: 0 }]);
  });

  it('summarises answers, retention, due cards and progress', () => {
    const d = deck('D');
    const ids = [newId(), newId(), newId()] as [string, string, string];
    const cards = ids.map((id) => ({
      id,
      deckId: d.id,
      tier: 'kern' as const,
      suspended: false,
    }));
    const states = [
      { cardId: ids[0], state: 2, stability: 40, lapses: 0, due: '2026-12-10T08:00:00.000Z' },
      { cardId: ids[1], state: 2, stability: 3, lapses: 1, due: '2027-01-10T08:00:00.000Z' },
    ];
    const logs = [
      ...Array.from({ length: 15 }, () => log(ids[0], '2026-12-08', 3)),
      ...Array.from({ length: 5 }, () => log(ids[1], '2026-12-10', 1)),
      log(newId(), '2026-12-10', 1),
    ];
    expect(studyOverview({ cards, logs, states }, [d], ctx)).toEqual({
      studyDay: '2026-12-10',
      answersToday: 5,
      answersLast7Days: 20,
      answersLast30Days: 20,
      retentionPercent: 75,
      dueToday: 1,
      cards: { new: 1, working: 1, consolidated: 1 },
      decks: [{ id: d.id, path: 'D', new: 1, working: 1, consolidated: 1 }],
    });
  });
});
