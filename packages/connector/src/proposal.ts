import { generateCardsChecked, parseFields, type CardTypeRegistry } from '@kartei/card-types';
import { IdSchema, SourceRefSchema, TierSchema, type Deck, type Id } from '@kartei/core';
import { z } from 'zod';
import { deckPaths } from './decks.js';
import { toFields, type ProposeInput } from './input.js';

export const ProposalNoteSchema = z.object({
  /** Fixed when the proposal is made, so accepting twice cannot create the note twice. */
  id: IdSchema,
  type: z.string().min(1),
  typeVersion: z.number().int().nonnegative(),
  fields: z.record(z.string(), z.unknown()),
  tags: z.array(z.string()),
  tier: TierSchema,
  extra: z.string().optional(),
  /** Point to `sources` of the payload. */
  sources: z.array(SourceRefSchema).optional(),
});
export type ProposalNote = z.infer<typeof ProposalNoteSchema>;

export const ProposalDeckSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('existing'), id: IdSchema, name: z.string() }),
  z.object({
    kind: z.literal('new'),
    id: IdSchema,
    name: z.string().min(1),
    parentId: IdSchema.nullable(),
  }),
]);
export type ProposalDeck = z.infer<typeof ProposalDeckSchema>;

export const ProposalSourceSchema = z.object({
  /** Fixed like the ids of the notes. */
  id: IdSchema,
  short: z.string().min(1),
  title: z.string(),
  edition: z.string().optional(),
  year: z.number().int().optional(),
  url: z.string().optional(),
});
export type ProposalSource = z.infer<typeof ProposalSourceSchema>;

/** Content of `connector_proposal.payload` (ADR 0029). */
export const ProposalPayloadSchema = z.object({
  version: z.literal(1),
  /** `null`: the user picks a deck when accepting. */
  deck: ProposalDeckSchema.nullable(),
  notes: z.array(ProposalNoteSchema).min(1),
  /** Works the notes cite. Missing in proposals from before 0.7.0. */
  sources: z.array(ProposalSourceSchema).optional(),
});
export type ProposalPayload = z.infer<typeof ProposalPayloadSchema>;

export type BuildResult =
  | { ok: true; title: string; payload: ProposalPayload; cardCount: number }
  /** Problems in English for the model, one per line. */
  | { ok: false; problems: string[] };

const sameName = (a: string, b: string): boolean =>
  a.normalize('NFC').trim().toLowerCase() === b.normalize('NFC').trim().toLowerCase();

/** Live deck with this name directly below `parentId`. */
export function findSibling(
  decks: readonly Deck[],
  parentId: Id | null,
  name: string,
): Deck | undefined {
  return decks.find((d) => !d.archived && d.parentId === parentId && sameName(d.name, name));
}

function resolveDeck(
  input: ProposeInput,
  decks: readonly Deck[],
  newId: () => Id,
): ProposalDeck | null | string {
  const byId = new Map(decks.map((d) => [d.id, d]));
  if (input.deck_id !== undefined && input.new_deck_name !== undefined) {
    return 'Use either deck_id or new_deck_name, not both.';
  }
  if (input.deck_id !== undefined) {
    if (!byId.has(input.deck_id)) return 'deck_id: no such deck. Call list_decks for valid ids.';
    return {
      kind: 'existing',
      id: input.deck_id,
      name: deckPaths(decks).get(input.deck_id) ?? '',
    };
  }
  if (input.new_deck_name === undefined) {
    return input.parent_deck_id === undefined ? null : 'parent_deck_id needs new_deck_name.';
  }
  const parentId = input.parent_deck_id ?? null;
  if (parentId !== null && !byId.has(parentId)) {
    return 'parent_deck_id: no such deck. Call list_decks for valid ids.';
  }
  const existing = findSibling(decks, parentId, input.new_deck_name);
  if (existing) {
    return {
      kind: 'existing',
      id: existing.id,
      name: deckPaths(decks).get(existing.id) ?? existing.name,
    };
  }
  return { kind: 'new', id: newId(), name: input.new_deck_name, parentId };
}

/** Checks every card with its own card type and builds the stored proposal. */
export function buildProposal(
  input: ProposeInput,
  o: { registry: CardTypeRegistry; decks: readonly Deck[]; newId: () => Id },
): BuildResult {
  const problems: string[] = [];
  const deck = resolveDeck(input, o.decks, o.newId);
  if (typeof deck === 'string') problems.push(deck);

  const sources = new Map<string, ProposalSource>();
  for (const source of input.sources ?? []) {
    if (sources.has(source.short)) problems.push(`sources: "${source.short}" is listed twice`);
    sources.set(source.short, { id: o.newId(), ...source });
  }

  const notes: ProposalNote[] = [];
  let cardCount = 0;
  input.cards.forEach((card, i) => {
    const where = `cards[${String(i)}] (${card.type})`;
    const def = o.registry.get(card.type);
    if (!def) {
      problems.push(`${where}: unknown card type`);
      return;
    }
    const refs = (card.sources ?? []).flatMap(({ source, ...place }) => {
      const found = sources.get(source);
      if (found) return [{ sourceId: found.id, ...place }];
      problems.push(`${where}: sources: "${source}" is not in the top-level sources`);
      return [];
    });
    const fields = parseFields(def, toFields(card), def.version);
    const issues = def.validate(fields);
    for (const issue of issues) {
      // The last part of the message key says it well enough for a model, e.g. `noCloze`.
      problems.push(`${where}: ${issue.path}: ${issue.messageKey.split('.').at(-1) ?? 'invalid'}`);
    }
    if (issues.length > 0) return;
    const specs = generateCardsChecked(def, fields);
    if (specs.length === 0) {
      problems.push(`${where}: would not create any card`);
      return;
    }
    cardCount += specs.length;
    notes.push({
      id: o.newId(),
      type: def.id,
      typeVersion: def.version,
      fields: fields as Record<string, unknown>,
      tags: [...new Set(card.tags ?? [])],
      tier: card.tier ?? 'kern',
      ...(card.extra ? { extra: card.extra } : {}),
      ...(refs.length > 0 ? { sources: refs } : {}),
    });
  });
  if (problems.length > 0 || typeof deck === 'string') return { ok: false, problems };
  const cited = new Set(notes.flatMap((n) => n.sources ?? []).map((ref) => ref.sourceId));
  const used = [...sources.values()].filter((s) => cited.has(s.id));
  const payload: ProposalPayload = {
    version: 1,
    deck,
    notes,
    ...(used.length > 0 ? { sources: used } : {}),
  };
  return { ok: true, title: input.title, payload, cardCount };
}
