import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';

/** Common frame of the account pages: a way back to the settings, a title, calm white space. */
export function AccountShell({ title, children }: { title: string; children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <section className="flex flex-col gap-5">
      <Link to="/einstellungen" className="ka-link inline-flex items-center gap-1 no-underline">
        <Icon name="left" size={18} />
        {t('account.backToSettings')}
      </Link>
      <h2 className="text-2xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}

/** Label plus input; the label is linked to the input for screen readers and tests. */
export function Field({
  id,
  label,
  hint,
  error,
  ...input
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string | null;
} & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="font-medium">
        {label}
      </label>
      <input
        id={id}
        className="ka-input"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        {...input}
      />
      {error && (
        <span id={`${id}-error`} role="alert" className="text-sm">
          {error}
        </span>
      )}
      {hint && <span className="text-sm text-muted">{hint}</span>}
    </div>
  );
}
