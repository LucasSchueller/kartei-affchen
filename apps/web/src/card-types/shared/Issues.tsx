import { useTranslation } from 'react-i18next';
import type { FieldIssue } from '@kartei/card-types';

/** Messages of the issues at exactly `path`. */
export function Issues({ issues, path }: { issues: readonly FieldIssue[]; path: string }) {
  const { t } = useTranslation();
  return issues
    .filter((issue) => issue.path === path)
    .map((issue) => (
      <p key={issue.messageKey} role="alert" className="ka-field-error">
        {t(issue.messageKey, issue.params ?? {})}
      </p>
    ));
}
