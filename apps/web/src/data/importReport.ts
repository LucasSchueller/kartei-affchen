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
    { key: 'notesDeclined', count: r.notes.declined ?? 0 },
    { key: 'notesUnchanged', count: r.notes.unchanged },
    { key: 'notesConflicts', count: r.notes.conflicts },
    { key: 'notesRestored', count: r.notes.restored ?? 0 },
    { key: 'notesMoved', count: r.notes.moved ?? 0 },
    { key: 'notesRemoved', count: r.notes.removed ?? 0 },
    { key: 'notesSkippedDeleted', count: r.notes.skippedDeleted },
    { key: 'notesSkippedInvalid', count: r.notes.skippedInvalid },
    { key: 'notesSkippedDeckDeleted', count: r.notes.skippedDeckDeleted },
    { key: 'cardsCreated', count: r.cards.created },
    { key: 'cardsRestored', count: r.cards.restored },
    { key: 'cardsReset', count: r.cards.reset ?? 0 },
    { key: 'cardsRemoved', count: r.cards.removed },
    { key: 'logsAdded', count: r.logs.added },
    { key: 'logsExisting', count: r.logs.existing },
    { key: 'logsDiscarded', count: r.logs.discarded },
    { key: 'decksCreated', count: r.decks.created },
    { key: 'decksUpdated', count: r.decks.updated },
    { key: 'decksRestored', count: r.decks.restored ?? 0 },
    { key: 'decksRemoved', count: r.decks.removed ?? 0 },
    // Reports stored by older versions lack these sections (ADR 0019 section 9).
    { key: 'glossariesCreated', count: r.glossaries?.created ?? 0 },
    { key: 'glossariesUpdated', count: r.glossaries?.updated ?? 0 },
    { key: 'glossaryEntriesCreated', count: r.glossaryEntries?.created ?? 0 },
    { key: 'glossaryEntriesUpdated', count: r.glossaryEntries?.updated ?? 0 },
    { key: 'glossaryEntriesUnchanged', count: r.glossaryEntries?.unchanged ?? 0 },
    { key: 'glossaryEntriesSkippedDeleted', count: r.glossaryEntries?.skippedDeleted ?? 0 },
    { key: 'linksCreated', count: r.links?.created ?? 0 },
    { key: 'linksUpdated', count: r.links?.updated ?? 0 },
    { key: 'linksUnchanged', count: r.links?.unchanged ?? 0 },
    { key: 'linksDiscarded', count: r.links?.discarded ?? 0 },
    { key: 'examsCreated', count: r.exams?.created ?? 0 },
    { key: 'examsUpdated', count: r.exams?.updated ?? 0 },
    { key: 'dayPlansCreated', count: r.dayPlans?.created ?? 0 },
    { key: 'dayPlansUpdated', count: r.dayPlans?.updated ?? 0 },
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
