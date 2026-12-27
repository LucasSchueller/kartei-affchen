import type { Deck, Id, IsoDateTime } from '@kartei/core';
import { v5 as uuidv5 } from 'uuid';
import { LERNPAKET_NAMESPACE, localId } from './ids.js';
import type { Manifest } from './schema/manifest.js';

/*
 * Which package a file is, which version of it, and which version is already here (ADR 0037).
 * Used by the server for the example decks too: no card types, no Markdown.
 */

/** Version of a package. Both parts are optional, files made before ADR 0037 may lack them. */
export interface Release {
  /** `packageVersion` of the manifest, usually SemVer. */
  version?: string | undefined;
  /** `createdAt` of the manifest. */
  createdAt?: IsoDateTime | undefined;
}

export interface PackageInfo extends Release {
  /** From `packageId`, else the local id of the first root deck. */
  key: Id;
  /** Local ids of the root decks as the file names them, also other keys the package may have had. */
  rootDeckIds: Id[];
}

/** What a root deck remembers about the package it came from (`deck.packages[key]`). */
export interface InstalledRelease extends Release {
  importedAt: IsoDateTime;
}

/** Root decks of a file: without a parent, or with one the file does not have. */
export function rootsOf<T extends { id: string; parentId?: string | null | undefined }>(
  decks: readonly T[],
): T[] {
  const ids = new Set(decks.map((d) => d.id));
  return decks.filter((d) => !d.parentId || !ids.has(d.parentId));
}

/** Null for a file without decks and `packageId`: nothing to recognise it by. */
export function packageInfo(
  manifest: Pick<Manifest, 'packageId' | 'packageVersion' | 'createdAt'>,
  decks: readonly { id: string; parentId?: string | null | undefined }[],
): PackageInfo | null {
  const rootDeckIds = rootsOf(decks).map((d) => localId('deck', d.id));
  const key =
    manifest.packageId === undefined
      ? rootDeckIds[0]
      : uuidv5(`package:${manifest.packageId}`, LERNPAKET_NAMESPACE);
  if (key === undefined) return null;
  return {
    key,
    rootDeckIds,
    ...(manifest.packageVersion !== undefined ? { version: manifest.packageVersion } : {}),
    ...(manifest.createdAt !== undefined ? { createdAt: manifest.createdAt } : {}),
  };
}

/** Every key under which notes and decks of this package may be marked. */
export const packageKeys = (info: PackageInfo): Set<Id> => new Set([info.key, ...info.rootDeckIds]);

const VERSION = /^v?(\d{1,9}(?:\.\d{1,9})*)(?:-([0-9a-z.-]+))?(?:\+.*)?$/i;

/** Compares two versions like SemVer; null if one of them is no sequence of numbers. */
function compareVersions(a: string, b: string): number | null {
  const [x, y] = [VERSION.exec(a.trim()), VERSION.exec(b.trim())];
  if (!x || !y) return null;
  const [m, n] = [x, y].map((v) => (v[1] as string).split('.').map(Number)) as [number[], number[]];
  for (let i = 0; i < Math.max(m.length, n.length); i++) {
    const d = (m[i] ?? 0) - (n[i] ?? 0);
    if (d !== 0) return d;
  }
  // 1.0.0-beta comes before 1.0.0
  if (x[2] === y[2]) return 0;
  if (x[2] === undefined) return 1;
  if (y[2] === undefined) return -1;
  return x[2].localeCompare(y[2], 'en', { numeric: true });
}

export type ReleaseRelation = 'newer' | 'older' | 'same' | 'unknown';

/** How `file` relates to what is here: by version, then by the time the package was made. */
export function compareReleases(file: Release, here: Release): ReleaseRelation {
  const byVersion =
    file.version === undefined || here.version === undefined
      ? null
      : file.version === here.version
        ? 0
        : compareVersions(file.version, here.version);
  if (byVersion !== null && byVersion !== 0) return byVersion > 0 ? 'newer' : 'older';
  if (file.createdAt !== undefined && here.createdAt !== undefined) {
    const d = Date.parse(file.createdAt) - Date.parse(here.createdAt);
    if (d !== 0) return d > 0 ? 'newer' : 'older';
    return 'same';
  }
  return byVersion === 0 ? 'same' : 'unknown';
}

const text = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

/** The marks on a deck, whatever another app version may have written there. */
export function deckPackages(deck: object): Record<Id, InstalledRelease> {
  const raw = (deck as { packages?: unknown }).packages;
  if (typeof raw !== 'object' || raw === null) return {};
  const out: Record<Id, InstalledRelease> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value !== 'object' || value === null) continue;
    const { version, createdAt, importedAt } = value as Record<string, unknown>;
    if (typeof importedAt !== 'string') continue;
    out[key] = { version: text(version), createdAt: text(createdAt), importedAt };
  }
  return out;
}

/**
 * The version of a package that is here. `'unmarked'`: its deck is here, but was imported before
 * the app remembered versions. Null: not here. `decks` are the live decks.
 */
export function installedRelease(
  info: Pick<PackageInfo, 'key' | 'rootDeckIds'>,
  decks: readonly Deck[],
): InstalledRelease | 'unmarked' | null {
  const keys = [info.key, ...info.rootDeckIds];
  let latest: InstalledRelease | null = null;
  for (const deck of decks) {
    const marks = deckPackages(deck);
    for (const key of keys) {
      const mark = Object.hasOwn(marks, key) ? marks[key] : undefined;
      if (mark && (latest === null || mark.importedAt > latest.importedAt)) latest = mark;
    }
  }
  if (latest) return latest;
  return decks.some((d) => info.rootDeckIds.includes(d.id)) ? 'unmarked' : null;
}
