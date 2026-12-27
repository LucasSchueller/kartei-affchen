import cards from '../i18n/demoCards.de.json';
import flower from './flower.svg';

/** One example note of a card type; `label` names the variant if a type has several. */
export interface DemoExample {
  label?: string;
  fields: unknown;
}

const EXAMPLES: Readonly<Record<string, readonly DemoExample[]>> = cards;

/** Examples by card type id. They live in code only and never reach the local database. */
export function examplesFor(typeId: string): readonly DemoExample[] {
  return Object.hasOwn(EXAMPLES, typeId) ? (EXAMPLES[typeId] ?? []) : [];
}

const MEDIA: ReadonlyMap<string, string> = new Map([['demo-flower', flower]]);

/** Pictures of the examples come with the app, so they work offline and without the media store. */
export const resolveDemoMedia = (id: string): string | undefined => MEDIA.get(id);
