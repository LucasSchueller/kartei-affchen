import { RULES, type AuthService } from '@kartei/auth';
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../app.js';
import { answer, invalid, noContent, parse } from '../auth/routes.js';
import { ipLimit } from '../auth/limits.js';
import { requireAdmin, type AuthVariables } from '../auth/require-user.js';

const actorOf = (c: object): string =>
  (c as { get(k: 'user'): AuthVariables['user'] }).get('user').id;

const createBody = z.strictObject({ email: z.string().max(254) });

/** `/api/admin/*` (docs/konten.md). Registered only when accounts are switched on. */
export function adminRoutes(auth: AuthService): Hono<AppEnv> {
  const app = new Hono<AppEnv>().basePath('/api/admin');
  const admin = auth.admin;
  const notFound = (c: { json(body: unknown, status: 404): Response }): Response =>
    c.json({ error: 'not_found' }, 404);

  app.use('*', ipLimit(auth, RULES.authIp));
  app.use('*', requireAdmin(auth));

  app.get('/invitations', async (c) => c.json({ invitations: await admin.listInvitations() }));

  app.post('/invitations', async (c) => {
    const b = await parse(c, createBody);
    if (!b) return invalid(c);
    return answer(c, await admin.createInvitation(b.email, actorOf(c)), (v) => c.json(v, 201));
  });

  app.post('/invitations/:id/renew', async (c) =>
    answer(c, await admin.renewInvitation(c.req.param('id'), actorOf(c)), (v) => c.json(v)),
  );

  app.delete('/invitations/:id', async (c) =>
    (await admin.revokeInvitation(c.req.param('id'), actorOf(c))) ? noContent(c) : notFound(c),
  );

  app.get('/users', async (c) => c.json({ users: await admin.listUsers() }));

  app.post('/users/:id/reset-link', async (c) => {
    const res = await admin.resetLinkFor(c.req.param('id'), actorOf(c));
    if (res === 'forbidden') return c.json({ error: 'forbidden' }, 403);
    return res ? c.json(res) : notFound(c);
  });

  app.post('/users/:id/revoke-sessions', async (c) =>
    (await admin.revokeUserSessions(c.req.param('id'), actorOf(c))) ? noContent(c) : notFound(c),
  );

  app.post('/users/:id/unlock', async (c) =>
    (await admin.unlockUser({ id: c.req.param('id') }, actorOf(c))) ? noContent(c) : notFound(c),
  );

  return app;
}
