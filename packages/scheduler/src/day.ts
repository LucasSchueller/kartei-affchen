import type { CardSchedule, Id, IsoDateTime, ReviewLog } from '@kartei/core';
import { effectiveLogs } from './undo.js';

export interface DayOptions {
  /** IANA time zone, e.g. Europe/Berlin. */
  timezone: string;
  /** Hour (0..23) at which a new study day begins in local time. */
  dayStartHour: number;
}

export type DayCount = { new: number; review: number };

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timezone: string): Intl.DateTimeFormat {
  let f = formatters.get(timezone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    formatters.set(timezone, f);
  }
  return f;
}

interface Wall {
  y: number;
  m: number;
  d: number;
  h: number;
  min: number;
  s: number;
}

function wallOf(ms: number, timezone: string): Wall {
  const v: Record<string, number> = {};
  for (const p of formatter(timezone).formatToParts(new Date(ms))) {
    if (p.type !== 'literal') v[p.type] = Number(p.value);
  }
  return { y: v.year!, m: v.month!, d: v.day!, h: v.hour!, min: v.minute!, s: v.second! };
}

function wallAsUtc(w: Wall): number {
  return Date.UTC(w.y, w.m - 1, w.d, w.h, w.min, w.s);
}

function pad(n: number, w = 2): string {
  return String(n).padStart(w, '0');
}

function fmtDay(y: number, m: number, d: number): string {
  return `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
}

/** UTC offset in ms of the zone at the given instant. */
function offsetAt(ms: number, timezone: string): number {
  return wallAsUtc(wallOf(ms, timezone)) - Math.floor(ms / 1000) * 1000;
}

/**
 * Shift in ms that moves an instant so that its UTC calendar day equals its study day
 * (local wall clock minus `dayStartHour`, read as UTC). Used to feed ts-fsrs, which counts
 * days in UTC (ADR 0014). Depends only on the instant and the options, so it is deterministic.
 */
export function studyDayShiftMs(ms: number, o: DayOptions): number {
  assertDayOptions(o);
  return offsetAt(ms, o.timezone) - o.dayStartHour * 3_600_000;
}

function assertDayOptions(o: DayOptions): void {
  if (!Number.isInteger(o.dayStartHour) || o.dayStartHour < 0 || o.dayStartHour > 23) {
    throw new RangeError(`dayStartHour must be an integer 0..23, got ${o.dayStartHour}`);
  }
}

/** Study day (YYYY-MM-DD) an instant belongs to: local time before dayStartHour counts as the previous day. */
export function studyDay(at: IsoDateTime, o: DayOptions): string {
  assertDayOptions(o);
  const ms = Date.parse(at);
  if (Number.isNaN(ms)) throw new RangeError(`Invalid instant: ${at}`);
  const w = wallOf(ms, o.timezone);
  if (w.h >= o.dayStartHour) return fmtDay(w.y, w.m, w.d);
  const prev = new Date(Date.UTC(w.y, w.m - 1, w.d - 1));
  return fmtDay(prev.getUTCFullYear(), prev.getUTCMonth() + 1, prev.getUTCDate());
}

/**
 * Real instant whose local wall clock reads `wall` (a wall time labelled as UTC ms).
 * In a spring-forward gap the first instant after the gap is used; in a repeated hour the earlier one.
 */
function instantOfWall(wall: number, timezone: string): number {
  // Offsets a day before and after bracket any transition, so both readings of a repeated hour are tried.
  const offsets = new Set([
    offsetAt(wall - 86_400_000, timezone),
    offsetAt(wall + 86_400_000, timezone),
  ]);
  const candidates = [...offsets].map((off) => wall - off);
  const exact = candidates.filter((t) => wallAsUtc(wallOf(t, timezone)) === wall);
  return exact.length > 0 ? Math.min(...exact) : Math.max(...candidates);
}

/** Inverse of {@link studyDayShiftMs}: the real instant for a shifted (virtual) one. */
export function fromStudyDayShifted(virtualMs: number, o: DayOptions): number {
  assertDayOptions(o);
  return instantOfWall(virtualMs + o.dayStartHour * 3_600_000, o.timezone);
}

/**
 * First instant of a study day: local `dayStartHour:00` on that date.
 * In a spring-forward gap the first instant after the gap is used; in a repeated hour the earlier one.
 */
export function studyDayStart(day: string, o: DayOptions): IsoDateTime {
  assertDayOptions(o);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) throw new RangeError(`Invalid study day: ${day}`);
  const wall = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), o.dayStartHour);
  const t = instantOfWall(wall, o.timezone);
  return new Date(t).toISOString();
}

/**
 * Whether a card is due now. Learning steps (scheduledDays 0) are due from the exact `due`;
 * day-based cards from the start of the study day containing `due`. New cards are never due.
 */
export function isDue(s: CardSchedule, now: IsoDateTime, o: DayOptions): boolean {
  if (s.status === 'new' || s.state === 0) return false;
  if (s.scheduledDays === 0) return Date.parse(s.due) <= Date.parse(now);
  return studyDay(s.due, o) <= studyDay(now, o);
}

/**
 * Counts new and review answers per deck from the logs that fall on the given study day
 * (logs of other days are skipped, so callers cannot forget to filter).
 * Learning-step answers do not count (ADR 0007).
 */
export function countToday(
  logs: readonly ReviewLog[],
  deckOfCard: (cardId: Id) => Id | undefined,
  day: string,
  o: DayOptions,
): Map<Id, DayCount> {
  assertDayOptions(o);
  const out = new Map<Id, DayCount>();
  for (const log of effectiveLogs(logs)) {
    if (studyDay(log.at, o) !== day) continue;
    if (!log.countedForFsrs) continue;
    const kind = log.fsrsBefore.state === 0 ? 'new' : log.fsrsBefore.state === 2 ? 'review' : null;
    if (kind === null) continue;
    const deckId = deckOfCard(log.cardId);
    if (deckId === undefined) continue;
    const c = out.get(deckId) ?? { new: 0, review: 0 };
    c[kind] += 1;
    out.set(deckId, c);
  }
  return out;
}

/** Calendar arithmetic on study-day strings (YYYY-MM-DD); no time zone involved. */
export function shiftDay(day: string, n: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) throw new RangeError(`Invalid study day: ${day}`);
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + n));
  return fmtDay(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/** Whole days from `a` to `b` (positive when `b` is later). */
export function daysBetween(a: string, b: string): number {
  const p = (s: string): number => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (!m) throw new RangeError(`Invalid study day: ${s}`);
    return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  };
  return Math.round((p(b) - p(a)) / 86_400_000);
}
