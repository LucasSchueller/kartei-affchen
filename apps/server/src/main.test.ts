import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ensureMediaDir } from './media-dir.js';
import { defaultWebRoot } from './web-root.js';

describe('defaultWebRoot', () => {
  it('prefers ../public, else ../../web/dist relative to the build directory', () => {
    const root = mkdtempSync(join(tmpdir(), 'kartei-main-'));
    try {
      const dist = join(root, 'apps', 'server', 'dist');
      mkdirSync(dist, { recursive: true });
      mkdirSync(join(root, 'apps', 'web', 'dist'), { recursive: true });
      expect(defaultWebRoot(dist)).toBe(join(root, 'apps', 'web', 'dist'));
      mkdirSync(join(root, 'apps', 'server', 'public'));
      expect(defaultWebRoot(dist)).toBe(join(root, 'apps', 'server', 'public'));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('ensureMediaDir', () => {
  it('creates the directory and is idempotent', async () => {
    const root = mkdtempSync(join(tmpdir(), 'kartei-media-'));
    try {
      await ensureMediaDir(join(root, 'a', 'b'));
      await expect(ensureMediaDir(join(root, 'a', 'b'))).resolves.toBeUndefined();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
  it('fails clearly if the directory cannot be created', async () => {
    const root = mkdtempSync(join(tmpdir(), 'kartei-media-'));
    try {
      writeFileSync(join(root, 'file'), '');
      await expect(ensureMediaDir(join(root, 'file', 'media'))).rejects.toThrow('MEDIA_DIR');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
