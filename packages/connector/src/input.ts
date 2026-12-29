import { FLOW_KINDS, FLOW_SHAPES } from '@kartei/card-types';
import { TierSchema } from '@kartei/core';
import { z } from 'zod';

// What Claude sends to `propose_cards`. Flatter than the stored fields: no ids, no display options
// a model would have to guess. `toFields` turns it into the fields of the card type, whose own
// schema and `validate` then have the last word.

export const MAX_PROPOSAL_NOTES = 100;

const md = z.string().trim().min(1).max(5000);
const line = z.string().trim().min(1).max(500);

/** Citation of a note; the work itself is listed once in `sources` of the proposal. */
const citation = z.strictObject({
  source: z
    .string()
    .trim()
    .min(1)
    .max(20)
    .describe('`short` of an entry in the top-level sources.'),
  page: z.string().trim().min(1).max(40).optional().describe('E.g. "112" or "12-14".'),
  section: z.string().trim().min(1).max(200).optional().describe('Chapter or section.'),
});

const common = {
  extra: md
    .optional()
    .describe('Background shown below the card after the answer (Markdown). Not asked.'),
  sources: z
    .array(citation)
    .min(1)
    .max(10)
    .optional()
    .describe('Where the answer is written. Only what you have really read, never guess a page.'),
  tags: z
    .array(z.string().trim().min(1).max(60))
    .max(10)
    .optional()
    .describe(
      'Topics, "::" makes levels, e.g. ["Botany::Cell"]. Reuse tags that search_cards shows.',
    ),
  tier: TierSchema.optional().describe(
    '"kern" (default) = must know, "vertiefung" = deeper knowledge the learner can hide.',
  ),
};

const basic = z
  .strictObject({
    type: z.literal('basic'),
    front: md.describe('Question that has exactly one right answer (Markdown).'),
    back: md.describe('Answer, as short as possible (Markdown).'),
    reverse: z
      .boolean()
      .optional()
      .describe('Also ask back to front. Only if the back leads to exactly one front.'),
    ...common,
  })
  .describe('One question, one short answer. The default for single facts.');

const cloze = z
  .strictObject({
    type: z.literal('cloze'),
    text: md.describe(
      'Sentence with gaps like {{c1::answer}} or {{c1::answer::hint}}. Each number becomes its own card, equal numbers are asked together. Gaps must not be nested.',
    ),
    one_card: z.boolean().optional().describe('Put all gaps on one single card.'),
    ...common,
  })
  .describe('Fill in the gaps. For definitions, values and terms inside a sentence.');

const choice = z
  .strictObject({
    type: z.literal('choice'),
    question: md.describe('Must be answerable without a reference to the order of the options.'),
    options: z
      .array(
        z.strictObject({
          text: line.describe('Plain text without Markdown.'),
          correct: z.boolean().describe('True if this option is to be ticked.'),
          explanation: z
            .string()
            .trim()
            .max(1000)
            .optional()
            .describe('Why it is right or wrong, shown after answering (Markdown).'),
        }),
      )
      .min(2)
      .max(8)
      .describe('The app shuffles them. Wrong options should be plausible.'),
    negated: z
      .boolean()
      .optional()
      .describe('The question asks what is NOT true. `correct` still marks what is to be ticked.'),
    ...common,
  })
  .describe('Multiple choice with one or more right options. For telling similar things apart.');

const freeText = z
  .strictObject({
    type: z.literal('free-text'),
    prompt: md.describe('Question or task.'),
    answer: md.describe('Model answer, two or three sentences or a short list.'),
    keywords: z
      .array(z.string().trim().min(1).max(60))
      .max(12)
      .optional()
      .describe(
        'Word stems a typed answer should contain, e.g. "tilt" for tilted. Part of a word is enough.',
      ),
    ...common,
  })
  .describe(
    'The learner types an answer and compares it with the model answer. For reasons and lists.',
  );

const explain = z
  .strictObject({
    type: z.literal('explain'),
    prompt: md.describe('What to explain.'),
    answer: md.describe('Model explanation.'),
    ...common,
  })
  .describe(
    'The learner explains a connection aloud. Only if the user wants to practise speaking.',
  );

