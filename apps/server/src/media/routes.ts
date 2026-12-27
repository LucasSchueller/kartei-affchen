import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, open, rename, stat } from 'node:fs/promises';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { AuthService } from '@kartei/auth';
import { ACCEPTED_IMAGE_TYPES } from '@kartei/core';
import { dbErrorCode, schema, type Db } from '@kartei/db';
import { and, eq, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { z } from 'zod';
import type { Logger } from '@kartei/log';
import type { AppEnv } from '../app.js';
import { requireAccountHeader } from '../auth/require-account.js';
import { requireUser, userTx, type AuthVariables } from '../auth/require-user.js';
import { errorFields } from '../errors.js';
import { jsonBodyLimit } from '../security.js';
import { unlinkQuiet } from './files.js';
import { MAGIC_BYTES, matchesMagic } from './magic.js';

const { mediaBlobs, mediaUploads } = schema;

/** `Content-Type` of tus PATCH requests, allowed in the CSRF guard (ADR 0018 section 2). */
export const TUS_CONTENT_TYPE = 'application/offset+octet-stream';
/** CSRF content types of the media routes, merged into `createApp` by default. */
export const MEDIA_CSRF_CONTENT_TYPES = {
  '/api/media/uploads': [TUS_CONTENT_TYPE],
} as const;

const TUS = '1.0.0';
const HASH = /^[0-9a-f]{64}$/;
const MAX_HASHES = 1000;
const MAX_PARALLEL_PATCH = 8;
const MAX_PARALLEL_PATCH_PER_USER = 2;
/** The lease is extended after this many bytes or this much time while streaming. */
const LEASE_EXTEND_BYTES = 256 * 1024;
const LEASE_EXTEND_MS = 15_000;
const LEASE_MINUTES = 10;
const EXPIRY_HOURS = 24;
const MB = 1024 * 1024;

type Env = { Variables: AppEnv['Variables'] & AuthVariables };
type Ctx = Context<Env>;

export interface MediaRoutesOptions {
  db: Db;
  mediaDir: string;
  /** `MEDIA_MAX_FILE_MB` in bytes. */
  maxFileBytes: number;
  /** `MEDIA_QUOTA_MB` in bytes, 0 = unlimited. */
  quotaBytes: number;
  log?: Pick<Logger, 'error'>;
}

/** Builds `MEDIA_MAX_FILE_MB` and `MEDIA_QUOTA_MB` into route options. */
export const mediaLimits = (maxFileMb: number, quotaMb: number) => ({
  maxFileBytes: maxFileMb * MB,
  quotaBytes: quotaMb * MB,
});

class LengthExceeded extends Error {}
class LeaseLost extends Error {}

/**
 * Extends the lease every `LEASE_EXTEND_BYTES` or `LEASE_EXTEND_MS`; when the lease was taken
 * over, the chunk is not passed on and the request fails with `LeaseLost`.
 */
function leaseGuard(extend: () => Promise<boolean>): Transform {
  let bytes = 0;
  let last = Date.now();
  return new Transform({
    transform(chunk: Buffer, _enc, cb) {
      bytes += chunk.length;
      if (bytes < LEASE_EXTEND_BYTES && Date.now() - last < LEASE_EXTEND_MS) return cb(null, chunk);
      bytes = 0;
      last = Date.now();
      extend().then(
        (ok) => (ok ? cb(null, chunk) : cb(new LeaseLost())),
        (e: unknown) => cb(e instanceof Error ? e : new Error(String(e))),
      );
    },
  });
}

/** Counts bytes and fails before a chunk would pass `allowed` (nothing of it is written). */
function limitTo(allowed: number): Transform {
  let seen = 0;
  return new Transform({
    transform(chunk: Buffer, _enc, cb) {
      seen += chunk.length;
      if (seen > allowed) cb(new LengthExceeded());
      else cb(null, chunk);
    },
  });
}

/** Size of the file, `null` if there is none. A failing disk is an error, not a missing file. */
const exists = (file: string): Promise<number | null> =>
  stat(file).then(
    (s) => s.size,
    (e: unknown) => {
      if (['ENOENT', 'ENOTDIR'].includes(dbErrorCode(e) ?? '')) return null;
      throw e;
    },
  );

async function sha256OfFile(file: string): Promise<string> {
  const h = createHash('sha256');
  await pipeline(createReadStream(file), h);
  return h.digest('hex');
}

async function readHead(file: string): Promise<Buffer> {
  const fh = await open(file, 'r');
  try {
    const buf = Buffer.alloc(MAGIC_BYTES);
    const { bytesRead } = await fh.read(buf, 0, MAGIC_BYTES, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    await fh.close();
  }
}

async function fsyncFile(file: string): Promise<void> {
  const fh = await open(file, 'r+');
  try {
    await fh.sync();
  } finally {
    await fh.close();
  }
}

async function fsyncDir(dir: string): Promise<void> {
  const fh = await open(dir, 'r');
  try {
    // Not every file system allows it; the rename already happened, so a failure is ignored.
    await fh.sync().then(
      () => true,
      () => false,
    );
  } finally {
    await fh.close();
  }
}

function parseMetadata(header: string | undefined): Map<string, string> {
  const out = new Map<string, string>();
  for (const part of (header ?? '').split(',')) {
    const [key, value] = part.trim().split(/\s+/, 2);
    if (key) out.set(key, Buffer.from(value ?? '', 'base64').toString('utf8'));
  }
  return out;
}

/**
 * `/api/media/*` (ADR 0018 sections 2 and 7): `missing`, a small tus 1.0.0 subset
 * (core, creation, termination, expiration) and `GET /api/media/<hash>`.
 */
export function createMediaRoutes(auth: Pick<AuthService, 'me'>, o: MediaRoutesOptions): Hono<Env> {
  const app = new Hono<Env>().basePath('/api/media');
  let running = 0;
  const runningByUser = new Map<string, number>();

  const err = (c: Ctx, status: number, error: string, extra: Record<string, string> = {}) => {
    c.header('Tus-Resumable', TUS);
    for (const [k, v] of Object.entries(extra)) c.header(k, v);
    return c.json({ error }, status as ContentfulStatusCode);
  };
  const dirOf = (c: Ctx): string => path.join(o.mediaDir, c.get('user').id);
  const finalPath = (c: Ctx, hash: string): string => path.join(dirOf(c), hash);
  const partialPath = (c: Ctx, hash: string): string => path.join(dirOf(c), '.partial', hash);
  const done = (c: Ctx, status: 200 | 201 | 204, headers: Record<string, string> = {}) => {
    c.header('Tus-Resumable', TUS);
    for (const [k, v] of Object.entries(headers)) c.header(k, v);
    return c.body(null, status);
  };
  const expiresHeader = (d: Date): string => d.toUTCString();

  app.use('*', requireUser(auth));
  app.use('*', requireAccountHeader());

  // --- POST /api/media/missing -------------------------------------------------------------
  app.post('/missing', jsonBodyLimit(MAX_HASHES * 70 + 1024), async (c) => {
    const parsed = z
      .strictObject({ hashes: z.array(z.string()).min(1) })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'validation' }, 422);
    const { hashes } = parsed.data;
    if (hashes.length > MAX_HASHES) return c.json({ error: 'too_many_hashes' }, 400);
    if (!hashes.every((h) => HASH.test(h))) return c.json({ error: 'invalid_hash' }, 400);
    const unique = [...new Set(hashes)];
    const rows = await userTx(c, o.db, (tx) =>
      tx
        .select({ hash: mediaBlobs.hash })
        .from(mediaBlobs)
        .where(and(eq(mediaBlobs.userId, c.get('user').id), inArray(mediaBlobs.hash, unique))),
    );
    const known = new Set(rows.map((r) => r.hash));
    const present = new Set<string>();
    await Promise.all(
      unique
        .filter((h) => known.has(h))
        .map(async (h) => {
          // One unreadable file must not hold up all uploads. It counts as present: uploading it
          // again would meet the same broken place on the disk.
          const there = await exists(finalPath(c, h)).catch((e: unknown) => {
            o.log?.error('media file unreadable', errorFields(e));
            return 0;
          });
          if (there !== null) present.add(h);
        }),
    );
    return c.json({ missing: unique.filter((h) => !present.has(h)) });
  });

  // --- tus ---------------------------------------------------------------------------------
  const tusCheck = (c: Ctx) =>
    c.req.header('tus-resumable') === TUS
      ? null
      : err(c, 412, 'unsupported_tus_version', { 'Tus-Version': TUS });
  const hashParam = (c: Ctx): string | null => {
    const h = c.req.param('hash') ?? '';
    return HASH.test(h) ? h : null;
  };

  app.options('/uploads', (c) =>
    done(c, 204, {
      'Tus-Version': TUS,
      'Tus-Extension': 'creation,termination,expiration',
      'Tus-Max-Size': String(o.maxFileBytes),
    }),
  );

  app.post('/uploads', async (c) => {
    const bad = tusCheck(c);
    if (bad) return bad;
    const lengthRaw = c.req.header('upload-length') ?? '';
    if (!/^\d{1,15}$/.test(lengthRaw) || Number(lengthRaw) === 0)
      return err(c, 400, 'invalid_length');
    const length = Number(lengthRaw);
    if (length > o.maxFileBytes) return err(c, 413, 'file_too_large');
    const meta = parseMetadata(c.req.header('upload-metadata'));
    const hash = meta.get('hash') ?? '';
    if (!HASH.test(hash)) return err(c, 400, 'invalid_hash');
    const mime = meta.get('type') ?? '';
    if (!ACCEPTED_IMAGE_TYPES.includes(mime)) return err(c, 415, 'unsupported_media_type');

    const userId = c.get('user').id;
    const location = `/api/media/uploads/${hash}`;
    const final = finalPath(c, hash);
    const partial = partialPath(c, hash);

    type Outcome =
      | { kind: 'complete'; size: number }
      | { kind: 'open'; expiresAt: Date }
      | { kind: 'length_mismatch' }
      | { kind: 'quota' };

    // Hash a file without row before the transaction: no connection is held while hashing.
    const hasRow = await userTx(c, o.db, async (tx) => {
      const [b] = await tx
        .select({ size: mediaBlobs.size })
        .from(mediaBlobs)
        .where(and(eq(mediaBlobs.userId, userId), eq(mediaBlobs.hash, hash)));
      return b !== undefined;
    });
    const preDisk = await exists(final);
    // File without row (restored backup): trust it only if the hash fits.
    const restoredOk =
      !hasRow &&
      preDisk !== null &&
      (await sha256OfFile(final)) === hash &&
      matchesMagic(await readHead(final), mime);

    const outcome = await userTx<Outcome>(c, o.db, async (tx) => {
      const [blob] = await tx
        .select({ size: mediaBlobs.size })
        .from(mediaBlobs)
        .where(and(eq(mediaBlobs.userId, userId), eq(mediaBlobs.hash, hash)));
      const onDisk = await exists(final);
      if (blob && onDisk !== null) return { kind: 'complete', size: onDisk };
      if (onDisk !== null) {
        if (restoredOk && onDisk === preDisk) {
          await tx
            .insert(mediaBlobs)
            .values({ userId, hash, size: onDisk, mime })
            .onConflictDoNothing();
          return { kind: 'complete', size: onDisk };
        }
        await unlinkQuiet(final);
      }
      // Row without file: drop it, so the quota does not count a ghost.
      if (blob)
        await tx
          .delete(mediaBlobs)
          .where(and(eq(mediaBlobs.userId, userId), eq(mediaBlobs.hash, hash)));

      const existing = async (): Promise<Outcome | null> => {
        const [u] = await tx
          .select({ length: mediaUploads.length, expiresAt: mediaUploads.expiresAt })
          .from(mediaUploads)
          .where(and(eq(mediaUploads.userId, userId), eq(mediaUploads.hash, hash)));
        if (!u) return null;
        if (u.length !== length) return { kind: 'length_mismatch' };
        await mkdir(path.dirname(partial), { recursive: true });
        await (await open(partial, 'a')).close();
        return { kind: 'open', expiresAt: u.expiresAt };
      };
      const open1 = await existing();
      if (open1) return open1;

      if (o.quotaBytes > 0) {
        // Serializes quota check + insert per user (distinct from the sync lock key).
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(hashtext('media:' || lower(${userId}::text)))`,
        );
        const [b] = await tx
          .select({ s: sql<string>`coalesce(sum(${mediaBlobs.size}), 0)` })
          .from(mediaBlobs)
          .where(eq(mediaBlobs.userId, userId));
        const [u] = await tx
          .select({ s: sql<string>`coalesce(sum(${mediaUploads.length}), 0)` })
          .from(mediaUploads)
          .where(eq(mediaUploads.userId, userId));
        if (Number(b?.s ?? 0) + Number(u?.s ?? 0) + length > o.quotaBytes) return { kind: 'quota' };
      }
      const expiresAt = new Date(Date.now() + EXPIRY_HOURS * 3_600_000);
      const inserted = await tx
        .insert(mediaUploads)
        .values({ userId, hash, length, mime, expiresAt })
        .onConflictDoNothing()
        .returning({ hash: mediaUploads.hash });
      if (inserted.length === 0) return (await existing()) ?? { kind: 'length_mismatch' };
      await mkdir(path.dirname(partial), { recursive: true });
      await (await open(partial, 'a')).close();
      return { kind: 'open', expiresAt };
    });

    switch (outcome.kind) {
      case 'complete':
        return done(c, 201, { Location: location, 'Upload-Offset': String(outcome.size) });
      case 'open':
        return done(c, 201, {
          Location: location,
          'Upload-Expires': expiresHeader(outcome.expiresAt),
        });
      case 'length_mismatch':
        return err(c, 409, 'length_mismatch');
      case 'quota':
        return err(c, 413, 'quota_exceeded');
    }
  });

  // Hono runs HEAD requests through the GET routes, so the handler is registered as GET.
  app.get('/uploads/:hash', async (c) => {
    if (c.req.method !== 'HEAD')
      return err(c, 405, 'method_not_allowed', { Allow: 'HEAD, PATCH, DELETE' });
    const hash = hashParam(c);
    if (!hash) return err(c, 400, 'invalid_hash');
    const bad = tusCheck(c);
    if (bad) return bad;
    const userId = c.get('user').id;
    const found = await userTx(c, o.db, async (tx) => {
      const [blob] = await tx
        .select({ size: mediaBlobs.size })
        .from(mediaBlobs)
        .where(and(eq(mediaBlobs.userId, userId), eq(mediaBlobs.hash, hash)));
      const [up] = await tx
        .select({ length: mediaUploads.length, expiresAt: mediaUploads.expiresAt })
        .from(mediaUploads)
        .where(and(eq(mediaUploads.userId, userId), eq(mediaUploads.hash, hash)));
      return { blob, up };
    });
    if (found.blob && (await exists(finalPath(c, hash))) !== null)
      return done(c, 200, {
        'Upload-Offset': String(found.blob.size),
        'Upload-Length': String(found.blob.size),
      });
    if (found.up) {
      // The file size is the only truth for the offset (ADR 0018 section 2, HEAD).
      const offset = (await exists(partialPath(c, hash))) ?? 0;
      return done(c, 200, {
        'Upload-Offset': String(offset),
        'Upload-Length': String(found.up.length),
        'Upload-Expires': expiresHeader(found.up.expiresAt),
      });
    }
    return err(c, 404, 'not_found');
  });

  app.patch('/uploads/:hash', async (c) => {
    const hash = hashParam(c);
    if (!hash) return err(c, 400, 'invalid_hash');
    const bad = tusCheck(c);
    if (bad) return bad;
    const type = (c.req.header('content-type') ?? '').split(';')[0]?.trim().toLowerCase();
    if (type !== TUS_CONTENT_TYPE) return err(c, 415, 'unsupported_media_type');
    const offsetRaw = c.req.header('upload-offset') ?? '';
    if (!/^\d{1,15}$/.test(offsetRaw)) return err(c, 400, 'invalid_offset');
    const offset = Number(offsetRaw);

    if (running >= MAX_PARALLEL_PATCH) return err(c, 503, 'busy', { 'Retry-After': '5' });
    const userId = c.get('user').id;
    if ((runningByUser.get(userId) ?? 0) >= MAX_PARALLEL_PATCH_PER_USER)
      return err(c, 429, 'too_many_uploads', { 'Retry-After': '5' });
    running += 1;
    runningByUser.set(userId, (runningByUser.get(userId) ?? 0) + 1);
    const leaseId = randomUUID();
    const partial = partialPath(c, hash);
    let finished = false;
    const leaseUntil = sql`now() + ${`${LEASE_MINUTES} minutes`}::interval`;
    try {
      const lease = await userTx(c, o.db, async (tx) => {
        const rows = await tx
          .update(mediaUploads)
          .set({ busyUntil: leaseUntil, leaseId })
          .where(
            and(
              eq(mediaUploads.userId, userId),
              eq(mediaUploads.hash, hash),
              or(isNull(mediaUploads.busyUntil), lt(mediaUploads.busyUntil, sql`now()`)),
            ),
          )
          .returning({ length: mediaUploads.length, mime: mediaUploads.mime });
        if (rows[0]) return rows[0];
        const [any] = await tx
          .select({ hash: mediaUploads.hash })
          .from(mediaUploads)
          .where(and(eq(mediaUploads.userId, userId), eq(mediaUploads.hash, hash)));
        return any ? 'busy' : 'missing';
      });
      if (lease === 'busy') return err(c, 409, 'upload_busy');
      if (lease === 'missing') return err(c, 404, 'not_found');

      const mine = and(
        eq(mediaUploads.userId, userId),
        eq(mediaUploads.hash, hash),
        eq(mediaUploads.leaseId, leaseId),
      );
      // Only the holder of the lease token may release or extend it.
      const release = (extend: boolean) =>
        userTx(c, o.db, (tx) =>
          tx
            .update(mediaUploads)
            .set({
              busyUntil: null,
              leaseId: null,
              ...(extend ? { expiresAt: sql`now() + ${`${EXPIRY_HOURS} hours`}::interval` } : {}),
            })
            .where(mine),
        );
      const extendLease = (): Promise<boolean> =>
        userTx(c, o.db, async (tx) => {
          const rows = await tx
            .update(mediaUploads)
            .set({ busyUntil: leaseUntil })
            .where(mine)
            .returning({ hash: mediaUploads.hash });
          return rows.length > 0;
        });

      try {
        const size = (await exists(partial)) ?? 0;
        if (offset !== size) {
          await release(false);
          return err(c, 409, 'offset_mismatch', { 'Upload-Offset': String(size) });
        }
        const declared = Number(c.req.header('content-length') ?? 0);
        if (offset + declared > lease.length) {
          await release(false);
          return err(c, 400, 'length_exceeded');
        }
        const body = c.req.raw.body;
        if (body !== null && offset < lease.length) {
          await mkdir(path.dirname(partial), { recursive: true });
          try {
            await pipeline(
              Readable.fromWeb(body as import('node:stream/web').ReadableStream<Uint8Array>),
              limitTo(lease.length - offset),
              leaseGuard(extendLease),
              createWriteStream(partial, { flags: 'a' }),
            );
          } catch (e) {
            // Lease taken over: another request owns the file now, do not touch row or file.
            if (e instanceof LeaseLost) return err(c, 409, 'upload_busy');
            await fsyncFile(partial).then(
              () => true,
              () => false,
            );
            await release(true);
            if (e instanceof LengthExceeded) return err(c, 400, 'length_exceeded');
            // A dropped connection keeps the written bytes (tus); real disk errors are 500.
            if (e !== null && typeof e === 'object' && 'syscall' in e) throw e;
            return err(c, 400, 'upload_interrupted');
          }
        }
        await fsyncFile(partial);
        if (!(await extendLease())) return err(c, 409, 'upload_busy');
        const newSize = (await exists(partial)) ?? 0;

        if (newSize < lease.length) {
          await release(true);
          return done(c, 204, {
            'Upload-Offset': String(newSize),
            'Upload-Expires': expiresHeader(new Date(Date.now() + EXPIRY_HOURS * 3_600_000)),
          });
        }

        // Complete: verify, then move into place (ADR 0018 section 2, PATCH 4).
        const reject = async (status: number, error: string) => {
          await unlinkQuiet(partial);
          await userTx(c, o.db, (tx) => tx.delete(mediaUploads).where(mine));
          finished = true;
          return err(c, status, error);
        };
        if ((await sha256OfFile(partial)) !== hash) return await reject(460, 'hash_mismatch');
        if (!matchesMagic(await readHead(partial), lease.mime))
          return await reject(415, 'unsupported_media_type');
        const final = finalPath(c, hash);
        await rename(partial, final);
        await fsyncDir(path.dirname(final));
        await userTx(c, o.db, async (tx) => {
          await tx
            .insert(mediaBlobs)
            .values({ userId, hash, size: newSize, mime: lease.mime })
            .onConflictDoNothing();
          await tx.delete(mediaUploads).where(mine);
        });
        finished = true;
        return done(c, 204, { 'Upload-Offset': String(newSize) });
      } finally {
        if (!finished)
          await release(false).then(
            () => true,
            () => false,
          );
      }
    } finally {
      running -= 1;
      const left = (runningByUser.get(userId) ?? 1) - 1;
      if (left <= 0) runningByUser.delete(userId);
      else runningByUser.set(userId, left);
    }
  });

  app.delete('/uploads/:hash', async (c) => {
    const hash = hashParam(c);
    if (!hash) return err(c, 400, 'invalid_hash');
    const bad = tusCheck(c);
    if (bad) return bad;
    const userId = c.get('user').id;
    const res = await userTx(c, o.db, async (tx) => {
      const rows = await tx
        .delete(mediaUploads)
        .where(
          and(
            eq(mediaUploads.userId, userId),
            eq(mediaUploads.hash, hash),
            or(isNull(mediaUploads.busyUntil), lt(mediaUploads.busyUntil, sql`now()`)),
          ),
        )
        .returning({ hash: mediaUploads.hash });
      if (rows.length > 0) return 'deleted' as const;
      const [any] = await tx
        .select({ hash: mediaUploads.hash })
        .from(mediaUploads)
        .where(and(eq(mediaUploads.userId, userId), eq(mediaUploads.hash, hash)));
      return any ? ('busy' as const) : ('missing' as const);
    });
    if (res === 'busy') return err(c, 409, 'upload_busy');
    if (res === 'missing') return err(c, 404, 'not_found');
    await unlinkQuiet(partialPath(c, hash));
    return done(c, 204);
  });

  // --- GET /api/media/<hash> ---------------------------------------------------------------
  app.get('/:hash', async (c) => {
    const hash = hashParam(c);
    if (!hash) return c.json({ error: 'invalid_hash' }, 400);
    const userId = c.get('user').id;
    const [blob] = await userTx(c, o.db, (tx) =>
      tx
        .select({ mime: mediaBlobs.mime })
        .from(mediaBlobs)
        .where(and(eq(mediaBlobs.userId, userId), eq(mediaBlobs.hash, hash))),
    );
    const file = finalPath(c, hash);
    const size = blob ? await exists(file) : null;
    if (!blob || size === null) return c.json({ error: 'not_found' }, 404);

    const etag = `"${hash}"`;
    c.header('ETag', etag);
    c.header('Cache-Control', 'private, max-age=31536000, immutable');
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Content-Security-Policy', "default-src 'none'; sandbox");
    const inm = c.req.header('if-none-match');
    if (
      inm !== undefined &&
      inm
        .split(',')
        .map((t) => t.trim().replace(/^W\//, ''))
        .some((t) => t === etag || t === '*')
    )
      return c.body(null, 304);
    c.header('Content-Type', blob.mime);
    c.header('Content-Length', String(size));
    c.header('Content-Disposition', 'inline');
    return c.body(Readable.toWeb(createReadStream(file)) as ReadableStream, 200);
  });

  return app;
}
