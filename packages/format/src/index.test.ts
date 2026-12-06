import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  CURRENT_VERSION,
  FormatError,
  LERNPAKET_NAMESPACE,
  checkNoteFields,
  localId,
} from './index.js';
import { migrateRaw, parsePackage, type RawPackage } from './index.js';
import { schemaFileText, SCHEMA_PATH } from './write-schema.js';

function fixture(): RawPackage {
  const dir = fileURLToPath(new URL('../fixtures/v1/beispiel/', import.meta.url));
  return {
    manifest: JSON.parse(readFileSync(`${dir}manifest.json`, 'utf8')) as unknown,
    content: JSON.parse(readFileSync(`${dir}content.json`, 'utf8')) as unknown,
  };
}

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    return e instanceof FormatError ? e.code : 'OTHER';
  }
  return undefined;
}

describe('lernpaket v1 (ADR 0016 sections 2 to 4)', () => {
  it('accepts the concept example with readable ids, a media path and an unknown card type', () => {
    const p = parsePackage(fixture());
    expect(p.manifest.kind).toBe('share');
    expect(p.content.notes).toHaveLength(3);
    expect(p.content.notes[0]?.tier).toBe('kern');
    expect(p.content.decks[2]?.parentId).toBeNull();
    for (const n of p.content.notes) expect(checkNoteFields(n)).toEqual([]);
  });

  it('rejects missing required fields and names the path without the value', () => {
    const raw = fixture();
    const content = raw.content as { notes: Record<string, unknown>[] };
    delete content.notes[0]?.['deckId'];
    let err: unknown;
    try {
      parsePackage(raw);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(FormatError);
    expect((err as FormatError).code).toBe('INVALID');
    expect((err as FormatError).path).toBe('content.notes.0.deckId');
  });

  it('checks fields per card type: basic without front is invalid, unknown type is valid', () => {
    expect(checkNoteFields({ type: 'basic', fields: { back: 'x' } })).toEqual(['front']);
    expect(checkNoteFields({ type: 'zukunftstyp', fields: { a: 1 } })).toEqual([]);
  });

  it('keeps unknown fields on manifest, notes and nested objects after parsing', () => {
    const p = parsePackage(fixture());
    expect((p.manifest as Record<string, unknown>)['zukunft']).toEqual({ bleibt: 'erhalten' });
    expect((p.content.notes[0] as Record<string, unknown>)['pipelineHinweis']).toBe(42);
    expect(p.content.notes[2]?.fields).toEqual({ irgendwas: [1, 2, 3] });
  });

  it('rejects a newer version before anything else (UNSUPPORTED_VERSION)', () => {
    const raw = fixture();
    raw.manifest = { ...(raw.manifest as object), version: CURRENT_VERSION + 1 };
    expect(codeOf(() => migrateRaw(raw))).toBe('UNSUPPORTED_VERSION');
    expect(codeOf(() => parsePackage(raw))).toBe('UNSUPPORTED_VERSION');
  });

  it('rejects a manifest that is not a lernpaket', () => {
    expect(
      codeOf(() => migrateRaw({ manifest: { format: 'other', version: 1 }, content: {} })),
    ).toBe('NOT_A_LERNPAKET');
  });

  it('derives local ids deterministically and keeps UUIDs (lower case)', () => {
    expect(localId('deck', 'd-pharma')).toBe(localId('deck', 'd-pharma'));
    expect(localId('deck', 'x')).not.toBe(localId('note', 'x'));
    const uuid = '0190A1B2-C3D4-7E5F-8A6B-7C8D9E0F1A2B';
    expect(localId('note', uuid)).toBe(uuid.toLowerCase());
    expect(LERNPAKET_NAMESPACE).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('keeps the committed JSON Schema in sync with the Zod schemas (run `pnpm --filter @kartei/format schema`)', () => {
    expect(readFileSync(SCHEMA_PATH, 'utf8')).toBe(schemaFileText());
  });
});