const sequence = z
  .strictObject({
    type: z.literal('sequence'),
    prompt: md.describe('What is to be ordered.'),
    steps: z
      .array(line)
      .min(2)
      .max(20)
      .describe('Steps in the right order without numbers, the app shuffles them. Best 3 to 7.'),
    ...common,
  })
  .describe('Put the steps of a straight process in order. With decisions use flow.');

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
/** Places and sizes in the unit of `original`; lines may start a little outside the sheet. */
const measure = z.number().min(-10000).max(20000);
const size = z.number().positive().max(20000);
const point = z.tuple([measure, measure]);

const stroke = {
  color: hex.optional().describe('Default black.'),
  width: size.optional(),
  dashed: z.boolean().optional(),
};

const flowWay = z.strictObject({
  box: z.number().int().min(1).max(60).describe('Position of the target in boxes, from 1.'),
  label: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .optional()
    .describe('Condition in a few words, e.g. "yes".'),
  via: z
    .array(point)
    .max(20)
    .optional()
    .describe(
      'Only with original: corners [x, y] of a bent line, without its two ends. [] = straight. Left out = the app guesses the bends.',
    ),
  end: point
    .optional()
    .describe('Only with original: where the line ends if it joins another line, not the box.'),
  label_at: point.optional().describe('Only with original: middle of the label.'),
  arrow: z.boolean().optional().describe('Only with original: false = no arrow head.'),
  ...stroke,
});

const flowBox = z.strictObject({
  text: z
    .string()
    .trim()
    .max(5000)
    .describe(
      'One step or one decision (Markdown). Break lines as the original does with two spaces and a newline; "# " makes an underlined heading. Empty only for a loose, given frame or area.',
    ),
  kind: z
    .enum(FLOW_KINDS)
    .optional()
    .describe(
      'Building block, brings shape and colours along: terminal = start/end (yellow pill), decision (yellow hexagon), action (blue box), procedure = step with its own instruction (blue, stripes at the sides), highlight = the important step such as giving a drug (orange, yellow border), parallel = done alongside (yellow, dashed), info = explanation (grey, left-aligned), reference = pointer to another chart (orange circle). Prefer this to single colours.',
    ),
  color: hex
    .optional()
    .describe(
      'Fill like "#15803D", overrides the one of kind; the app picks the text colour. Without kind use one colour per sort of box.',
    ),
  given: z
    .boolean()
    .optional()
    .describe(
      'Open from the start and not asked, e.g. the first box. At least one box must stay hidden.',
    ),
  loose: z
    .boolean()
    .optional()
    .describe(
      'Stands beside the process without any arrow, e.g. a legend or info box. Put loose boxes last in the list, usually with given.',
    ),
  next: z
    .array(flowWay)
    .max(6)
    .optional()
    .describe(
      'Ways out of this box. Left out = on to the next box of the list, [] = the process ends here. A way to an earlier box is a loop.',
    ),
  at: z
    .strictObject({ x: measure, y: measure, w: size, h: size })
    .optional()
    .describe('Required for every box when original is set: top left corner, width and height.'),
  shape: z.enum(FLOW_SHAPES).optional().describe('Only with original: overrides the one of kind.'),
  points: z
    .array(z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]))
    .min(3)
    .max(40)
    .optional()
    .describe('Corners of shape "polygon" as shares of the box, 0 to 1.'),
  color_to: hex.optional().describe('Lower colour of a gradient that starts with color.'),
  text_color: hex.optional(),
  border_color: hex.optional(),
  border_width: size.optional(),
  dashed: z.boolean().optional().describe('Dashed border.'),
  text_size: size.optional().describe('Letter height of this box if it differs.'),
  align: z.enum(['left', 'center']).optional(),
  valign: z.enum(['top', 'middle']).optional(),
});

const flowOriginal = z.strictObject({
  w: size.describe('Width of the sheet, best the width of the picture in pixels.'),
  h: size,
  text_size: size.optional().describe('Usual letter height, about 0.8 of the line spacing.'),
  line_width: size.optional().describe('Usual width of borders and arrows.'),
  background: hex.optional().describe('Default white.'),
  lines: z
    .array(
      z.strictObject({
        points: z.array(point).min(2).max(40),
        arrow: z.boolean().optional(),
        ...stroke,
      }),
    )
    .max(60)
    .optional()
    .describe('Lines that are no way between boxes, e.g. a divider.'),
});

