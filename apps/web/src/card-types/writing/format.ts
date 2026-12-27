export interface TextEdit {
  text: string;
  selStart: number;
  selEnd: number;
}

/** Makes the selection bold or, when it already is, plain again. */
export function toggleBold(text: string, start: number, end: number): TextEdit {
  // Spaces at the edges would keep the marks from working.
  const selected = text.slice(start, end);
  const from = start + (selected.length - selected.trimStart().length);
  const to = Math.max(from, end - (selected.length - selected.trimEnd().length));
  const inner = text.slice(from, to);
  if (text.slice(from - 2, from) === '**' && text.slice(to, to + 2) === '**' && from >= 2) {
    return {
      text: text.slice(0, from - 2) + inner + text.slice(to + 2),
      selStart: from - 2,
      selEnd: to - 2,
    };
  }
  if (inner.length > 4 && inner.startsWith('**') && inner.endsWith('**')) {
    return {
      text: text.slice(0, from) + inner.slice(2, -2) + text.slice(to),
      selStart: from,
      selEnd: to - 4,
    };
  }
  return {
    text: `${text.slice(0, from)}**${inner}**${text.slice(to)}`,
    selStart: from + 2,
    selEnd: to + 2,
  };
}

const ITEM = /^(\s*)- /;

/** Turns the lines of the selection into list items or back into plain lines. */
export function toggleList(text: string, start: number, end: number): TextEdit {
  const from = text.lastIndexOf('\n', start - 1) + 1;
  const next = text.indexOf('\n', end);
  const to = next === -1 ? text.length : next;
  const lines = text.slice(from, to).split('\n');
  const all = lines.every((line) => ITEM.test(line) || line.trim() === '');
  const isList = all && lines.some((line) => ITEM.test(line));
  const changed = lines.map((line) => {
    if (isList) return line.replace(ITEM, '$1');
    return ITEM.test(line) || (line.trim() === '' && lines.length > 1) ? line : `- ${line}`;
  });
  // Without a blank line Markdown would read the list as part of the paragraph before it.
  const before = text.slice(0, from);
  const lead = !isList && /[^\n]\n$/.test(before) && !/(^|\n)\s*- [^\n]*\n$/.test(before);
  const block = (lead ? '\n' : '') + changed.join('\n');
  const caret = from + block.length;
  return {
    text: before + block + text.slice(to),
    selStart: start === end ? caret : from + (lead ? 1 : 0),
    selEnd: caret,
  };
}
