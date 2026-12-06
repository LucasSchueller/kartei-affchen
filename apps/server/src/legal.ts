import { Hono } from 'hono';
import type { AppEnv } from './app.js';
import type { Config } from './config.js';

/** `GET /api/legal/:page`: operator texts (Markdown) or `null` if none was provided. */
export function legalRoutes(legal: Config['legal']): Hono<AppEnv> {
  const app = new Hono<AppEnv>().basePath('/api/legal');
  const pages: Record<string, string | null> = {
    impressum: legal.imprint,
    datenschutz: legal.privacy,
  };
  app.get('/:page', (c) => {
    const page = c.req.param('page');
    if (!Object.hasOwn(pages, page)) return c.json({ error: 'not_found' }, 404);
    c.header('Cache-Control', 'no-cache');
    return c.json({ markdown: pages[page] ?? null });
  });
  return app;
}
