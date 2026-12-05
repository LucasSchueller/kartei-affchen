import { describe, expect, it } from 'vitest';
import { renderMarkdown } from './markdown.js';

describe('renderMarkdown', () => {
  it('renders GFM', () => {
    expect(renderMarkdown('~~x~~ | a')).toContain('<del>x</del>');
    expect(renderMarkdown('| a | b |\n|---|---|\n| 1 | 2 |')).toContain('<table>');
  });
  it.each(['merke', 'cave', 'vertiefung'])('renders box %s', (n) => {
    const html = renderMarkdown(`:::${n}\nInhalt **fett**\n:::`);
    expect(html).toContain(`<aside class="box box-${n}">`);
    expect(html).toContain('<strong>fett</strong>');
  });
  it('strips scripts, handlers and javascript links', () => {
    const html = renderMarkdown(
      '<script>alert(1)</script>\n\n<img src="x" onerror="alert(1)">\n\n[a](javascript:alert(1))\n\n![b](javascript:alert(2))',
    );
    expect(html).not.toMatch(/<script|onerror|javascript:/i);
  });
  it('keeps colons in plain text', () => {
    expect(renderMarkdown('Achtung:Text')).toBe('<p>Achtung:Text</p>');
    expect(renderMarkdown('Verhältnis 1:1000')).toBe('<p>Verhältnis 1:1000</p>');
    expect(renderMarkdown('Satz :kbd[x]{a=b} Ende')).toBe('<p>Satz :kbd[x]{a=b} Ende</p>');
    expect(renderMarkdown('::leaf[x]')).toContain('::leaf[x]');
  });
  it('keeps unknown container directives as text', () => {
    const html = renderMarkdown(':::unbekannt\nx\n:::');
    expect(html).toContain(':::unbekannt');
    expect(html).not.toContain('<aside');
  });
  it('resolves media images', () => {
    const r = (id: string) => (id === 'a1' ? 'blob:http://x/abc' : undefined);
    expect(renderMarkdown('![Alt](media:a1)', { resolveMedia: r })).toContain(
      'src="blob:http://x/abc"',
    );
    expect(renderMarkdown('![Alt](media:zz)', { resolveMedia: r })).toBe('<p>Alt</p>');
    expect(renderMarkdown('![Alt](media:a1)')).toBe('<p>Alt</p>');
  });

  describe('XSS hardening', () => {
    it('drops data: images', () => {
      expect(renderMarkdown('![x](data:image/svg+xml;base64,AAAA)')).not.toContain('data:');
      expect(renderMarkdown('<img src="data:text/html,<script>1</script>">')).not.toContain(
        'data:',
      );
    });
    it('drops entity-encoded javascript: links', () => {
      const html = renderMarkdown(
        '[a](&#106;avascript:alert(1))\n\n<a href="&#106;avascript:alert(1)">b</a>',
      );
      expect(html).not.toMatch(/javascript:/i);
      expect(html).not.toContain('href="&');
    });
    it('drops javascript: reference definitions', () => {
      const html = renderMarkdown('[a][r]\n\n[r]: javascript:alert(1)');
      expect(html).not.toMatch(/javascript:/i);
    });
    it('drops svg with handlers and xlink:href', () => {
      const html = renderMarkdown(
        '<svg onload="alert(1)"><a xlink:href="javascript:alert(1)"><text>x</text></a></svg>',
      );
      expect(html).not.toMatch(/<svg|onload|xlink|javascript:/i);
    });
    it('rejects unsafe resolver URLs', () => {
      for (const u of [
        'javascript:alert(1)',
        'data:text/html,x',
        ' JavaScript:alert(1)',
        '//evil.test/x.png',
      ]) {
        const html = renderMarkdown('![Alt](media:a)', { resolveMedia: () => u });
        expect(html).toBe('<p>Alt</p>');
      }
    });
    it('allows blob: only from the resolver', () => {
      expect(renderMarkdown('![x](blob:http://x/abc)')).not.toContain('src');
      expect(renderMarkdown('<img src="blob:http://x/abc">')).not.toContain('blob:');
      expect(renderMarkdown('![x](#kmedia0-0)')).not.toContain('src');
      const html = renderMarkdown('![x](media:a)', { resolveMedia: () => 'blob:http://x/abc' });
      expect(html).toContain('src="blob:http://x/abc"');
    });
  });
});
