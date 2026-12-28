import { describe, expect, it } from 'vitest';
import { groupTags, tagText } from './tags';

describe('tags with a category', () => {
  it('puts tags of the same category together, plain tags last', () => {
    expect(
      groupTags(['BPR::Instabile Tachykardie', 'Notfall', 'Kartenart::Ablauf', 'BPR::Schock']),
    ).toEqual([
      { category: 'BPR', names: ['Instabile Tachykardie', 'Schock'] },
      { category: 'Kartenart', names: ['Ablauf'] },
      { category: '', names: ['Notfall'] },
    ]);
  });

  it('reads deeper levels as a path', () => {
    expect(groupTags(['Kardio::ACS::STEMI'])).toEqual([
      { category: 'Kardio › ACS', names: ['STEMI'] },
    ]);
    expect(tagText('Kardio::ACS::STEMI')).toBe('Kardio › ACS › STEMI');
  });

  it('copes with empty levels, as imports can bring them', () => {
    expect(tagText('Kardio::')).toBe('Kardio');
    expect(tagText('::')).toBe('::');
    expect(groupTags(['::'])).toEqual([{ category: '', names: ['::'] }]);
  });
});
