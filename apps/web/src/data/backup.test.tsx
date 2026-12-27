import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import type { KarteiStore } from '@kartei/core';
import { createMemoryStore } from '@kartei/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { initI18n } from '../i18n';
import { StoreProvider } from '../store/StoreProvider';
import { backupFileName, shareOrDownload, type ShareEnv } from './backup';
import { BackupSection } from './BackupSection';
import { ExportFailedError, type ExportRunner } from './client';

const COUNTS = { decks: 1, notes: 2, cards: 3, logs: 4, media: 0 };

function env(over: Partial<ShareEnv> = {}): ShareEnv & { download: ReturnType<typeof vi.fn> } {
  return { prefersShare: false, download: vi.fn(), ...over } as ShareEnv & {
    download: ReturnType<typeof vi.fn>;
  };
}

describe('backupFileName', () => {
  it('uses the local calendar date', () => {
    expect(backupFileName(new Date(2026, 11, 3, 23, 59))).toBe(
      'kartei-affchen-sicherung-2026-12-03.lernpaket',
    );
  });
});

describe('shareOrDownload (ADR 0016 section 6)', () => {
  const blob = new Blob(['x'], { type: 'application/zip' });

  it('downloads on devices without a share sheet preference', async () => {
    const share = vi.fn();
    const e = env({ canShare: () => true, share });
    expect(await shareOrDownload(blob, 'a.lernpaket', e)).toBe('downloaded');
    expect(share).not.toHaveBeenCalled();
    expect(e.download).toHaveBeenCalledWith(blob, 'a.lernpaket');
  });

  it('opens the share sheet with the file on touch devices', async () => {
    const share = vi.fn(() => Promise.resolve());
    const e = env({ prefersShare: true, canShare: () => true, share });
    expect(await shareOrDownload(blob, 'a.lernpaket', e)).toBe('shared');
    const data = share.mock.calls[0] as unknown as [ShareData];
    expect(data[0].files?.[0]?.name).toBe('a.lernpaket');
    expect(e.download).not.toHaveBeenCalled();
  });

  it('falls back to a download when files cannot be shared', async () => {
    const e = env({ prefersShare: true, canShare: () => false, share: vi.fn() });
    expect(await shareOrDownload(blob, 'a.lernpaket', e)).toBe('downloaded');
  });

  it('reports a closed sheet and a lost tap instead of failing', async () => {
    const fail = (name: string) =>
      env({
        prefersShare: true,
        canShare: () => true,
        share: () => Promise.reject(new DOMException('x', name)),
      });
    expect(await shareOrDownload(blob, 'a', fail('AbortError'))).toBe('cancelled');
    expect(await shareOrDownload(blob, 'a', fail('NotAllowedError'))).toBe('needsGesture');
  });

  it('downloads when the share sheet itself is broken', async () => {
    const e = env({
      prefersShare: true,
      canShare: () => true,
      share: () => Promise.reject(new DOMException('x', 'DataError')),
    });
    expect(await shareOrDownload(blob, 'a', e)).toBe('downloaded');
    expect(e.download).toHaveBeenCalled();
  });
});

async function renderSection(store: KarteiStore, runExport: ExportRunner, shareEnv: ShareEnv) {
  const i18n = await initI18n();
  render(
    <I18nextProvider i18n={i18n}>
      <StoreProvider store={store}>
        <BackupSection runExport={runExport} shareEnv={shareEnv} />
      </StoreProvider>
    </I18nextProvider>,
  );
}

describe('BackupSection', () => {
  it('says how many images are missing because this device has not loaded them yet', async () => {
    const runExport: ExportRunner = () =>
      Promise.resolve({ blob: new Blob(['PK']), counts: { ...COUNTS, missingMedia: 2 } });
    await renderSection(createMemoryStore(), runExport, env());
    await userEvent.click(await screen.findByRole('button', { name: 'Jetzt sichern' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('2 Bilder fehlen in der Sicherung');
  });

  it('"Jetzt sichern" writes a full backup, hands it over and records the time', async () => {
    const store = createMemoryStore();
    const blob = new Blob(['PK']);
    const runExport = vi.fn<ExportRunner>((_job, onProgress) => {
      onProgress({ phase: 'logs', done: 4 });
      return Promise.resolve({ blob, counts: COUNTS });
    });
    const e = env();
    await renderSection(store, runExport, e);
    expect(await screen.findByText('Noch keine Sicherung auf diesem Gerät')).toBeVisible();

    await userEvent.click(screen.getByRole('button', { name: 'Jetzt sichern' }));

    expect(await screen.findByText('Sicherung erstellt.')).toBeVisible();
    expect(runExport.mock.calls[0]?.[0]).toMatchObject({ kind: 'backup', includeProgress: true });
    expect(e.download).toHaveBeenCalledWith(
      blob,
      expect.stringMatching(/^kartei-affchen-sicherung-\d{4}-\d{2}-\d{2}\.lernpaket$/),
    );
    expect(await store.settings.getLastBackupAt()).not.toBeNull();
    await waitFor(() => expect(screen.getByTestId('backup-last')).toHaveTextContent(/^Zuletzt am/));
  });

  it('asks for another tap when the share sheet needs one, and only then counts the backup', async () => {
    const store = createMemoryStore();
    const share = vi
      .fn<(d: ShareData) => Promise<void>>()
      .mockRejectedValueOnce(new DOMException('x', 'NotAllowedError'))
      .mockResolvedValueOnce(undefined);
    const e = env({ prefersShare: true, canShare: () => true, share });
    await renderSection(
      store,
      () => Promise.resolve({ blob: new Blob(['PK']), counts: COUNTS }),
      e,
    );

    await userEvent.click(await screen.findByRole('button', { name: 'Jetzt sichern' }));
    const save = await screen.findByRole('button', { name: 'Datei sichern' });
    expect(await store.settings.getLastBackupAt()).toBeNull();

    await userEvent.click(save);
    expect(await screen.findByText('Sicherung erstellt.')).toBeVisible();
    expect(share).toHaveBeenCalledTimes(2);
    expect(await store.settings.getLastBackupAt()).not.toBeNull();
  });

  it('shows an error when the export fails and leaves the last backup unchanged', async () => {
    const store = createMemoryStore();
    await renderSection(store, () => Promise.reject(new ExportFailedError('storage_quota')), env());
    await userEvent.click(await screen.findByRole('button', { name: 'Jetzt sichern' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /Die Sicherung ist fehlgeschlagen.*kein Speicherplatz/,
    );
    expect(await store.settings.getLastBackupAt()).toBeNull();
  });

  it('does not call a saved backup failed because its date could not be stored', async () => {
    const store = createMemoryStore();
    store.settings.setLastBackupAt = () => Promise.reject(new Error('full'));
    await renderSection(
      store,
      () => Promise.resolve({ blob: new Blob(['PK']), counts: COUNTS }),
      env(),
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Jetzt sichern' }));
    expect(await screen.findByText('Sicherung erstellt.')).toBeVisible();
  });

  it('cancelling stops the export without an error', async () => {
    const store = createMemoryStore();
    const runExport: ExportRunner = (_job, _p, signal) =>
      new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(new DOMException('x', 'AbortError')));
      });
    await renderSection(store, runExport, env());
    await userEvent.click(await screen.findByRole('button', { name: 'Jetzt sichern' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Abbrechen' }));
    expect(await screen.findByRole('button', { name: 'Jetzt sichern' })).toBeVisible();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
