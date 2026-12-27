import { useId, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { ClozeFields } from '@kartei/card-types';
import { insertCloze } from '@kartei/content';
import { Icon } from '@kartei/ui';
import type { CardTypeView, EditorProps } from '../types';
import { CardText } from '../writing/CardText';
import { EditorOptions } from '../writing/EditorOptions';
import { ClozeAllReview, isAllCard } from './ClozeAllReview';

const MODES = ['perCloze', 'single'] as const;

const GAP = /\{\{c\d+::/;

function ClozeEditor({ fields, onChange, issues }: EditorProps<ClozeFields>) {
  const { t } = useTranslation();
  const id = useId();

  const insert = (el: HTMLTextAreaElement | null, same: boolean): void => {
    const start = el?.selectionStart ?? fields.text.length;
    const end = el?.selectionEnd ?? start;
    const next = insertCloze(fields.text, start, end, { same });
    onChange({ ...fields, text: next.text });
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(next.selStart, next.selEnd);
    });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>, area: HTMLTextAreaElement): void => {
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.code === 'KeyC') {
      e.preventDefault();
      insert(area, e.altKey);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <CardText
        label={t('cardTypes.cloze.text')}
        value={fields.text}
        onValue={(text) => onChange({ ...fields, text })}
        issues={issues}
        path="text"
        look="question"
        cloze
        onKeyDown={onKeyDown}
        describedBy={`${id}-help`}
        extraTools={(area) => (
          <>
            <button
              type="button"
              className="ka-tool ka-tool--main"
              onClick={() => insert(area.current, false)}
            >
              <Icon name="braces" size={20} />
              {t('cardTypes.cloze.insert')}
            </button>
            <button
              type="button"
              className="ka-tool ka-tool--main"
              onClick={() => insert(area.current, true)}
            >
              <Icon name="link" size={20} />
              {t('cardTypes.cloze.insertSame')}
            </button>
          </>
        )}
      />
      {!GAP.test(fields.text) && <p className="text-sm text-muted">{t('cardTypes.cloze.start')}</p>}
      <p id={`${id}-help`} className="sr-only">
        {t('cardTypes.cloze.help', { example: '{{c1::Antwort::Hinweis}}' })}
      </p>
      <EditorOptions>
        <fieldset className="flex flex-col gap-1">
          <legend className="font-medium">{t('cardTypes.cloze.mode')}</legend>
          {MODES.map((mode) => (
            <label key={mode} className="flex min-h-11 items-center gap-2">
              <input
                type="radio"
                name={`${id}-mode`}
                checked={fields.mode === mode}
                onChange={() => onChange({ ...fields, mode })}
              />
              {t(`cardTypes.cloze.modes.${mode}`)}
            </label>
          ))}
        </fieldset>
        <p className="text-sm text-muted">
          {t('cardTypes.cloze.help', { example: '{{c1::Antwort::Hinweis}}' })}
        </p>
      </EditorOptions>
    </div>
  );
}

/** Single-gap cards use the default text view; only "all gaps in one card" opens gap by gap. */
export const clozeView: CardTypeView<ClozeFields> = {
  Editor: ClozeEditor,
  Review: ClozeAllReview,
  usesReview: isAllCard,
};
