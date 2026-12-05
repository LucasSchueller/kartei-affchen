import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { toKarteiError } from '@kartei/core';
import { ErrorReportView } from './ErrorReportView';

export interface ErrorPanelProps {
  error: unknown;
  /** Resets the failed area; without it (or for a stale database) the page is reloaded. */
  onRetry?: () => void;
  /** Extra context line above the message. */
  lead?: ReactNode;
}

/**
 * Understandable message for an error with the options "try again" or "reload" and
 * "view error report" (shown inline, so it works even if routing or storage is broken).
 */
export function ErrorPanel({ error, onRetry, lead }: ErrorPanelProps) {
  const { t } = useTranslation();
  const [showReport, setShowReport] = useState(false);
  const { code } = toKarteiError(error);
  const mustReload = code === 'version_change' || code === 'blocked';
  const act = (): void => {
    if (mustReload || !onRetry) window.location.reload();
    else onRetry();
  };
  return (
    <div role="alert" className="flex flex-col gap-3 rounded border border-red-300 bg-red-50 p-4">
      {lead && <p>{lead}</p>}
      <h2 className="text-lg font-semibold">{t(`errors.${code}.title`)}</h2>
      <p>{t(`errors.${code}.body`)}</p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={act}
          className="rounded bg-amber-700 px-3 py-1 text-white hover:bg-amber-800"
        >
          {t(`errors.${code}.action`)}
        </button>
        <button
          type="button"
          onClick={() => setShowReport((v) => !v)}
          aria-expanded={showReport}
          className="rounded border border-stone-400 px-3 py-1"
        >
          {t('errorReport.show')}
        </button>
      </div>
      {showReport && <ErrorReportView error={error} />}
    </div>
  );
}
