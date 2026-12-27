import { useTranslation } from 'react-i18next';
import type { SequenceFields, SequenceStep } from '@kartei/card-types';
import { newId } from '@kartei/core';
import { RowList } from '../shared/RowList';
import type { EditorProps } from '../types';
import { CardText } from '../writing/CardText';
import { EditorOptions, OptionSwitch } from '../writing/EditorOptions';

const base = 'cardTypes.sequence';

/** Editor of the sequence card: prompt and the steps in the right order. */
export function SequenceEditor({ fields, onChange, issues }: EditorProps<SequenceFields>) {
  const { t } = useTranslation();
  return (
    <div className="ka-write-faces">
      <CardText
        label={t(`${base}.prompt`)}
        value={fields.prompt}
        onValue={(prompt) => onChange({ ...fields, prompt })}
        issues={issues}
        path="prompt"
        look="question"
      />
      <RowList
        rows={fields.steps}
        onRows={(steps) => onChange({ ...fields, steps })}
        create={(): SequenceStep => ({ id: newId(), text: '' })}
        i18nBase={`${base}.steps`}
        issues={issues}
        path="steps"
        lead={(_, index) => (
          <span aria-hidden="true" className="ka-row-number">
            {index + 1}
          </span>
        )}
      >
        {(step, index, patch) => (
          <CardText
            label={t(`${base}.stepText`, { n: index + 1 })}
            value={step.text}
            onValue={(text) => patch({ text })}
            issues={issues}
            path={`steps.${index}.text`}
          />
        )}
      </RowList>
      <EditorOptions>
        <OptionSwitch
          label={t(`${base}.arrows`)}
          checked={fields.arrows}
          onChange={(arrows) => onChange({ ...fields, arrows })}
        />
        <p className="text-sm text-muted">{t(`${base}.editorHint`)}</p>
      </EditorOptions>
    </div>
  );
}
