import { firstLine, headline, listItem } from '../shared.js';
import type { CardTypeDefinition, FieldIssue } from '../types.js';
import { flowLinks } from './layout.js';
import { FLOW_HEX, isFlowKind } from './look.js';
import { flowFieldsSchema, type FlowBox, type FlowFields } from './schema.js';

const COLORS = ['color', 'colorTo', 'textColor', 'border'] as const;

/** Text of a box with its ways, as far as they do not simply lead to the next box. */
function described(boxes: readonly FlowBox[], index: number): string {
  const box = boxes[index]!;
  const numberOf = (id: string) => boxes.findIndex((b) => b.id === id) + 1;
  const links = flowLinks(boxes, index).filter((l) => numberOf(l.to) > 0);
  const plain = links.length === 1 && !links[0]!.label && numberOf(links[0]!.to) === index + 2;
  if (plain || links.length === 0) return box.text;
  const ways = links.map(
    (l) => `${l.label?.trim() ? `${l.label.trim()} ` : ''}→ ${numberOf(l.to)}`,
  );
  return `${box.text} (${ways.join(', ')})`;
}

export const flowType: CardTypeDefinition<FlowFields> = {
  id: 'flow',
  version: 1,
  labelKey: 'cardTypes.flow.label',
  icon: 'workflow',
  fieldsSchema: flowFieldsSchema,
  emptyFields: () => ({
    prompt: '',
    boxes: [
      { id: 'a', text: '' },
      { id: 'b', text: '' },
    ],
  }),
  generateCards: () => [{ ordinal: 1, key: 'all' }],
  summary: (fields, repeated) => firstLine(fields.prompt, repeated),
  searchTexts: (fields) => [
    fields.prompt,
    ...fields.boxes.flatMap((b) => [b.text, ...(b.next ?? []).map((l) => l.label ?? '')]),
  ],
  faces: (fields) => {
    const page = (lines: string[]) => [fields.prompt, '', ...lines].join('\n');
    return {
      front: page(fields.boxes.map((b, i) => listItem(b.given ? b.text : '?', `${i + 1}.`))),
      back: page(fields.boxes.map((_, i) => listItem(described(fields.boxes, i), `${i + 1}.`))),
    };
  },
  validate: (fields) => {
    const issues: FieldIssue[] = [];
    const key = 'cardTypes.flow.validation';
    const { boxes } = fields;
    const ids = new Set(boxes.map((b) => b.id));
    const loose = new Set(boxes.filter((b) => b.loose).map((b) => b.id));
    if (fields.prompt.trim() === '')
      issues.push({ path: 'prompt', messageKey: `${key}.promptEmpty` });
    if (boxes.length < 2) issues.push({ path: 'boxes', messageKey: `${key}.tooFewBoxes` });
    else if (boxes.every((b) => b.given))
      issues.push({ path: 'boxes', messageKey: `${key}.allGiven` });
    if (fields.original && !(fields.original.w > 0 && fields.original.h > 0))
      issues.push({ path: 'original', messageKey: `${key}.sheetInvalid` });
    const sheetColors = [
      fields.original?.background,
      ...(fields.original?.lines ?? []).map((l) => l.color),
    ];
    if (sheetColors.some((c) => c !== undefined && !FLOW_HEX.test(c)))
      issues.push({ path: 'original', messageKey: `${key}.colorInvalid` });
    if (ids.size !== boxes.length)
      issues.push({ path: 'boxes', messageKey: `${key}.duplicateIds` });
    boxes.forEach((box, i) => {
      // A frame or a coloured area of the original may be empty.
      if (box.text.trim() === '' && !(box.loose && box.given && fields.original))
        issues.push({ path: `boxes.${i}.text`, messageKey: `${key}.textEmpty` });
      if (COLORS.some((c) => box[c] !== undefined && !FLOW_HEX.test(box[c])))
        issues.push({ path: `boxes.${i}.color`, messageKey: `${key}.colorInvalid` });
      if (box.next?.some((l) => !ids.has(l.to) || l.to === box.id || loose.has(l.to)))
        issues.push({ path: `boxes.${i}.next`, messageKey: `${key}.targetInvalid` });
      if (box.next?.some((l) => l.color !== undefined && !FLOW_HEX.test(l.color)))
        issues.push({ path: `boxes.${i}.next`, messageKey: `${key}.colorInvalid` });
      if (box.kind !== undefined && !isFlowKind(box.kind))
        issues.push({ path: `boxes.${i}.kind`, messageKey: `${key}.kindUnknown` });
      if (fields.original && !(box.at && box.at.w > 0 && box.at.h > 0))
        issues.push({ path: `boxes.${i}.at`, messageKey: `${key}.placeMissing` });
    });
    return issues;
  },
  hidden: (fields) => (fields.original ? [{ labelKey: 'cardTypes.flow.hasOriginal' }] : []),
  subItems: (fields) =>
    fields.boxes.filter((b) => !b.given).map((b) => ({ id: b.id, label: headline(b.text) })),
};
