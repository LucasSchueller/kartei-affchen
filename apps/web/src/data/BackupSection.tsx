import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ExportProgress } from '@kartei/format';
import { ActionErrorNotice } from '../errors/ActionErrorNotice';
import { useAction } from '../errors/useAction';
import { logger } from '../errors/logger';
import { SettingsCard } from '../settings/rows';
import { useStore } from '../store/StoreProvider';
import { useLive } from '../store/useLive';
import { reminderDays } from './backupReminder';
import { backupFileName, shareOrDownload, type ShareEnv } from './backup';
import { rememberBackup } from './createBackup';
import { ExportFailedError, exportError, runExportInWorker, type ExportRunner } from './client';

type State =
  | { status: 'idle' }
  | { status: 'running'; progress: ExportProgress | null }
  | { status: 'ready'; blob: Blob; name: string; missing: number }
  | { status: 'done'; missing: number }
  | { status: 'error'; error: unknown };

export interface BackupSectionProps {
  /** Export runner (tests); default: the export worker. */
  runExport?: ExportRunner;
  /** Share and download (tests); default: the browser. */
  shareEnv?: ShareEnv;
}

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
}

/**
 * Card "Jetzt sichern" (ADR 0016 section 6): writes a backup `.lernpaket` in a worker and
 * hands it to the share sheet or the downloads, then records `lastBackupAt`.
 */
export function BackupSection({ runExport = runExportInWorker, shareEnv }: BackupSectionProps) {
  const { t } = useTranslation();
  const store = useStore();
  const last = useLive((s) => s.settings.getLastBackupAt());
  const user = useLive((s) => s.settings.getUser());
  const [state, setState] = useState<State>({ status: 'idle' });
  const { error: daysError, run } = useAction('backup');
  const abort = useRef<AbortController | null>(null);

  async function handOver(blob: Blob, name: string, missing: number) {
    const outcome = await shareOrDownload(blob, name, shareEnv);
    if (outcome === 'shared' || outcome === 'downloaded') {
      await rememberBackup(store);
      setState({ status: 'done', missing });
    } else {
      setState({ status: 'ready', blob, name, missing });
    }
  }

  async function start() {
    const ctl = new AbortController();
    abort.current = ctl;
    setState({ status: 'running', progress: null });
    try {
      const { blob, counts } = await runExport(
        { kind: 'backup', includeProgress: true, createdBy: `Kartei-Äffchen ${__APP_VERSION__}` },
        (progress) => setState({ status: 'running', progress }),
        ctl.signal,
      );
      await handOver(blob, backupFileName(), counts.missingMedia ?? 0);
    } catch (e) {
      if (ctl.signal.aborted) {
        setState({ status: 'idle' });
        return;
      }
      logger.error('backup failed', {
        code: e instanceof ExportFailedError ? e.code : 'unknown',
        err: e,
      });
      setState({ status: 'error', error: exportError(e) });
    } finally {
      abort.current = null;
    }
  }

  async function retryHandOver(blob: Blob, name: string, missing: number) {
    try {
      await handOver(blob, name, missing);
    } catch (e) {
      logger.error('handing over the backup failed', { err: e });
      setState({ status: 'error', error: exportError(e) });
    }
  }

  function changeDays(raw: string) {
    const n = Number(raw);
    if (raw.trim() === '' || !Number.isInteger(n) || n < 0 || n > 365) return;
    void run(() => store.settings.updateUser({ backupReminderDays: n }));
  }

  const lastAt = last.status === 'ready' ? last.value : null;
  return (
    <div data-testid="backup-section">
      <SettingsCard icon="shield" title={t('backup.title')} hint={t('backup.hint')}>
        <p data-testid="backup-last" className="text-sm font-medium text-secondary">
          {lastAt ? t('backup.last', { date: formatDateTime(lastAt) }) : t('backup.never')}
        </p>
        {state.status === 'running' ? (
          <div className="flex flex-wrap items-center gap-3">
            <span role="status" className="text-sm">
              {state.progress && state.progress.phase !== 'done'
                ? t(`backup.phase.${state.progress.phase}`, { count: state.progress.done })
                : t('backup.preparing')}
            </span>
            <button
              type="button"
              className="ka-btn ka-btn--secondary ka-btn--compact"
              onClick={() => abort.current?.abort()}
            >
              {t('backup.cancel')}
            </button>
          </div>
        ) : state.status === 'ready' ? (
          <div className="flex flex-col gap-2">
            <p role="status" className="text-sm">
              {t('backup.ready')}
            </p>
            <button
              type="button"
              className="ka-btn ka-btn--primary ka-btn--compact self-start"
              onClick={() => void retryHandOver(state.blob, state.name, state.missing)}
            >
              {t('backup.save')}
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {state.status === 'done' && (
              <p role="status" className="text-sm">
                {t('backup.done')}
              </p>
            )}
            {state.status === 'error' && (
              <ActionErrorNotice error={state.error} lead={t('backup.failed')} />
            )}
            <button
              type="button"
              className="ka-btn ka-btn--primary self-start"
              onClick={() => void start()}
            >
              {t('backup.now')}
            </button>
          </div>
        )}
        {(state.status === 'ready' || state.status === 'done') && state.missing > 0 && (
          <p role="alert" className="ka-notice ka-notice--warning text-sm">
            {t('backup.missingMedia', { count: state.missing })}
          </p>
        )}
        {user.status === 'ready' && (
          <div className="flex flex-col gap-1 border-t border-line-subtle pt-4">
            <label htmlFor="backup-reminder-days" className="font-medium">
              {t('backup.reminder.settingLabel')}
            </label>
            <div className="flex items-center gap-2">
              <input
                id="backup-reminder-days"
                type="number"
                inputMode="numeric"
                min={0}
                max={365}
                step={1}
                data-testid="backup-reminder-days"
                className="ka-input w-24"
                defaultValue={reminderDays(user.value)}
                aria-describedby="backup-reminder-days-hint"
                onChange={(e) => changeDays(e.target.value)}
              />
              <span aria-hidden="true">{t('backup.reminder.unit')}</span>
            </div>
            <p id="backup-reminder-days-hint" className="text-sm text-muted">
              {t('backup.reminder.settingHint')}
            </p>
          </div>
        )}
        <ActionErrorNotice error={daysError} lead={t('backup.reminder.saveFailed')} />
      </SettingsCard>
    </div>
  );
}
