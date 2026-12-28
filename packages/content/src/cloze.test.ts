import { describe, expect, it } from 'vitest';
import { clozeNumbers, clozeToPlain, insertCloze } from './cloze.js';
import { mediaRefs, renderMarkdown } from './markdown.js';

const hide = { active: 'all', reveal: false } as const;
const show = { active: 'all', reveal: true } as const;

describe('cloze rendering', () => {
  it('hides with hint and reveals the answer', () => {
    const src = 'Dosis: {{c1::250 mg::Dosis}} i.v.';
    expect(renderMarkdown(src, { cloze: hide })).toBe(
      '<p>Dosis: <span class="cloze cloze-hidden" data-cloze="1">[Dosis]</span> i.v.</p>',
    );
    expect(renderMarkdown(src, { cloze: show })).toBe(
      '<p>Dosis: <span class="cloze cloze-revealed" data-cloze="1">250 mg</span> i.v.</p>',
    );
  });
  it('uses an ellipsis without hint', () => {
    expect(renderMarkdown('{{c1::x}}', { cloze: hide })).toContain('[…]');
  });
  it('handles answers with colon, bold and brackets', () => {
    expect(renderMarkdown('{{c2::x:y}}', { cloze: show })).toContain('>x:y</span>');
    expect(renderMarkdown('{{c2::x:y}}', { cloze: hide })).not.toContain('x:y');
    expect(renderMarkdown('a {{c1::**fett**}} b', { cloze: show })).toContain(
      '<span class="cloze cloze-revealed" data-cloze="1"><strong>fett</strong></span>',
    );
    expect(renderMarkdown('a {{c1::**fett**}} b', { cloze: hide })).not.toContain('fett');
    expect(renderMarkdown('{{c1::a]b}} [x]', { cloze: show })).toContain('>a]b</span>');
    expect(renderMarkdown('{{c1::a]b}}', { cloze: hide })).toContain('[…]');
  });
  it('treats the same number twice as two spans with one number', () => {
    const html = renderMarkdown('{{c1::a}} und {{c1::b}}', { cloze: hide });
    expect(html.match(/data-cloze="1"/g)).toHaveLength(2);
    expect(html).not.toMatch(/>a<|>b</);
  });
  it('renders inactive clozes as plain text', () => {
    const html = renderMarkdown('{{c1::a}} {{c2::b::h}}', {
      cloze: { active: [2], reveal: false },
    });
    expect(html).toBe('<p>a <span class="cloze cloze-hidden" data-cloze="2">[h]</span></p>');
    expect(renderMarkdown('{{c1::a}} {{c2::b}}', { cloze: { active: [], reveal: false } })).toBe(
      '<p>a b</p>',
    );
  });
  it("supports active: 'all'", () => {
    const html = renderMarkdown('{{c1::a}} {{c2::b}}', { cloze: hide });
    expect(html.match(/cloze-hidden/g)).toHaveLength(2);
  });
  it('keeps unclosed clozes literal', () => {
    expect(renderMarkdown('x {{c1::foo', { cloze: hide })).toBe('<p>x {{c1::foo</p>');
    expect(renderMarkdown('{{c1::a\n\nb}}', { cloze: hide })).toBe('<p>{{c1::a</p>\n<p>b}}</p>');
  });
  it('keeps clozes in code literal', () => {
    expect(renderMarkdown('`{{c1::a}}`', { cloze: hide })).toBe('<p><code>{{c1::a}}</code></p>');
    const fenced = renderMarkdown('```\n{{c1::a::h}}\n```', { cloze: hide });
    expect(fenced).toContain('{{c1::a::h}}');
    expect(fenced).not.toContain('cloze');
  });
  it('restores literal text if a marker ends up inside code', () => {
    // Indented code is not detected on source level; the original must come back.
    const html = renderMarkdown('    {{c1::a::h}}', { cloze: hide });
    expect(html).toContain('{{c1::a::h}}');
    expect(html).not.toMatch(/[-]/);
  });
  it('ignores private-use characters in the input', () => {
    const forged = '0geheim0';
    const html = renderMarkdown(forged, { cloze: hide });
    expect(html).toBe('<p>0geheim0</p>');
    expect(html).not.toContain('cloze');
    expect(html).not.toMatch(/[-]/);
  });
  it('keeps cloze syntax literal without the option', () => {
    expect(renderMarkdown('{{c1::a}}')).toBe('<p>{{c1::a}}</p>');
  });
  it('lets the outer cloze win over nested ones', () => {
    const html = renderMarkdown('{{c1::a {{c2::b}} c}}', { cloze: show });
    expect(html).toContain('>a {{c2::b}} c</span>');
    expect(clozeNumbers('{{c1::a {{c2::b}} c}}')).toEqual([1]);
  });
  it('degrades gracefully when markers span formatting', () => {
    const html = renderMarkdown('**a {{c1::b** c}}', { cloze: show });
    expect(html).not.toMatch(/[-]/);
    expect(html).toContain('b');
  });
  it('works inside lists and tables', () => {
    expect(renderMarkdown('- {{c1::a}}', { cloze: hide })).toContain('cloze-hidden');
    expect(renderMarkdown('| h |\n|---|\n| {{c1::a}} |', { cloze: hide })).toContain(
      'cloze-hidden',
    );
  });

  describe('XSS', () => {
    const evil = [
      '<script>alert(1)</script>',
      '<img src=x onerror=alert(1)>',
      '"><svg onload=alert(1)>',
      '[a](javascript:alert(1))',
    ];
    it.each(evil)('removes active HTML from answer and hint: %s', (payload) => {
      for (const src of [`{{c1::${payload}}}`, `{{c1::a::${payload}}}`]) {
        for (const cloze of [hide, show]) {
          const html = renderMarkdown(src, { cloze });
          expect(html).not.toMatch(/<(script|img|svg)[\s>]|<[^>]*(href=|\son\w+=)/i);
          // Only harmless elements; text from answer and hint is escaped.
          for (const tag of html.match(/<[a-z]+/gi) ?? []) {
            expect(['<p', '<span', '<a']).toContain(tag);
          }
        }
      }
    });
    it('escapes the hint as text', () => {
      const html = renderMarkdown('{{c1::a::<b>x</b>}}', { cloze: hide });
      expect(html).not.toContain('<b>');
    });
    it('does not let users create cloze spans or attributes with raw HTML', () => {
      const html = renderMarkdown(
        '<span class="cloze cloze-hidden" data-cloze="1" title="t" onclick="x()">a</span>',
        { cloze: hide },
      );
      expect(html).not.toMatch(/<span|onclick|data-cloze/);
    });
    it('emits exactly the expected attributes on cloze spans', () => {
      const html = renderMarkdown('{{c1::a}}', { cloze: show });
      expect(html).toBe('<p><span class="cloze cloze-revealed" data-cloze="1">a</span></p>');
    });
    it('keeps the existing media protections inside clozes', () => {
      const html = renderMarkdown('{{c1::![x](javascript:alert(1))}}', { cloze: show });
      expect(html).not.toMatch(/javascript:/i);
      const ok = renderMarkdown('{{c1::![x](media:a)}}', {
        cloze: show,
        resolveMedia: () => 'blob:http://x/abc',
      });
      expect(ok).toContain('src="blob:http://x/abc"');
    });
  });
});

