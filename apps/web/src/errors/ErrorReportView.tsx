import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { shareOrDownload } from '../data/backup';
import { IS_APP } from '../platform/shell';
import { BackLink } from '../settings/BackLink';
import type { ErrorReport } from '@kartei/log';
import { logger } from './logger';
import { createReport, reportFileName } from './report';
import { usePageTitle } from '../pageTitle';

type Notice = 'copied' | 'copyFailed' | 'saveFailed' | null;

/** Shows the complete local error report with copy and download (nothing is sent). */
export function ErrorReportView({ error }: { error?: unknown }) {
  const { t } = useTranslation();
  const [json, setJson] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  useEffect(() => {
    let cancelled = false;
    const build = (): Promise<ErrorReport> =>
      error === undefined ? createReport() : createReport(error);
    build().then(
      (report) => {
        if (!cancelled) setJson(JSON.stringify(report, null, 2));
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [error]);

  const copy = (): void => {
    if (json === null) return;
    // Without a secure context there is no clipboard at all.
    const clipboard = navigator.clipboard as Clipboard | undefined;
    if (!clipboard) return setNotice('copyFailed');
    clipboard.writeText(json).then(
      () => setNotice('copied'),
      () => setNotice('copyFailed'),
    );
  };

  const download = (): void => {
    if (json === null) return;
    const blob = new Blob([json], { type: 'application/json' });
    if (IS_APP) {
      shareOrDownload(blob, reportFileName()).catch((e: unknown) => {
        logger.warn('saving the error report failed', { err: e });
        setNotice('saveFailed');
      });
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = reportFileName();
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="flex flex-col gap-3" aria-labelledby="error-report-title">
      <h2 id="error-report-title" className="text-xl font-semibold">
        {t('errorReport.title')}
      </h2>
      <p className="text-secondary">{t('errorReport.intro')}</p>
      {failed && <p role="alert">{t('errorReport.failed')}</p>}
      {json === null && !failed && <p role="status">{t('errorReport.loading')}</p>}
      {json !== null && (
        <>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={copy} className="ka-btn ka-btn--secondary">
              {t('errorReport.copy')}
            </button>
            <button type="button" onClick={download} className="ka-btn ka-btn--secondary">
              {t('errorReport.download')}
            </button>
          </div>
          {notice && <p role="status">{t(`errorReport.${notice}`)}</p>}
          <pre data-testid="error-report" className="ka-notice max-h-96 overflow-auto text-xs">
            {json}
          </pre>
        </>
      )}
    </section>
  );
}

/** Route `/fehlerbericht`. */
export function ErrorReportPage() {
  const { t } = useTranslation();
  usePageTitle(t('errorReport.title'));
  return (
    <div className="flex flex-col gap-3">
      <BackLink />
      <ErrorReportView />
    </div>
  );
}
