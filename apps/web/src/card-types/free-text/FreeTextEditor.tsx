import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { FreeTextFields } from '@kartei/card-types';
import type { EditorProps } from '../types';
import { CardText } from '../writing/CardText';
import { EditorOptions } from '../writing/EditorOptions';
import { MarkdownField } from './shared';

const base = 'cardTypes.freeText';

/** Editor of the free-text card (ADR 0019 section 4); keywords one per line. */
export function FreeTextEditor({ fields, onChange, issues }: EditorProps<FreeTextFields>) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <div className="ka-write-faces">
      {(['prompt', 'answer'] as const).map((name) => (
        <CardText
          key={name}
          label={t(`${base}.${name}`)}
          value={fields[name]}
          onValue={(value) => onChange({ ...fields, [name]: value })}
          issues={issues}
          path={name}
          look={name === 'prompt' ? 'question' : 'answer'}
        />
      ))}
      <EditorOptions>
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
          onValue={(extra) => onChange({ ...fields, extra })}
          issues={issues}
        />
      </EditorOptions>
    </div>
  );
}