describe('clozeNumbers', () => {
  it('returns sorted unique numbers', () => {
    expect(clozeNumbers('{{c3::a}} {{c1::b}} {{c3::c::h}}')).toEqual([1, 3]);
    expect(clozeNumbers('keine')).toEqual([]);
    expect(clozeNumbers('`{{c1::a}}` {{c2::b')).toEqual([]);
  });
});

describe('clozeToPlain', () => {
  const src = '{{c1::a::h}} und {{c2::b}}';
  it('hides active and shows inactive clozes', () => {
    expect(clozeToPlain(src)).toBe('[h] und […]');
    expect(clozeToPlain(src, { active: [2] })).toBe('a und […]');
  });
  it('reveals answers', () => {
    expect(clozeToPlain(src, { reveal: true })).toBe('a und b');
  });
  it('keeps literal text', () => {
    expect(clozeToPlain('x {{c1::foo `{{c2::y}}`')).toBe('x {{c1::foo `{{c2::y}}`');
  });
});

describe('insertCloze', () => {
  it('wraps a selection with the next number', () => {
    const src = 'Das {{c1::A}} ist B';
    const r = insertCloze(src, src.length - 1, src.length, { same: false });
    expect(r.text).toBe('Das {{c1::A}} ist {{c2::B}}');
    expect(r.text.slice(r.selStart, r.selEnd)).toBe('B');
  });
  it('inserts an empty cloze at the cursor', () => {
    const r = insertCloze('ab', 1, 1, { same: false });
    expect(r).toEqual({ text: 'a{{c1::}}b', selStart: 7, selEnd: 7 });
  });
  it('same:true uses the highest number, 1 without clozes', () => {
    const src = '{{c1::a}} {{c4::b}} x';
    expect(insertCloze(src, src.length - 1, src.length, { same: true }).text).toContain(
      '{{c4::x}}',
    );
    expect(insertCloze('x', 0, 1, { same: true }).text).toBe('{{c1::x}}');
  });
  it('accepts a reversed selection', () => {
    expect(insertCloze('abc', 2, 1, { same: false }).text).toBe('a{{c1::b}}c');
  });
});

