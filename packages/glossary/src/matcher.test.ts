// Behavior per ADR 0019 section 2 (auto-link matcher, reference resolution).
import { describe, expect, it } from 'vitest';
import {
  buildMatcher,
  findMatches,
  normalizeText,
  resolveRef,
  type MatchEntry,
} from './matcher.js';

let n = 0;
function entry(term: string, extra: Partial<MatchEntry> = {}): MatchEntry {
  n++;
  return {
    id: `e${n}`,
    glossaryId: 'g1',
    term,
    synonyms: [],
    createdAt: `2026-01-01T00:00:${String(n % 60).padStart(2, '0')}.000Z`,
    ...extra,
  };
}
const hits = (
  text: string,
  entries: MatchEntry[],
  order: string[] = [],
  mode: 'first' | 'all' = 'all',
) => findMatches(text, buildMatcher(entries, order), mode, new Set()).map((m) => m.text);

describe('findMatches (ADR 0019 section 2)', () => {
  it('ignores case and respects umlauts at word boundaries', () => {
    const e = [entry('Übelkeit'), entry('Öl')];
    expect(hits('Die übelkeit und ÜBELKEIT, nicht Übelkeiten.', e)).toEqual([
      'übelkeit',
      'ÜBELKEIT',
    ]);
  });

  it('treats an inner hyphen as part of the word', () => {
    const e = [entry('Herz'), entry('Herz-Kreislauf-Stillstand')];
    expect(hits('Herz-Kreislauf-Stillstand und Herz.', e)).toEqual([
      'Herz-Kreislauf-Stillstand',
      'Herz',
    ]);
    expect(hits('Das Herz-Kreislauf-System', [entry('Herz')])).toEqual([]);
    expect(hits('Anti-Herz', [entry('Herz')])).toEqual([]);
  });

  it('does not match inside longer words', () => {
    expect(hits('Schmerzen, Herzen, Herzog', [entry('Herz')])).toEqual([]);
  });

  it('ignores candidates shorter than 3 characters', () => {
    expect(hits('ab AB Ab', [entry('ab')])).toEqual([]);
    expect(hits('Gas gas', [entry('Gas')])).toEqual(['Gas', 'gas']);
  });

  it('compares all-caps abbreviations exactly', () => {
    const e = [entry('EKG'), entry('Puls')];
    expect(hits('Das EKG und das ekg, Ekg', e)).toEqual(['EKG']);
    expect(hits('EKG ekg', [entry('ekg')])).toEqual(['EKG', 'ekg']);
  });

  it('matches synonyms and the Latin form', () => {
    const e = entry('Herzinfarkt', { synonyms: ['Myokardinfarkt'], latin: 'Infarctus cordis' });
    const m = buildMatcher([e], []);
    const out = findMatches('Myokardinfarkt oder infarctus cordis', m, 'all', new Set());
    expect(out.map((x) => [x.text, x.entryId])).toEqual([
      ['Myokardinfarkt', e.id],
      ['infarctus cordis', e.id],
    ]);
  });

  it('prefers the longest hit and never overlaps', () => {
    const short = entry('Herz');
    const long = entry('Herz Kreislauf');
    const other = entry('Kreislauf System');
    // the longest candidate wins globally; the overlapping shorter one is dropped
    expect(hits('Das Herz Kreislauf System', [short, long, other])).toEqual([
      'Herz',
      'Kreislauf System',
    ]);
    expect(hits('Das Herz Kreislauf', [short, long, other])).toEqual(['Herz Kreislauf']);
    const parts = findMatches(
      'Herz Kreislauf System',
      buildMatcher([short, long, other], []),
      'all',
      new Set(),
    );
    expect(parts.every((m, i) => i === 0 || (parts[i - 1] as { end: number }).end <= m.start)).toBe(
      true,
    );
  });

  it('breaks ties by glossary order, then by older entry', () => {
    const a = entry('Puls', { glossaryId: 'ga', createdAt: '2026-01-02T00:00:00.000Z' });
    const b = entry('Puls', { glossaryId: 'gb', createdAt: '2026-01-01T00:00:00.000Z' });
    const id = (order: string[]) =>
      findMatches('Puls', buildMatcher([a, b], order), 'all', new Set())[0]?.entryId;
    expect(id(['ga', 'gb'])).toBe(a.id);
    expect(id(['gb', 'ga'])).toBe(b.id);
    expect(id([])).toBe(b.id);
  });

  it('first links an entry once per seen set, all links every hit', () => {
    const m = buildMatcher([entry('Puls'), entry('Atmung')], []);
    const text = 'Puls, Atmung, Puls und Puls.';
    const seen = new Set<string>();
    expect(findMatches(text, m, 'first', seen).map((x) => x.text)).toEqual(['Puls', 'Atmung']);
    expect(seen.size).toBe(2);
    // second face of the same card with the same set: nothing new
    expect(findMatches('Puls', m, 'first', seen)).toEqual([]);
    expect(findMatches(text, m, 'all', new Set())).toHaveLength(4);
  });

  it('counts term and synonym of one entry as the same entry in first mode', () => {
    const m = buildMatcher([entry('Puls', { synonyms: ['Pulsschlag'] })], []);
    expect(findMatches('Pulsschlag, Puls', m, 'first', new Set())).toHaveLength(1);
  });

  it('normalizes to NFC before matching', () => {
    const decomposed = 'Ubelkeit'.replace('U', 'U\u0308');
    expect(decomposed).not.toBe('Übelkeit');
    const out = findMatches(
      `Eine ${decomposed}`,
      buildMatcher([entry('Übelkeit')], []),
      'all',
      new Set(),
    );
    expect(out[0]?.text).toBe('Übelkeit');
    expect(normalizeText(`Eine ${decomposed}`).slice(out[0]?.start, out[0]?.end)).toBe('Übelkeit');
  });

  it('returns nothing for an empty matcher or text', () => {
    expect(hits('Puls', [])).toEqual([]);
    expect(hits('', [entry('Puls')])).toEqual([]);
  });
});

