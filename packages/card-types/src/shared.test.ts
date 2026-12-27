import { describe, expect, it } from 'vitest';
import { basicType, clozeType } from './index.js';
import { firstLine } from './shared.js';

describe('firstLine', () => {
  it.each([
    ['**Kapitel Pflanzen**\n\nWas macht die Wurzel?', 'Was macht die Wurzel?'],
    ['## Kapitel\nWas macht die Wurzel?', 'Was macht die Wurzel?'],
    // Bold as a whole, but this is the question itself.
    ['**Was macht die Wurzel?**\n\nZwei Punkte', 'Was macht die Wurzel?'],
    // Nothing follows: the heading is all there is.
    ['**Kapitel Pflanzen**', 'Kapitel Pflanzen'],
    ['![](media:abc)\n\nWas ist *hier* zu `sehen`?', 'Was ist hier zu sehen?'],
    ['Siehe [Quelle](https://example.org) und [[n:abc|Blüte]]', 'Siehe Quelle und Blüte'],
    ['a * b * c und snake_case_name', 'a * b * c und snake_case_name'],
  ])('%j is listed as %j', (text, title) => {
    expect(firstLine(text)).toBe(title);
  });

  it('skips titles that many notes share as long as something follows', () => {
    const repeated = new Set(['Kapitel']);
    const fields = (front: string) => ({ front, back: '', reverse: false });
    expect(basicType.summary(fields('Kapitel\nWas ist das?'), repeated)).toBe('Was ist das?');
    expect(basicType.summary(fields('Kapitel'), repeated)).toBe('Kapitel');
  });

  it('leaves a heading out of a cloze title', () => {
    const text = '**Kapitel**\n\nDie {{c1::Wurzel}} nimmt\nWasser auf.';
    expect(clozeType.summary({ text, mode: 'perCloze' })).toBe('Die Wurzel nimmt Wasser auf.');
  });
});
