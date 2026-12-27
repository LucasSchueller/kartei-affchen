import { describe, expect, it } from 'vitest';
import { isMarked, markNoteOf, MARKED_FLAG, REVIEW_NEEDED_FLAG, withMark } from './cardState.js';

describe('mark of a card', () => {
  it('is set and removed without touching "to be checked" or unknown flags', () => {
    const marked = withMark([REVIEW_NEEDED_FLAG, 'later'], true);
    expect(marked).toEqual([REVIEW_NEEDED_FLAG, 'later', MARKED_FLAG]);
    expect(withMark(marked, false)).toEqual([REVIEW_NEEDED_FLAG, 'later']);
    expect(isMarked({ flags: [REVIEW_NEEDED_FLAG] })).toBe(false);
    expect(isMarked({})).toBe(false);
  });

  it('has a note only while the card is marked', () => {
    expect(markNoteOf({ flags: [MARKED_FLAG], markNote: ' Stimmt das? ' })).toBe('Stimmt das?');
    expect(markNoteOf({ flags: [], markNote: 'Stimmt das?' })).toBeUndefined();
    expect(markNoteOf({ flags: [MARKED_FLAG], markNote: '' })).toBeUndefined();
  });

  it('takes an Anki flag as the mark, keeps its colour and removes it with the mark', () => {
    expect(isMarked({ flags: ['anki:green'] })).toBe(true);
    expect(withMark(['anki:green'], true)).toEqual(['anki:green']);
    expect(withMark(['anki:green', MARKED_FLAG], false)).toEqual([]);
  });
});
