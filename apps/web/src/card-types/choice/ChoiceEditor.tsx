import { useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { ChoiceFields, ChoiceOption } from '@kartei/card-types';
import { Icon } from '@kartei/ui';
import { MarkdownImageInput } from '../../media/MarkdownImageInput';
import { FieldPreview } from '../FieldPreview';
import type { EditorProps } from '../types';

function freshId(options: readonly ChoiceOption[]): string {
  const taken = new Set(options.map((o) => o.id));
  let n = options.length + 1;
  while (taken.has(`o${n}`)) n++;
  return `o${n}`;
}

function without(option: ChoiceOption, key: 'explanation' | 'pinned'): ChoiceOption {
  const copy = { ...option };
  delete copy[key];
  return copy;
}

/** Editor of single and multiple choice: question, mode switches and the option list. */
export function ChoiceEditor({ fields, onChange, issues }: EditorProps<ChoiceFields>) {
  const { t } = useTranslation();
  const id = useId();
  const question = useRef<HTMLTextAreaElement>(null);
  const { options } = fields;

  function setOptions(next: ChoiceOption[]) {
    onChange({ ...fields, options: next });
  }
  function patch(index: number, change: Partial<ChoiceOption>) {
    setOptions(options.map((o, i) => (i === index ? { ...o, ...change } : o)));
  }
  function setCorrect(index: number, correct: boolean) {
    // Single choice has exactly one right option: choosing one clears the others.
    if (fields.kind === 'single' && correct) {
      setOptions(options.map((o, i) => ({ ...o, correct: i === index })));
    } else {
      patch(index, { correct });
    }
  }
  function setKind(kind: ChoiceFields['kind']) {
    if (kind === 'single') {
      const first = options.findIndex((o) => o.correct);
      onChange({
        ...fields,
        kind,
        options: options.map((o, i) => (o.correct && i !== first ? { ...o, correct: false } : o)),
      });
    } else {
      onChange({ ...fields, kind });
    }
  }
  function move(index: number, by: -1 | 1) {
    const to = index + by;
    if (to < 0 || to >= options.length) return;
    const next = [...options];
    [next[index], next[to]] = [next[to] as ChoiceOption, next[index] as ChoiceOption];
    setOptions(next);
  }
  function remove(index: number) {
    setOptions(options.filter((_, i) => i !== index));
  }
  function add() {
    setOptions([...options, { id: freshId(options), text: '', correct: false }]);
  }

  const issueText = (path: string) =>
    (issues ?? [])
      .filter((i) => i.path === path)
      .map((i) => (
        <p key={i.messageKey} role="alert" className="ka-field-error">
          {t(i.messageKey, i.params ?? {})}
        </p>
      ));
  const correctLabel = fields.negated
    ? 'cardTypes.choice.correctNegated'
    : 'cardTypes.choice.correct';

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-question`} className="font-medium">
          {t('cardTypes.choice.question')}
        </label>
        <textarea
          ref={question}
          id={`${id}-question`}
          rows={3}
          value={fields.question}
          onChange={(e) => onChange({ ...fields, question: e.target.value })}
          className="ka-input"
        />
        <MarkdownImageInput
          textareaRef={question}
          value={fields.question}
          onValue={(value) => onChange({ ...fields, question: value })}
        />
        {issueText('question')}
        <FieldPreview source={fields.question} label={t('cardTypes.choice.preview')} />
      </div>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <label className="flex items-center gap-2">
          {t('cardTypes.choice.kind')}
          <select
            value={fields.kind}
            onChange={(e) => setKind(e.target.value as ChoiceFields['kind'])}
            className="ka-input"
          >
            <option value="single">{t('cardTypes.choice.single')}</option>
            <option value="multiple">{t('cardTypes.choice.multiple')}</option>
          </select>
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={fields.negated}
            onChange={(e) => onChange({ ...fields, negated: e.target.checked })}
          />
          {t('cardTypes.choice.negated')}
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={fields.shuffle}
            onChange={(e) => onChange({ ...fields, shuffle: e.target.checked })}
          />
          {t('cardTypes.choice.shuffle')}
        </label>
      </div>

      <fieldset className="flex flex-col gap-3">
        <legend className="font-medium">{t('cardTypes.choice.options')}</legend>
        {options.map((option, index) => (
          <div
            key={option.id}
            data-testid="choice-editor-option"
            className="flex flex-col gap-2 rounded-[var(--ka-radius-m)] border border-line p-3"
          >
            <input
              type="text"
              value={option.text}
              aria-label={t('cardTypes.choice.optionText', { n: index + 1 })}
              onChange={(e) => patch(index, { text: e.target.value })}
              className="ka-input"
            />
            {issueText(`options.${index}.text`)}
            <input
              type="text"
              value={option.explanation ?? ''}
              aria-label={t('cardTypes.choice.optionExplanation', { n: index + 1 })}
              placeholder={t('cardTypes.choice.explanation')}
              onChange={(e) => {
                const rest = without(option, 'explanation');
                const next: ChoiceOption =
                  e.target.value === '' ? rest : { ...rest, explanation: e.target.value };
                setOptions(options.map((o, i) => (i === index ? next : o)));
              }}
              className="ka-input"
            />
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={option.correct}
                  onChange={(e) => setCorrect(index, e.target.checked)}
                />
                <span>
                  {t(correctLabel)}
                  <span className="sr-only">{` ${index + 1}`}</span>
                </span>
              </label>
              {/* A fixed place only means something while the options are shuffled. */}
              {(fields.shuffle || option.pinned === true) && (
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={option.pinned === true}
                    onChange={(e) => {
                      const rest = without(option, 'pinned');
                      const next: ChoiceOption = e.target.checked
                        ? { ...rest, pinned: true }
                        : rest;
                      setOptions(options.map((o, i) => (i === index ? next : o)));
                    }}
                  />
                  <span>
                    {t('cardTypes.choice.pinned')}
                    <span className="sr-only">{` ${index + 1}`}</span>
                  </span>
                </label>
              )}
              <span className="ml-auto flex gap-1">
                <button
                  type="button"
                  className="ka-btn ka-btn--secondary ka-btn--icon"
                  aria-label={t('cardTypes.choice.moveUp', { n: index + 1 })}
                  disabled={index === 0}
                  onClick={() => move(index, -1)}
                >
                  <Icon name="up" size={16} />
                </button>
                <button
                  type="button"
                  className="ka-btn ka-btn--secondary ka-btn--icon"
                  aria-label={t('cardTypes.choice.moveDown', { n: index + 1 })}
                  disabled={index === options.length - 1}
                  onClick={() => move(index, 1)}
                >
                  <Icon name="down" size={16} />
                </button>
                <button
                  type="button"
                  className="ka-btn ka-btn--secondary ka-btn--icon"
                  aria-label={t('cardTypes.choice.remove', { n: index + 1 })}
                  onClick={() => remove(index)}
                >
                  <Icon name="trash" size={16} />
                </button>
              </span>
            </div>
          </div>
        ))}
        {issueText('options')}
        <div>
          <button type="button" className="ka-btn ka-btn--secondary" onClick={add}>
            <Icon name="plus" size={16} />
            {t('cardTypes.choice.add')}
          </button>
        </div>
      </fieldset>
    </div>
  );
}
