/** Pure CSV reader: encoding, delimiter detection, quoting, bad lines with their line number. */

export type CsvDelimiter = ';' | ',' | '\t';
export type CsvEncoding = 'utf-8' | 'windows-1252';

export type CsvLineErrorCode = 'unterminatedQuote' | 'textAfterQuote';

export interface CsvLineError {
  /** 1-based line in the file on which the record starts. */
  line: number;
  code: CsvLineErrorCode;
}

export interface CsvRow {
  line: number;
  cells: string[];
}

export interface CsvTable {
  delimiter: CsvDelimiter;
  rows: CsvRow[];
  errors: CsvLineError[];
}

/** UTF-8 (with or without BOM); bytes that are not valid UTF-8 are read as Windows-1252. */
export function decodeCsv(bytes: Uint8Array): { text: string; encoding: CsvEncoding } {
  try {
    // The decoder drops a leading BOM itself.
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), encoding: 'utf-8' };
  } catch {
    return { text: new TextDecoder('windows-1252').decode(bytes), encoding: 'windows-1252' };
  }
}

const DELIMITERS: readonly CsvDelimiter[] = [';', '\t', ','];
const SAMPLE_RECORDS = 30;

/**
 * The delimiter whose count per record is most often the same (and above zero) in the first
 * records; counted outside quotes only. Ties go to `;`, then tab, then comma (a German list with
 * decimal commas is a semicolon file).
 */
export function detectDelimiter(text: string): CsvDelimiter {
  let best: CsvDelimiter = ';';
  let bestScore = 0;
  for (const d of DELIMITERS) {
    const counts = new Map<number, number>();
    for (const row of parseCsv(text, d, SAMPLE_RECORDS).rows) {
      const n = row.cells.length - 1;
      if (n > 0) counts.set(n, (counts.get(n) ?? 0) + 1);
    }
    const score = Math.max(0, ...counts.values());
    if (score > bestScore) {
      best = d;
      bestScore = score;
    }
  }
  return best;
}

/**
 * Splits CSV text. A field that starts with `"` may contain delimiters, line breaks and `""`.
 * A broken record is reported with its line number and left out; reading goes on at the next line.
 */
export function parseCsv(text: string, delimiter: CsvDelimiter, maxRows = Infinity): CsvTable {
  const rows: CsvRow[] = [];
  const errors: CsvLineError[] = [];
  const n = text.length;
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  let line = 1;

  const isBreak = (c: string | undefined): boolean => c === '\n' || c === '\r';
  const skipBreak = (): void => {
    if (text[i] === '\r') i++;
    if (text[i] === '\n') i++;
    line++;
  };
  const skipLine = (): void => {
    while (i < n && !isBreak(text[i])) i++;
    if (i < n) skipBreak();
  };

  while (i < n && rows.length < maxRows) {
    const start = line;
    const startPos = i;
    const cells: string[] = [];
    let error: CsvLineErrorCode | null = null;
    for (;;) {
      let cell = '';
      if (text[i] === '"') {
        i++;
        let closed = false;
        while (i < n) {
          const c = text[i] as string;
          if (c === '"') {
            if (text[i + 1] === '"') {
              cell += '"';
              i += 2;
              continue;
            }
            i++;
            closed = true;
            break;
          }
          if (c === '\r') {
            // Line breaks inside a field are normalised to `\n`.
            if (text[i + 1] === '\n') i++;
            cell += '\n';
            line++;
            i++;
            continue;
          }
          if (c === '\n') line++;
          cell += c;
          i++;
        }
        if (!closed) error = 'unterminatedQuote';
        else if (i < n && text[i] !== delimiter && !isBreak(text[i])) error = 'textAfterQuote';
      } else {
        while (i < n && text[i] !== delimiter && !isBreak(text[i])) cell += text[i++];
      }
      if (error) break;
      cells.push(cell);
      if (text[i] !== delimiter) break;
      i++;
    }
    if (error === 'unterminatedQuote') {
      // The quote swallowed the rest of the file: give up this one line only.
      i = startPos;
      line = start;
      skipLine();
      errors.push({ line: start, code: error });
    } else if (error) {
      skipLine();
      errors.push({ line: start, code: error });
    } else {
      if (i < n) skipBreak();
      // Empty lines are not records.
      if (cells.some((c) => c.trim() !== '')) rows.push({ line: start, cells });
    }
  }
  return { delimiter, rows, errors };
}

/** Decodes, detects the delimiter and parses. */
export function readCsv(bytes: Uint8Array): CsvTable & { encoding: CsvEncoding } {
  const { text, encoding } = decodeCsv(bytes);
  return { ...parseCsv(text, detectDelimiter(text)), encoding };
}
