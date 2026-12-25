import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { createMemoryStore } from '@kartei/core/testing';
import type { KarteiStore } from '@kartei/core';
import { describe, expect, it, vi } from 'vitest';
import { initI18n } from '../i18n';
import { StoreProvider } from '../store/StoreProvider';
import { CsvImportDialog } from './CsvImportDialog';

async function renderDialog(store: KarteiStore) {
  const i18n = await initI18n();
  const onWritten = vi.fn();
  render(
    <I18nextProvider i18n={i18n}>
      <StoreProvider store={store}>
        <CsvImportDialog decks={await store.decks.list()} onWritten={onWritten} onClose={vi.fn()} />
      </StoreProvider>
    </I18nextProvider>,
  );
  return { onWritten };
}

const csv = (text: string) => new File([text], 'Anatomie.csv', { type: 'text/csv' });

describe('csv import dialog', () => {
  it('previews, maps the columns, lists bad lines and writes the cards', async () => {
    const store = createMemoryStore();
    const { onWritten } = await renderDialog(store);
    await userEvent.upload(
      screen.getByTestId('csv-file'),
      csv('Antwort;Frage;Tags\nPumpe;Herz;organ kern\n"kaputt"x;y\nGas;;\n'),
    );

    expect(screen.getByTestId('csv-header')).toBeChecked();
    expect(screen.getByTestId('csv-map-front')).toHaveValue('1');
    expect(screen.getByTestId('csv-map-back')).toHaveValue('0');
    expect(within(screen.getByTestId('csv-preview')).getByText('Herz')).toBeVisible();
    expect(screen.getByTestId('csv-issues')).toHaveTextContent('Zeile 3');
    expect(screen.getByTestId('csv-issues')).toHaveTextContent('Zeile 4: Die Vorderseite ist leer');
    expect(screen.getByTestId('csv-deck-name')).toHaveValue('Anatomie');

    await userEvent.click(screen.getByTestId('csv-start'));
    expect(await screen.findByTestId('csv-report-created')).toHaveTextContent('1');
    expect(onWritten).toHaveBeenCalled();
    const [deck] = await store.decks.list();
    expect(deck?.name).toBe('Anatomie');
    const [note] = await store.notes.listByDecks([deck!.id]);
    expect(note?.fields).toMatchObject({ front: 'Herz', back: 'Pumpe' });
    expect(note?.tags).toEqual(['organ', 'kern']);
  });

  it('cannot start without a front column', async () => {
    await renderDialog(createMemoryStore());
    await userEvent.upload(screen.getByTestId('csv-file'), csv('a;b\n'));
    await userEvent.selectOptions(screen.getByTestId('csv-map-front'), '');
    expect(screen.getByTestId('csv-start')).toBeDisabled();
  });
});
