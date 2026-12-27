/*
 * Marks the words that differ between two Markdown texts with a highlight (ADR 0026), so that a
 * small correction in a long text can be seen.
 */

/** Longer texts are shown without marks: comparing takes words × words steps. */
const MAX_WORDS = 600;

/** A plain word or number with punctuation. Anything else could be markup and stays untouched. */
const PLAIN = /^[„“"'(]?[\p{L}\p{N}][\p{L}\p{N}.,;:!?%°/+'’–-]*[)“"]?$/u;
/** Code, formulas and existing highlights: a mark inside could change what is shown. */
const LEAVE = /[`$\\]|:(?:gelb|orange|rot|rosa|lila|blau|gruen)\[/;

/** Words (even indexes) and the white space between them (odd indexes). */
const split = (text: string): string[] => text.split(/(\s+)/);

/** For each word whether it belongs to the longest common sequence. */
function common(a: readonly string[], b: readonly string[]): [Set<number>, Set<number>] {
  const width = b.length + 1;
  const best = new Uint16Array((a.length + 1) * width);
  const at = (i: number, j: number): number => best[i * width + j] ?? 0;
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      best[i * width + j] =
        a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
  const out: [Set<number>, Set<number>] = [new Set(), new Set()];
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i] === b[j]) {
      out[0].add(i++);
      out[1].add(j++);
    } else if (at(i + 1, j) >= at(i, j + 1)) i++;
    else j++;
  }
  return out;
}

function marked(tokens: readonly string[], same: ReadonlySet<number>, color: string): string {
  const changed = (i: number): boolean =>
    i % 2 === 0 && !same.has(i / 2) && PLAIN.test(tokens[i] ?? '');
  let out = '';
  for (let i = 0; i < tokens.length; i++) {
    if (!changed(i)) {
      out += tokens[i] ?? '';
      continue;
    }
    let text = tokens[i] ?? '';
    while (tokens[i + 1] === ' ' && changed(i + 2)) {
      text += ` ${tokens[i + 2] ?? ''}`;
      i += 2;
    }
    out += `:${color}[${text}]`;
  }
  return out;
}

/** Both texts with their differing words marked; unchanged if they have little in common. */
export function markChanges(before: string, after: string): [string, string] {
  if (before === after || LEAVE.test(before) || LEAVE.test(after)) return [before, after];
  const [a, b] = [split(before), split(after)];
  const words = (t: readonly string[]): string[] => t.filter((_, i) => i % 2 === 0);
  const [x, y] = [words(a), words(b)];
  if (x.length > MAX_WORDS || y.length > MAX_WORDS) return [before, after];
  const [inA, inB] = common(x, y);
  // a rewritten text would be marked almost everywhere
  if (inA.size * 3 < Math.min(x.length, y.length)) return [before, after];
  return [marked(a, inA, 'rot'), marked(b, inB, 'gruen')];
}
