import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, realpath, stat } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import type { Context, Handler } from 'hono';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.zip': 'application/zip',
};

const IMMUTABLE = 'public, max-age=31536000, immutable';
const REVALIDATE = 'no-cache';
const DEFAULT = 'public, max-age=86400';

export function cacheControlFor(urlPath: string): string {
  if (urlPath.startsWith('/assets/')) return IMMUTABLE;
  const name = urlPath.slice(urlPath.lastIndexOf('/') + 1);
  if (
    urlPath === '/' ||
    name === 'index.html' ||
    name === 'sw.js' ||
    name === 'registerSW.js' ||
    name === 'manifest.webmanifest' ||
    // What the packaged app may update to (ADR 0043).
    urlPath === '/app-stand/stand.json' ||
    /^workbox-.*\.js$/.test(name)
  ) {
    return REVALIDATE;
  }
  return DEFAULT;
}

/** Returns the decoded, safe relative segments of a URL path, or null if the path is unsafe. */
function safeSegments(urlPath: string): string[] | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (/[\u0000-\u001f\u007f\\]/.test(decoded)) return null;
  const segments = decoded.split('/').filter((s) => s !== '');
  for (const s of segments) {
    if (s === '.' || s === '..') return null;
    // Only the `.well-known` directory itself may start with a dot.
    if (s.startsWith('.') && !(s === '.well-known' && segments[0] === s)) return null;
  }
  return segments;
}

async function fileInfo(path: string, realRoot: string): Promise<{ size: number } | null> {
  try {
    // Resolve symlinks: the real file must stay inside the real web root.
    const real = await realpath(path);
    if (real !== realRoot && !real.startsWith(realRoot + sep)) return null;
    const s = await stat(real);
    return s.isFile() ? { size: s.size } : null;
  } catch {
    return null;
  }
}

async function fileResponse(
  c: Context,
  path: string,
  size: number,
  cacheControl: string,
  transform?: (content: Buffer) => Buffer,
): Promise<Response> {
  const headers: Record<string, string> = {
    'Content-Type': MIME[extname(path).toLowerCase()] ?? 'application/octet-stream',
    'Cache-Control': cacheControl,
  };
  if (cacheControl === REVALIDATE) {
    // Small, always-revalidated files get a content ETag so browsers can use 304.
    const file = await readFile(path);
    const content = transform ? transform(file) : file;
    const tag = `"${createHash('sha1').update(content).digest('base64url')}"`;
    headers['ETag'] = tag;
    const match = c.req.header('if-none-match');
    if (match !== undefined && match.split(',').some((t) => t.trim().replace(/^W\//, '') === tag)) {
      return new Response(null, { status: 304, headers });
    }
    headers['Content-Length'] = String(content.length);
    return new Response(c.req.method === 'HEAD' ? null : new Uint8Array(content), { headers });
  }
  headers['Content-Length'] = String(size);
  if (c.req.method === 'HEAD') return new Response(null, { headers });
  const body = Readable.toWeb(createReadStream(path)) as unknown as ReadableStream;
  return new Response(body, { headers });
}

const NO_FALLBACK_PREFIXES = ['/api/', '/assets/', '/.well-known/'];

/**
 * Link previews need an absolute image address, but only the server knows `BASE_URL`. Every
 * address gets the same head, so a preview never says which deck a link points to.
 */
function absolutePreviewImage(baseUrl: string): (html: Buffer) => Buffer {
  const origin = new URL(baseUrl).origin;
  return (html) =>
    Buffer.from(
      html
        .toString('utf8')
        .replace(/(<meta property="og:image" content=")(?=\/)/, (tag) => tag + origin),
    );
}

/**
 * Serves the built web app from `root` per ADR 0003: existing files, SPA fallback
 * for extension-less GET/HEAD paths, 404 for everything else.
 */
export function staticHandler(root: string, baseUrl?: string): Handler {
  const absRoot = resolve(root);
  const shell = baseUrl === undefined ? undefined : absolutePreviewImage(baseUrl);
  return async (c) => {
    const realRoot = await realpath(absRoot).catch(() => null);
    if (realRoot === null) return c.json({ error: 'not_found' }, 404);
    const method = c.req.method;
    if (method !== 'GET' && method !== 'HEAD') return c.json({ error: 'not_found' }, 404);

    const urlPath = c.req.path;
    const segments = safeSegments(urlPath);
    if (segments === null) return c.json({ error: 'not_found' }, 404);

    const target = resolve(join(absRoot, ...segments));
    if (target !== absRoot && !target.startsWith(absRoot + sep))
      return c.json({ error: 'not_found' }, 404);

    if (segments.length > 0) {
      const info = await fileInfo(target, realRoot);
      if (info) {
        const path = '/' + segments.join('/');
        return await fileResponse(
          c,
          target,
          info.size,
          cacheControlFor(path),
          path === '/index.html' ? shell : undefined,
        );
      }
    }

    const last = segments[segments.length - 1] ?? '';
    const isFallbackCandidate =
      !last.includes('.') &&
      !NO_FALLBACK_PREFIXES.some((p) => (urlPath + '/').startsWith(p)) &&
      urlPath !== '/api' &&
      urlPath !== '/assets';
    if (!isFallbackCandidate) return c.json({ error: 'not_found' }, 404);

    const indexPath = join(absRoot, 'index.html');
    const index = await fileInfo(indexPath, realRoot);
    if (!index) return c.json({ error: 'not_found' }, 404);
    return await fileResponse(c, indexPath, index.size, REVALIDATE, shell);
  };
}
