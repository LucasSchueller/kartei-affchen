// Reference syntax per ADR 0019 section 2 (`[[g:…]]`) and section 3 (`[[n:<id>|Text]]`).
import { describe, expect, it } from 'vitest';
import { AUTOLINK_SKIP_SELECTOR, skipsAutoLink } from './autolink.js';
import { renderMarkdown } from './markdown.js';

const id = '3f2b8a1e-6c4d-4e0a-9b7f-1a2b3c4d5e6f';

describe('glossary references', () => {
  it('renders [[g:Begriff]] with the term as text', () => {
    expect(renderMarkdown('Siehe [[g:Herzinfarkt]] hier')).toBe(
      '<p>Siehe <span class="ka-glossary" data-glossary-ref="Herzinfarkt">Herzinfarkt</span> hier</p>',
    );
  });
  it('renders [[g:Begriff|Text]] and [[g:<uuid>|Text]]', () => {
    expect(renderMarkdown('[[g:Infarkt|Herzinfarkt]]')).toContain(
      '<span class="ka-glossary" data-glossary-ref="Infarkt">Herzinfarkt</span>',
    );
    expect(renderMarkdown(`[[g:${id}|MI]]`)).toContain(
      `<span class="ka-glossary" data-glossary-ref="${id}">MI</span>`,
    );
  });
  it('keeps umlauts and spaces in the reference', () => {
    expect(renderMarkdown('[[g:Übelkeit und Erbrechen|Text]]')).toContain(
      'data-glossary-ref="Übelkeit und Erbrechen"',
    );
  });
  it('works inside formatting and list items', () => {
    const html = renderMarkdown('- **[[g:a b|x]]**');
    expect(html).toContain('<strong><span class="ka-glossary"');
  });
  it('leaves malformed or empty references as text', () => {
    expect(renderMarkdown('[[g:]]')).toBe('<p>[[g:]]</p>');
    expect(renderMarkdown('[[g:offen')).toBe('<p>[[g:offen</p>');
    expect(renderMarkdown('[[x:Begriff]]')).toBe('<p>[[x:Begriff]]</p>');
  });
  it('does not render references in code or link text', () => {
    expect(renderMarkdown('`[[g:A]]`')).toBe('<p><code>[[g:A]]</code></p>');
    expect(renderMarkdown('[[[g:A]]](https://x.de)')).not.toContain('ka-glossary');
  });
});

describe('note references', () => {
  it('renders [[n:<uuid>|Text]] with data-note-ref', () => {
    expect(renderMarkdown(`Vgl. [[n:${id}|Sepsis]]`)).toBe(
      `<p>Vgl. <a class="ka-note-ref" data-note-ref="${id}">Sepsis</a></p>`,
    );
  });
  it('needs a uuid and a text, else stays literal', () => {
    expect(renderMarkdown('[[n:nope|Text]]')).toBe('<p>[[n:nope|Text]]</p>');
    expect(renderMarkdown(`[[n:${id}]]`)).toBe(`<p>[[n:${id}]]</p>`);
  });
});

describe('sanitizer', () => {
  it('lets only the two reference attributes through', () => {
    const html = renderMarkdown(
      `<span data-glossary-ref="x" class="ka-glossary">a</span> <a data-note-ref="${id}" onclick="x()">b</a>`,
    );
    expect(html).not.toContain('data-glossary-ref');
    expect(html).not.toContain('data-note-ref');
    expect(html).not.toMatch(/onclick|<span|<a /);
  });
  it('escapes quotes and angle brackets in the reference', () => {
    const html = renderMarkdown('[[g:a"><img src=x onerror=y>|T]]');
    expect(html).not.toMatch(/<img|onerror=/);
  });
  it('does not pick up user-supplied href or javascript targets', () => {
    const html = renderMarkdown(`[[n:${id}|javascript:alert(1)]]`);
    expect(html).not.toContain('href');
  });
});

describe('references and clozes', () => {
  const o = { cloze: { active: 'all', reveal: false } } as const;
  it('keeps a reference inside a hidden cloze from leaking the answer', () => {
    const html = renderMarkdown('{{c1::[[g:Geheim|Antwort]]::Tipp}}', o);
    expect(html).not.toMatch(/Geheim|Antwort/);
    expect(html).toContain('[Tipp]');
  });
  it('shows the reference inside a revealed cloze', () => {
    const html = renderMarkdown('{{c1::[[g:Geheim|Antwort]]}}', {
      cloze: { active: 'all', reveal: true },
    });
    expect(html).toContain('<span class="ka-glossary" data-glossary-ref="Geheim">Antwort</span>');
    expect(html).toContain('cloze-revealed');
  });
  it('renders references next to clozes unchanged', () => {
    const html = renderMarkdown('[[g:A|a]] {{c1::x}} [[n:' + id + '|n]]', o);
    expect(html).toContain('data-glossary-ref="A"');
    expect(html).toContain('cloze-hidden');
    expect(html).toContain('data-note-ref');
  });
  it('does not let a reference swallow a cloze marker', () => {
    const html = renderMarkdown('[[g:A|vor {{c1::geheim}} nach]]', o);
    expect(html).not.toContain('geheim');
  });
});

describe('auto-link skip areas', () => {
  it('skips code, links, headings, clozes and existing references', () => {
    for (const tagName of ['code', 'PRE', 'a', 'h2']) expect(skipsAutoLink({ tagName })).toBe(true);
    expect(skipsAutoLink({ tagName: 'span', classNames: ['cloze', 'cloze-hidden'] })).toBe(true);
    expect(skipsAutoLink({ tagName: 'span', classNames: ['ka-glossary'] })).toBe(true);
    expect(skipsAutoLink({ tagName: 'a', classNames: ['ka-note-ref'] })).toBe(true);
    expect(skipsAutoLink({ tagName: 'span', attributeNames: ['data-glossary-ref'] })).toBe(true);
  });
  it('allows ordinary text containers', () => {
    expect(skipsAutoLink({ tagName: 'p' })).toBe(false);
    expect(skipsAutoLink({ tagName: 'strong', classNames: ['beleg'] })).toBe(false);
  });
  it('covers every class and tag of the rendered markup in the selector', () => {
    const html = renderMarkdown(`[[g:A]] [[n:${id}|B]] {{c1::x}}`, {
      cloze: { active: 'all', reveal: false },
    });
    for (const cls of ['ka-glossary', 'ka-note-ref', 'cloze']) {
      expect(html).toContain(cls);
      expect(AUTOLINK_SKIP_SELECTOR).toContain(`.${cls}`);
    }
  });
});
