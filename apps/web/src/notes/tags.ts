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
 * Tags by their category, in the order of the note. Those without one come first: behind a category
 * they would read as part of it.
 */
export function groupTags(tags: readonly string[]): TagGroup[] {
  const groups = new Map<string, string[]>([['', []]]);
  for (const tag of tags) {
    const parts = levels(tag);
    const category = pathText(parts.slice(0, -1));
    const name = parts.at(-1) ?? tag;
    groups.set(category, [...(groups.get(category) ?? []), name]);
  }
  return [...groups]
    .filter(([, names]) => names.length > 0)
    .map(([category, names]) => ({ category, names }));
}
