import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { I18nextProvider } from 'react-i18next';
import { openDexieStore, useIndexedDbGlobals } from '@kartei/storage-dexie';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initI18n } from '../i18n';
import { StoreProvider, useStore } from './StoreProvider';
import { useLive } from './useLive';

vi.mock('@kartei/storage-dexie', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@kartei/storage-dexie')>()),
  openDexieStore: vi.fn(),
}));

const real = (
  await vi.importActual<typeof import('@kartei/storage-dexie')>('@kartei/storage-dexie')
).openDexieStore;
let restore: () => void;

beforeEach(() => {
  restore = useIndexedDbGlobals(new IDBFactory(), IDBKeyRange);
  vi.mocked(openDexieStore).mockReset();
});
afterEach(() => restore());

function Probe() {
  useStore();
  return <p>{'offen'}</p>;
}

describe('StoreProvider', () => {
  it('offers a retry after a failed open and recovers', async () => {
    vi.mocked(openDexieStore).mockRejectedValueOnce(new Error('denied'));
    vi.mocked(openDexieStore).mockImplementation(real);
    const i18n = await initI18n();
    render(
      <I18nextProvider i18n={i18n}>
        <StoreProvider>
          <Probe />
        </StoreProvider>
      </I18nextProvider>,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('nicht geöffnet');
    await userEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }));
    expect(await screen.findByText('offen')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('useLive', () => {
  it('keeps the last value while the query changes', async () => {
    const store = await real();
    await store.decks.create({ parentId: null, name: 'A' });
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    function View({ n }: { n: number }) {
      const live = useLive(
        async (s) => {
          if (n === 2) await gate;
          return (await s.decks.list()).length + n * 100;
        },
        [n],
      );
      return <p>{live.status === 'ready' ? `wert ${live.value}` : live.status}</p>;
    }
    const i18n = await initI18n();
    const ui = (n: number) => (
      <I18nextProvider i18n={i18n}>
        <StoreProvider store={store}>
          <View n={n} />
        </StoreProvider>
      </I18nextProvider>
    );
    const { rerender } = render(ui(1));
    expect(await screen.findByText('wert 101')).toBeInTheDocument();
    rerender(ui(2));
    expect(screen.getByText('wert 101')).toBeInTheDocument();
    release();
    expect(await screen.findByText('wert 201')).toBeInTheDocument();
    store.close();
  });
});
