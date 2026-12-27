import { unzipSync } from 'fflate';
import { packageInfo, type PackageInfo } from './release.js';
import { ManifestSchema } from './schema/manifest.js';

/*
 * Entry `@kartei/format/info`: what the server needs to know about a package, without loading
 * card types and Markdown.
 */

export * from './release.js';

const MAX_BYTES = 64 * 1024 * 1024;

/**
 * Reads which package a `.lernpaket` is and its version; null if that cannot be told (damaged,
 * a backup, too large). The import checks the file itself, this is only for the offer.
 */
export function readPackageInfo(bytes: Uint8Array): PackageInfo | null {
  try {
    const files = unzipSync(bytes, {
      filter: (f) =>
        (f.name === 'manifest.json' || f.name === 'content.json') && f.originalSize <= MAX_BYTES,
    });
    const json = (name: string): unknown => JSON.parse(new TextDecoder().decode(files[name]));
    const manifest = ManifestSchema.parse(json('manifest.json'));
    if (manifest.kind !== 'share') return null;
    const { decks } = json('content.json') as { decks?: unknown };
    const list = (Array.isArray(decks) ? decks : []).filter(
      (d): d is { id: string; parentId?: string | null } =>
        typeof (d as { id?: unknown } | null)?.id === 'string',
    );
    return packageInfo(manifest, list);
  } catch {
    return null;
  }
}
