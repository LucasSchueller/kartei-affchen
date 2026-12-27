import { describe, expect, it } from 'vitest';
import { toggleBold, toggleList } from './format';

describe('toggleBold', () => {
  it('sets and removes the marks around the selected word', () => {
    const bold = toggleBold('Das Herz schlägt', 4, 9);
    expect(bold).toEqual({ text: 'Das **Herz** schlägt', selStart: 6, selEnd: 10 });
    expect(toggleBold(bold.text, bold.selStart, bold.selEnd)).toEqual({
      text: 'Das Herz schlägt',
      selStart: 4,
      selEnd: 8,
    });
    expect(toggleBold(bold.text, 4, 12).text).toBe('Das Herz schlägt');
  });
  it('leaves the cursor between the marks without a selection', () => {
    expect(toggleBold('', 0, 0)).toEqual({ text: '****', selStart: 2, selEnd: 2 });
  });
});

describe('toggleList', () => {
  it('turns lines into items and back', () => {
    const list = toggleList('eins\nzwei', 0, 9);
    expect(list.text).toBe('- eins\n- zwei');
    expect(toggleList(list.text, list.selStart, list.selEnd).text).toBe('eins\nzwei');
  });
  it('starts an item on an empty line and separates it from a paragraph', () => {
    expect(toggleList('', 0, 0)).toEqual({ text: '- ', selStart: 2, selEnd: 2 });
    expect(toggleList('Satz\n', 5, 5).text).toBe('Satz\n\n- ');
    expect(toggleList('- a\nb', 5, 5).text).toBe('- a\n- b');
  });
});
