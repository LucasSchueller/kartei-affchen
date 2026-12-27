import { useTranslation } from 'react-i18next';
import type { TableFields, TableRow } from '@kartei/card-types';
import { newId } from '@kartei/core';
import { RowList } from '../shared/RowList';
import type { EditorProps } from '../types';
import { CardText } from '../writing/CardText';
import { EditorOptions } from '../writing/EditorOptions';

const base = 'cardTypes.table';
const MODES = ['explore', 'perRow'] as const;

/** Editor of the fact table: title and the rows. */
export function TableEditor({ fields, onChange, issues }: EditorProps<TableFields>) {
  const { t } = useTranslation();
  return (
    <div className="ka-write-faces">
      <CardText
        label={t(`${base}.title`)}
        value={fields.title}
        onValue={(title) => onChange({ ...fields, title })}
        issues={issues}
        path="title"
        look="question"
      />
      <RowList
        rows={fields.rows}
        onRows={(rows) => onChange({ ...fields, rows })}
        create={(): TableRow => ({ id: newId(), label: '', value: '' })}
        i18nBase={`${base}.rows`}
        issues={issues}
        path="rows"
      >
        {(row, index, patch) => (
          <div className="ka-write-pair">
            <CardText
              label={t(`${base}.rowLabel`, { n: index + 1 })}
              placeholder={t(`${base}.labelPlaceholder`)}
              value={row.label}
              onValue={(label) => patch({ label })}
              issues={issues}
              path={`rows.${index}.label`}
              look="strong"
              single
            />
            <CardText
              label={t(`${base}.rowValue`, { n: index + 1 })}
              placeholder={t(`${base}.valuePlaceholder`)}
              value={row.value}
              onValue={(value) => patch({ value })}
              issues={issues}
              path={`rows.${index}.value`}
            />
          </div>
        )}
      </RowList>
      <EditorOptions>
        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 font-medium">{t(`${base}.mode.label`)}</legend>
          {MODES.map((mode) => (
            <label key={mode} className="flex min-h-11 items-center gap-2">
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
      </EditorOptions>
    </div>
  );
}
