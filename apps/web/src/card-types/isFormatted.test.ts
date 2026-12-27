import { expect, it } from 'vitest';
import { isFormatted } from './isFormatted';

it.each([
  ['Was ist das?', false],
  ['Zwei & drei', false],
  ['Im **rechten** Vorhof', true],
  ['- eins\n- zwei', true],
  ['Bild ![](media:72774883-ac53-5342-947e-b329ed23fdc8)', true],
])('%j is formatted: %s', (source, formatted) => {
  expect(isFormatted(source)).toBe(formatted);
});
