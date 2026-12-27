import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { clozeNumbers, clozeToPlain } from './cloze.js';
import { htmlToMarkdown } from './html.js';
import { mediaRefs, renderMarkdown } from './markdown.js';

const media: Record<string, string> = {
  'herz.png': 'id-herz',
  'a b.png': 'id-ab',
  'ton.mp3': 'id-ton',
};
const o = { resolveMedia: (name: string): string | null => media[name] ?? null };
const md = (html: string): string => htmlToMarkdown(html, o).markdown;

/** Visible text of rendered HTML with whitespace normalized. */
function visible(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(
      /&(lt|gt|amp|quot);/g,
      (_, n: string) => ({ lt: '<', gt: '>', amp: '&', quot: '"' })[n] ?? '',
    )
    .replace(/\s+/g, ' ')
    .trim();
}

describe('htmlToMarkdown: Anki patterns', () => {
  it.each([
    ['<div>Eins</div><div>Zwei</div>', 'Eins\n\nZwei'],
    ['Eins<br>Zwei', 'Eins\\\nZwei'],
    ['<b>fett</b> und <i>kursiv</i> und <s>weg</s>', '**fett** und *kursiv* und ~~weg~~'],
    ['<strong>a</strong><em>b</em>', '**a**_b_'],
    ['<ul><li>a</li><li>b<ul><li>c</li></ul></li></ul>', '- a\n- b\n  - c'],
    ['<ol><li>a</li><li>b</li></ol>', '1. a\n2. b'],
    ['<h2>Titel</h2>text', '## Titel\n\ntext'],
    ['a&nbsp;b&nbsp;&nbsp;c', 'a b c'],
    ['CO<sub>2</sub>, Na<sup>+</sup>, x<sup>2</sup>', 'CO₂, Na⁺, x²'],
    [
      '<table><tr><th>A</th><th>B</th></tr><tr><td>1<br>2</td><td><div>x</div></td></tr></table>',
      '| A   | B |\n| --- | - |\n| 1 2 | x |',
    ],
    [
      '<a href="https://example.org/x">Link</a> <a href="mailto:a@b.de">Mail</a>',
      '[Link](https://example.org/x) [Mail](mailto:a@b.de)',
    ],
  ])('%s', (html, expected) => {
    expect(md(html)).toBe(expected);
  });

  it('keeps sub/sup with other content as plain text', () => {
    expect(md('x<sub>i</sub> y<sup>n+m</sup>')).toBe('xi yn+m');
  });

  it('keeps block borders when a format wraps blocks', () => {
    expect(md('<b><div>A</div><div>-</div></b>')).toBe('**A**\n\n**-**');
  });

  it('drops text colour, font and underline but keeps the text and counts them', () => {
    const r = htmlToMarkdown(
      '<span style="color: red">rot</span> <font color="#00f" face="x">blau</font> <u>unter</u> <span style="background-color:yellow">gelb</span> <foo>x</foo>',
      o,
    );
    expect(r.markdown).toBe('rot blau unter :gelb[gelb] x');
    expect(r.dropped).toEqual({
      color: 2,
      font: 1,
      underline: 1,
      script: 0,
      unknownTag: 1,
      svg: 0,
    });
  });
});

