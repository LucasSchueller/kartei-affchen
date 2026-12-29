import { readFileSync } from 'node:fs';
import { builtinCardTypes, createRegistry, parseFields } from '@kartei/card-types';
import { PresetSettingsSchema } from '@kartei/core';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { CURRENT_VERSION, localId, readLernpaket } from './index.js';

/** Keeps docs/format/stapel-erstellen.md (guide for deck-writing agents) true to the code. */
const guide = readFileSync(
  new URL('../../../docs/format/stapel-erstellen.md', import.meta.url),
  'utf8',
);
const blocks = [...guide.matchAll(/```json\n([\s\S]*?)```/g)].map(
  (m) => JSON.parse(m[1] ?? '') as Record<string, unknown>,
);
const manifest = blocks.find((b) => b['format'] === 'lernpaket');
const contents = blocks.filter((b) => 'notes' in b);
const examples = blocks.filter((b) => 'type' in b);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

const read = (content: unknown) =>
  readLernpaket(
    zipSync({
      'manifest.json': strToU8(JSON.stringify(manifest)),
      'content.json': strToU8(JSON.stringify(content)),
      'media/blume.png': PNG,
    }),
    {
      registry: createRegistry(builtinCardTypes()),
      ingestPath: () => Promise.resolve({ id: localId('media', 'x'), width: 800, height: 600 }),
    },
  );

describe('guide for deck-writing agents', () => {
  it('shows every built-in card type, in its current version only', () => {
    expect(manifest?.['version']).toBe(CURRENT_VERSION);
    // A type may have several examples, e.g. a chart with and without its original.
    const shown = new Set(examples.map((e) => `${String(e['type'])}@${String(e['typeVersion'])}`));
    expect([...shown].sort()).toEqual(
      builtinCardTypes()
        .map((d) => `${d.id}@${String(d.version)}`)
        .sort(),
    );
  });

  it('has only examples that the reader accepts and the editor would save', async () => {
    const all = [
      ...contents,
      { decks: [{ id: 'd-beispiele', name: 'Beispiele' }], notes: examples },
    ];
    expect(contents).toHaveLength(2);
    for (const content of all) {
      const bundle = await read(content);
      expect(bundle.notes).toHaveLength((content['notes'] as unknown[]).length);
      expect(bundle.unsupported).toEqual({});
      for (const { note } of bundle.notes) {
        const def = builtinCardTypes().find((d) => d.id === note.type);
        if (!def) throw new Error(`unknown type ${note.type}`);
        expect(def.validate(parseFields(def, note.fields, note.typeVersion))).toEqual([]);
      }
    }
  });

  it('names every setting', () => {
    for (const key of Object.keys(PresetSettingsSchema.shape))
      expect(guide).toContain(`\`${key}\``);
  });

  it('names only deck icons that exist', () => {
    const index = JSON.parse(
      readFileSync(new URL('../../icons/data/index.json', import.meta.url), 'utf8'),
    ) as { icons: [string, string][] };
    const known = new Set(index.icons.map(([pack, name]) => `${pack}:${name}`));
    const named = [...guide.matchAll(/[`"]((?:hi|ph|fe):[a-z0-9-]+)[`"]/g)].map((m) => m[1] ?? '');
    expect(named.length).toBeGreaterThan(50);
    expect(named.filter((ref) => !known.has(ref))).toEqual([]);
  });
});
