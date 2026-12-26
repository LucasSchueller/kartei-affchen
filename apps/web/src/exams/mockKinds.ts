import type { ChoiceFields, FreeTextFields, MatchFields, SequenceFields } from '@kartei/card-types';

/** Answer given in the mock exam; the shapes are those the `grade` functions read. */
export type MockResponse = Readonly<Record<string, unknown>>;

/**
 * What the mock exam needs per card type on top of the definition: its own input (the study views
 * show hints or the solution), the question alone and the solution. A type takes part when it has
 * `grade` and an entry here.
 */
export interface MockKind {
  input: 'select' | 'text' | 'order' | 'assign';
  /** The person compares with the model answer (free text), `grade` is only a hint there. */
  selfAssessed: boolean;
  defaultSelected: boolean;
  prompt: (fields: unknown) => string;
  solution: (fields: unknown) => string;
  answered: (response: MockResponse | undefined) => boolean;
}

function kind<F>(k: {
  input: MockKind['input'];
  selfAssessed?: boolean;
  defaultSelected?: boolean;
  prompt: (fields: F) => string;
  solution: (fields: F) => string;
  answered: (response: MockResponse) => boolean;
}): MockKind {
  return {
    input: k.input,
    selfAssessed: k.selfAssessed ?? false,
    defaultSelected: k.defaultSelected ?? false,
    prompt: (fields) => k.prompt(fields as F),
    solution: (fields) => k.solution(fields as F),
    answered: (response) => response !== undefined && k.answered(response),
  };
}

const size = (value: unknown): number =>
  typeof value === 'object' && value !== null ? Object.keys(value).length : 0;

export const MOCK_KINDS: ReadonlyMap<string, MockKind> = new Map([
  [
    'choice',
    kind<ChoiceFields>({
      input: 'select',
      defaultSelected: true,
      prompt: (f) => f.question,
      solution: (f) =>
        f.options
          .filter((o) => o.correct)
          .map((o) =>
            o.explanation?.trim() ? `- ${o.text}\n\n  ${o.explanation.trim()}` : `- ${o.text}`,
          )
          .join('\n'),
      answered: (r) => size(r['selected']) > 0,
    }),
  ],
  [
    'free-text',
    kind<FreeTextFields>({
      input: 'text',
      selfAssessed: true,
      defaultSelected: true,
      prompt: (f) => f.prompt,
      solution: (f) => [f.answer, f.extra.trim()].filter((x) => x !== '').join('\n\n'),
      answered: (r) => typeof r['text'] === 'string' && r['text'].trim() !== '',
    }),
  ],
  [
    'sequence',
    kind<SequenceFields>({
      input: 'order',
      prompt: (f) => f.prompt,
      solution: (f) => f.steps.map((s, i) => `${i + 1}. ${s.text}`).join('\n'),
      answered: (r) => size(r['order']) > 0,
    }),
  ],
  [
    'match',
    kind<MatchFields>({
      input: 'assign',
      prompt: (f) => f.prompt,
      solution: (f) => f.pairs.map((p) => `- ${p.left} → ${p.right}`).join('\n'),
      answered: (r) => size(r['pairs']) > 0,
    }),
  ],
]);
