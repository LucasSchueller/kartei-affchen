import { TierSchema } from '@kartei/core';
import { z } from 'zod';

// What Claude sends to `propose_cards`. Flatter than the stored fields: no ids, no display options
// a model would have to guess. `toFields` turns it into the fields of the card type, whose own
// schema and `validate` then have the last word.

export const MAX_PROPOSAL_NOTES = 100;

const md = z.string().trim().min(1).max(5000);
const line = z.string().trim().min(1).max(500);

const common = {
  tags: z
    .array(z.string().trim().min(1).max(60))
    .max(10)
    .optional()
    .describe('Short tags, e.g. ["pharmacology"].'),
  tier: TierSchema.optional().describe(
    '"kern" (default) = must know, "vertiefung" = extra knowledge the learner can hide.',
  ),
};

const basic = z
  .strictObject({
    type: z.literal('basic'),
    front: md.describe('Question (Markdown).'),
    back: md.describe('Short answer (Markdown).'),
    reverse: z
      .boolean()
      .optional()
      .describe('Also ask back to front. Only if the back leads to exactly one front.'),
    ...common,
  })
  .describe('One question, one short answer.');

const cloze = z
  .strictObject({
    type: z.literal('cloze'),
    text: md.describe(
      'Sentence with gaps like {{c1::answer}} or {{c1::answer::hint}}. Each number becomes its own card, equal numbers are asked together. Gaps must not be nested.',
    ),
    one_card: z.boolean().optional().describe('Put all gaps on one single card.'),
    ...common,
  })
  .describe('Fill in the gaps.');

const choice = z
  .strictObject({
    type: z.literal('choice'),
    question: md,
    options: z
      .array(
        z.strictObject({
          text: line.describe('Plain text without Markdown.'),
          correct: z.boolean().describe('True if this option is to be ticked.'),
          explanation: z.string().trim().max(1000).optional(),
        }),
      )
      .min(2)
      .max(8),
    negated: z.boolean().optional().describe('The question asks what is NOT true.'),
    ...common,
  })
  .describe('Choose one or more right options.');

const freeText = z
  .strictObject({
    type: z.literal('free-text'),
    prompt: md,
    answer: md.describe('Model answer.'),
    keywords: z
      .array(z.string().trim().min(1).max(60))
      .max(12)
      .optional()
      .describe('Word stems expected in a typed answer.'),
    ...common,
  })
  .describe('Typed answer compared with a model answer.');

const explain = z
  .strictObject({
    type: z.literal('explain'),
    prompt: md,
    answer: md.describe('Model explanation.'),
    ...common,
  })
  .describe('The learner explains something aloud.');

const sequence = z
  .strictObject({
    type: z.literal('sequence'),
    prompt: md,
    steps: z.array(line).min(2).max(20).describe('Steps in the right order.'),
    ...common,
  })
  .describe('Put steps in the right order.');

