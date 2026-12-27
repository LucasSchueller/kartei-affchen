import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { toKarteiError } from '@kartei/core';
import { needsReload } from './ActionErrorNotice';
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
  const mustReload = needsReload(code);
  const act = (): void => {
    if (mustReload || !onRetry) window.location.reload();
    else onRetry();
  };
  return (
    <div role="alert" className="ka-notice ka-notice--error gap-3 p-4">
      {lead && <p>{lead}</p>}
      <h2 className="text-lg font-semibold">{t(`errors.${code}.title`)}</h2>
      <p>{t(`errors.${code}.body`)}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={act} className="ka-btn ka-btn--primary">
          {t(`errors.${code}.action`)}
        </button>
        <button
          type="button"
          onClick={() => setShowReport((v) => !v)}
          aria-expanded={showReport}
          className="ka-btn ka-btn--secondary"
        >
          {t('errorReport.show')}
        </button>
      </div>
      {showReport && <ErrorReportView error={error} />}
    </div>
  );
}
