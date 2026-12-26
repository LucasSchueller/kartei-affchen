import { basicType, parseFields } from '@kartei/card-types';
import { positionBetween, type Deck, type Id, type Note, type Tier } from '@kartei/core';
import type { BundleNote, ImportBundle } from '@kartei/format';
import { v5 as uuidv5 } from 'uuid';
import type { CsvRow } from './parse.js';

/** Fixed namespace for ids derived from CSV rows; never change. */
export const CSV_NAMESPACE = '0f7c2b9a-5d41-5a8e-b3c6-91d4e2a7f058';

export const CSV_TARGETS = ['front', 'back', 'tags', 'extra', 'tier', 'externalId'] as const;
export type CsvTarget = (typeof CSV_TARGETS)[number];

/** Column index per target; a missing target is not imported and never overwritten. */
export type CsvMapping = Partial<Record<CsvTarget, number>>;

const HEADER_NAMES: Record<CsvTarget, readonly string[]> = {
  front: ['vorderseite', 'front', 'frage', 'begriff'],
  back: ['rückseite', 'rueckseite', 'back', 'antwort', 'erklärung', 'definition'],
  tags: ['tags', 'tag', 'schlagwörter'],
  extra: ['zusatzinfo', 'zusatz', 'extra'],
  tier: ['ebene', 'tier'],
  externalId: ['id', 'externe id', 'external id', 'externalid'],
};

/** Proposal from header names; without a match the first two columns are front and back. */
export function guessMapping(header: readonly string[] | null, columns: number): CsvMapping {
  const out: CsvMapping = {};
  header?.forEach((cell, i) => {
    const name = cell.trim().toLowerCase();
    const target = CSV_TARGETS.find((t) => HEADER_NAMES[t].includes(name));
    if (target && out[target] === undefined) out[target] = i;
  });
  const taken = new Set(Object.values(out));
  for (const target of ['front', 'back'] as const) {
    if (out[target] !== undefined) continue;
    for (let i = 0; i < columns; i++) {
      if (!taken.has(i)) {
        out[target] = i;
        taken.add(i);
        break;
      }
    }
  }
  return out;
}

/**
 * Turns plain cell text into Markdown that shows exactly that text: nothing in a cell is ever
 * read as HTML or as formatting.
 */
