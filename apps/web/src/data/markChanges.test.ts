import { describe, expect, it } from 'vitest';
import { markChanges } from './markChanges';

describe('markChanges', () => {
  it('marks the words that differ, neighbours together', () => {
    expect(
      markChanges('Die Wurzel nimmt Wasser auf.', 'Die Wurzel nimmt viel frisches Wasser auf.'),
    ).toEqual([
      'Die Wurzel nimmt Wasser auf.',
      'Die Wurzel nimmt :gruen[viel frisches] Wasser auf.',
    ]);
    expect(markChanges('etwa 5 cm lang', 'etwa 7 cm lang')).toEqual([
      'etwa :rot[5] cm lang',
      'etwa :gruen[7] cm lang',
    ]);
  });

  it('leaves markup, clozes and images alone', () => {
    const [before, after] = markChanges(
      'Das ist **dick** und {{c1::rund}} ![](media:a) hier',
      'Das ist **dünn** und {{c1::spitz}} ![](media:b) hier',
    );
    expect(before).toBe('Das ist **dick** und {{c1::rund}} ![](media:a) hier');
    expect(after).toBe('Das ist **dünn** und {{c1::spitz}} ![](media:b) hier');
  });

  it.each([
    ['a formula', 'gilt $a + b$ hier', 'gilt $a + c$ hier'],
    ['code', 'ruf `a b` auf', 'ruf `a c` auf'],
    ['highlights', 'ein :rot[altes Wort] hier', 'ein :rot[neues Wort] hier'],
    ['another text', 'eins zwei drei vier', 'fünf sechs sieben acht'],
  ])('shows %s without marks', (_name, before, after) => {
    expect(markChanges(before, after)).toEqual([before, after]);
  });
});
