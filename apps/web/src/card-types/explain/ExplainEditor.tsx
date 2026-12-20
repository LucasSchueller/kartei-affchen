import type { ExplainFields } from '@kartei/card-types';
import type { EditorProps } from '../types';
import { MarkdownField } from '../free-text/shared';

/** Editor of the explain card (ADR 0019 section 4). */
export function ExplainEditor({ fields, onChange, issues }: EditorProps<ExplainFields>) {
  return (
    <div className="flex flex-col gap-3">
      {(['prompt', 'answer', 'extra'] as const).map((name) => (
        <MarkdownField
          key={name}
          name={name}
          i18nBase="cardTypes.explain"
          value={fields[name]}
          onValue={(value) => onChange({ ...fields, [name]: value })}
          issues={issues}
        />
      ))}
    </div>
  );
}