const flow = z
  .strictObject({
    type: z.literal('flow'),
    prompt: md.describe('Which process it is or what situation it starts from.'),
    boxes: z
      .array(flowBox)
      .min(2)
      .max(60)
      .describe(
        'Boxes in the order of the process. After a branch list the whole first way, then the second; the last box of each way needs `next`, else it runs into the following way. A box where ways meet again comes after all of them.',
      ),
    original: flowOriginal
      .optional()
      .describe(
        'Rebuilds a given chart one to one: the sheet all places are measured on. Measure every box and bend in the picture. The learner can switch between this view and the readable layout, which the app always makes itself. Leave it out if there is no original.',
      ),
    ...common,
  })
  .describe(
    'Flow chart with decisions and loops, e.g. an algorithm or treatment path. The learner turns the boxes over one by one and marks what was not known. Also use it to rebuild a chart from a picture, with original for the same positions, shapes, colours and bent arrows.',
  );

const table = z
  .strictObject({
    type: z.literal('table'),
    title: line.describe('The thing described.'),
    rows: z
      .array(
        z.strictObject({
          label: line.describe('Feature, always visible.'),
          value: md.describe('Its value, uncovered by the learner.'),
        }),
      )
      .min(1)
      .max(20),
    card_per_row: z.boolean().optional().describe('One card per row instead of one for all.'),
    ...common,
  })
  .describe('Fact sheet: several features of one thing, uncovered row by row.');

const mnemonic = z
  .strictObject({
    type: z.literal('mnemonic'),
    word: line.describe('The memory word, e.g. an acronym.'),
    prompt: md.describe('What the word is for.'),
    letters: z
      .array(
        z.strictObject({
          letter: z.string().trim().min(1).max(20),
          meaning: line.describe('What this letter stands for.'),
        }),
      )
      .min(1)
      .max(20),
    ...common,
  })
  .describe(
    'Existing acronym or memory aid with the meaning of each letter. Do not make one up unasked.',
  );

const match = z
  .strictObject({
    type: z.literal('match'),
    prompt: md.describe('How left and right belong together.'),
    pairs: z
      .array(z.strictObject({ left: line, right: line }))
      .min(2)
      .max(12)
      .describe('Every right side fits exactly one left side; the app shuffles them. Best 3 to 6.'),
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

/** Characters the citation in a text, `[BIO 112]`, cannot carry. */
const SHORT = /^[^\s[\]\u{E000}-\u{E0FF}]+$/u;

const work = z.strictObject({
  short: z
    .string()
    .trim()
    .max(20)
    .regex(SHORT)
    .describe('Abbreviation without spaces, unique in this list, e.g. "BIO". Cards refer to it.'),
  title: z.string().trim().min(1).max(300),
  edition: z.string().trim().min(1).max(100).optional().describe('E.g. "3rd edition".'),
  year: z.number().int().min(1000).max(9999).optional(),
  url: z
    .url({ protocol: /^https?$/ })
    .max(2000)
    .optional()
    .describe('Web address of the work; citations open it. Only one you have opened yourself.'),
});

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
  sources: z
    .array(work)
    .max(20)
    .optional()
    .describe('Books, guidelines and pages the cards cite, each listed once.'),
  cards: z
    .array(CardInputSchema)
    .min(1)
    .max(MAX_PROPOSAL_NOTES)
    .describe('In the order they should be learned.'),
});
export type ProposeInput = z.infer<typeof ProposeInputSchema>;

/** Ids inside a note only need to be unique within it. */
const numbered = (prefix: string, i: number): string => `${prefix}${String(i + 1)}`;

type FlowInput = z.infer<typeof flow>;

/** Without the keys left out, as the stored fields do not know `undefined`. */
const defined = (fields: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));

function flowFields({ prompt, boxes, original }: FlowInput): Record<string, unknown> {
  return defined({
    prompt,
    boxes: boxes.map(
      ({ next, color_to, text_color, border_color, border_width, text_size, ...box }, i) =>
        defined({
          id: numbered('b', i),
          ...box,
          colorTo: color_to,
          textColor: text_color,
          border: border_color,
          borderWidth: border_width,
          textSize: text_size,
          next: next?.map(({ box: target, label_at, ...way }) =>
            defined({ to: numbered('b', target - 1), ...way, labelAt: label_at }),
          ),
        }),
    ),
    original:
      original &&
      defined({
        w: original.w,
        h: original.h,
        background: original.background,
        textSize: original.text_size,
        lineWidth: original.line_width,
        lines: original.lines?.map(defined),
      }),
  });
}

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
      return flowFields(card);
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