describe('resolveRef (ADR 0019 section 2)', () => {
  const uuid = '3f2b8a1e-6c4d-4e0a-9b7f-1a2b3c4d5e6f';
  const e = entry('Herzinfarkt', {
    id: uuid,
    synonyms: ['Myokardinfarkt'],
    latin: 'Infarctus cordis',
  });
  it('resolves a UUID directly', () => {
    expect(resolveRef(uuid, [e])).toBe(e);
    expect(resolveRef(uuid.toUpperCase(), [e])).toBe(e);
    expect(resolveRef('3f2b8a1e-6c4d-4e0a-9b7f-000000000000', [e])).toBeUndefined();
  });
  it('resolves term, synonym and Latin form case-insensitively', () => {
    expect(resolveRef('herzinfarkt', [e])).toBe(e);
    expect(resolveRef('MYOKARDINFARKT', [e])).toBe(e);
    expect(resolveRef('infarctus  cordis', [e])).toBe(e);
  });
  it('returns undefined for unknown references', () => {
    expect(resolveRef('Unbekannt', [e])).toBeUndefined();
    expect(resolveRef('  ', [e])).toBeUndefined();
  });
  it('picks by glossary order when several entries match', () => {
    const a = entry('Puls', { glossaryId: 'ga' });
    const b = entry('Puls', { glossaryId: 'gb' });
    expect(resolveRef('puls', [a, b], ['gb', 'ga'])).toBe(b);
    expect(resolveRef('puls', [a, b], ['ga', 'gb'])).toBe(a);
  });
  it('resolves short terms that the matcher would skip', () => {
    const s = entry('RR');
    expect(resolveRef('rr', [s])).toBe(s);
  });
});
