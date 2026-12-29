import type { IconName } from './components/Icon.js';
import { HUES, type Hue } from './tokens.js';

/** Colour of a thing by its icon. What is missing here is blue. */
const ICON_HUES: Partial<Record<IconName, Hue>> = {
  bookOpen: 'teal',
  textCursor: 'teal',
  download: 'teal',
  link: 'teal',
  cloudOff: 'teal',
  refresh: 'teal',
  keyboard: 'teal',
  table: 'teal',
  shield: 'green',
  listChecks: 'green',
  spreadsheet: 'green',
  restore: 'green',
  target: 'green',
  check: 'green',
  clock: 'amber',
  timer: 'amber',
  caseSensitive: 'amber',
  bug: 'amber',
  penLine: 'orange',
  alert: 'orange',
  upload: 'orange',
  speech: 'orange',
  glossary: 'orange',
  logIn: 'orange',
  image: 'pink',
  palette: 'pink',
  share: 'pink',
  arrowLeftRight: 'pink',
  user: 'pink',
  sparkles: 'violet',
  network: 'violet',
  workflow: 'teal',
  calendar: 'violet',
  listOrdered: 'violet',
  admin: 'violet',
  lock: 'violet',
  scale: 'violet',
};

export function iconHue(name: IconName): Hue {
  return ICON_HUES[name] ?? 'blue';
}

/** A colour that belongs to an id: always the same one, spread over all hues. */
export function hueOf(id: string): Hue {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return HUES[hash % HUES.length]!;
}
