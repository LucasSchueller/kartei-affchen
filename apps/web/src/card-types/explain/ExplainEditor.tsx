import { useTranslation } from 'react-i18next';
import type { ExplainFields } from '@kartei/card-types';
import type { EditorProps } from '../types';
import { MarkdownField } from '../free-text/shared';
import { CardText } from '../writing/CardText';
import { EditorOptions } from '../writing/EditorOptions';

const base = 'cardTypes.explain';

/** Editor of the explain card (ADR 0019 section 4). */
export function ExplainEditor({ fields, onChange, issues }: EditorProps<ExplainFields>) {
  const { t } = useTranslation();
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
