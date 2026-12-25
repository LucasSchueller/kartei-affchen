import { useTranslation } from 'react-i18next';
import type { SequenceFields, SequenceStep } from '@kartei/card-types';
import { newId } from '@kartei/core';
import { MarkdownField } from '../free-text/shared';
import { Issues, RowList } from '../shared/RowList';
import type { EditorProps } from '../types';

const base = 'cardTypes.sequence';

/** Editor of the sequence card: prompt, arrow switch and the steps in the right order. */
export function SequenceEditor({ fields, onChange, issues }: EditorProps<SequenceFields>) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-4">
      <MarkdownField
        name="prompt"
        i18nBase={base}
        value={fields.prompt}
        onValue={(prompt) => onChange({ ...fields, prompt })}
        issues={issues}
      />
      <label className="flex min-h-[44px] items-center gap-2">
        <input
          type="checkbox"
          className="h-5 w-5"
          checked={fields.arrows}
          onChange={(e) => onChange({ ...fields, arrows: e.target.checked })}
        />
        {t(`${base}.arrows`)}
      </label>
      <p className="text-sm text-muted">{t(`${base}.editorHint`)}</p>
      <RowList
        rows={fields.steps}
        onRows={(steps) => onChange({ ...fields, steps })}
        create={(): SequenceStep => ({ id: newId(), text: '' })}
        i18nBase={`${base}.steps`}
        issues={issues}
        path="steps"
      >
        {(step, index, patch) => (
          <>
            <textarea
              rows={2}
              value={step.text}
              aria-label={t(`${base}.stepText`, { n: index + 1 })}
              onChange={(e) => patch({ text: e.target.value })}
              className="ka-input"
            />
            <Issues issues={issues} path={`steps.${index}.text`} />
          </>
        )}
      </RowList>
    </div>
  );
}
