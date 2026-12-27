import { describe, expect, it } from 'vitest';
import { pieces } from './syntax';

describe('pieces', () => {
  it.each([
    '',
    'Nur Text',
    '**Fotosynthese**. Sie läuft in den *Chloroplasten* ab.\n\n- eins\n- zwei',
    'Eine {{c1::Blüte}} und {{c2::ein Blatt::grün}} :rot[wichtig]',
    '![](media:72774883-ac53-5342-947e-b329ed23fdc8) [[g:abc|Herz]]',
    '2 * 3 * 4 = 24, a**b, {{c1::offen, :rot[offen, [LB 12]',
  ])('never changes the text: %j', (source) => {
    expect(
      pieces(source)
        .map((p) => p.text)
        .join(''),
    ).toBe(source);
  });

  it('tells the text from its marks', () => {
    expect(pieces('**fett** {{c1::Wort::Tipp}} :gelb[an]')).toEqual([
      { kind: 'syntax', text: '**' },
      { kind: 'bold', text: 'fett' },
      { kind: 'syntax', text: '**' },
      { kind: 'text', text: ' ' },
      { kind: 'syntax', text: '{{c1::' },
      { kind: 'gap', text: 'Wort' },
      { kind: 'syntax', text: '::Tipp' },
      { kind: 'syntax', text: '}}' },
      { kind: 'text', text: ' ' },
      { kind: 'syntax', text: ':gelb[' },
      { kind: 'mark', text: 'an', color: 'gelb' },
      { kind: 'syntax', text: ']' },
    ]);
  });
});
