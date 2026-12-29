import { firstLine, headline, listItem } from '../shared.js';
import type { CardTypeDefinition, FieldIssue } from '../types.js';
import { flowLinks } from './layout.js';
import { flowFieldsSchema, type FlowBox, type FlowFields } from './schema.js';

const HEX = /^#[0-9a-f]{6}$/i;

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
    if (fields.prompt.trim() === '')
      issues.push({ path: 'prompt', messageKey: `${key}.promptEmpty` });
    if (boxes.length < 2) issues.push({ path: 'boxes', messageKey: `${key}.tooFewBoxes` });
    else if (boxes.every((b) => b.given))
      issues.push({ path: 'boxes', messageKey: `${key}.allGiven` });
    if (ids.size !== boxes.length)
      issues.push({ path: 'boxes', messageKey: `${key}.duplicateIds` });
    boxes.forEach((box, i) => {
      if (box.text.trim() === '')
        issues.push({ path: `boxes.${i}.text`, messageKey: `${key}.textEmpty` });
      if (box.color !== undefined && !HEX.test(box.color))
        issues.push({ path: `boxes.${i}.color`, messageKey: `${key}.colorInvalid` });
      if (box.next?.some((l) => !ids.has(l.to) || l.to === box.id))
        issues.push({ path: `boxes.${i}.next`, messageKey: `${key}.targetInvalid` });
    });
    return issues;
  },
  subItems: (fields) =>
    fields.boxes.filter((b) => !b.given).map((b) => ({ id: b.id, label: headline(b.text) })),
};
