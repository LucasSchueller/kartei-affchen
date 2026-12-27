import { mediaRefs } from '@kartei/content';
import { headline } from '../shared.js';
import type { CardRef, CardSpec, CardTypeDefinition, FieldIssue } from '../types.js';
import { ioFieldsSchema, subItemsOf, type IoFields, type Mask } from './schema.js';

const SUMMARY_MAX = 80;
const EPS = 1e-9;

function inUnit(n: number): boolean {
  return Number.isFinite(n) && n >= 0 && n <= 1;
}

function maskIssues(mask: Mask, index: number): FieldIssue[] {
  const path = `masks.${index}`;
  const coords = [mask.x, mask.y, mask.w, mask.h, ...(mask.points?.flat() ?? [])];
  const issues: FieldIssue[] = [];
  if (!coords.every(inUnit) || mask.x + mask.w > 1 + EPS || mask.y + mask.h > 1 + EPS) {
    issues.push({ path, messageKey: 'note.validation.maskOutOfRange' });
  }
  if (mask.shape === 'polygon' && (mask.points?.length ?? 0) < 3) {
    issues.push({ path: `${path}.points`, messageKey: 'note.validation.polygonPoints' });
  }
  return issues;
}

export const imageOcclusionType: CardTypeDefinition<IoFields> = {
  id: 'image-occlusion',
  version: 1,
  labelKey: 'cardTypes.image-occlusion.label',
  icon: 'image',
  fieldsSchema: ioFieldsSchema,
  emptyFields: () => ({ image: { mediaId: '', width: 0, height: 0 }, mode: 'explore', masks: [] }),
  // Explore: one card `all`. Guess modes: one card `s:<subItemId>` per field.
  generateCards: (fields): CardSpec[] =>
    fields.mode === 'explore'
      ? [{ ordinal: 1, key: 'all' }]
      : subItemsOf(fields).map((item, i) => ({ ordinal: i + 1, key: `s:${item.id}` })),
  // The heading names the picture. Without one, or if many pictures share it, the answers do.
  summary: (fields, repeated) => {
    const title = headline(fields.header ?? '');
    const answers = fields.masks
      .map((m) => m.answer?.trim() ?? '')
      .filter((a) => a !== '')
      .join(', ');
    const text = title !== '' && (answers === '' || !repeated?.has(title)) ? title : answers;
    return text.length > SUMMARY_MAX ? `${text.slice(0, SUMMARY_MAX - 1)}…` : text;
  },
  searchTexts: (fields) => [
    fields.header ?? '',
    ...fields.masks.flatMap((m) => [m.answer ?? '', m.hint ?? '']),
  ],
  faces: (fields, card: CardRef) => {
    const picture = fields.image.mediaId ? `![](media:${fields.image.mediaId})` : '';
    const header = fields.header?.trim() ?? '';
    const image = header === '' ? picture : picture === '' ? header : `${header}\n\n${picture}`;
    const target = card.key.startsWith('s:') ? card.key.slice(2) : undefined;
    const list = subItemsOf(fields)
      .filter((item) => target === undefined || item.id === target)
      .map((item) => `- ${item.label}`)
      .join('\n');
    return { front: image, back: list === '' ? image : `${image}\n\n${list}` };
  },
  validate: (fields) => {
    const issues: FieldIssue[] = [];
    if (!fields.image.mediaId || fields.image.width <= 0 || fields.image.height <= 0) {
      issues.push({ path: 'image', messageKey: 'note.validation.imageMissing' });
    }
    if (fields.masks.length === 0) {
      issues.push({ path: 'masks', messageKey: 'note.validation.masksMissing' });
    }
    fields.masks.forEach((mask, i) => issues.push(...maskIssues(mask, i)));
    return issues;
  },
  mediaIds: (fields) => [
    ...(fields.image.mediaId ? [fields.image.mediaId] : []),
    ...(fields.header ? mediaRefs(fields.header) : []),
  ],
  // Only Explore marks single fields; the guess modes have one card per field.
  subItems: (fields) =>
    fields.mode === 'explore'
      ? subItemsOf(fields).map((item) => ({ id: item.id, label: item.label }))
      : [],
};
