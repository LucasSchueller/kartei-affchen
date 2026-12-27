import { firstLine, listItem } from '../shared.js';
import type { CardRef, CardTypeDefinition, FieldIssue } from '../types.js';
import { tableFieldsSchema, type TableFields, type TableRow } from './schema.js';

/** Row asked by a `perRow` card; undefined for the explore card. */
export function tableTargetRow(fields: TableFields, card: CardRef): TableRow | undefined {
  return card.key.startsWith('r:')
    ? fields.rows.find((r) => r.id === card.key.slice(2))
    : undefined;
}

const line = (label: string, value: string): string => listItem(`**${label}:** ${value}`);

export const tableType: CardTypeDefinition<TableFields> = {
  id: 'table',
  version: 1,
  labelKey: 'cardTypes.table.label',
  icon: 'table',
  fieldsSchema: tableFieldsSchema,
  emptyFields: () => ({ title: '', rows: [{ id: 'a', label: '', value: '' }], mode: 'explore' }),
  generateCards: (fields) =>
    fields.mode === 'perRow'
      ? fields.rows.map((row, i) => ({ ordinal: i + 1, key: `r:${row.id}` }))
      : [{ ordinal: 1, key: 'all' }],
  summary: (fields, repeated) => firstLine(fields.title, repeated),
  faces: (fields, card) => {
    const page = (lines: string[]) => [fields.title, '', ...lines].join('\n');
    const target = tableTargetRow(fields, card);
    if (target) {
      return {
        front: page(fields.rows.map((r) => line(r.label, r === target ? '?' : r.value))),
        back: line(target.label, target.value),
      };
    }
    return {
      front: page(fields.rows.map((r) => listItem(r.label))),
      back: page(fields.rows.map((r) => line(r.label, r.value))),
    };
  },
  validate: (fields) => {
    const issues: FieldIssue[] = [];
    const key = 'cardTypes.table.validation';
    if (fields.title.trim() === '') issues.push({ path: 'title', messageKey: `${key}.titleEmpty` });
    if (fields.rows.length === 0) issues.push({ path: 'rows', messageKey: `${key}.noRows` });
    fields.rows.forEach((row, i) => {
      if (row.label.trim() === '') {
        issues.push({ path: `rows.${i}.label`, messageKey: `${key}.labelEmpty` });
      }
      if (row.value.trim() === '') {
        issues.push({ path: `rows.${i}.value`, messageKey: `${key}.valueEmpty` });
      }
    });
    return issues;
  },
  // Only the explore card marks single rows (ReviewLog.failedSubItems).
  subItems: (fields, card) =>
    card.key === 'all' ? fields.rows.map((r) => ({ id: r.id, label: r.label })) : [],
};
