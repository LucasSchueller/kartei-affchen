import { useTranslation } from 'react-i18next';
import { toKarteiError, type ErrorCode } from '@kartei/core';

/** Codes whose general text says what the user can do about it; for the rest the lead is enough. */
const EXPLAINED: ReadonlySet<ErrorCode> = new Set<ErrorCode>([
  'not_found',
  'storage_quota',
  'storage_unavailable',
  'storage_interrupted',
  'version_change',
  'blocked',
  'conflict',
]);

/** Only a reload brings these back (ADR 0009). */
export const needsReload = (code: ErrorCode): boolean =>
  code === 'version_change' || code === 'blocked';

export interface ActionErrorNoticeProps {
  /** The error from `useAction`; nothing is shown for `null`. */
  error: unknown;
  /** What did not work, already translated ("Die Karte konnte nicht gespeichert werden."). */
  lead: string;
}

/** Says what failed and, where it is known, why and what helps. */
export function ActionErrorNotice({ error, lead }: ActionErrorNoticeProps) {
  const { t } = useTranslation();
  if (error === null || error === undefined) return null;
  const { code } = toKarteiError(error);
  return (
    <div role="alert" className="ka-notice ka-notice--error flex flex-col gap-2">
      <p className="text-danger">{lead}</p>
      {EXPLAINED.has(code) && <p>{t(`errors.${code}.body`)}</p>}
      {needsReload(code) && (
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="ka-btn ka-btn--secondary self-start"
        >
          {t('update.reload')}
        </button>
      )}
    </div>
  );
}