describe('mediaRefs', () => {
  it('lists unique media ids in order', () => {
    expect(
      mediaRefs('![a](media:x1) text ![b](media:y2)\n\n- ![](media:x1)\n\n![c](https://e/x.png)'),
    ).toEqual(['x1', 'y2']);
  });
  it('ignores code and non-media images', () => {
    expect(mediaRefs('`![a](media:x)` ![b](other:y)')).toEqual([]);
    expect(mediaRefs('')).toEqual([]);
  });
  it('finds refs inside clozes', () => {
    expect(mediaRefs('{{c1::![a](media:q)}}')).toEqual(['q']);
  });
});

describe('inline citations', () => {
  const resolveSource = (s: string) =>
    s === 'NS' ? { label: 'NS S.', title: 'Notfallsanitäter Skript' } : undefined;
  it('renders known short names', () => {
    expect(renderMarkdown('Siehe [NS 529].', { resolveSource })).toBe(
      '<p>Siehe <span class="beleg" title="Notfallsanitäter Skript">NS S. 529</span>.</p>',
    );
    expect(renderMarkdown('[NS 12a-14]', { resolveSource })).toContain('class="beleg"');
  });
  it('keeps unknown short names and missing resolver literal', () => {
    expect(renderMarkdown('[XX 5]', { resolveSource })).toBe('<p>[XX 5]</p>');
    expect(renderMarkdown('[NS 529]')).toBe('<p>[NS 529]</p>');
    expect(renderMarkdown('[NS abc]', { resolveSource })).toBe('<p>[NS abc]</p>');
  });
  it('keeps real links as links', () => {
    const html = renderMarkdown('[NS 529](https://example.org)', { resolveSource });
    expect(html).toBe('<p><a href="https://example.org">NS 529</a></p>');
  });
  it('escapes label and title', () => {
    const html = renderMarkdown('[NS 1]', {
      resolveSource: () => ({ label: '<script>x</script>', title: '"><img src=x onerror=y>' }),
    });
    expect(html).toMatch(/^<p><span class="beleg" title="[^"]*">[^<]*<\/span><\/p>$/);
  });
  it('links a citation whose source has a web address', () => {
    const html = renderMarkdown('[NS 529]', {
      resolveSource: () => ({ label: 'NS', title: 'Skript', url: 'https://example.org/ns.pdf' }),
    });
    expect(html).toBe(
      '<p><a class="beleg" href="https://example.org/ns.pdf" title="Skript" target="_blank" rel="noopener noreferrer">NS 529</a></p>',
    );
  });
  it('never puts a citation link into another link', () => {
    const html = renderMarkdown('[siehe [NS 529]][r]\n\n[r]: https://example.org/a', {
      resolveSource: () => ({ label: 'NS', url: 'https://example.org/ns.pdf' }),
    });
    expect(html.match(/<a /g)).toHaveLength(1);
    expect(html).toContain('href="https://example.org/a"');
  });
  it('keeps a citation with an unsafe address as text', () => {
    const html = renderMarkdown('[NS 529]', {
      resolveSource: () => ({ label: 'NS', url: 'javascript:alert(1)' }),
    });
    expect(html).toBe('<p><span class="beleg">NS 529</span></p>');
  });
  it('does not touch code', () => {
    expect(renderMarkdown('`[NS 5]`', { resolveSource })).toBe('<p><code>[NS 5]</code></p>');
  });
  it('works together with clozes', () => {
    const html = renderMarkdown('{{c1::a [NS 3]}}', { resolveSource, cloze: show });
    expect(html).toContain('class="beleg"');
    expect(html).toContain('cloze-revealed');
  });
});

describe('cloze rendering, individually revealed', () => {
  const src = 'A {{c1::eins}} B {{c2::zwei}} C {{c1::drei::Hinweis}}';
  const opts = (revealed: number[]) => ({
    cloze: { active: 'all' as const, reveal: false, revealed },
  });
  it('numbers the hidden spans in document order', () => {
    const html = renderMarkdown(src, opts([]));
    expect(html).toContain('data-cloze="1" data-cloze-index="0">[…]');
    expect(html).toContain('data-cloze="2" data-cloze-index="1">[…]');
    expect(html).toContain('data-cloze="1" data-cloze-index="2">[Hinweis]');
    expect(html).not.toContain('eins');
  });
  it('opens only the chosen index, even for a repeated cloze number', () => {
    const html = renderMarkdown(src, opts([2]));
    expect(html).toContain('cloze-revealed" data-cloze="1" data-cloze-index="2">drei');
    expect(html).not.toContain('eins');
    expect(html).not.toContain('zwei');
  });
  it('keeps the plain output free of the index attribute', () => {
    expect(renderMarkdown(src, { cloze: { active: 'all', reveal: false } })).not.toContain(
      'data-cloze-index',
    );
  });
});