export function textToMarkdown(cell: string): string {
  const lines = cell
    .replace(/\r\n?/g, '\n')
    .trim()
    .split('\n')
    .map((raw) => {
      const line = raw
        .trim()
        .replace(/[\\`*_[\]<>|~$]/g, '\\$&')
        .replace(/&(?=#?\w+;)/g, '\\&')
        .replace(/:::/g, ':\\::');
      // Block syntax only counts at the start of a line.
      return line.replace(/^([#+=-])/, '\\$1').replace(/^(\d+)([.)])/, '$1\\$2');
    });
  return lines
    .map((line, i) => {
      if (i === lines.length - 1) return line;
      // A single break inside a paragraph is a hard break, an empty line stays a paragraph.
      return line === '' || lines[i + 1] === '' ? `${line}\n` : `${line}\\\n`;
    })
    .join('');
}

export function splitTags(cell: string): string[] {
  const parts = /[,;]/.test(cell) ? cell.split(/[,;]/) : cell.split(/\s+/);
  return [...new Set(parts.map((t) => t.trim()).filter((t) => t !== ''))];
}

export type CsvRowIssueCode =
  'emptyFront' | 'duplicate' | 'unknownTier' | 'otherType' | 'invalidId';

export interface CsvRowIssue {
  line: number;
  code: CsvRowIssueCode;
}

export function csvExternalId(deckId: Id, front: string): string {
  return `csv:${deckId}:${uuidv5(front.trim(), CSV_NAMESPACE)}`;
}

export interface CsvRecord {
  line: number;
  externalId: string;
  /** Only the values of mapped columns. */
  front: string;
  back?: string;
  tags?: string[];
  extra?: string;
  tier?: Tier;
}

/** Reads the mapped cells of every row. Rows with issues (except `unknownTier`) are left out. */
export function csvRecords(
  rows: readonly CsvRow[],
  mapping: CsvMapping,
  deckId: Id,
): { records: CsvRecord[]; issues: CsvRowIssue[] } {
  const records: CsvRecord[] = [];
  const issues: CsvRowIssue[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const cell = (t: CsvTarget): string | undefined => {
      const i = mapping[t];
      return i === undefined ? undefined : (row.cells[i] ?? '');
    };
    const front = (cell('front') ?? '').trim();
    if (front === '') {
      issues.push({ line: row.line, code: 'emptyFront' });
      continue;
    }
    const given = cell('externalId')?.trim() ?? '';
    if (given.length > 500) {
      issues.push({ line: row.line, code: 'invalidId' });
      continue;
    }
    // Bound to the target deck: two lists that both number their rows 1, 2, 3 are different cards.
    const externalId = given !== '' ? `csv:${deckId}:id:${given}` : csvExternalId(deckId, front);
    if (seen.has(externalId)) {
      issues.push({ line: row.line, code: 'duplicate' });
      continue;
    }
    seen.add(externalId);
    const record: CsvRecord = { line: row.line, externalId, front: textToMarkdown(front) };
    const back = cell('back');
    if (back !== undefined) record.back = textToMarkdown(back);
    const tags = cell('tags');
    if (tags !== undefined) record.tags = splitTags(tags);
    const extra = cell('extra');
    if (extra !== undefined) record.extra = textToMarkdown(extra);
    const tier = cell('tier')?.trim().toLowerCase();
    if (tier === 'kern' || tier === 'vertiefung') record.tier = tier;
    else if (tier !== undefined && tier !== '') {
      issues.push({ line: row.line, code: 'unknownTier' });
    }
    records.push(record);
  }
  return { records, issues };
}

export type CsvDeckTarget = { deckId: Id } | { newDeck: { id: Id; name: string } };

/**
 * A new root deck behind the existing ones. A live root deck of the same name is reused, so
 * importing the same file into "new deck X" again adds nothing.
 */
export function csvDeckTarget(
  decks: readonly Deck[],
  name: string,
  createId: () => Id,
): CsvDeckTarget {
  const roots = decks.filter((d) => d.parentId === null && d.deletedAt === null);
  const same = roots.find((d) => d.name === name.trim());
  return same ? { deckId: same.id } : { newDeck: { id: createId(), name: name.trim() } };
}

/**
 * The bundle for `applyImport`. `existing` are the stored notes with one of the records'
 * external ids: an existing note keeps everything no column is mapped to.
 */
export function buildCsvBundle(input: {
  records: readonly CsvRecord[];
  target: CsvDeckTarget;
  decks: readonly Deck[];
  existing: readonly Note[];
  now: Date;
}): { bundle: ImportBundle; issues: CsvRowIssue[] } {
  const { records, target, decks, existing } = input;
  const at = input.now.toISOString();
  const byExternal = new Map(
    existing.filter((n) => n.deletedAt === null).map((n) => [n.externalId, n]),
  );
  const newDecks: Deck[] = [];
  let deckId: Id;
  if ('newDeck' in target) {
    deckId = target.newDeck.id;
    const last = decks
      .filter((d) => d.parentId === null)
      .map((d) => d.position)
      .sort()
      .at(-1);
    newDecks.push({
      id: deckId,
      parentId: null,
      archived: false,
      name: target.newDeck.name,
      position: positionBetween(last ?? null, null),
      presetId: null,
      createdAt: at,
      updatedAt: at,
      deletedAt: null,
    });
  } else deckId = target.deckId;

  const issues: CsvRowIssue[] = [];
  const notes: BundleNote[] = [];
  for (const r of records) {
    const old = byExternal.get(r.externalId);
    if (old && old.type !== basicType.id) {
      // A CSV row must never turn a cloze or image note into a basic one.
      issues.push({ line: r.line, code: 'otherType' });
      continue;
    }
    const oldFields = old ? parseFields(basicType, old.fields, old.typeVersion) : undefined;
    const fields = {
      ...(oldFields ?? basicType.emptyFields()),
      front: r.front,
      ...(r.back !== undefined ? { back: r.back } : {}),
    };
    const extra = r.extra !== undefined ? r.extra : (old?.extra ?? '');
    const license = old?.license;
    notes.push({
      update: 'always',
      note: {
        id: old?.id ?? uuidv5(r.externalId, CSV_NAMESPACE),
        deckId: old?.deckId ?? deckId,
        type: basicType.id,
        typeVersion: basicType.version,
        fields,
        tags: r.tags ?? old?.tags ?? [],
        tier: r.tier ?? old?.tier ?? 'kern',
        sources: old?.sources ?? [],
        externalId: r.externalId,
        ...(extra !== '' ? { extra } : {}),
        ...(license !== undefined ? { license } : {}),
      },
      media: [],
    });
  }
  return {
    bundle: {
      origin: 'lernpaket',
      kind: 'share',
      presets: [],
      sources: [],
      decks: newDecks,
      structureUpdate: 'never',
      notes,
      unsupported: {},
    },
    issues,
  };
}

/** True if a cell of the row is a column name `guessMapping` knows. */
export function looksLikeHeader(row: CsvRow | undefined): boolean {
  const names = Object.values(HEADER_NAMES).flat();
  return row?.cells.some((c) => names.includes(c.trim().toLowerCase())) ?? false;
}
