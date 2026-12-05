import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrationsFolder } from './migrate.js';
import { createTestDatabase, type TestDatabase } from './testing.js';

// ADR 0002: base = highest local tag v* (by version) that does not point at HEAD. Release tags live
// on main, so they need not be reachable from dev. Without any tag (fresh clone) the base is empty.
// With tags but no usable base the suite fails instead of silently running against nothing.
const git = (...args: string[]) =>
  execFileSync('git', args, { encoding: 'utf8', cwd: path.dirname(migrationsFolder) }).trim();

const MIGRATIONS_PATH = 'packages/db/migrations';
const splitLines = (out: string) => out.split('\n').filter((t) => t !== '');
const atHead = new Set(splitLines(git('tag', '--points-at', 'HEAD', '--list', 'v*')));
const tags = splitLines(git('tag', '--list', 'v*', '--sort=-v:refname'));
const tag = tags.find((t) => !atHead.has(t));
const baseTag = tag;
if (tags.length > 0 && baseTag === undefined) {
  throw new Error('Release tags exist but all point at HEAD: no base for the compatibility test');
}
if (
  baseTag !== undefined &&
  git('ls-tree', '--full-tree', '-r', '--name-only', baseTag, '--', MIGRATIONS_PATH) === ''
) {
  throw new Error(`Release tag ${baseTag} has no ${MIGRATIONS_PATH}: no usable base`);
}
const baseLabel = baseTag ?? 'empty (no release tag in this clone)';

const sqlFiles = (dir: string) =>
  readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

describe(`migration compatibility, base: ${baseLabel}`, () => {
  let testDb: TestDatabase;
  let tmp: string;
  let baseFolder: string | undefined;

  beforeAll(async () => {
    testDb = await createTestDatabase();
    tmp = mkdtempSync(path.join(tmpdir(), 'kartei-base-'));
    if (baseTag !== undefined) {
      const root = git('rev-parse', '--show-toplevel');
      const archive = execFileSync('git', ['archive', baseTag, MIGRATIONS_PATH], { cwd: root });
      execFileSync('tar', ['-x', '-C', tmp], { input: archive });
      baseFolder = path.join(tmp, MIGRATIONS_PATH);
    }
  });
  afterAll(async () => {
    rmSync(tmp, { recursive: true, force: true });
    await testDb.drop();
  });

  it('migrates a database at the release state to the current state', async () => {
    if (baseFolder !== undefined) {
      await testDb.migrate({ migrationsFolder: baseFolder });
      // Sample rows would be inserted here once domain tables exist (M1+).
    }
    await testDb.migrate();
    const client = new pg.Client({ connectionString: testDb.migrationUrl });
    await client.connect();
    try {
      const res = await client.query('SELECT 1 FROM drizzle.__drizzle_migrations');
      expect(res.rowCount).toBe(sqlFiles(migrationsFolder).length);
    } finally {
      await client.end();
    }
  });

  it('lets the previous image start against the migrated database (rollback)', async () => {
    if (baseFolder === undefined) return;
    await testDb.migrate();
    // The previous image runs its own migration folder: it must find nothing to do and still
    // reach the runtime role, base-state functions and its tables.
    await testDb.migrate({ migrationsFolder: baseFolder });
    const client = new pg.Client({ connectionString: testDb.appUrl });
    await client.connect();
    try {
      const res = await client.query('SELECT app_current_user_id() AS id');
      expect(res.rows).toEqual([{ id: null }]);
    } finally {
      await client.end();
    }
    const admin = new pg.Client({ connectionString: testDb.migrationUrl });
    await admin.connect();
    try {
      const res = await admin.query('SELECT 1 FROM drizzle.__drizzle_migrations');
      expect(res.rowCount).toBe(sqlFiles(migrationsFolder).length);
    } finally {
      await admin.end();
    }
  });

  it('keeps every released migration file unchanged', () => {
    if (baseFolder === undefined) return;
    for (const file of sqlFiles(baseFolder)) {
      expect(readFileSync(path.join(migrationsFolder, file), 'utf8'), file).toBe(
        readFileSync(path.join(baseFolder, file), 'utf8'),
      );
    }
  });

  it('has strictly increasing journal timestamps', () => {
    const journal = JSON.parse(
      readFileSync(path.join(migrationsFolder, 'meta', '_journal.json'), 'utf8'),
    ) as { entries: { when: number; tag: string }[] };
    for (let i = 1; i < journal.entries.length; i++) {
      expect(journal.entries[i]!.when, journal.entries[i]!.tag).toBeGreaterThan(
        journal.entries[i - 1]!.when,
      );
    }
  });

  it('requires a cleanup comment for destructive statements in new migrations', () => {
    const released = new Set(baseFolder === undefined ? [] : sqlFiles(baseFolder));
    const destructive = /DROP\s+(COLUMN|TABLE)|RENAME|ALTER\s+COLUMN\s+\S+\s+(SET DATA\s+)?TYPE/i;
    for (const file of sqlFiles(migrationsFolder)) {
      if (released.has(file)) continue;
      const content = readFileSync(path.join(migrationsFolder, file), 'utf8');
      if (destructive.test(content)) {
        expect(content, file).toMatch(/-- aufräumen: .+ ungenutzt seit v\d+\.\d+\.\d+/);
      }
    }
  });
});
