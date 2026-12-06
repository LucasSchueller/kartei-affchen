// Timing tests run in their own serial pass (`test:perf`), never next to
// the parallel unit run, so CPU contention cannot fake a regression.
import { describe, expect, it } from 'vitest';
import { clozeNumbers, clozeToPlain } from './cloze.js';
import { renderMarkdown } from './markdown.js';

const hide = { active: 'all', reveal: false } as const;

describe('performance', () => {
  const timed = (fn: () => void): number => {
    const t = Date.now();
    fn();
    return Date.now() - t;
  };
  const inputs: Record<string, string> = {
    'unclosed openers': '{{c1::'.repeat(20000),
    'nested and closed': `${'{{c1::'.repeat(20000)}x${'}}'.repeat(20000)}`,
    'code spans': '`a` '.repeat(20000),
    'unmatched backticks': Array.from({ length: 20000 }, (_, i) => '`'.repeat((i % 50) + 1)).join(
      ' ',
    ),
    'many clozes': '{{c1::a::b}} '.repeat(20000),
    'clozes in code spans': '`{{c1::a}}` '.repeat(20000),
  };
  for (const [name, src] of Object.entries(inputs)) {
    it(`tokenizes ${name} in linear time`, () => {
      expect(timed(() => clozeNumbers(src))).toBeLessThan(200);
      expect(timed(() => clozeToPlain(src))).toBeLessThan(200);
    });
  }
  it('renders many clozes in one paragraph quickly', () => {
    const src = '{{c1::a}} '.repeat(5000);
    // Warm up the parser once so the bound measures steady-state work,
    // not JIT and module start-up under parallel test load.
    renderMarkdown('{{c1::a}} '.repeat(50), { cloze: hide });
    expect(timed(() => renderMarkdown(src, { cloze: hide }))).toBeLessThan(1500);
  });

  it('cloze rendering grows roughly linearly with the input', () => {
    // Load-independent guard against quadratic regressions: 4x input must
    // cost clearly less than the 16x a quadratic algorithm would need.
    renderMarkdown('{{c1::a}} '.repeat(50), { cloze: hide });
    const small = '{{c1::a}} '.repeat(2500);
    const large = '{{c1::a}} '.repeat(10000);
    const best = (src: string) =>
      Math.min(...[0, 1, 2].map(() => timed(() => renderMarkdown(src, { cloze: hide }))));
    const ratio = best(large) / Math.max(best(small), 1);
    expect(ratio).toBeLessThan(8);
  });
});