describe('htmlToMarkdown: untrusted input', () => {
  const attacks: Record<string, string> = {
    script: 'a<script>alert(1)</script>b',
    'event handler': '<img src="herz.png" onerror="alert(1)"><p onclick="alert(2)">x</p>',
    'javascript link': '<a href="javascript:alert(1)">x</a> <a href=" JaVa\nScRiPt:alert(2)">y</a>',
    'data link': '<a href="data:text/html,<script>alert(1)</script>">x</a>',
    iframe: '<iframe src="https://evil.example"></iframe>x',
    'embedded svg':
      '<svg onload="alert(1)"><script>alert(2)</script><a xlink:href="javascript:alert(3)">t</a></svg>x',
    'object/embed/form':
      '<object data="x"></object><embed src="y"><form action="z"><input value="v"><button>b</button></form>x',
    style: '<style>body{background:url(javascript:alert(1))}</style>x',
    'external img':
      '<img src="https://evil.example/t.gif"><img src="data:image/svg+xml;base64,PHN2Zz4=">x',
    'text that looks like html':
      '&lt;script&gt;alert(1)&lt;/script&gt; &lt;img src=x onerror=alert(1)&gt;',
    'raw angle brackets': '<<script>script>alert(1)<</script>/script>',
  };
  it.each(Object.entries(attacks))('%s leaves nothing executable', (_n, html) => {
    const r = md(html);
    const rendered = renderMarkdown(r, { resolveMedia: (id) => `/m/${id}` });
    // Escaped angle brackets (`\<`) in the Markdown are plain text, not tags.
    for (const text of [r.replace(/\\</g, ''), rendered]) {
      expect(text).not.toMatch(/<script|<iframe|<svg|<object|<embed|<form|<input|<button|<style/i);
      expect(text).not.toMatch(/javascript:|data:text|data:image/i);
    }
    expect(rendered).not.toMatch(/<[a-z]+[^>]*\son\w+=/i);
  });

  it('drops elements Anki hides with display: none, so a hidden answer never shows on the front', () => {
    expect(md('<div style="font-size: 20px;display:none">Antwort</div>Frage')).toBe('Frage');
  });

  it('counts removed scripts and svg', () => {
    const r = htmlToMarkdown(
      '<script>x</script><iframe></iframe><svg><g/></svg><svg></svg><form></form>',
      o,
    );
    expect(r.dropped).toMatchObject({ script: 2, svg: 2, unknownTag: 1 });
    expect(r.markdown).toBe('');
  });

  it('keeps the text of absurdly nested markup instead of crashing', () => {
    const depth = 150; // 50000 levels run in html.perf.test.ts
    const r = htmlToMarkdown(`${'<div><b>'.repeat(depth)}tief${'</b></div>'.repeat(depth)}`, o);
    expect(r.markdown).toContain('tief');
  });

  it('survives hostile placeholder characters in the input', () => {
    const r = md('\uF000999\uF000 \uF002\uF003 \uE000\uE001 x');
    expect(r).not.toMatch(/[\uE000-\uE0FF\uF000-\uF003]/);
  });
});

