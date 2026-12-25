import { describe, expect, it } from 'vitest';
import {
  builtinCardTypes,
  createRegistry,
  generateCardsChecked,
  tableType,
  type TableFields,
} from '../index.js';

const make = (over: Partial<TableFields> = {}): TableFields => ({
  title: 'Der Mars',
  rows: [
    { id: 'x', label: 'Farbe', value: 'rot' },
    { id: 'y', label: 'Monde', value: 'zwei' },
  ],
  mode: 'explore',
  ...over,
});

describe('table type', () => {
  it('has one card in explore mode and one per row in perRow mode', () => {
    expect(createRegistry(builtinCardTypes()).get('table')).toBe(tableType);
    expect(tableType.generateCards(make())).toEqual([{ ordinal: 1, key: 'all' }]);
    expect(generateCardsChecked(tableType, make({ mode: 'perRow' }))).toEqual([
      { ordinal: 1, key: 'r:x' },
      { ordinal: 2, key: 'r:y' },
    ]);
  });

  it('keys follow the row id, not the position', () => {
    const rows = [...make().rows].reverse();
    expect(tableType.generateCards(make({ mode: 'perRow', rows })).map((c) => c.key)).toEqual([
      'r:y',
      'r:x',
    ]);
  });

  it('takes defaults for rows and mode', () => {
    expect(tableType.fieldsSchema.parse({ title: 't' })).toMatchObject({
      rows: [],
      mode: 'explore',
    });
  });

  it('offers rows as sub-items only on the explore card', () => {
    expect(tableType.subItems!(make(), { key: 'all', ordinal: 1 })).toEqual([
      { id: 'x', label: 'Farbe' },
      { id: 'y', label: 'Monde' },
    ]);
    expect(tableType.subItems!(make({ mode: 'perRow' }), { key: 'r:x', ordinal: 1 })).toEqual([]);
  });

  it('faces hide all values, or only the asked one', () => {
    expect(tableType.faces(make(), { key: 'all', ordinal: 1 })).toEqual({
      front: 'Der Mars\n\n- Farbe\n- Monde',
      back: 'Der Mars\n\n- **Farbe:** rot\n- **Monde:** zwei',
    });
    expect(tableType.faces(make({ mode: 'perRow' }), { key: 'r:y', ordinal: 2 })).toEqual({
      front: 'Der Mars\n\n- **Farbe:** rot\n- **Monde:** ?',
      back: '- **Monde:** zwei',
    });
  });

  it('validates title, rows and cells', () => {
    expect(tableType.validate(make())).toEqual([]);
    expect(tableType.validate(make({ title: '', rows: [] })).map((i) => i.path)).toEqual([
      'title',
      'rows',
    ]);
    const rows = [{ id: 'x', label: ' ', value: '' }];
    expect(tableType.validate(make({ rows })).map((i) => i.path)).toEqual([
      'rows.0.label',
      'rows.0.value',
    ]);
  });
});
