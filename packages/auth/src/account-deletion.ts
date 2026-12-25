import { rm } from 'node:fs/promises';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { dbErrorCode, schema, type Db } from '@kartei/db';
import type { Logger } from '@kartei/log';

/** A tombstone of a still existing account may be an unfinished deletion for this long. */
export const TOMBSTONE_GRACE_MS = 60 * 60 * 1000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface AccountDeletion {
  /** Writes the tombstone so media can be removed even if this process dies halfway. */
  before(user: { id: string }): Promise<void>;
  /** Cleans up what the cascade does not reach; never throws. */
  after(user: { id: string; email: string }): Promise<void>;
  /** Removes media for tombstones whose account is gone; returns the number handled. */
  sweepMedia(): Promise<number>;
}

export function createAccountDeletion(o: {
  db: Db;
  mediaDir: string;
  log: Logger;
  now: () => Date;
  /** Removes the lockout row of an address. */
  forgetLock: (email: string) => Promise<void>;
  /** Replaceable in tests. */
  removeDir?: (dir: string) => Promise<void>;
}): AccountDeletion {
  const { db, log } = o;
  const root = path.resolve(o.mediaDir);
  const removeDir = o.removeDir ?? ((dir: string) => rm(dir, { recursive: true, force: true }));

  /** Only `<MEDIA_DIR>/<uuid>` is ever removed, never anything else. */
  async function removeMedia(userId: string): Promise<void> {
    if (!UUID.test(userId)) throw new Error('media: not a user id');
    const target = path.resolve(root, userId);
    if (path.dirname(target) !== root) throw new Error('media: outside media dir');
    await removeDir(target);
  }

  async function dropTombstone(userId: string): Promise<void> {
    await db.delete(schema.authDeletedUser).where(eq(schema.authDeletedUser.userId, userId));
  }

  /** Type and code only: no SQL, no address, no path. */
  const errorFields = (err: unknown) => ({
    name: err instanceof Error ? err.name : 'unknown',
    code: dbErrorCode(err) ?? null,
  });

  return {
    async before(user) {
      await db
        .insert(schema.authDeletedUser)
        .values({ userId: user.id, deletedAt: o.now() })
        .onConflictDoNothing();
    },

    async after(user) {
      try {
        await db.delete(schema.authInvitation).where(eq(schema.authInvitation.email, user.email));
        await o.forgetLock(user.email);
        await removeMedia(user.id);
        await dropTombstone(user.id);
      } catch (err) {
        // The tombstone stays, the maintenance run finishes the job. No SQL, no address in logs.
        log.error('auth.deletion_cleanup_failed', errorFields(err));
      }
    },

    async sweepMedia() {
      const tombstones = await db.select().from(schema.authDeletedUser);
      let handled = 0;
      for (const t of tombstones) {
        try {
          const [account] = await db
            .select({ id: schema.authUser.id })
            .from(schema.authUser)
            .where(eq(schema.authUser.id, t.userId));
          if (account) {
            // The deletion may be running right now (tombstone first, account second). Only
            // after the grace period is the tombstone stale; the media is kept either way.
            if (o.now().getTime() - t.deletedAt.getTime() > TOMBSTONE_GRACE_MS) {
              await dropTombstone(t.userId);
              handled++;
            }
            continue;
          }
          await removeMedia(t.userId);
          await dropTombstone(t.userId);
          handled++;
        } catch (err) {
          log.error('auth.media_sweep_failed', errorFields(err));
        }
      }
      return handled;
    },
  };
}
