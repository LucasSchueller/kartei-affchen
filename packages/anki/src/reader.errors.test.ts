import { createZstdCompress, zstdCompressSync, zstdDecompressSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import initSqlJs from 'sql.js';
import type { Database, SqlJsStatic } from 'sql.js';
import { unzipSync, zipSync } from 'fflate';
import { readAnkiPackage } from './index.js';
import { encBytes, encUint } from './protobuf.js';
import { buildFixtures, type VariantName } from './testing/fixtures.js';

const enc = new TextEncoder();
let fixtures: Record<VariantName, Uint8Array>;
let SQL: SqlJsStatic;
beforeAll(async () => {
  fixtures = await buildFixtures();
  SQL = await initSqlJs();
});

const zstd = (d: Uint8Array) => new Uint8Array(zstdCompressSync(d));

/** zstd without a declared content size (streaming encoder), like Anki's own exports. */
function zstdStreaming(d: Uint8Array): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const parts: Buffer[] = [];
    const s = createZstdCompress();
    s.on('data', (c: Buffer) => parts.push(c));
    s.on('end', () => resolve(new Uint8Array(Buffer.concat(parts))));
    s.on('error', reject);
    s.end(d);
  });
}

/** Opens the v18 database of a fixture, lets the test damage it and repacks the package. */
function damageV18(mutate: (db: Database) => void): Uint8Array {
  const files = unzipSync(fixtures['apkg-anki21b']);
  const raw = new Uint8Array(zstdDecompressSync(files['collection.anki21b'] as Uint8Array));
  const db = new SQL.Database(raw);
  try {
    mutate(db);
    files['collection.anki21b'] = zstd(db.export());
  } finally {
    db.close();
  }
  return zipSync(files, { level: 0 });
}

function damageLegacy(mutate: (db: Database) => void): Uint8Array {
  const files = unzipSync(fixtures['apkg-anki2']);
  const db = new SQL.Database(files['collection.anki2']);
  try {
    mutate(db);
    files['collection.anki2'] = new Uint8Array(db.export());
  } finally {
    db.close();
  }
  return zipSync(files, { level: 0 });
}

describe('size limits', () => {
  it('rejects a zip entry that declares too much (deflate bomb)', async () => {
    const bomb = zipSync({
      'collection.anki2': new Uint8Array(20_000_000),
      media: enc.encode('{}'),
    });
    expect(bomb.length).toBeLessThan(100_000);
    await expect(
      readAnkiPackage(bomb, { limits: { maxEntryBytes: 1_000_000 } }),
    ).rejects.toMatchObject({
      code: 'TOO_LARGE',
    });
  });

  it('rejects an archive whose entries add up to too much', async () => {
    await expect(
      readAnkiPackage(fixtures['apkg-anki2'], { limits: { maxTotalBytes: 1000 } }),
    ).rejects.toMatchObject({ code: 'TOO_LARGE' });
  });

  it('rejects a zstd frame with a large declared size', async () => {
    const bomb = zipSync({ 'collection.anki21b': zstd(new Uint8Array(20_000_000)) }, { level: 0 });
    expect(bomb.length).toBeLessThan(100_000);
    await expect(
      readAnkiPackage(bomb, { limits: { maxEntryBytes: 1_000_000 } }),
    ).rejects.toMatchObject({
      code: 'TOO_LARGE',
    });
  });

  it('rejects a zstd frame without declared size once the output exceeds the limit', async () => {
    const stream = await zstdStreaming(new Uint8Array(20_000_000));
    const bomb = zipSync({ 'collection.anki21b': stream }, { level: 0 });
    await expect(
      readAnkiPackage(bomb, { limits: { maxEntryBytes: 1_000_000 } }),
    ).rejects.toMatchObject({
      code: 'TOO_LARGE',
    });
  });

  it('applies the limit to single media files', async () => {
    const col = await readAnkiPackage(fixtures['apkg-anki21b']);
    const files = unzipSync(fixtures['apkg-anki21b']);
    files['0'] = zstd(new Uint8Array(5_000_000));
    const big = zipSync(files, { level: 0 });
    const limited = await readAnkiPackage(big, { limits: { maxEntryBytes: 1_000_000 } });
    expect(limited.media.names()).toEqual(col.media.names());
    expect(() => limited.media.get(col.media.names()[0] ?? '')).toThrow(/limit/);
  });

  it('reads normally with the default limits', async () => {
    const col = await readAnkiPackage(fixtures['apkg-anki21b']);
    expect(col.notes).toHaveLength(9);
  });
});

