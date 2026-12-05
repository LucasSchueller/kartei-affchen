import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ErrorReport } from '@kartei/log';
import { createReport, reportFileName } from './report';

type Notice = 'copied' | 'copyFailed' | null;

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
    navigator.clipboard.writeText(json).then(
      () => setNotice('copied'),
      () => setNotice('copyFailed'),
    );
  };

  const download = (): void => {
    if (json === null) return;
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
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
      <p className="text-stone-700">{t('errorReport.intro')}</p>
      {failed && <p role="alert">{t('errorReport.failed')}</p>}
      {json === null && !failed && <p role="status">{t('errorReport.loading')}</p>}
      {json !== null && (
        <>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={copy}
              className="rounded border border-stone-400 px-3 py-1"
            >
              {t('errorReport.copy')}
            </button>
            <button
              type="button"
              onClick={download}
              className="rounded border border-stone-400 px-3 py-1"
            >
              {t('errorReport.download')}
            </button>
          </div>
          {notice && <p role="status">{t(`errorReport.${notice}`)}</p>}
          <pre
            data-testid="error-report"
            className="max-h-96 overflow-auto rounded bg-stone-100 p-3 text-xs"
          >
            {json}
          </pre>
        </>
      )}
    </section>
  );
}

/** Route `/fehlerbericht`. */
export function ErrorReportPage() {
  return <ErrorReportView />;
}
