import { describe, expect, it } from 'vitest';
import {
  adoptHighlights,
  applyHighlight,
  clozeNumbers,
  htmlToMarkdown,
  renderMarkdown,
  stripHighlights,
} from './index.js';
import { nearestHighlight } from './highlight.js';

const md = (html: string): string => htmlToMarkdown(html, { resolveMedia: () => 'x' }).markdown;
const bg = (color: string, inner: string): string =>
  `<span style="background-color: ${color};">${inner}</span>`;
const RED = 'rgb(170, 0, 0)';
const GREEN = 'rgb(56, 112, 83)';

describe('rendering', () => {
  it.each([
    ['a :rot[b **c**] d', '<p>a <mark class="ka-mark ka-mark-rot">b <strong>c</strong></mark> d</p>'],
    [':blau[a :gelb[b]]', '<p><mark class="ka-mark ka-mark-blau">a <mark class="ka-mark ka-mark-gelb">b</mark></mark></p>'],
    // Not a highlight: other names, no brackets, empty, escaped, code.
    [':tuerkis[x]', '<p>:tuerkis[x]</p>'],
    ['Ampel:rot', '<p>Ampel:rot</p>'],
    [':rot[]', '<p>:rot[]</p>'],
    ['\\:rot[x]', '<p>:rot[x]</p>'],
    ['`:rot[x]`', '<p><code>:rot[x]</code></p>'],
  ])('%s', (source, html) => {
    expect(renderMarkdown(source)).toBe(html);
  }); // prettier-ignore

  it('keeps the colour in an inactive cloze behind a colon', () => {
    const html = renderMarkdown('Dosis:{{c1:::rot[5 mg]}} {{c2::x}}', {
      cloze: { active: [2], reveal: false },
    });
    expect(html).toContain('Dosis:<mark class="ka-mark ka-mark-rot">5 mg</mark>');
  });

  it('lets no foreign class or markup through', () => {
    const html = renderMarkdown(':rot[<img src=x onerror=alert(1)>]{.evil onclick=x}');
    expect(html).not.toMatch(/evil|onclick|<img/);
  });

  it('never shows a hidden answer, wherever the highlight sits', () => {
    for (const source of [
      ':rot[{{c1::geheim}}]',
      '{{c1:::rot[geheim]}}',
      ':rot[x {{c1::geheim]}}',
      '{{c1::a :rot[geheim}} b]',
    ]) {
      const front = renderMarkdown(source, { cloze: { active: [1], reveal: false } });
      expect(front).not.toContain('geheim');
      expect(front).toContain('[…]');
    }
    expect(renderMarkdown(':rot[{{c1::a}}]', { cloze: { active: [1], reveal: true } })).toContain(
      '<mark class="ka-mark ka-mark-rot"><span class="cloze cloze-revealed"',
    );
  });
});