const flow = z
  .strictObject({
    type: z.literal('flow'),
    prompt: md,
    boxes: z
      .array(
        z.strictObject({
          text: md,
          color: z
            .string()
            .regex(/^#[0-9a-fA-F]{6}$/)
            .optional()
            .describe('Colour of the box, e.g. "#2F855A".'),
          given: z.boolean().optional().describe('Shown from the start and not asked.'),
          next: z
            .array(
              z.strictObject({
                box: z.number().int().min(1).max(60).describe('Number of the box, from 1.'),
                label: z.string().trim().min(1).max(60).optional().describe('E.g. "yes" or "no".'),
              }),
            )
            .max(6)
            .optional()
            .describe('Ways out. Leave out = to the next box, empty = the flow ends here.'),
        }),
      )
      .min(2)
      .max(60)
      .describe('Boxes from top to bottom.'),
    ...common,
  })
  .describe('Flow chart with branches; the learner uncovers it box by box.');

const table = z
  .strictObject({
    type: z.literal('table'),
    title: line,
    rows: z
      .array(z.strictObject({ label: line, value: md }))
      .min(1)
      .max(20),
    card_per_row: z.boolean().optional().describe('One card per row instead of one for all.'),
    ...common,
  })
  .describe('Fact sheet: several features of one thing.');

const mnemonic = z
  .strictObject({
    type: z.literal('mnemonic'),
    word: line.describe('The memory word, e.g. an acronym.'),
    prompt: md.describe('What the word is for.'),
    letters: z
      .array(z.strictObject({ letter: z.string().trim().min(1).max(20), meaning: line }))
      .min(1)
      .max(20),
    ...common,
  })
  .describe('Acronym with the meaning of each letter.');

const match = z
  .strictObject({
    type: z.literal('match'),
    prompt: md,
    pairs: z
      .array(z.strictObject({ left: line, right: line }))
      .min(2)
      .max(12),
    ...common,
  })
  .describe('Match pairs that are easily confused.');

export const CardInputSchema = z.discriminatedUnion('type', [
  basic,
  cloze,
  choice,
  freeText,
  explain,
  sequence,
  flow,
  table,
  mnemonic,
  match,
]);
export type CardInput = z.infer<typeof CardInputSchema>;

/** Card types a proposal can contain. */
export const PROPOSABLE_TYPES: readonly CardInput['type'][] = CardInputSchema.options.map(
  (o) => o.shape.type.value,
);

export const ProposeInputSchema = z.strictObject({
  title: z.string().trim().min(1).max(120).describe('What the cards are about, shown to the user.'),
  deck_id: z.uuid().optional().describe('Existing deck (id from list_decks).'),
  new_deck_name: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .optional()
    .describe('Instead of deck_id: name of a deck to create when the user accepts.'),
  parent_deck_id: z
    .uuid()
    .optional()
    .describe('Only with new_deck_name: existing deck the new one goes into.'),
  cards: z.array(CardInputSchema).min(1).max(MAX_PROPOSAL_NOTES),
});
export type ProposeInput = z.infer<typeof ProposeInputSchema>;

/** Ids inside a note only need to be unique within it. */
const numbered = (prefix: string, i: number): string => `${prefix}${String(i + 1)}`;

/** Stored fields of the card type for an input; still to be checked by the type itself. */
export function toFields(card: CardInput): Record<string, unknown> {
  switch (card.type) {
    case 'basic':
      return { front: card.front, back: card.back, reverse: card.reverse ?? false };
    case 'cloze':
      return { text: card.text, mode: card.one_card === true ? 'single' : 'perCloze' };
    case 'choice':
      return {
        question: card.question,
        kind: card.options.filter((o) => o.correct).length > 1 ? 'multiple' : 'single',
        negated: card.negated ?? false,
        shuffle: true,
        options: card.options.map((o, i) => ({
          id: numbered('o', i),
          text: o.text,
          correct: o.correct,
          ...(o.explanation ? { explanation: o.explanation } : {}),
        })),
      };
    case 'free-text':
      return {
        prompt: card.prompt,
        answer: card.answer,
        keywords: card.keywords ?? [],
        extra: '',
      };
    case 'explain':
      return { prompt: card.prompt, answer: card.answer, extra: '' };
    case 'sequence':
      return {
        prompt: card.prompt,
        steps: card.steps.map((text, i) => ({ id: numbered('s', i), text })),
        arrows: true,
      };
    case 'flow':
      return {
        prompt: card.prompt,
        boxes: card.boxes.map((b, i) => ({
          id: numbered('b', i),
          text: b.text,
          ...(b.color ? { color: b.color } : {}),
          ...(b.given ? { given: true } : {}),
          ...(b.next
            ? {
                next: b.next.map((l) => ({
                  to: numbered('b', l.box - 1),
                  ...(l.label ? { label: l.label } : {}),
                })),
              }
            : {}),
        })),
      };
    case 'table':
      return {
        title: card.title,
        rows: card.rows.map((r, i) => ({ id: numbered('r', i), label: r.label, value: r.value })),
        mode: card.card_per_row === true ? 'perRow' : 'explore',
      };
    case 'mnemonic':
      return {
        word: card.word,
        prompt: card.prompt,
        letters: card.letters.map((l, i) => ({ id: numbered('l', i), ...l })),
      };
    case 'match':
      return {
        prompt: card.prompt,
        pairs: card.pairs.map((p, i) => ({ id: numbered('p', i), ...p })),
      };
  }
}
