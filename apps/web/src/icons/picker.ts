/** Longest own text, as in the former text field. */
const TEXT_MAX = 8;

/** Emojis and very short texts can be used directly as the symbol. */
export function asOwnText(query: string): string | null {
  const text = query.trim();
  if (text === '' || text.length > TEXT_MAX) return null;
  return [...text].length <= 3 || /\p{Extended_Pictographic}/u.test(text) ? text : null;
}

/** The tile an arrow key leads to; up and down go by the position on screen. */
export function tileTowards(
  key: string,
  tiles: readonly HTMLElement[],
  active: Element | null,
): HTMLElement | undefined {
  const at = tiles.findIndex((tile) => tile === active);
  if (at < 0) return undefined;
  if (key === 'ArrowLeft') return tiles[at - 1];
  if (key === 'ArrowRight') return tiles[at + 1];
  if (key !== 'ArrowUp' && key !== 'ArrowDown') return undefined;
  const here = tiles[at]!.getBoundingClientRect();
  const down = key === 'ArrowDown';
  const candidates = down ? tiles.slice(at + 1) : tiles.slice(0, at).reverse();
  return candidates.find((tile) => {
    const box = tile.getBoundingClientRect();
    const otherRow = down ? box.top > here.top : box.top < here.top;
    return otherRow && Math.abs(box.left - here.left) < here.width / 2;
  });
}
