/** Daily study reminder of the packaged app: local notifications, no server involved. */
export interface Reminder {
  enabled: boolean;
  /** Local time, `HH:MM`. */
  time: string;
}

/** Device-local on purpose: every device reminds on its own. */
const KEY = 'kartei.reminder';
const DEFAULT: Reminder = { enabled: false, time: '18:00' };
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** So many days are planned ahead; whoever stays away longer is left in peace. */
export const REMINDER_DAYS = 14;

export function readReminder(storage: Pick<Storage, 'getItem'>): Reminder {
  try {
    const raw = JSON.parse(storage.getItem(KEY) ?? 'null') as Partial<Reminder> | null;
    return raw && typeof raw.time === 'string' && TIME.test(raw.time)
      ? { enabled: raw.enabled === true, time: raw.time }
      : DEFAULT;
  } catch {
    return DEFAULT;
  }
}

export function writeReminder(storage: Pick<Storage, 'setItem'>, r: Reminder): void {
  storage.setItem(KEY, JSON.stringify(r));
}

/** The next reminder times; today is left out when it passed or cards were already studied. */
export function reminderTimes(time: string, now: Date, studiedToday: boolean): Date[] {
  const [, hour = '0', minute = '0'] = TIME.exec(time) ?? [];
  return Array.from(
    { length: REMINDER_DAYS },
    (_, day) =>
      new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() + day,
        Number(hour),
        Number(minute),
      ),
  ).filter((at, day) => at > now && !(day === 0 && studiedToday));
}

export interface ReminderDeps {
  permission(ask: boolean): Promise<boolean>;
  /** Replaces all planned reminders. */
  plan(at: Date[]): Promise<void>;
  studiedToday(now: Date): Promise<boolean>;
  now(): Date;
}

/**
 * Brings the planned notifications in line with the setting. `ask` shows the system's
 * permission question (only right after the person switched the reminder on).
 */
export async function planReminders(
  r: Reminder,
  deps: ReminderDeps,
  ask = false,
): Promise<'planned' | 'off' | 'denied'> {
  if (!r.enabled) {
    await deps.plan([]);
    return 'off';
  }
  if (!(await deps.permission(ask))) return 'denied';
  const now = deps.now();
  await deps.plan(reminderTimes(r.time, now, await deps.studiedToday(now)));
  return 'planned';
}
