import { basicType } from './basic/definition.js';
import { choiceType } from './choice/definition.js';
import { clozeType } from './cloze/definition.js';
import { explainType } from './explain/definition.js';
import { flowType } from './flow/definition.js';
import { freeTextType } from './free-text/definition.js';
import { imageOcclusionType } from './image-occlusion/definition.js';
import { matchType } from './match/definition.js';
import { mnemonicType } from './mnemonic/definition.js';
import { sequenceType } from './sequence/definition.js';
import { tableType } from './table/definition.js';
import type { CardRef, CardSpec, CardTypeDefinition } from './types.js';

export * from './types.js';
export { basicFieldsSchema, type BasicFields } from './basic/schema.js';
export { basicType } from './basic/definition.js';
export {
  choiceFieldsSchema,
  choiceOptionSchema,
  type ChoiceFields,
  type ChoiceOption,
} from './choice/schema.js';
export { choiceType, orderOptions } from './choice/definition.js';
export { clozeFieldsSchema, type ClozeFields } from './cloze/schema.js';
export { clozeType } from './cloze/definition.js';
export { explainFieldsSchema, type ExplainFields } from './explain/schema.js';
export { explainType } from './explain/definition.js';
export { freeTextFieldsSchema, type FreeTextFields } from './free-text/schema.js';
export {
  freeTextType,
  hasKeywords,
  matchKeywords,
  normalizeForMatch,
  type KeywordMatch,
} from './free-text/definition.js';
export * from './image-occlusion/index.js';
export {
  sequenceFieldsSchema,
  sequenceStepSchema,
  type SequenceFields,
  type SequenceStep,
} from './sequence/schema.js';
export { orderSteps, sequenceType, wrongPositions } from './sequence/definition.js';
export {
  tableFieldsSchema,
  tableRowSchema,
  type TableFields,
  type TableRow,
} from './table/schema.js';
export { tableTargetRow, tableType } from './table/definition.js';

export {
  mnemonicFieldsSchema,
  mnemonicLetterSchema,
  type MnemonicFields,
  type MnemonicLetter,
} from './mnemonic/schema.js';
export { mnemonicType } from './mnemonic/definition.js';

export {
  matchFieldsSchema,
  matchPairSchema,
  type MatchFields,
  type MatchPair,
} from './match/schema.js';
export { matchType, orderRights, wrongPairs, type MatchAssignment } from './match/definition.js';

export {
  flowBoxSchema,
  flowFieldsSchema,
  flowLinkSchema,
  FLOW_KINDS,
  FLOW_SHAPES,
  type FlowBox,
  type FlowFields,
  type FlowKind,
  type FlowLink,
  type FlowOriginal,
  type FlowPoint,
  type FlowShape,
} from './flow/schema.js';
export {
  flowLook,
  flowOutline,
  flowPaths,
  flowSheet,
  flowSheetLines,
  stripeWidth,
  type FlowLook,
  type FlowPath,
  type FlowRect,
} from './flow/look.js';
export { flowType } from './flow/definition.js';
export {
  flowLinks,
  layoutFlow,
  type FlowCell,
  type FlowEdge,
  type FlowLayout,
} from './flow/layout.js';

export const packageName = '@kartei/card-types';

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

/**
 * Migrates stored fields from an older type version (if the definition can),
 * then validates them. Throws a ZodError when the result is invalid.
 */
export function parseFields<F>(def: CardTypeDefinition<F>, raw: unknown, fromVersion: number): F {
  const input = fromVersion < def.version && def.migrate ? def.migrate(raw, fromVersion) : raw;
  return def.fieldsSchema.parse(input);
}

/** Generates card specs and throws if two specs share a key (empty key falls back to the ordinal). */
export function generateCardsChecked<F>(def: CardTypeDefinition<F>, fields: F): CardSpec[] {
  const specs = def.generateCards(fields);
  const seen = new Set<string>();
  for (const spec of specs) {
    const key = spec.key || String(spec.ordinal);
    if (seen.has(key)) throw new Error(`Duplicate card key "${key}" in card type ${def.id}`);
    seen.add(key);
  }
  return specs;
}

/** All built-in card types, in display order. */
export function builtinCardTypes(): readonly CardTypeDefinition<unknown>[] {
  return [
    basicType,
    choiceType,
    freeTextType,
    explainType,
    imageOcclusionType,
    clozeType,
    sequenceType,
    flowType,
    tableType,
    mnemonicType,
    matchType,
  ];
}

/** True if this app version can edit the note (its type version is not newer than the definition). */
export function canEdit(def: CardTypeDefinition<unknown>, note: { typeVersion: number }): boolean {
  return note.typeVersion <= def.version;
}

const MEDIA_REF = /media:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/gi;

function scanStrings(value: unknown, out: string[]): void {
  if (typeof value === 'string') {
    for (const m of value.matchAll(MEDIA_REF)) out.push(m[1] as string);
  } else if (Array.isArray(value)) {
    for (const v of value) scanStrings(v, out);
  } else if (value !== null && typeof value === 'object') {
    for (const v of Object.values(value)) scanStrings(v, out);
  }
}

/** `def.mediaIds` or a recursive scan of all strings for `media:<uuid>`; unique, in order of appearance. */
export function collectMediaIds(def: CardTypeDefinition<unknown>, fields: unknown): string[] {
  const ids: string[] = [];
  if (def.mediaIds) ids.push(...def.mediaIds(fields));
  else scanStrings(fields, ids);
  return [...new Set(ids)];
}

/** Card ref of a stored card (key from `generateCards` by ordinal); undefined if it no longer exists in the fields. */
export function cardRefFor(
  def: CardTypeDefinition<unknown>,
  fields: unknown,
  ordinal: number,
): CardRef | undefined {
  const spec = def.generateCards(fields).find((s) => s.ordinal === ordinal);
  return spec ? { key: spec.key, ordinal: spec.ordinal } : undefined;
}
