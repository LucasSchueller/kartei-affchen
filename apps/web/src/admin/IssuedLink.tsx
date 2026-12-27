import { useState } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * A one-time link (invitation or password reset) with a copy button. The link also stays
 * visible in a read-only field, so it can be copied by hand where the clipboard is blocked.
 */
export function IssuedLink({ label, link }: { label: string; link: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState<boolean | null>(null);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false); // the field below still offers the link for manual copying
    }
  };

  return (
    <div className="ka-notice flex flex-col gap-2">
      <p>{label}</p>
      <div className="flex items-center gap-2">
        <input
          readOnly
          className="ka-input min-w-0 flex-1"
          aria-label={t('admin.link.field')}
          value={link}
          onFocus={(e) => e.currentTarget.select()}
        />
        <button type="button" className="ka-btn ka-btn--secondary" onClick={() => void copy()}>
          {t('admin.link.copy')}
        </button>
      </div>
      {copied !== null && (
        <p role="status">{t(copied ? 'admin.link.copied' : 'admin.link.copyFailed')}</p>
      )}
    </div>
  );
}
