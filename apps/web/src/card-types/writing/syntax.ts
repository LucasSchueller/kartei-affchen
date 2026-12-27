/** What a piece of card text is, for the look of the text while it is being written. */
export type PieceKind = 'text' | 'syntax' | 'bold' | 'italic' | 'gap' | 'mark';

export interface Piece {
  kind: PieceKind;
  text: string;
  /** Colour of a highlight. */
  color?: string;
}

const PATTERN = new RegExp(
  [
    String.raw`(!\[[^\]\n]*\]\([^)\n]*\))`, // 1 image
    String.raw`(\{\{c\d+::)([\s\S]+?)(::[^{}]*?)?(\}\})`, // 2-5 gap with hint
    String.raw`(\[\[[gn]:[^|\]\n]*\|)([^\]\n]+)(\]\])`, // 6-8 glossary entry or note
    String.raw`(:([a-zäöü]+)\[)([^\]\n]+)(\])`, // 9-12 highlight
    String.raw`(\*\*)([^*\n]+)(\*\*)`, // 13-15 bold
    String.raw`(?<![*\w])(\*)([^*\s][^*\n]*)(\*)(?![*\w])`, // 16-18 italic
  ].join('|'),
  'g',
);

/**
 * Splits Markdown into its marks and the text between them. The pieces joined are always exactly
 * the source, because they are drawn below a text field that holds it.
 */
export function pieces(source: string): Piece[] {
  const out: Piece[] = [];
  const push = (kind: PieceKind, text: string | undefined, color?: string) => {
    if (text) out.push({ kind, text, ...(color ? { color } : {}) });
  };
  let last = 0;
  for (const m of source.matchAll(PATTERN)) {
    push('text', source.slice(last, m.index));
    last = m.index + m[0].length;
    const wrapped = (kind: PieceKind, open: number, color?: string) => {
      push('syntax', m[open]);
      push(kind, m[open + 1], color);
      push('syntax', m[open + 2]);
    };
    if (m[1]) push('syntax', m[1]);
    else if (m[2]) {
      push('syntax', m[2]);
      push('gap', m[3]);
      push('syntax', m[4]);
      push('syntax', m[5]);
    } else if (m[6]) wrapped('gap', 6);
    else if (m[9]) {
      push('syntax', m[9]);
      push('mark', m[11], m[10]);
      push('syntax', m[12]);
    } else if (m[13]) wrapped('bold', 13);
    else wrapped('italic', 16);
  }
  push('text', source.slice(last));
  return out;
}
