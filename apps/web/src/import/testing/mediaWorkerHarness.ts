/**
 * Module worker for the end-to-end test of plan M4 F9 (`e2e/medien-worker.spec.ts`): runs the
 * Anki media resolver with the real browser encoder and its own Dexie connection inside a
 * dedicated worker, as the import worker (F11) will. Not part of the app bundle.
 */
import { openDexieStore } from '@kartei/storage-dexie';
import { browserMediaResolverDeps, createAnkiMediaResolver } from '../mediaResolver';

export interface HarnessRequest {
  files: Record<string, Uint8Array>;
  /** Names to resolve in each run; the second run uses a fresh resolver on the same database. */
  names: string[];
}

export interface HarnessRun {
  encodeCalls: number;
  results: ({
    mediaId: string;
    mime: string;
    originalWidth?: number;
    originalHeight?: number;
  } | null)[];
  stats: Record<string, number>;
}

export interface HarnessResponse {
  hasDocument: boolean;
  runs: HarnessRun[];
  /** Stored blob per media id: type and decoded size. */
  stored: Record<string, { type: string; width: number; height: number }>;
}

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<HarnessRequest>) => void) | null;
  postMessage(message: HarnessResponse | { error: string }): void;
};

async function run(request: HarnessRequest): Promise<HarnessResponse> {
  const store = await openDexieStore({ name: `f9-harness-${Date.now()}` });
  const source = { get: (name: string) => request.files[name] ?? null };
  const runs: HarnessRun[] = [];
  for (let i = 0; i < 2; i++) {
    const deps = browserMediaResolverDeps();
    let encodeCalls = 0;
    const counted = {
      ...deps,
      encode: (...args: Parameters<typeof deps.encode>) => {
        encodeCalls += 1;
        return deps.encode(...args);
      },
    };
    const resolver = createAnkiMediaResolver(source, store, counted);
    const results = [];
    for (const name of request.names) results.push(await resolver.resolve(name));
    runs.push({ encodeCalls, results, stats: { ...resolver.stats() } });
  }
  const stored: HarnessResponse['stored'] = {};
  for (const media of await store.media.list()) {
    const blob = (await store.media.getBlob(media.id)) as Blob;
    const bitmap = await createImageBitmap(blob);
    stored[media.id] = { type: blob.type, width: bitmap.width, height: bitmap.height };
    bitmap.close();
  }
  return { hasDocument: typeof document !== 'undefined', runs, stored };
}

scope.onmessage = (e) => {
  run(e.data).then(
    (response) => scope.postMessage(response),
    (error: unknown) => scope.postMessage({ error: String(error) }),
  );
};
