import { act, render, screen, waitFor } from '@testing-library/react';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { I18nextProvider } from 'react-i18next';
import type { KarteiStore } from '@kartei/core';
import { openDexieStore, useIndexedDbGlobals } from '@kartei/storage-dexie';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MarkdownPreview } from '../card-types/MarkdownPreview';
import { initI18n } from '../i18n';
import { MEDIA_FETCH_TIMEOUT_MS, ensureWithTimeout, setMediaEnsure } from '../media/ensure';
import { StoreProvider } from '../store/StoreProvider';
import { SyncContext } from './context';
import { createWebMedia } from './media';
import { SyncSection } from './SyncSection';

let restore: () => void;
let store: KarteiStore;
let i18n: Awaited<ReturnType<typeof initI18n>>;

beforeEach(async () => {
  restore = useIndexedDbGlobals(new IDBFactory(), IDBKeyRange);
  store = await openDexieStore();
  i18n = await initI18n();
  vi.stubGlobal(
    'URL',
    Object.assign(URL, { createObjectURL: () => 'blob:test/1', revokeObjectURL: () => {} }),
  );
});
afterEach(() => {
  setMediaEnsure(store, null);
  vi.unstubAllGlobals();
  store.close();
  restore();
});

function renderPreview() {
  return render(
    <I18nextProvider i18n={i18n}>
      <StoreProvider store={store}>
        <MarkdownPreview source="![Bild](media:m1)" />
      </StoreProvider>
    </I18nextProvider>,
  );
}

describe('media display with ensure (ADR 0018 section 6)', () => {
  it('shows a loading placeholder, then the image once ensure has stored the blob', async () => {
    let finish: (r: 'ok') => void = () => {};
    const stored = new Blob(['x'], { type: 'image/png' });
    setMediaEnsure(store, () => {
      const p = new Promise<'ok'>((r) => (finish = r));
      return p.then((r) => {
        vi.spyOn(store.media, 'getBlob').mockResolvedValue(stored);
        return r;
      });
    });
    const { container } = renderPreview();
    await waitFor(() => expect(screen.getByText(i18n.t('media.loading'))).toBeInTheDocument());
    await act(() => {
      finish('ok');
      return Promise.resolve();
    });
    await waitFor(() => expect(container.querySelector('img')).not.toBeNull());
    expect(screen.queryByText(i18n.t('media.loading'))).toBeNull();
  });

  it('offline: shows the unavailable placeholder without crashing', async () => {
    setMediaEnsure(store, () => Promise.resolve('offline'));
    renderPreview();
    await waitFor(() => expect(screen.getByText(i18n.t('media.unavailable'))).toBeInTheDocument());
  });

  it('without sync a missing blob keeps the plain "missing" text', async () => {
    renderPreview();
    await waitFor(() => expect(screen.getByText(i18n.t('media.missing'))).toBeInTheDocument());
  });
});

describe('createWebMedia hooks', () => {
  it('uploads after the push, prefetches after the pull and reports problems', async () => {
    const issues: Array<string | null> = [];
    const calls: string[] = [];
    const headers: Array<string | null> = [];
    const fetchFn = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      headers.push(new Headers(init?.headers).get('X-Sync-Account'));
      calls.push(typeof input === 'string' ? input : 'other');
      return Promise.resolve(new Response(JSON.stringify({ missing: [] }), { status: 200 }));
    }) as unknown as typeof fetch;
    const media = createWebMedia({
      store,
      accountId: 'u1',
      onIssue: (i) => issues.push(i),
      fetchFn,
    });
    vi.spyOn(store.media, 'listDueUploads').mockResolvedValue([
      { hash: 'b'.repeat(64), mediaId: 'm2' },
    ]);
    const done = vi.spyOn(store.media, 'markUploaded');
    await media.hooks.afterPush?.(new AbortController().signal);
    expect(calls).toEqual(['/api/media/missing']);
    expect(headers).toEqual(['u1']);
    expect(done).toHaveBeenCalledWith(['b'.repeat(64)]);
    await media.hooks.afterPull?.(new AbortController().signal);
    expect(issues).toEqual([null]);
  });

  it('maps a 401 of the upload run to an "unauthorized" issue', async () => {
    const issues: Array<string | null> = [];
    const spy = vi
      .spyOn(store.media, 'listDueUploads')
      .mockResolvedValue([{ hash: 'a'.repeat(64), mediaId: 'm1' }]);
    const fetchFn = vi.fn(() =>
      Promise.resolve(new Response(null, { status: 401 })),
    ) as unknown as typeof fetch;
    const media = createWebMedia({
      store,
      accountId: 'u1',
      onIssue: (i) => issues.push(i),
      fetchFn,
    });
    await media.hooks.afterPush?.(new AbortController().signal);
    expect(spy).toHaveBeenCalled();
    expect(issues).toEqual(['unauthorized']);
    media.hooks.onError?.(new Error('x'));
    expect(issues.at(-1)).toBe('failed');
  });
});

describe('media fetch timeout', () => {
  it('cuts a hanging download off as "offline"; the next ensure fetches again', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      let calls = 0;
      const fetchFn = vi.fn((_i: RequestInfo | URL, init?: RequestInit) => {
        calls += 1;
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new TypeError('aborted')));
        });
      }) as unknown as typeof fetch;
      const media = createWebMedia({ store, accountId: 'u1', onIssue: () => {}, fetchFn });
      vi.spyOn(store.media, 'get').mockResolvedValue({
        id: 'm1',
        hash: 'c'.repeat(64),
        mime: 'image/png',
      } as never);
      const first = media.downloader.ensure('m1');
      await vi.advanceTimersByTimeAsync(MEDIA_FETCH_TIMEOUT_MS + 10);
      // "offline" is what the preview shows as media.unavailable (tested above)
      expect(await first).toBe('offline');
      expect(calls).toBe(1);
      // the aborted request is gone from the in-flight map: asking again fetches again
      const second = media.downloader.ensure('m1');
      await vi.advanceTimersByTimeAsync(MEDIA_FETCH_TIMEOUT_MS + 10);
      expect(await second).toBe('offline');
      expect(calls).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('ensureWithTimeout', () => {
  it('answers offline when ensure never settles', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const r = ensureWithTimeout(() => new Promise(() => {}), 'm1', 50);
      await vi.advanceTimersByTimeAsync(60);
      expect(await r).toBe('offline');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('SyncSection media issue', () => {
  it('shows the quota message', () => {
    const engine = { syncNow: vi.fn() } as never;
    const view = {
      status: 'idle',
      pending: 0,
      lastSuccessAt: null,
      lastError: null,
      failures: 0,
      nextRetryAt: null,
      stuck: 0,
    } as never;
    render(
      <I18nextProvider i18n={i18n}>
        <StoreProvider store={store}>
          <SyncContext.Provider value={{ engine, view, mediaIssue: 'quota' }}>
            <SyncSection />
          </SyncContext.Provider>
        </StoreProvider>
      </I18nextProvider>,
    );
    expect(screen.getByTestId('media-issue')).toHaveTextContent(i18n.t('sync.media.quota'));
  });
});
