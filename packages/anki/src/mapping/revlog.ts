import { ANKI_IMPORT_DEVICE_ID, type Id } from '@kartei/core';
import type { BundleLog } from '@kartei/format';
import type { AnkiRevlogEntry } from '../types.js';
import { logIdFor } from './ids.js';

/** Origin of an imported log, kept in the loose `import` field (ADR 0015 section 7). */
export interface LogImportMeta {
  source: 'anki';
  revlogId: number;
  type: number;
  /** The log lies before an Anki "forget" and does not count for FSRS. */
  beforeReset?: true;
}

export interface RevlogStats {
  /** Logs created. */
  mapped: number;
  /** Created but not counted for FSRS (filtered preview, before a reset). */
  notCounted: number;
  /** Created before a "forget", not counted. */
  beforeReset: number;
  /** Manual and rescheduling entries (ease 0): no log, only a cut point. */
  manual: number;
  /** Entries with an unknown type or rating. */
  unknown: number;
}

export const emptyRevlogStats = (): RevlogStats => ({
  mapped: 0,
  notCounted: 0,
  beforeReset: 0,
  manual: 0,
  unknown: 0,
});

/** Anki's "forget" writes a manual entry without rating and with interval 0. */
const isReset = (e: AnkiRevlogEntry): boolean => e.ease === 0 && e.interval === 0;

/**
 * Turns the revlog of one Anki card into review logs (ADR 0015 section 7). The state is not
 * taken from Anki: `applyImport` recomputes it from these logs. Never produces 'undo' logs.
 */
export function mapRevlog(
  entries: readonly AnkiRevlogEntry[],
  cardId: Id,
  stats: RevlogStats,
): BundleLog[] {
  const sorted = [...entries].sort((a, b) => a.id - b.id);
  let lastReset = -1;
  sorted.forEach((e, i) => {
    if (isReset(e)) lastReset = i;
  });
  const out: BundleLog[] = [];
  sorted.forEach((e, i) => {
    if (e.ease === 0) {
      stats.manual++;
      return;
    }
    if (e.ease < 1 || e.ease > 4 || e.type < 0 || e.type > 3 || !Number.isFinite(e.id)) {
      stats.unknown++;
      return;
    }
    const at = new Date(e.id);
    if (Number.isNaN(at.getTime())) {
      stats.unknown++;
      return;
    }
    const beforeReset = i < lastReset;
    // Type 3 = filtered deck: with factor 0 a preview that did not reschedule.
    const preview = e.type === 3 && e.factor === 0;
    const counted = !beforeReset && !preview;
    const meta: LogImportMeta = {
      source: 'anki',
      revlogId: e.id,
      type: e.type,
      ...(beforeReset ? { beforeReset: true as const } : {}),
    };
    out.push({
      id: logIdFor(e.id, cardId),
      cardId,
      at: at.toISOString(),
      rating: e.ease as 1 | 2 | 3 | 4,
      durationMs: Math.max(0, Math.round(Number.isFinite(e.time) ? e.time : 0)),
      mode: e.type === 3 ? 'offSchedule' : 'scheduled',
      countedForFsrs: counted,
      kind: 'review',
      answer: { scheme: 'anki', value: e.ease },
      deviceId: ANKI_IMPORT_DEVICE_ID,
      import: meta,
    } as BundleLog);
    stats.mapped++;
    if (!counted) stats.notCounted++;
    if (beforeReset) stats.beforeReset++;
  });
  return out;
}
