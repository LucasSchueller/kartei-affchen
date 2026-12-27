import { useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { BasicFields } from '@kartei/card-types';
import { MarkdownImageInput } from '../../media/MarkdownImageInput';
import { MarkdownPreview } from '../MarkdownPreview';
import type { CardTypeView, EditorProps } from '../types';

function BasicEditor({ fields, onChange, issues }: EditorProps<BasicFields>) {
  const { t } = useTranslation();
  const id = useId();
  const front = useRef<HTMLTextAreaElement>(null);
  const back = useRef<HTMLTextAreaElement>(null);
  const refs = { front, back };
  return (
    <div className="flex flex-col gap-3">
      {(['front', 'back'] as const).map((name) => (
        <div key={name} className="flex flex-col gap-1">
          <label htmlFor={`${id}-${name}`} className="font-medium">
            {t(`cardTypes.basic.${name}`)}
          </label>
          <textarea
            ref={refs[name]}
            id={`${id}-${name}`}
            rows={3}
            value={fields[name]}
            onChange={(e) => onChange({ ...fields, [name]: e.target.value })}
            className="ka-input"
            aria-invalid={issues.some((i) => i.path === name) || undefined}
          />
          {issues
            .filter((issue) => issue.path === name)
            .map((issue) => (
              <p key={issue.messageKey} role="alert" className="text-danger">
                {t(issue.messageKey, issue.params ?? {})}
              </p>
            ))}
          <MarkdownImageInput
            textareaRef={refs[name]}
            value={fields[name]}
            onValue={(value) => onChange({ ...fields, [name]: value })}
          />
          {fields[name].trim() !== '' && (
            <div
              data-testid={`preview-${name}`}
              role="group"
              aria-label={t('cardTypes.basic.preview', { field: t(`cardTypes.basic.${name}`) })}
              className="ka-notice p-2"
            >
              <MarkdownPreview source={fields[name]} />
            </div>
          )}
        </div>
      ))}
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={fields.reverse}
          onChange={(e) => onChange({ ...fields, reverse: e.target.checked })}
        />
        {t('cardTypes.basic.reverse')}
      </label>
    </div>
  );
}

export const basicView: CardTypeView<BasicFields> = { Editor: BasicEditor };
