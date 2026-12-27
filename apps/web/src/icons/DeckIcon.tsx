import type { IconRef } from '@kartei/icons';
import { parseIconRef } from '@kartei/icons';
import { Icon } from '@kartei/ui';
import { useDrawing } from './packs';

/** One icon of a bundled pack. Decorative: the surrounding element carries the name. */
export function PackIcon({ icon, size = 24 }: { icon: IconRef; size?: number }) {
  const drawing = useDrawing(icon);
  if (drawing === 'missing') return <Icon name="stacks" />;
  if (drawing === 'loading') return <span style={{ width: size, height: size }} />;
  const [width, height, body] = drawing;
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox={`0 0 ${width} ${height}`}
      // Safe: `body` comes from the bundled packs (checked by generate.mjs), never from user data.
      dangerouslySetInnerHTML={{ __html: body }}
    />
  );
}

/** What a deck shows as its symbol: pack icon, own text (emoji) or the default stack. */
export function DeckIcon({ value }: { value: string | undefined }) {
  if (!value) return <Icon name="stacks" />;
  const ref = parseIconRef(value);
  return ref ? <PackIcon icon={ref} size={28} /> : <>{value}</>;
}
