import { useState } from 'react';
import { useTranslation } from 'react-i18next';

/** The connector address with a copy button; selectable where the clipboard is blocked. */
export function CopyAddress({ url }: { url: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState<boolean | null>(null);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setCopied(false); // the field still offers the address for copying by hand
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor="connector-url" className="font-medium">
        {t('connector.settings.address')}
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <input
          id="connector-url"
          readOnly
          className="ka-input min-w-0 flex-1"
          value={url}
          onFocus={(e) => e.currentTarget.select()}
        />
        <button type="button" className="ka-btn ka-btn--secondary" onClick={() => void copy()}>
          {t('connector.settings.copy')}
        </button>
      </div>
      {copied !== null && (
        <p role="status" className="text-sm">
          {t(copied ? 'connector.settings.copied' : 'connector.settings.copyFailed')}
        </p>
      )}
    </div>
  );
}
