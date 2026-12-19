import { schema, withUser, type Db } from '@kartei/db';
import { and, eq, isNull, lt, or, sql } from 'drizzle-orm';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { unlinkQuiet } from './files.js';

const UUID_SCAN = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const GRACE_DAYS = 30;
const JOB = 'media.cleanup_unused';

const { mediaUploads, maintenanceRuns } = schema;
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

/**
 * Nightly mark and sweep of unused media (ADR 0018 section 5), at most once per 24 hours.
 *
 * Per user (inside `withUser`, so RLS applies) the UUID-shaped strings of all live records (not
 * `media`, not purged, not deleted or deleted less than 30 days ago) are matched against the ids
 * of the non-deleted `media` records; their current `hash` marks the blob as used. Unused blobs
 * get `unreferenced_since` (kept if already set); rows unreferenced for more than 30 days are
 * deleted, and only after that commit the files. Missing files are tolerated.
 * `now` is injectable; all time comparisons use it instead of the database clock.
 */
export async function cleanupUnusedMedia(
  db: Db,
  mediaDir: string,
  now: () => number = Date.now,
): Promise<{ skipped: boolean; marked: number; deleted: number }> {
  const at = new Date(now()).toISOString();
  // The advisory lock and the run time row live in one transaction, so two instances never sweep
  // at the same time and a failed run is retried by the next hourly maintenance.
  return db.transaction(async (guard) => {
    const lock = await guard.execute(
      sql`SELECT pg_try_advisory_xact_lock(hashtext(${'maintenance:' + JOB})) AS ok`,
    );
    if ((lock.rows[0] as { ok?: boolean } | undefined)?.ok !== true) {
      return { skipped: true, marked: 0, deleted: 0 };
    }
    const last = await guard
      .select({ at: maintenanceRuns.lastRunAt })
      .from(maintenanceRuns)
      .where(eq(maintenanceRuns.name, JOB));
    const lastAt = last[0]?.at;
    if (lastAt !== undefined && now() - lastAt.getTime() < DAY_MS) {
      return { skipped: true, marked: 0, deleted: 0 };
    }

    // No media folder yet: nothing to clean, but the night counts as done.
    const users = await readdir(mediaDir).then(
      (names) => names.filter((n) => UUID.test(n)),
      () => [] as string[],
    );
    let marked = 0;
    let deleted = 0;
    for (const user of users) {
      const gone = await withUser(db, user, async (tx) => {
        const res = await tx.execute(sql`
          WITH refs AS (
            SELECT DISTINCT lower(m[1]) AS id
              FROM sync_record r,
                   regexp_matches(r.data::text, ${'(' + UUID_SCAN + ')'}, 'gi') AS m
             WHERE r.user_id = ${user}::uuid AND r.tbl <> 'media' AND NOT r.purged
               AND (r.deleted_since IS NULL
                    OR r.deleted_since > ${at}::timestamptz - make_interval(days => ${GRACE_DAYS}))
          ), used AS (
            SELECT md.data ->> 'hash' AS hash
              FROM sync_record md JOIN refs ON refs.id = md.id::text
             WHERE md.user_id = ${user}::uuid AND md.tbl = 'media'
               AND md.deleted_since IS NULL AND NOT md.purged AND md.data ->> 'hash' IS NOT NULL
          )
          UPDATE media_blobs b
             SET unreferenced_since = CASE
                   WHEN b.hash::text IN (SELECT hash FROM used) THEN NULL
                   ELSE coalesce(b.unreferenced_since, ${at}::timestamptz) END
           WHERE b.user_id = ${user}::uuid
             AND b.unreferenced_since IS DISTINCT FROM CASE
                   WHEN b.hash::text IN (SELECT hash FROM used) THEN NULL
                   ELSE coalesce(b.unreferenced_since, ${at}::timestamptz) END
        `);
        const rows = await tx.execute(sql`
          DELETE FROM media_blobs
           WHERE user_id = ${user}::uuid
             AND unreferenced_since < ${at}::timestamptz - make_interval(days => ${GRACE_DAYS})
          RETURNING hash::text AS hash
        `);
        return { marked: res.rowCount ?? 0, hashes: rows.rows.map((r) => String(r.hash)) };
      });
      marked += gone.marked;
      // After the commit; a crash in between leaves orphan files only, never a row without data.
      for (const hash of gone.hashes) await unlinkQuiet(path.join(mediaDir, user, hash));
      deleted += gone.hashes.length;
    }

    await guard
      .insert(maintenanceRuns)
      .values({ name: JOB, lastRunAt: new Date(at) })
      .onConflictDoUpdate({ target: maintenanceRuns.name, set: { lastRunAt: new Date(at) } });
    return { skipped: false, marked, deleted };
  });
}
