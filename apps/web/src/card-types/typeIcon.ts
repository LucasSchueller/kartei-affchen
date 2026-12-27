import type { CardTypeDefinition } from '@kartei/card-types';
import { ICON_NAMES, type IconName } from '@kartei/ui';

/** Icon of a card type; definitions name it as a plain string (no UI dependency). */
export function typeIcon(def: Pick<CardTypeDefinition<unknown>, 'icon'>): IconName {
  return (ICON_NAMES as readonly string[]).includes(def.icon) ? (def.icon as IconName) : 'fileText';
}
