import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import type { KarteiStore } from '@kartei/core';
import { createMemoryStore } from '@kartei/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { initI18n } from '../i18n';
import { StoreProvider } from '../store/StoreProvider';
import { AnkiExportDialog } from './AnkiExportDialog';
import type { AnkiExportRunner } from './ankiExportClient';
import type { ShareEnv } from './backup';

const report = {
  decks: 1,
  notes: 1,
  cards: 1,
  reviews: 0,
  media: 0,
  asBasic: 1,
  missingMedia: 0,
};

async function setup(store: KarteiStore) {
  const i18n = await initI18n();
  const runExport = vi.fn<AnkiExportRunner>(() =>
    Promise.resolve({ blob: new Blob(['PK']), report }),
  );
  const download = vi.fn();
  const shareEnv: ShareEnv = { prefersShare: false, download };
  render(
    <I18nextProvider i18n={i18n}>
      <StoreProvider store={store}>
        <AnkiExportDialog
          decks={await store.decks.list()}
          runExport={runExport}
          shareEnv={shareEnv}
          onClose={vi.fn()}
        />
      </StoreProvider>
    </I18nextProvider>,
  );
  return { runExport, download };
}

async function storeWithNote(license?: string) {
  const store = createMemoryStore();
  const deck = await store.decks.create({ name: 'Herz', parentId: null });
  await store.notes.create(
    {
      deckId: deck.id,
      type: 'basic',
      typeVersion: 1,
      fields: { front: 'a', back: 'b', reverse: false },
      tags: [],
      tier: 'kern',
      sources: [],
      ...(license ? { license } : {}),
    },
    [{ key: 'fwd', ordinal: 1 }],
  );
  return { store, deck };
}

describe('anki export dialog', () => {
  it('exports the chosen deck with progress and shows the report', async () => {
    const { store, deck } = await storeWithNote();
    const { runExport, download } = await setup(store);
    await userEvent.selectOptions(screen.getByTestId('anki-export-deck'), deck.id);
    await userEvent.click(screen.getByTestId('anki-export-progress'));
    await userEvent.click(screen.getByTestId('anki-export-start'));

    expect(await screen.findByTestId('anki-export-report')).toHaveTextContent(
      '1 Notiz eines anderen Kartentyps',
    );
    expect(runExport.mock.calls[0]?.[0]).toMatchObject({
      format: 'apkg',
      deckIds: [deck.id],
      includeProgress: true,
    });
    expect(download.mock.calls[0]?.[1]).toMatch(/^kartei-affchen-stapel-.*\.apkg$/);
  });

  it('warns about licensed content and exports only after confirming', async () => {
    const { store } = await storeWithNote('nur Eigengebrauch');
    const { runExport } = await setup(store);
    await userEvent.click(screen.getByTestId('anki-export-start'));
    expect(await screen.findByTestId('anki-export-license')).toHaveTextContent('Notizen: 1');
    expect(runExport).not.toHaveBeenCalled();
    await userEvent.click(screen.getByTestId('anki-export-confirm'));
    expect(await screen.findByTestId('anki-export-report')).toBeVisible();
    expect(runExport).toHaveBeenCalledTimes(1);
  });

  it('offers CrowdAnki without learning progress', async () => {
    const { store } = await storeWithNote();
    const { runExport, download } = await setup(store);
    await userEvent.click(screen.getByTestId('anki-export-progress'));
    await userEvent.selectOptions(screen.getByTestId('anki-export-format'), 'crowdanki');
    expect(screen.queryByTestId('anki-export-progress')).toBeNull();
    await userEvent.click(screen.getByTestId('anki-export-start'));
    await screen.findByTestId('anki-export-report');
    expect(runExport.mock.calls[0]?.[0]).toMatchObject({
      format: 'crowdanki',
      includeProgress: false,
    });
    expect(download.mock.calls[0]?.[1]).toMatch(/-crowdanki\.zip$/);
  });
});