describe('htmlToMarkdown: clozes, math and reserved syntax', () => {
  it('keeps cloze numbers and answer text, also with formatting and hints', () => {
    const html =
      '{{c1::<b>Herz</b>::Organ}} pumpt {{c2::Blut}} durch <i>{{c3::die <u>Lunge</u>}}</i>.<br>{{c1::zweite}}';
    const out = md(html);
    expect(out).toContain('{{c1::**Herz**::Organ}}');
    expect(clozeNumbers(out)).toEqual([1, 2, 3]);
    expect(clozeToPlain(out)).toBe(`[Organ] pumpt […] durch *[…]*.\\\n[…]`);
  });

  it('keeps nested clozes and braces that are no cloze', () => {
    expect(md('{{c1::a {{c2::b}} c}} {x} }} {{d}}')).toBe('{{c1::a {{c2::b}} c}} {x} }} {{d}}');
  });

  it('keeps MathJax literally, decodes entities inside, drops markup', () => {
    expect(md('\\(a &lt; b_1 * c_2\\) und \\[x<br>= y^2 &amp; z\\]')).toBe(
      '\\(a \\< b\\_1 \\* c\\_2\\) und \\[x = y^2 \\& z\\]',
    );
    expect(md('\\(<script>alert(1)</script>x\\)')).not.toMatch(/<script/i);
  });

  it('keeps < and > in math as text, drops only real tags', () => {
    const out = md('\\(x<y, z>w\\) \\(a &lt; b &gt; c\\)');
    expect(visible(renderMarkdown(out))).toBe('(x<y, z>w) (a < b > c)');
  });

  it('cannot smuggle images, media links or boxes through math', () => {
    for (const html of [
      '\\(![x](media:secret)\\)',
      '\\(<img src="x">![y](media:secret)\\)',
      '\\[[a](media:secret)\\]',
      '\\(\n\n:::merke\nboo\n:::\n\\)',
      '\\(<br><br>:::merke<br>boo<br>:::\\)',
      // A backslash before a bracket must not cancel the escaping.
      '\\(\\[t\\](https://x)\\)',
    ]) {
      const out = md(html);
      const rendered = renderMarkdown(out);
      expect(mediaRefs(out)).toEqual([]);
      expect(rendered).not.toMatch(/<img|<a |<aside|media:secret"/);
    }
  });

  it('keeps [[x]] and ::: as plain text', () => {
    const out = md('[[quelle]]<div>:::merke</div><div>Text</div><div>:::</div>');
    const html = renderMarkdown(out);
    expect(html).not.toContain('<aside');
    expect(visible(html)).toBe('[[quelle]] :::merke Text :::');
  });
});

describe('htmlToMarkdown: media', () => {
  it('resolves names with spaces, %20 and entities', () => {
    const r = htmlToMarkdown(
      '<img src="a b.png"><img src="a%20b.png"><img src="a&#32;b.png"><img src="herz.png" alt="x" width=5>',
      o,
    );
    expect(r.markdown).toBe('![](media:id-ab)![](media:id-ab)![](media:id-ab)![](media:id-herz)');
    expect(r.missingMedia).toEqual([]);
  });

  it('reports missing images once and leaves a text marker', () => {
    const r = htmlToMarkdown(
      '<img src="weg.png"> <img src="weg.png"> <img src="data:image/png;base64,AAAA">',
      o,
    );
    expect(r.markdown).toContain('\\[Bild fehlt: weg.png]');
    expect(r.missingMedia).toEqual(['weg.png', 'data-URI']);
  });

  it('turns [sound:] into an audio link, or a marker when missing', () => {
    const r = htmlToMarkdown('Hör [sound:ton.mp3] und [sound:nix.mp3]', o);
    expect(r.markdown).toBe('Hör [Audio: ton.mp3](media:id-ton) und \\[Audio fehlt: nix.mp3]');
    expect(r.missingMedia).toEqual(['nix.mp3']);
  });
});

describe('htmlToMarkdown: text is preserved', () => {
  const word = fc.stringMatching(/^[A-Za-z0-9äöü.,:;!?*_#|~<>&\[\]()+=-]{1,8}$/);
  const text = fc.array(word, { minLength: 1, maxLength: 4 }).map((w) => w.join(' '));
  const esc = (s: string): string =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const html: fc.Arbitrary<string> = fc.letrec<{ leaf: string; node: string }>((tie) => ({
    leaf: text.map(esc),
    node: fc.oneof(
      { depthSize: 'small' },
      tie('leaf'),
      fc
        .tuple(fc.constantFrom('b', 'i', 'span', 'u', 'font'), tie('node'))
        .map(([t, c]) => `<${t}>${c}</${t}>`),
      fc
        .array(tie('node'), { minLength: 1, maxLength: 3 })
        .map((a) => a.map((c) => `<div>${c}</div>`).join('')),
      fc.array(tie('leaf'), { minLength: 2, maxLength: 3 }).map((a) => a.join('<br>')),
    ),
  })).node;

  it('visible text of the HTML equals that of the rendered Markdown', () => {
    fc.assert(
      fc.property(html, (h) => {
        const expected = visible(h.replace(/<br>/g, ' ').replace(/<\/div>/g, ' '));
        const actual = visible(renderMarkdown(md(h)));
        expect(actual).toBe(expected);
      }),
      { numRuns: 300 },
    );
  });
});
