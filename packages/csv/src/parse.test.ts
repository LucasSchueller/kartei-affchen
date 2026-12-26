import { describe, expect, it } from 'vitest';
import { decodeCsv, detectDelimiter, parseCsv, readCsv } from './parse.js';

const bytes = (s: string) => new TextEncoder().encode(s);

describe('decoding', () => {
  it('reads UTF-8 and drops the BOM', () => {
    const t = readCsv(bytes('\uFEFFVorderseite;Rückseite\nÄffchen;Größe\n'));
    expect(t.encoding).toBe('utf-8');
    expect(t.rows[0]?.cells).toEqual(['Vorderseite', 'Rückseite']);
    expect(t.rows[1]?.cells).toEqual(['Äffchen', 'Größe']);
  });

  it('falls back to Windows-1252 (Excel on Windows)', () => {
    const latin = Uint8Array.from([0xc4, 0x70, 0x66, 0x65, 0x6c, 0x3b, 0x80]);
    expect(decodeCsv(latin)).toEqual({ text: 'Äpfel;€', encoding: 'windows-1252' });
  });
});

describe('delimiter', () => {
  it.each([
    [';', 'a;b\nc;d\n'],
    [',', 'a,b\nc,d\n'],
    ['\t', 'a\tb\nc\td\n'],
  ])('detects %j', (d, text) => {
    expect(detectDelimiter(text)).toBe(d);
  });

  it('ignores delimiters inside quotes and decimal commas', () => {
    expect(detectDelimiter('"a,b,c";x\n"d,e";y\n')).toBe(';');
    expect(detectDelimiter('Dosis 0,5 mg;i.v.\nDosis 1,5 mg;i.m.\nText;ohne\n')).toBe(';');
  });
});

describe('parsing', () => {
  it('keeps quotes, delimiters and line breaks inside quoted fields', () => {
    const t = parseCsv('"Zeile 1\r\nZeile 2";"er sagte ""ja""; gut"\r\nx;y\r\n', ';');
    expect(t.rows).toEqual([
      { line: 1, cells: ['Zeile 1\nZeile 2', 'er sagte "ja"; gut'] },
      { line: 3, cells: ['x', 'y'] },
    ]);
    expect(t.errors).toEqual([]);
  });

  it('reports broken lines with their number and reads on', () => {
    const t = parseCsv('a;b\n"c"x;d\n\ne;f\n"offen;g\nh;i', ';');
    expect(t.errors).toEqual([
      { line: 2, code: 'textAfterQuote' },
      { line: 5, code: 'unterminatedQuote' },
    ]);
    expect(t.rows.map((r) => [r.line, r.cells[0]])).toEqual([
      [1, 'a'],
      [4, 'e'],
      [6, 'h'],
    ]);
  });

  it('keeps empty cells and a quote inside an unquoted field', () => {
    expect(parseCsv('5" Rohr;;x\n', ';').rows[0]?.cells).toEqual(['5" Rohr', '', 'x']);
  });
});
