/** Tags from the comma-separated text of the editor, each only once. */
export function parseTags(text: string): string[] {
  return [
    ...new Set(
      text
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean),
    ),
  ];
}

/** Levels of a tag: `Kardio::ACS` is ACS in Kardio, written as in Anki. */
function levels(tag: string): string[] {
  const parts = tag
    .split('::')
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : [tag];
}

const pathText = (parts: readonly string[]) => parts.join(' › ');

/** A tag for reading, without the notation it is stored in. */
export const tagText = (tag: string): string => pathText(levels(tag));

export interface TagGroup {
  /** Empty for tags without a category. */
  category: string;
  names: string[];
}

/**
 * Tags by their category, in the order of the note. Those without one come last.
 */
export function groupTags(tags: readonly string[]): TagGroup[] {
  const groups = new Map<string, string[]>();
  for (const tag of tags) {
    const parts = levels(tag);
    const category = pathText(parts.slice(0, -1));
    const name = parts.at(-1) ?? tag;
    groups.set(category, [...(groups.get(category) ?? []), name]);
  }
  return [...groups]
    .map(([category, names]) => ({ category, names }))
    .sort((a, b) => Number(a.category === '') - Number(b.category === ''));
}

/** Tags in this category say what kind of card it is, not what it is about (docs/design.md). */
const CARD_KIND = 'kartenart';

export const isCardKind = (group: TagGroup): boolean =>
  group.category.toLocaleLowerCase('de') === CARD_KIND;
