// Timing tests run in their own serial pass (`test:perf`), never next to
// the parallel unit run, so CPU contention cannot fake a regression.
import { describe, expect, it } from 'vitest';
import { htmlToMarkdown } from './html.js';

const o = { resolveMedia: (n: string): string | null => (n === 'a.png' ? 'id' : null) };

function timed(html: string): number {
  const t = Date.now();
  htmlToMarkdown(html, o);
  return Date.now() - t;
}

describe('htmlToMarkdown performance', () => {
  const unit: Record<string, string> = {
    paragraphs: '<div>Text <b>fett</b> und <i>kursiv</i></div>',
    'clozes with hints': '{{c1::<b>a</b>::h}} ',
    'unclosed clozes': '{{c1::',
    'unclosed math': '\\(a ',
    'unclosed sound': '[sound:',
    images: '<img src="a.png"> ',
    'list items': '<ul><li>x</li></ul>',
    'table rows': '<table><tr><td>1</td><td>2</td></tr></table>',
  };
  for (const [name, part] of Object.entries(unit)) {
    it(`scales linearly with ${name}`, () => {
      timed(part.repeat(500)); // warm up
      // Best of three each to keep one-off GC pauses out of the ratio.
      const best = (n: number): number => Math.min(...[0, 1, 2].map(() => timed(part.repeat(n))));
      const small = Math.max(best(2000), 5);
      const large = best(8000);
      // 4x input: linear is about 4x; quadratic would be about 16x.
      expect(large / small).toBeLessThan(9);
    }, 60_000);
  }

  it('keeps the text of 50000 levels of nested markup', () => {
    const depth = 50000;
    const r = htmlToMarkdown(`${'<div><b>'.repeat(depth)}tief${'</b></div>'.repeat(depth)}`, o);
    expect(r.markdown).toContain('tief');
  }, 60_000);
});
