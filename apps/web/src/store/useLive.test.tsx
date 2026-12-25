import { act, render, screen, waitFor } from '@testing-library/react';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { openDexieStore, useIndexedDbGlobals } from '@kartei/storage-dexie';
import { KarteiError, type KarteiStore } from '@kartei/core';
import { createMemoryStore } from '@kartei/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { backgroundError } from '../errors/backgroundError';
import { ErrorBoundary } from '../errors/ErrorBoundary';
import { StoreProvider } from './StoreProvider';
import { useLive } from './useLive';

function Positions() {
  // Reads that follow an index read (notes by deck) must stay observed (Dexie zone).
  const live = useLive(async (s) => {
    const decks = await s.decks.list();
    const notes = await s.notes.listByDecks(decks.map((d) => d.id));
    return s.cards.listByNotes(notes.map((n) => n.id));
  });
  return (
    <p data-testid="out">
      {live.status === 'ready' ? live.value.map((c) => c.position).join() : '-'}
    </p>
  );
}

it('re-renders after a card update that follows an index read in the same query', async () => {
  const restore = useIndexedDbGlobals(new IDBFactory(), IDBKeyRange);
  const store = await openDexieStore();
  try {
    const deck = await store.decks.create({ parentId: null, name: 'x' });
    const { cards } = await store.notes.create(
      {
        deckId: deck.id,
        type: 'basic',
        typeVersion: 1,
        fields: {},
        tags: [],
        tier: 'kern',
        sources: [],
      },
      [{ ordinal: 1, key: 'f' }],
    );
    render(
      <StoreProvider store={store}>
        <Positions />
      </StoreProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('out')).toHaveTextContent('a0'));
    await store.cards.update(cards[0]!.id, { position: 'a0Z' });
    await waitFor(() => expect(screen.getByTestId('out')).toHaveTextContent('a0Z'));
  } finally {
    store.close();
    restore();
  }
});

describe('failing live queries', () => {
  /** A store whose live queries the test drives by hand; counts the subscriptions. */
  function drivenStore() {
    const base = createMemoryStore();
    let open = 0;
    const observers: { next(v: unknown): void; error(e: unknown): void }[] = [];
    const store = {
      ...base,
      live: () => ({
        subscribe: (o: (typeof observers)[number]) => {
          observers.push(o);
          open++;
          return { unsubscribe: () => void open-- };
        },
      }),
    } as unknown as KarteiStore;
    return { store, observers, latest: () => observers.at(-1)!, open: () => open };
  }
  function View({ critical }: { critical?: boolean }) {
    const live = useLive<string>(() => Promise.resolve(''), [], { critical: critical ?? false });
    return <p data-testid="out">{live.status === 'ready' ? live.value : live.status}</p>;
  }
  const lost = new KarteiError('storage_interrupted', 'connection lost');

  beforeEach(() => {
    vi.useFakeTimers();
    backgroundError.dismiss();
  });
  afterEach(() => vi.useRealTimers());

  it('subscribes again after a hiccup and keeps the last value meanwhile', () => {
    const { store, observers, latest, open } = drivenStore();
    const view = render(
      <StoreProvider store={store}>
        <View />
      </StoreProvider>,
    );
    act(() => latest().next('eins'));
    act(() => latest().error(lost));
    expect(screen.getByTestId('out')).toHaveTextContent('eins');
    act(() => void vi.advanceTimersByTime(300));
    expect(observers).toHaveLength(2);
    act(() => latest().next('zwei'));
    expect(screen.getByTestId('out')).toHaveTextContent('zwei');
    expect(open()).toBe(1);
    view.unmount();
    expect(open()).toBe(0);
  });

  it('keeps the value when only a refresh fails, then hints and goes on trying', () => {
    const { store, observers, latest } = drivenStore();
    function Refreshed({ minute }: { minute: number }) {
      const live = useLive<string>(() => Promise.resolve(''), [], {
        critical: true,
        refresh: minute,
      });
      return <p data-testid="out">{live.status === 'ready' ? live.value : live.status}</p>;
    }
    const ui = (minute: number) => (
      <StoreProvider store={store}>
        <Refreshed minute={minute} />
      </StoreProvider>
    );
    const view = render(ui(1));
    act(() => latest().next('eins'));
    view.rerender(ui(2));
    for (let i = 0; i < 4; i++) {
      expect(backgroundError.get()).toBe(false);
      act(() => latest().error(lost));
      expect(screen.getByTestId('out')).toHaveTextContent('eins');
      if (i < 3) act(() => void vi.advanceTimersByTime(5_000));
    }
    expect(backgroundError.get()).toBe(true);
    const before = observers.length;
    act(() => void vi.advanceTimersByTime(30_000));
    expect(observers).toHaveLength(before + 1);
    act(() => latest().next('zwei'));
    expect(screen.getByTestId('out')).toHaveTextContent('zwei');
  });

  it('hands a critical query that never worked to the error boundary after the retries', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { store, observers, latest } = drivenStore();
    render(
      <StoreProvider store={store}>
        <ErrorBoundary scope="test" fallback={() => <p>{'Grenze'}</p>}>
          <View critical />
        </ErrorBoundary>
      </StoreProvider>,
    );
    for (let i = 0; i < 4; i++) {
      expect(screen.queryByText('Grenze')).toBeNull();
      act(() => latest().error(lost));
      act(() => void vi.advanceTimersByTime(5_000));
    }
    expect(observers).toHaveLength(4);
    expect(screen.getByText('Grenze')).toBeInTheDocument();
  });
});
