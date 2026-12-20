import { useState } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import type { ImportRunReport } from '../import/protocol';
import { reportLines } from './importReport';

/** Plain text of a report for the clipboard: a title and `label: number` lines. */
export function reportText(t: TFunction, run: ImportRunReport): string {
  const lines = reportLines(run).map(
    (l) => `${t(`import.report.${l.key}`, { defaultValue: l.key })}: ${String(l.count)}`,
  );
  const title = run.report.aborted ? t('import.report.titleAborted') : t('import.report.title');
  return [title, ...lines].join('\n');
}

export type CopyText = (text: string) => Promise<void>;

export const copyToClipboard: CopyText = (text) => navigator.clipboard.writeText(text);

export function ImportReportView({
  run,
  copy = copyToClipboard,
  testId = 'import-report',
}: {
  run: ImportRunReport;
  copy?: CopyText;
  testId?: string;
}) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState<'idle' | 'ok' | 'failed'>('idle');
  const lines = reportLines(run);

  async function onCopy() {
    try {
      await copy(reportText(t, run));
      setCopied('ok');
    } catch {
      setCopied('failed');
    }
  }

  return (
    <div className="flex flex-col gap-2" data-testid={testId}>
      <p role="status" className="font-medium">
        {run.report.aborted ? t('import.report.aborted') : t('import.report.done')}
      </p>
      {lines.length === 0 ? (
        <p className="text-sm text-muted">{t('import.report.nothing')}</p>
      ) : (
        <ul className="flex flex-col gap-1 text-sm">
          {lines.map((l) => (
            <li key={l.key} className="flex justify-between gap-3">
              <span>{t(`import.report.${l.key}`, { defaultValue: l.key })}</span>
              <span className="tabular-nums">{l.count}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-center gap-3">
        <button
          type="button"
          className="ka-btn ka-btn--secondary ka-btn--compact"
          onClick={() => void onCopy()}
        >
          {t('import.report.copy')}
        </button>
        {copied === 'ok' && (
          <span role="status" className="text-sm">
            {t('import.report.copied')}
          </span>
        )}
        {copied === 'failed' && (
          <span role="alert" className="text-sm text-danger">
            {t('import.report.copyFailed')}
          </span>
        )}
      </div>
    </div>
  );
}
