import { describe, expect, it } from 'vitest';
import { clozeNumbers, clozeToPlain } from './cloze.js';
import { renderMarkdown } from './markdown.js';

const hide = { active: 'all', reveal: false } as const;
const show = { active: 'all', reveal: true } as const;
const PRIVATE = /[-]/;

describe('clozes crossing formatting boundaries', () => {
  const variants = [
    '*{{c1::geheim*}}',
    '{{c1::*geheim}}*',
    '**{{c1::geheim** mehr}}',
    '{{c1::mehr **geheim}} x**',
    '<b>{{c1::geheim</b>}}',
    '> {{c1::geheim\n> nochmal}}',
    '- {{c1::geheim\n- mehr}}',
    '*a* {{c1::*geheim* mehr *noch}}*',
    '[{{c1::geheim](http://x.test)}}',
    'vor *{{c1::geheim* danach}} Ende',
  ];
  it.each(variants)('never shows the answer while hidden: %j', (src) => {
    const html = renderMarkdown(src, { cloze: hide });
    expect(html).not.toContain('geheim');
    expect(html).not.toContain('mehr');
    expect(html).not.toContain('noch');
    expect(html).toContain('[…]');
    expect(html).not.toMatch(PRIVATE);
  });
  it.each(variants)('shows text without markers when revealed: %j', (src) => {
    const html = renderMarkdown(src, { cloze: show });
    expect(html).toContain('geheim');
    expect(html).not.toMatch(PRIVATE);
    expect(html).not.toContain('{{c1');
  });
  it('shows the hint instead of the answer', () => {
    const html = renderMarkdown('*{{c1::geheim*::Tipp}}', { cloze: hide });
    expect(html).toContain('[Tipp]');
    expect(html).not.toContain('geheim');
  });
  it('keeps text before a crossing cloze', () => {
    expect(renderMarkdown('vor *{{c1::geheim*}}', { cloze: hide })).toContain('vor ');
  });
  it('keeps inactive crossing clozes as plain text', () => {
    const html = renderMarkdown('*{{c1::sichtbar*}}', { cloze: { active: [2], reveal: false } });
    expect(html).toContain('sichtbar');
  });
});

describe('clozes in attributes', () => {
  it('does not leave marker digits or answers in alt text', () => {
    expect(renderMarkdown('![a {{c1::geheim::H}} b](media:x)', { cloze: hide })).toBe(
      '<p>a [H] b</p>',
    );
    expect(renderMarkdown('![a {{c1::geheim}} b](media:x)', { cloze: show })).toBe(
      '<p>a geheim b</p>',
    );
  });
  it('does not leave answers in alt or title of resolved images', () => {
    const html = renderMarkdown('![{{c1::geheim}}](media:x "T {{c1::geheim}}")', {
      cloze: hide,
      resolveMedia: () => 'blob:http://x/a',
    });
    expect(html).not.toContain('geheim');
    expect(html).not.toMatch(PRIVATE);
  });
  it('does not leak answers in link titles or urls', () => {
    const html = renderMarkdown('[x](http://e.test/{{c1::geheim}} "{{c1::geheim}}")', {
      cloze: hide,
    });
    expect(html).not.toContain('geheim');
  });
  it('drops half clozes in attributes', () => {
    const html = renderMarkdown('![{{c1::geheim](media:x) und }}', { cloze: hide });
    expect(html).not.toContain('geheim');
    expect(html).not.toMatch(PRIVATE);
  });
});

describe('cloze numbers', () => {
  it('accepts 1 to 999 only', () => {
    expect(clozeNumbers('{{c1::a}} {{c999::b}}')).toEqual([1, 999]);
    expect(clozeNumbers('{{c0::a}} {{c1000::b}} {{c01::c}}')).toEqual([1]);
    expect(renderMarkdown('{{c1000::a}}', { cloze: hide })).toBe('<p>{{c1000::a}}</p>');
    expect(renderMarkdown('{{c0::a}}', { cloze: hide })).toBe('<p>{{c0::a}}</p>');
    expect(clozeToPlain('{{c1000::a}} {{c2::b}}')).toBe('{{c1000::a}} […]');
  });
});

describe('citation titles', () => {
  it('sets title only on citation spans', () => {
    const html = renderMarkdown('[NS 1] {{c1::a}}', {
      resolveSource: () => ({ label: 'NS', title: 'Titel' }),
      cloze: show,
    });
    expect(html).toContain('<span class="beleg" title="Titel">NS 1</span>');
    expect(html).toContain('<span class="cloze cloze-revealed" data-cloze="1">a</span>');
    expect(html).not.toContain('data-beleg');
  });
  it('omits title when the source has none', () => {
    expect(renderMarkdown('[NS 1]', { resolveSource: () => ({ label: 'NS' }) })).toBe(
      '<p><span class="beleg">NS 1</span></p>',
    );
  });
});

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
    expect(timed(() => renderMarkdown(src, { cloze: hide }))).toBeLessThan(1500);
  });
});
