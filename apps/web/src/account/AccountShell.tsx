import type { ReactNode } from 'react';
import { BackLink } from '../settings/BackLink';
import { PageTitle } from '../PageTitle';
import { usePageTitle } from '../pageTitle';

/** Common frame of the account pages: a way back to the settings, a title, calm white space. */
export function AccountShell({ title, children }: { title: string; children: ReactNode }) {
  usePageTitle(title);
  return (
    <section className="flex flex-col gap-5">
      <BackLink />
      <PageTitle title={title} />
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
    <div className="ka-field">
      <label htmlFor={id} className="ka-field__name">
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