describe('broken packages', () => {
  it('reports BAD_COMPRESSION for a corrupt zstd collection', async () => {
    const junk = Uint8Array.from([0x28, 0xb5, 0x2f, 0xfd, 0x20, 0x05, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    const zip = zipSync({ 'collection.anki21b': junk }, { level: 0 });
    await expect(readAnkiPackage(zip)).rejects.toMatchObject({ code: 'BAD_COMPRESSION' });
  });

  it('reports BAD_COMPRESSION for a collection that is no zstd at all', async () => {
    const zip = zipSync({ 'collection.anki21b': new Uint8Array(64).fill(3) }, { level: 0 });
    await expect(readAnkiPackage(zip)).rejects.toMatchObject({ code: 'BAD_COMPRESSION' });
  });

  it('reports BAD_MEDIA_LIST for invalid JSON', async () => {
    const files = unzipSync(fixtures['apkg-anki2']);
    files.media = enc.encode('this is not json');
    await expect(readAnkiPackage(zipSync(files))).rejects.toMatchObject({ code: 'BAD_MEDIA_LIST' });
  });

  it('reports BAD_MEDIA_LIST for a JSON media list that is an array', async () => {
    const files = unzipSync(fixtures['apkg-anki2']);
    files.media = enc.encode('[1,2]');
    await expect(readAnkiPackage(zipSync(files))).rejects.toMatchObject({ code: 'BAD_MEDIA_LIST' });
  });

  it('reports BAD_MEDIA_LIST for a truncated protobuf media list', async () => {
    const files = unzipSync(fixtures['apkg-anki21b']);
    files.media = zstd(Uint8Array.from([0x0a, 0x09, 0x0a, 0x01]));
    await expect(readAnkiPackage(zipSync(files))).rejects.toMatchObject({ code: 'BAD_MEDIA_LIST' });
  });

  it('reports BAD_MEDIA_LIST for an invalid wire type in the media list', async () => {
    const files = unzipSync(fixtures['apkg-anki21b']);
    files.media = zstd(Uint8Array.from([0x0f]));
    await expect(readAnkiPackage(zipSync(files))).rejects.toMatchObject({ code: 'BAD_MEDIA_LIST' });
  });

  it('reports BAD_COMPRESSION for a corrupt protobuf media list', async () => {
    const files = unzipSync(fixtures['apkg-anki21b']);
    files.media = Uint8Array.from([0x28, 0xb5, 0x2f, 0xfd, 0x20, 0x05, 9, 9, 9]);
    await expect(readAnkiPackage(zipSync(files))).rejects.toMatchObject({
      code: 'BAD_COMPRESSION',
    });
  });

  it('reports DUMMY_ONLY when collection.anki21 holds the placeholder', async () => {
    const files = unzipSync(fixtures['apkg-anki21']);
    files['collection.anki21'] = new Uint8Array(files['collection.anki2'] ?? []);
    await expect(readAnkiPackage(zipSync(files))).rejects.toMatchObject({ code: 'DUMMY_ONLY' });
  });

  it('reports BAD_PROTOBUF for a truncated notetype config', async () => {
    const zip = damageV18((db) =>
      db.run('update notetypes set config = ? where id = 1001', [
        Uint8Array.from([0x1a, 0x09, 0x41]),
      ]),
    );
    await expect(readAnkiPackage(zip)).rejects.toMatchObject({ code: 'BAD_PROTOBUF' });
  });

  it('reports BAD_PROTOBUF for an invalid wire type in a field config', async () => {
    const zip = damageV18((db) =>
      db.run('update fields set config = ?', [Uint8Array.from([0x0f])]),
    );
    await expect(readAnkiPackage(zip)).rejects.toMatchObject({ code: 'BAD_PROTOBUF' });
  });

  it('reports BAD_PROTOBUF for broken UTF-8 in a template', async () => {
    const bad = Uint8Array.from(encBytes(1, Uint8Array.from([0xff, 0xfe])));
    const zip = damageV18((db) => db.run('update templates set config = ?', [bad]));
    await expect(readAnkiPackage(zip)).rejects.toMatchObject({ code: 'BAD_PROTOBUF' });
  });

  it('reports BAD_PROTOBUF for a broken deck kind', async () => {
    const zip = damageV18((db) =>
      db.run('update decks set kind = ?', [Uint8Array.from([...encUint(1, 1), 0x80])]),
    );
    await expect(readAnkiPackage(zip)).rejects.toMatchObject({ code: 'BAD_PROTOBUF' });
  });

  it('reports BAD_SCHEMA for a missing table', async () => {
    const zip = damageV18((db) => db.run('drop table cards'));
    await expect(readAnkiPackage(zip)).rejects.toMatchObject({ code: 'BAD_SCHEMA' });
  });

  it('reports BAD_SCHEMA for a missing v18 table', async () => {
    const zip = damageV18((db) => db.run('drop table templates'));
    await expect(readAnkiPackage(zip)).rejects.toMatchObject({ code: 'BAD_SCHEMA' });
  });

  it('reports BAD_SCHEMA for a legacy collection without col table', async () => {
    const zip = damageLegacy((db) => db.run('drop table col'));
    await expect(readAnkiPackage(zip)).rejects.toMatchObject({ code: 'BAD_SCHEMA' });
  });

  it('reports BAD_SCHEMA for a missing column', async () => {
    const zip = damageLegacy((db) => db.run('alter table revlog drop column lastIvl'));
    await expect(readAnkiPackage(zip)).rejects.toMatchObject({ code: 'BAD_SCHEMA' });
  });
});
