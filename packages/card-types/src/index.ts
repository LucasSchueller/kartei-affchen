import { z } from 'zod';

export const packageName = '@kartei/card-types';

export interface CardSpec {
  ordinal: number;
  key: string;
}

/** Pure definition of a card type. Views (editor, review) live in the web app. */
export interface CardTypeDefinition<F> {
  id: string;
  version: number;
  /** i18n key of the type's display name. */
  labelKey: string;
  fieldsSchema: z.ZodType<F>;
  emptyFields(): F;
  generateCards(fields: F): CardSpec[];
  summary(fields: F): string;
  migrate?(old: unknown, fromVersion: number): F;
}

export interface CardTypeRegistry {
  get(id: string): CardTypeDefinition<unknown> | undefined;
  list(): CardTypeDefinition<unknown>[];
}

export function createRegistry(defs: readonly CardTypeDefinition<unknown>[]): CardTypeRegistry {
  const map = new Map<string, CardTypeDefinition<unknown>>();
  for (const def of defs) {
    if (map.has(def.id)) throw new Error(`Card type already registered: ${def.id}`);
    map.set(def.id, def);
  }
  return {
    get: (id) => map.get(id),
    list: () => [...map.values()],
  };
}

export const basicFieldsSchema = z.object({
  front: z.string(),
  back: z.string(),
  reverse: z.boolean(),
});

export type BasicFields = z.infer<typeof basicFieldsSchema>;

function firstLine(text: string): string {
  return text.trim().split(/\r?\n/, 1)[0] ?? '';
}

export const basicType: CardTypeDefinition<BasicFields> = {
  id: 'basic',
  version: 1,
  labelKey: 'cardTypes.basic.label',
  fieldsSchema: basicFieldsSchema,
  emptyFields: () => ({ front: '', back: '', reverse: false }),
  generateCards: (fields) => {
    const cards: CardSpec[] = [{ ordinal: 1, key: 'fwd' }];
    if (fields.reverse) cards.push({ ordinal: 2, key: 'rev' });
    return cards;
  },
  summary: (fields) => firstLine(fields.front),
};
