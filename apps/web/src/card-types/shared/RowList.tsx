import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { FieldIssue } from '@kartei/card-types';
import { Icon } from '@kartei/ui';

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

export interface RowListProps<R> {
  rows: readonly R[];
  onRows: (rows: R[]) => void;
  /** A new row with a fresh id (ids are never reused). */
  create: () => R;
  /** Translations `legend`, `add`, `moveUp`, `moveDown`, `remove` below this key. */
  i18nBase: string;
  issues: readonly FieldIssue[];
  /** Path of the list in the fields; list-level issues show below the rows. */
  path: string;
  /** Inputs of one row. */
  children: (row: R, index: number, patch: (change: Partial<R>) => void) => ReactNode;
}

/** Editor list with adding, removing and reordering of rows (44 px buttons). */
export function RowList<R extends { id: string }>({
  rows,
  onRows,
  create,
  i18nBase,
  issues,
  path,
  children,
}: RowListProps<R>) {
  const { t } = useTranslation();
  function move(index: number, by: -1 | 1) {
    const next = [...rows];
    [next[index], next[index + by]] = [next[index + by] as R, next[index] as R];
    onRows(next);
  }
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1 font-medium">{t(`${i18nBase}.legend`)}</legend>
      {rows.map((row, index) => (
        <div
          key={row.id}
          data-testid="editor-row"
          className="flex flex-col gap-2 rounded-[var(--ka-radius-m)] border border-line p-3"
        >
          {children(row, index, (change) =>
            onRows(rows.map((r, i) => (i === index ? { ...r, ...change } : r))),
          )}
          <span className="flex justify-end gap-2">
            <button
              type="button"
              className="ka-btn ka-btn--secondary ka-btn--icon"
              aria-label={t(`${i18nBase}.moveUp`, { n: index + 1 })}
              disabled={index === 0}
              onClick={() => move(index, -1)}
            >
              <Icon name="up" size={16} />
            </button>
            <button
              type="button"
              className="ka-btn ka-btn--secondary ka-btn--icon"
              aria-label={t(`${i18nBase}.moveDown`, { n: index + 1 })}
              disabled={index === rows.length - 1}
              onClick={() => move(index, 1)}
            >
              <Icon name="down" size={16} />
            </button>
            <button
              type="button"
              className="ka-btn ka-btn--secondary ka-btn--icon"
              aria-label={t(`${i18nBase}.remove`, { n: index + 1 })}
              onClick={() => onRows(rows.filter((_, i) => i !== index))}
            >
              <Icon name="trash" size={16} />
            </button>
          </span>
        </div>
      ))}
      <Issues issues={issues} path={path} />
      <div>
        <button
          type="button"
          className="ka-btn ka-btn--secondary"
          onClick={() => onRows([...rows, create()])}
        >
          <Icon name="plus" size={16} />
          {t(`${i18nBase}.add`)}
        </button>
      </div>
    </fieldset>
  );
}
