export const STATES = [
  'new',
  'learning',
  'review',
  'suspended',
  'buried',
  'leech',
  'flagged',
  'marked',
] as const;
export type CardStateFilter = (typeof STATES)[number];

export type Term = { negated: boolean } & (
  | { kind: 'text'; value: string }
  | { kind: 'tag'; value: string }
  | { kind: 'tier'; value: 'kern' | 'vertiefung' }
  | { kind: 'type'; value: string }
  | { kind: 'deck'; value: string }
  | { kind: 'source'; value: string }
  | { kind: 'due' }
  | { kind: 'state'; value: CardStateFilter }
);

export type ProblemReason =
  'unknownKey' | 'emptyValue' | 'unknownTier' | 'unknownState' | 'unknownDue' | 'unterminatedQuote';

export interface Problem {
  token: string;
  reason: ProblemReason;
}

export interface Query {
  terms: Term[];
  problems: Problem[];
}

/** German names of the built-in card types; anything else is compared with the type id as is. */
const TYPE_ALIASES = new Map<string, string>([
  ['basis', 'basic'],
  ['einfach', 'basic'],
  ['lückentext', 'cloze'],
  ['lueckentext', 'cloze'],
  ['lücke', 'cloze'],
  ['auswahl', 'choice'],
  ['multiplechoice', 'choice'],
  ['mc', 'choice'],
  ['freitext', 'free-text'],
  ['erklärkarte', 'explain'],
  ['erklaerkarte', 'explain'],
  ['erklären', 'explain'],
  ['erklaeren', 'explain'],
  ['bildverdeckung', 'image-occlusion'],
  ['bild', 'image-occlusion'],
  ['pfeilkette', 'sequence'],
  ['reihenfolge', 'sequence'],
  ['ablauf', 'flow'],
  ['flussdiagramm', 'flow'],
  ['steckbrief', 'table'],
  ['tabelle', 'table'],
  ['zuordnen', 'match'],
  ['merkwort', 'mnemonic'],
]);

const STATE_ALIASES = new Map<string, CardStateFilter>([
  ['neu', 'new'],
  ['lernen', 'learning'],
  ['wiederholung', 'review'],
  ['ausgesetzt', 'suspended'],
  ['zurückgestellt', 'buried'],
  ['zurueckgestellt', 'buried'],
  ['problemkarte', 'leech'],
  ['prüfen', 'flagged'],
  ['pruefen', 'flagged'],
  ['markiert', 'marked'],
]);

/** Comparison form of all searched strings. */
export function normalizeText(text: string): string {
  return text.normalize('NFC').toLocaleLowerCase('de');
}

// `-`, an optional `key:` and either a quoted value (maybe unterminated) or a bare word.
const TOKEN = /(-)?(?:([\p{L}]+):(?!:))?(?:"([^"]*)("?)|([^\s"]*))/uy;

/** Parses the search syntax. Never throws: broken tokens are reported and ignored. */
export function parseQuery(text: string): Query {
  const terms: Term[] = [];
  const problems: Problem[] = [];
  let pos = 0;
  while (pos < text.length) {
    if (/\s/.test(text[pos] as string)) {
      pos += 1;
      continue;
    }
    TOKEN.lastIndex = pos;
    const m = TOKEN.exec(text);
    // the pattern matches any non-space character
    if (!m || m[0].length === 0) break;
    pos = TOKEN.lastIndex;
    const [token, minus, key, quoted, closing, bare] = m;
    const negated = minus !== undefined;
    const value = normalizeText(quoted ?? bare ?? '')
      .replace(/\s+/g, ' ')
      .trim();
    const problem = (reason: ProblemReason): void => void problems.push({ token, reason });
    if (quoted !== undefined && closing === '') problem('unterminatedQuote');
    if (key === undefined) {
      if (value !== '') terms.push({ negated, kind: 'text', value });
      continue;
    }
    const name = normalizeText(key);
    if (!['tag', 'ebene', 'typ', 'stapel', 'quelle', 'fällig', 'faellig', 'ist'].includes(name)) {
      problem('unknownKey');
    } else if (value === '') {
      problem('emptyValue');
    } else if (name === 'tag') {
      terms.push({ negated, kind: 'tag', value });
    } else if (name === 'ebene') {
      if (value === 'kern' || value === 'vertiefung') terms.push({ negated, kind: 'tier', value });
      else problem('unknownTier');
    } else if (name === 'typ') {
      terms.push({ negated, kind: 'type', value: TYPE_ALIASES.get(value) ?? value });
    } else if (name === 'stapel') {
      terms.push({ negated, kind: 'deck', value });
    } else if (name === 'quelle') {
      terms.push({ negated, kind: 'source', value });
    } else if (name === 'ist') {
      const state = STATE_ALIASES.get(value);
      if (state) terms.push({ negated, kind: 'state', value: state });
      else problem('unknownState');
    } else if (value === 'heute') {
      terms.push({ negated, kind: 'due' });
    } else {
      problem('unknownDue');
    }
  }
  return { terms, problems };
}
