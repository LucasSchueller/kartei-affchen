import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { ChoiceFields, ChoiceOption } from '@kartei/card-types';
import { RowList } from '../shared/RowList';
import type { EditorProps } from '../types';
import { CardText } from '../writing/CardText';
import { EditorOptions, OptionSwitch } from '../writing/EditorOptions';

const base = 'cardTypes.choice';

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

/** Editor of single and multiple choice: the question and its options as on the card. */
export function ChoiceEditor({ fields, onChange, issues }: EditorProps<ChoiceFields>) {
  const { t } = useTranslation();
  const id = useId();
  const { options } = fields;

  const setOptions = (next: ChoiceOption[]) => onChange({ ...fields, options: next });
  const replace = (index: number, next: ChoiceOption) =>
    setOptions(options.map((o, i) => (i === index ? next : o)));

  function setCorrect(index: number, correct: boolean) {
    // Single choice has exactly one right option: choosing one clears the others.
    if (fields.kind === 'single' && correct) {
      setOptions(options.map((o, i) => ({ ...o, correct: i === index })));
    } else {
      setOptions(options.map((o, i) => (i === index ? { ...o, correct } : o)));
    }
  }
  function setKind(kind: ChoiceFields['kind']) {
    const first = options.findIndex((o) => o.correct);
    onChange({
      ...fields,
      kind,
      options:
        kind === 'single'
          ? options.map((o, i) => (o.correct && i !== first ? { ...o, correct: false } : o))
          : options,
    });
  }
  const correctKey = fields.negated ? `${base}.correctNegated` : `${base}.correct`;

  return (
    <div className="ka-write-faces">
      <CardText
        label={t(`${base}.question`)}
        value={fields.question}
        onValue={(question) => onChange({ ...fields, question })}
        issues={issues}
        path="question"
        look="question"
      />
      <RowList
        rows={options}
        onRows={setOptions}
        create={(): ChoiceOption => ({ id: freshId(options), text: '', correct: false })}
        i18nBase={`${base}.rows`}
        issues={issues}
        path="options"
        rowTestId="choice-editor-option"
        lead={(option, index) => (
          <input
            type="checkbox"
            checked={option.correct}
            aria-label={t(correctKey, { n: index + 1 })}
            title={t(correctKey, { n: index + 1 })}
            onChange={(e) => setCorrect(index, e.target.checked)}
            className="ka-right-tick"
          />
        )}
        rowOptions={(option, index) =>
          // A fixed place only means something while the options are shuffled.
          (fields.shuffle || option.pinned === true) && (
            <label className="flex min-h-11 items-center gap-2 text-sm text-muted">
              <input
                type="checkbox"
                checked={option.pinned === true}
                onChange={(e) => {
                  const rest = without(option, 'pinned');
                  replace(index, e.target.checked ? { ...rest, pinned: true } : rest);
                }}
              />
              <span>
                {t(`${base}.pinned`)}
                <span className="sr-only">{` ${index + 1}`}</span>
              </span>
            </label>
          )
        }
      >
        {(option, index, patch, open) => (
          <>
            <CardText
              label={t(`${base}.optionText`, { n: index + 1 })}
              value={option.text}
              onValue={(text) => patch({ text })}
              issues={issues}
              path={`options.${index}.text`}
              single
              plain
            />
            {(open || (option.explanation ?? '') !== '') && (
              <CardText
                label={t(`${base}.optionExplanation`, { n: index + 1 })}
                placeholder={t(`${base}.explanation`)}
                value={option.explanation ?? ''}
                onValue={(explanation) => {
                  const rest = without(option, 'explanation');
                  replace(index, explanation === '' ? rest : { ...rest, explanation });
                }}
                issues={issues}
                path={`options.${index}.explanation`}
                look="small"
                single
              />
            )}
          </>
        )}
      </RowList>
      <EditorOptions>
        <label htmlFor={`${id}-kind`} className="flex min-h-11 items-center gap-3">
          <span className="flex-1">{t(`${base}.kind`)}</span>
          <select
            id={`${id}-kind`}
            value={fields.kind}
            onChange={(e) => setKind(e.target.value as ChoiceFields['kind'])}
            className="ka-input"
          >
            <option value="single">{t(`${base}.single`)}</option>
            <option value="multiple">{t(`${base}.multiple`)}</option>
          </select>
        </label>
        <OptionSwitch
          label={t(`${base}.negated`)}
          checked={fields.negated}
          onChange={(negated) => onChange({ ...fields, negated })}
        />
        <OptionSwitch
          label={t(`${base}.shuffle`)}
          checked={fields.shuffle}
          onChange={(shuffle) => onChange({ ...fields, shuffle })}
        />
      </EditorOptions>
    </div>
  );
}
