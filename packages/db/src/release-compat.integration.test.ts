import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrationsFolder } from './migrate.js';
import { createTestDatabase, type TestDatabase } from './testing.js';

// ADR 0002: base = highest tag v* reachable from HEAD but not pointing at HEAD.
// Without such a tag (before v0.0.1) or without a migrations folder in it, the base is empty.
const git = (...args: string[]) =>
  execFileSync('git', args, { encoding: 'utf8', cwd: path.dirname(migrationsFolder) }).trim();

const MIGRATIONS_PATH = 'packages/db/migrations';
const tag = git(
  'tag',
  '--merged',
  'HEAD',
  '--no-contains',
  'HEAD',
  '--list',
  'v*',
  '--sort=-v:refname',
)
  .split('\n')
  .find((t) => t !== '');
const tagHasMigrations =
  tag !== undefined &&
  git('ls-tree', '--full-tree', '-r', '--name-only', tag, '--', MIGRATIONS_PATH) !== '';
const baseTag = tagHasMigrations ? tag : undefined;
const baseLabel = baseTag ?? 'empty (no release tag with migrations yet)';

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
