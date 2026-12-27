import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from '@tanstack/react-router';
import type { Deck } from '@kartei/core';
import { dismissUpdate, exampleStatus, isDismissed, type Example } from './examples';

/**
 * Quiet hint on the home page when the server offers a newer version of an example deck that is
 * here (ADR 0036). Nothing is imported by itself; "Später" hides it until the next version.
 */
export function ExampleUpdates({
  examples,
  decks,
}: {
  examples: readonly Example[];
  decks: readonly Deck[];
}) {
  const { t } = useTranslation();
  const [, setHidden] = useState(0);
  const newer = examples.filter(
    (e) => exampleStatus(e, decks)?.relation === 'newer' && !isDismissed(e),
  );
  return newer.map((example) => (
    <div
      key={example.file}
      className="ka-notice flex flex-wrap items-center justify-between gap-2"
      role="status"
      data-testid="example-update"
    >
      <span className="text-sm">{t('data.examples.hintNew', { name: example.name })}</span>
      <span className="flex gap-2">
        <button
          type="button"
          className="ka-btn ka-btn--secondary ka-btn--compact"
          onClick={() => {
            dismissUpdate(example);
            setHidden((n) => n + 1);
          }}
        >
          {t('data.examples.hintDismiss')}
        </button>
        <Link to="/daten" className="ka-btn ka-btn--primary ka-btn--compact">
          {t('data.examples.hintLook')}
        </Link>
      </span>
    </div>
  ));
}
