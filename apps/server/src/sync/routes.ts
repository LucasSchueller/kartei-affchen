import type { AuthService, AuthUser } from '@kartei/auth';
import type { Db } from '@kartei/db';
import {
  HelloRequestSchema,
  MAX_PUSH_BODY_BYTES,
  PULL_MAX_ITEMS,
  PUSH_MAX_ITEMS,
  PushRequestSchema,
  SYNC_PROTOCOL_HEADER,
  checkProtocolVersion,
} from '@kartei/sync-protocol';
import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../app.js';
import { requireUser } from '../auth/require-user.js';
import { isUnstorableText } from '../errors.js';
import { requireAccountHeader } from '../auth/require-account.js';
import { jsonBodyLimit } from '../security.js';
import { SyncError, createSyncService, type SyncService } from './service.js';

const pullQuery = z.object({
  cursor: z.coerce.number().int().nonnegative(),
  limit: z.coerce.number().int().positive().optional(),
  deviceId: z.uuid(),
});

const requireProtocol: MiddlewareHandler = async (c, next) => {
  const check = checkProtocolVersion(c.req.header(SYNC_PROTOCOL_HEADER));
  if (!check.ok) {
    return c.json({ minVersion: check.minVersion, maxVersion: check.maxVersion }, 426);
  }
  return next();
};

const userId = (c: Context): string =>
  (c as unknown as { get(k: 'user'): AuthUser }).get('user').id;

async function readJson(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    return undefined;
  }
}

/** `/api/sync/*` (ADR 0017 sections 6, 7, 9, 11). Needs a session and `X-Sync-Protocol`. */
export function syncRoutes(
  auth: Pick<AuthService, 'me'>,
  db: Db,
  service: SyncService = createSyncService(db),
): Hono<AppEnv> {
  const app = new Hono<AppEnv>().basePath('/api/sync');

  app.use('*', requireProtocol);
  app.use('*', jsonBodyLimit(MAX_PUSH_BODY_BYTES));
  app.use('*', requireUser(auth));
  app.use('*', requireAccountHeader());

  app.post('/hello', async (c) => {
    const body = HelloRequestSchema.safeParse(await readJson(c));
    if (!body.success) return c.json({ error: 'validation' }, 400);
    return c.json(await service.hello(userId(c), body.data));
  });

  app.post('/push', async (c) => {
    const raw = await readJson(c);
    const count = (k: string): number => {
      const v = (raw as Record<string, unknown> | undefined)?.[k];
      return Array.isArray(v) ? v.length : 0;
    };
    if (
      typeof raw === 'object' &&
      raw !== null &&
      count('changes') + count('logs') > PUSH_MAX_ITEMS
    )
      return c.json({ error: 'tooManyItems' }, 413);
    const body = PushRequestSchema.safeParse(raw);
    if (!body.success) return c.json({ error: 'validation' }, 400);
    try {
      return c.json(await service.push(userId(c), body.data));
    } catch (err) {
      if (err instanceof SyncError) return c.json({ error: err.code }, err.status);
      // A character the database refuses: the client can isolate the entry, a 500 it cannot.
      if (isUnstorableText(err)) return c.json({ error: 'validation' }, 400);
      throw err;
    }
  });

  app.get('/pull', async (c) => {
    const q = pullQuery.safeParse(c.req.query());
    if (!q.success) return c.json({ error: 'validation' }, 400);
    return c.json(
      await service.pull(userId(c), q.data.cursor, q.data.limit ?? PULL_MAX_ITEMS, q.data.deviceId),
    );
  });

  return app;
}