describe('import from Anki', () => {
  it.each([
    ['background of a span', bg(RED, 'Cave'), ':rot[Cave]'],
    ['inside a word', `${bg(RED, 'A')}temweg`, ':rot[A]temweg'],
    ['spaces stay outside', `x${bg(RED, ' a ')}y`, 'x :rot[a] y'],
    ['bold inside and outside', `Wort<b>${bg(RED, 'a')}</b>teil`, 'Wort:rot[**a**]teil'],
    ['touching spans of one colour', bg(RED, 'a') + bg(RED, 'b') + bg(GREEN, 'c'), ':rot[ab]:gruen[c]'],
    ['same colour nested', bg(RED, `a ${bg(RED, 'b')}`), ':rot[a b]'],
    ['blocks', bg(RED, '<div>a</div><div>b</div>'), ':rot[a]\n\n:rot[b]'],
    ['brackets in the text', bg(RED, 'a] [b'), ':rot[a\\] \\[b]'],
    ['cloze inside', bg(RED, '{{c1::a::b}}'), ':rot[{{c1::a::b}}]'],
    ['inside a cloze', `{{c1::${bg(RED, 'a')}}}`, '{{c1:::rot[a]}}'],
    ['answer and hint', `{{c1::${bg(RED, 'Herz::Organ')}}} x`, '{{c1:::rot[Herz]::Organ}} x'],
    ['hint only', `{{c1::Herz::${bg(RED, 'Organ')}}} x`, '{{c1::Herz::Organ}} x'],
    ['from the answer to behind it', `{{c1::a ${bg(RED, 'b}} c')} d`, '{{c1::a :rot[b]}}:rot[ c] d'],
    ['from the hint to behind it', `{{c1::a::${bg(RED, 'b}} c')} d`, '{{c1::a::b}}:rot[ c] d'],
    ['from before a cloze into its hint', `${bg(RED, 'x {{c1::a::b')}}} y`, ':rot[x {{c1::a::b}}] y'],
    ['from before a cloze into its answer', `${bg(RED, '{{c1::a')} b}} y`, ':rot[{{c1::a b}}] y'],
    ['bracket in a hint', `{{c1::a::${bg(RED, 'b]')}}}`, '{{c1::a::b]}}'],
    ['nested across the end of a cloze', `{{c1::a ${bg(RED, bg('#33f', 'b}}'))}`, '{{c1::a :rot[:blau[b]]}}'],
    ['bold that ends in a cloze', '<b>a{{c1::b <b>c}}</b></b>', null],
    ['in code', `<code>${bg(RED, 'a')}</code>`, '`a`'],
    ['code with a bracket', bg(RED, '<code>a]b</code>'), '`a]b`'],
    ['colon before', `Dosis:${bg(RED, 'a')}`, 'Dosis&#58;:rot[a]'],
    ['brace behind', `${bg(RED, 'a')}{b}`, ':rot[a]\\{b}'],
    ['mark tag', '<mark>a</mark>', ':gelb[a]'],
    ['black and transparent are no highlight', bg('#1f1f1f', 'a') + bg('transparent', 'b'), 'ab'],
    ['text that looks like a highlight', ':rot[x]', ':rot\\[x]'],
  ])('%s', (_name, html, expected) => {
    if (expected === null) expect(md(html)).not.toMatch(/&#x[ef]\d/i);
    else expect(md(html)).toBe(expected);
  }); // prettier-ignore

  it('shows the same text as without colours', () => {
    const html = `{{c1::Dosis:${bg(RED, '5 mg')}}} und ${bg(GREEN, 'a]')}{b}`;
    const text = (s: string) => renderMarkdown(s).replace(/<[^>]*>/g, '');
    expect(text(md(html))).toBe(text(md(html.replace(/<[^>]*>/g, ''))));
    expect(clozeNumbers(md(html))).toEqual([1]);
  });

  it('counts only colours that are lost', () => {
    const r = htmlToMarkdown(
      `<span style="background-color: ${RED}; color: white">a</span><span style="color: red">b</span>`,
      { resolveMedia: () => null },
    );
    expect(r.dropped.color).toBe(1);
  });

  it('sorts colours by hue', () => {
    expect(
      ['#ffff00', 'rgb(255, 129, 56)', '#f00', 'rgb(173, 58, 87)', 'rgb(170, 85, 255)', '#36c', 'rgba(0, 170, 0, 0.5)']
        .map(nearestHighlight),
    ).toEqual(['gelb', 'orange', 'rot', 'rosa', 'lila', 'blau', 'gruen']); // prettier-ignore
    expect(['#fff', 'rgba(255,0,0,0)', 'inherit'].map(nearestHighlight)).toEqual(
      Array(3).fill('none'),
    );
    expect(nearestHighlight('var(--x)')).toBeNull();
  });
});

describe('stripHighlights', () => {
  it('removes only the syntax', () => {
    expect(stripHighlights(':rot[a :blau[b [c](d)]] :rot[offen `:rot[x]`')).toBe(
      'a b [c](d) :rot[offen `:rot[x]`',
    );
  });
});

describe('adoptHighlights', () => {
  it('adds colours to the same text, ignoring escapes that depend on the position', () => {
    expect(adoptHighlights('a b', ':rot[a] b')).toBe(':rot[a] b');
    expect(adoptHighlights('\\> 5', ':rot[> 5]')).toBe(':rot[> 5]');
  });
  it('accepts only the escapes the converter itself changes', () => {
    expect(adoptHighlights('1\\. a', ':rot[1. a]')).toBe(':rot[1. a]');
    expect(adoptHighlights('a:b]{c}', 'a&#58;:rot[b\\]]\\{c}')).toBe('a&#58;:rot[b\\]]\\{c}');
    // The user turned escaped text into a list, a heading, italics.
    for (const [local, incoming] of [
      ['- Puls RR', '\\- Puls :rot[RR]'],
      ['1. Puls RR', '1\\. Puls :rot[RR]'],
      ['# Puls RR', '\\# Puls :rot[RR]'],
      ['- Puls RR', ':rot[- Puls RR]'],
      ['a\n\n1. Puls', 'a\n\n:rot[1. Puls]'],
      ['> Puls', ':rot[> Puls]'],
      ['# Puls', ':rot[# Puls]'],
      ['- - Puls', '- :rot[- Puls]'],
      ['*x* RR', '\\*x\\* :rot[RR]'],
    ] as const)
      expect(adoptHighlights(local, incoming)).toBe(local);
  });
  it('keeps edited text and own highlights', () => {
    expect(adoptHighlights('a c', ':rot[a] b')).toBe('a c');
    expect(adoptHighlights(':blau[a] b', ':rot[a] b')).toBe(':blau[a] b');
  });
});

describe('applyHighlight', () => {
  /** `|` marks the selection. */
  const run = (marked: string, color: Parameters<typeof applyHighlight>[3]): string => {
    const a = marked.indexOf('|');
    const b = marked.lastIndexOf('|');
    const source = marked.replaceAll('|', '');
    const r = applyHighlight(source, a, b === a ? a : b - 1, color);
    return `${r.text.slice(0, r.selStart)}|${r.text.slice(r.selStart, r.selEnd)}|${r.text.slice(r.selEnd)}`;
  };
  it.each([
    ['selection', 'a |b| c', 'rot', 'a :rot[|b|] c'],
    ['spaces at the border', 'a| b |c', 'rot', 'a :rot[|b|] c'],
    ['other colour, content selected', 'a :rot[|b|]', 'blau', 'a :blau[|b|]'],
    ['other colour, syntax selected', 'a |:rot[b]|', 'blau', 'a :blau[|b|]'],
    ['cursor in a highlight', ':rot[a|b]', 'blau', ':blau[|ab|]'],
    ['part of a highlight', ':rot[a |b|]', 'blau', ':rot[a :blau[|b|]]'],
    ['over a border', ':rot[a |b] c|', 'blau', 'a :blau[|b c|]'],
    ['remove', 'x :rot[|b|] y', null, 'x |b| y'],
    ['remove several', '|:rot[a] :blau[b]|', null, '|a b|'],
    ['remove at the cursor', ':rot[a|b]', null, '|ab|'],
    ['nothing to remove', 'a|b', null, 'a||b'],
    ['no selection', 'a |', 'rot', 'a :rot[||]'],
    ['colon before', 'Cave:|x|', 'rot', 'Cave: :rot[|x|]'],
    ['in a cloze', '{{c1::|x|}}', 'rot', '{{c1:::rot[|x|]}}'],
    ['lone bracket', '|a]| b', 'rot', ':rot[|a\\]|] b'],
    ['brace behind', '|a|{b}', 'rot', ':rot[|a|]\\{b}'],
    ['lines on their own', '|- a\n- b\n\nc|', 'rot', '|- :rot[a]\n- :rot[b]\n\n:rot[c]|'],
  ] as const)('%s', (_name, source, color, expected) => {
    expect(run(source, color)).toBe(expected);
  });
  it('leaves tables in a longer selection alone', () => {
    const text = 'a\n\n| b |\n|---|';
    expect(applyHighlight(text, 0, text.length, 'rot').text).toBe(':rot[a]\n\n| b |\n|---|');
  });
});
