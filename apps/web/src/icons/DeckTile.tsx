import { deckStyleVars, hueOf } from '@kartei/ui';
import { DeckIcon } from './DeckIcon';

/** Symbol of a deck on its colour; without a chosen colour on the soft one that belongs to its id. */
export function DeckTile({
  id,
  color,
  icon,
  className,
}: {
  /** Missing for a deck that does not exist yet. */
  id?: string | undefined;
  color?: string | null | undefined;
  icon?: string | undefined;
  /** Size of the tile. */
  className: string;
}) {
  return (
    <span
      aria-hidden="true"
      data-hue={color ? undefined : id ? hueOf(id) : 'blue'}
      className={`ka-deck-dot flex flex-none items-center justify-center ${className} ${color ? 'text-[var(--ka-on-primary)]' : ''}`}
      style={color ? deckStyleVars(color) : undefined}
    >
      <DeckIcon value={icon} />
    </span>
  );
}
