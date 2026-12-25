import { useTranslation } from 'react-i18next';
import type { TableFields, TableRow } from '@kartei/card-types';
import { newId } from '@kartei/core';
import { MarkdownField } from '../free-text/shared';
import { Issues, RowList } from '../shared/RowList';
import type { EditorProps } from '../types';

const base = 'cardTypes.table';
const MODES = ['explore', 'perRow'] as const;

/** Editor of the fact table: title, mode and the rows. */
export function TableEditor({ fields, onChange, issues }: EditorProps<TableFields>) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-4">
      <MarkdownField
        name="title"
        i18nBase={base}
        value={fields.title}
        onValue={(title) => onChange({ ...fields, title })}
        issues={issues}
      />
      <fieldset className="flex flex-col gap-1">
        <legend className="mb-1 font-medium">{t(`${base}.mode.label`)}</legend>
        {MODES.map((mode) => (
          <label key={mode} className="flex min-h-[44px] items-center gap-2">
            <input
              type="radio"
              name="table-mode"
              className="h-5 w-5"
              checked={fields.mode === mode}
              onChange={() => onChange({ ...fields, mode })}
            />
            {t(`${base}.mode.${mode}`)}
          </label>
        ))}
        <p className="text-sm text-muted">{t(`${base}.mode.hint`)}</p>
      </fieldset>
      <RowList
        rows={fields.rows}
        onRows={(rows) => onChange({ ...fields, rows })}
        create={(): TableRow => ({ id: newId(), label: '', value: '' })}
        i18nBase={`${base}.rows`}
        issues={issues}
        path="rows"
      >
        {(row, index, patch) => (
          <>
            <input
              type="text"
              value={row.label}
              aria-label={t(`${base}.rowLabel`, { n: index + 1 })}
              placeholder={t(`${base}.labelPlaceholder`)}
              onChange={(e) => patch({ label: e.target.value })}
              className="ka-input"
            />
            <Issues issues={issues} path={`rows.${index}.label`} />
            <textarea
              rows={2}
              value={row.value}
              aria-label={t(`${base}.rowValue`, { n: index + 1 })}
              placeholder={t(`${base}.valuePlaceholder`)}
              onChange={(e) => patch({ value: e.target.value })}
              className="ka-input"
            />
            <Issues issues={issues} path={`rows.${index}.value`} />
          </>
        )}
      </RowList>
    </div>
  );
}
