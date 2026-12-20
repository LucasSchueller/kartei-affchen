import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { FreeTextFields } from '@kartei/card-types';
import type { EditorProps } from '../types';
import { MarkdownField } from './shared';

/** Editor of the free-text card (ADR 0019 section 4); keywords one per line. */
export function FreeTextEditor({ fields, onChange, issues }: EditorProps<FreeTextFields>) {
  const { t } = useTranslation();
  const id = useId();
  const base = 'cardTypes.freeText';
  return (
    <div className="flex flex-col gap-3">
      {(['prompt', 'answer'] as const).map((name) => (
        <MarkdownField
          key={name}
          name={name}
          i18nBase={base}
          value={fields[name]}
          onValue={(value) => onChange({ ...fields, [name]: value })}
          issues={issues}
        />
      ))}
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-keywords`} className="font-medium">
          {t(`${base}.keywords`)}
        </label>
        <textarea
          id={`${id}-keywords`}
          rows={3}
          value={fields.keywords.join('\n')}
          onChange={(e) => onChange({ ...fields, keywords: e.target.value.split('\n') })}
          className="ka-input"
          aria-describedby={`${id}-keywords-hint`}
        />
        <p id={`${id}-keywords-hint`} className="text-sm text-muted">
          {t(`${base}.keywordsHint`)}
        </p>
      </div>
      <MarkdownField
        name="extra"
        i18nBase={base}
        value={fields.extra}
        onValue={(value) => onChange({ ...fields, extra: value })}
        issues={issues}
      />
    </div>
  );
}
