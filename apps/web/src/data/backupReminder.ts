import { DEFAULT_BACKUP_REMINDER_DAYS, type KarteiStore, type UserSettings } from '@kartei/core';

const DAY_MS = 86_400_000;

/** Days until the reminder; 0 = off; missing = default (ADR 0016 section 6). */
export function reminderDays(settings: Pick<UserSettings, 'backupReminderDays'>): number {
  return settings.backupReminderDays ?? DEFAULT_BACKUP_REMINDER_DAYS;
}

/**
 * Whether the home page should remind of a backup (ADR 0016 section 6): reviews exist that no
 * backup contains yet, and the oldest unsaved work (or the last backup, if there is one) is at
 * least `backupReminderDays` old. Two index lookups, no log is loaded.
 *
 * Edits of notes are not counted: notes have no `updatedAt` index, and a scan would cost more
 * than the reminder is worth on a collection of tens of thousands of notes. Reviews are what is
 * lost for good; a text can be typed again.
 */
export async function backupReminderDue(store: KarteiStore, now: Date): Promise<boolean> {
  const days = reminderDays(await store.settings.getUser());
  if (days <= 0) return false;
  const last = await store.settings.getLastBackupAt();
  const firstUnsaved = await store.reviews.firstAtAfter(last);
  if (firstUnsaved === null) return false;
  // never backed up: the age of the oldest review counts; otherwise the age of the last backup
  const since = Date.parse(last ?? firstUnsaved);
  return Number.isNaN(since) ? false : now.getTime() - since >= days * DAY_MS;
}
