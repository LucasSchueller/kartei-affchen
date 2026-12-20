import { builtinCardTypes, type CardTypeDefinition } from '@kartei/card-types';
import { z } from 'zod';
import { ContentSchema } from './schema/content.js';
import { ManifestSchema } from './schema/manifest.js';
import { ProgressCardSchema, ProgressLogSchema } from './schema/progress.js';

type Json = Record<string, unknown>;

function convert(schema: z.ZodType): Json {
  const out = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) as Json;
  delete out['$schema'];
  return out;
}

/** Field schema of one card type; `image` may also be a `media/...` path. */
function typeFields(def: CardTypeDefinition<unknown>): Json {
  const schema = convert(def.fieldsSchema);
  // Same rule as `checkNoteFields`: non-text fields have defaults and are not required.
  const defaults = def.emptyFields() as Record<string, unknown>;
  if (Array.isArray(schema['required'])) {
    schema['required'] = (schema['required'] as string[]).filter(
      (k) => typeof defaults[k] === 'string',
    );
  }
  const props = schema['properties'] as Record<string, Json> | undefined;
  if (props?.['image']) {
    props['image'] = {
      anyOf: [props['image'], { type: 'string', pattern: '^media/' }],
    };
  }
  return schema;
}

/**
 * JSON Schema (draft 2020-12) of the `.lernpaket` v1 files for external tools.
 * Field schemas of the built-in card types are attached per note `type`.
 */
export function lernpaketJsonSchema(
  types: readonly CardTypeDefinition<unknown>[] = builtinCardTypes(),
): Json {
  const content = convert(ContentSchema);
  const notes = (content['properties'] as Record<string, Json>)['notes'] as Json;
  const items = notes['items'] as Json;
  items['allOf'] = types.map((def) => ({
    if: { properties: { type: { const: def.id } }, required: ['type'] },
    then: { properties: { fields: typeFields(def) } },
  }));
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title: 'Kartei-Äffchen .lernpaket v1',
    description:
      'Schemas of the files inside a .lernpaket: manifest.json, content.json, lines of progress/cards.jsonl and progress/logs-NNNN.jsonl.',
    $defs: {
      manifest: convert(ManifestSchema),
      content,
      progressCard: convert(ProgressCardSchema),
      progressLog: convert(ProgressLogSchema),
    },
  };
}
