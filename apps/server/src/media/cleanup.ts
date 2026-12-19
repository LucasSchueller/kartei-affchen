import { schema, withUser, type Db } from '@kartei/db';
import { and, eq, isNull, lt, or, sql } from 'drizzle-orm';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { unlinkQuiet } from './files.js';

const { mediaUploads } = schema;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DAY_MS = 24 * 3_600_000;

/**
 * Hourly job (ADR 0018 section 5): deletes open uploads whose `expires_at` has passed (and that
 * no PATCH holds), plus partial files without a row that are older than 24 hours.
 * Works per user in `withUser`; the user list comes from the folders under `mediaDir`.
 */
export async function expireStaleUploads(
  db: Db,
  mediaDir: string,
  now: () => number = Date.now,
): Promise<{ expired: number; orphans: number }> {
  let users: string[];
  try {
    users = (await readdir(mediaDir)).filter((n) => UUID.test(n));
  } catch {
    return { expired: 0, orphans: 0 };
  }
  let expired = 0;
  let orphans = 0;
  for (const user of users) {
    const partialDir = path.join(mediaDir, user, '.partial');
    const gone = await withUser(db, user, async (tx) => {
      const rows = await tx
        .delete(mediaUploads)
        .where(
          and(
            eq(mediaUploads.userId, user),
            lt(mediaUploads.expiresAt, sql`now()`),
            or(isNull(mediaUploads.busyUntil), lt(mediaUploads.busyUntil, sql`now()`)),
          ),
        )
        .returning({ hash: mediaUploads.hash });
      const open = await tx
        .select({ hash: mediaUploads.hash })
        .from(mediaUploads)
        .where(eq(mediaUploads.userId, user));
      return { deleted: rows.map((r) => r.hash), open: new Set(open.map((r) => r.hash)) };
    });
    for (const hash of gone.deleted) await unlinkQuiet(path.join(partialDir, hash));
    expired += gone.deleted.length;

    let names: string[] = [];
    try {
      names = await readdir(partialDir);
    } catch {
      continue;
    }
    for (const name of names) {
      if (gone.open.has(name) || gone.deleted.includes(name)) continue;
      // A file that vanished meanwhile gives null.
      const s = await stat(path.join(partialDir, name)).then(
        (x) => x,
        () => null,
      );
      if (s && now() - s.mtimeMs > DAY_MS && (await unlinkQuiet(path.join(partialDir, name)))) {
        orphans += 1;
      }
    }
  }
  return { expired, orphans };
}
