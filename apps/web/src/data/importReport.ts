import type { ImportRunReport } from '../import/protocol';

/** One line of a report: an i18n suffix (`import.report.<key>`) and a number. */
export interface ReportLine {
  key: string;
  count: number;
}

/** Plain numbers of a run, zero lines left out. Never any note content (ADR 0015 section 10). */
export function reportLines(run: ImportRunReport): ReportLine[] {
  const r = run.report;
  const lines: ReportLine[] = [
    { key: 'notesCreated', count: r.notes.created },
    { key: 'notesUpdated', count: r.notes.updated },
    { key: 'notesUnchanged', count: r.notes.unchanged },
    { key: 'notesConflicts', count: r.notes.conflicts },
    { key: 'notesSkippedDeleted', count: r.notes.skippedDeleted },
    { key: 'notesSkippedInvalid', count: r.notes.skippedInvalid },
    { key: 'notesSkippedDeckDeleted', count: r.notes.skippedDeckDeleted },
    { key: 'cardsCreated', count: r.cards.created },
    { key: 'cardsRestored', count: r.cards.restored },
    { key: 'cardsRemoved', count: r.cards.removed },
    { key: 'logsAdded', count: r.logs.added },
    { key: 'logsExisting', count: r.logs.existing },
    { key: 'logsDiscarded', count: r.logs.discarded },
    { key: 'decksCreated', count: r.decks.created },
    { key: 'decksUpdated', count: r.decks.updated },
  ];
  for (const [code, count] of Object.entries(r.unsupported)) {
    lines.push({ key: `unsupported.${code}`, count });
  }
  return lines.filter((l) => l.count > 0);
}

/** Reads the report kept in `meta`; null if it is missing or has another shape. */
export function parseStoredReport(raw: Record<string, unknown> | null): ImportRunReport | null {
  if (!raw) return null;
  const report = raw['report'] as Record<string, unknown> | undefined;
  if (
    typeof raw['at'] !== 'string' ||
    !report ||
    typeof report['notes'] !== 'object' ||
    typeof report['cards'] !== 'object' ||
    typeof report['logs'] !== 'object' ||
    typeof report['decks'] !== 'object'
  ) {
    return null;
  }
  return { unsupported: {}, ...raw } as unknown as ImportRunReport;
}
