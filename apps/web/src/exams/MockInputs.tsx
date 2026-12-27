import { useId, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  collectMediaIds,
  orderOptions,
  orderRights,
  orderSteps,
  type ChoiceFields,
  type MatchFields,
  type SequenceFields,
} from '@kartei/card-types';
import { createRng } from '@kartei/session';
import { Icon, Pill } from '@kartei/ui';
import { Markdown } from '../card-types/free-text/shared';
import { useMediaUrls } from '../media/urls';
import type { MockResponse } from './mockKinds';
import type { MockQuestion } from './useMockExam';

type Resolve = (id: string) => string | undefined;

export interface InputProps {
  question: MockQuestion;
  response: MockResponse | undefined;
  onAnswer: (response: MockResponse) => void;
  resolveMedia: Resolve;
}

/** Images of one question, loaded from the local store. */
export function useQuestionMedia(question: MockQuestion): Resolve {
  const ids = useMemo(() => collectMediaIds(question.def, question.fields), [question]);
  return useMediaUrls(ids).resolve;
}

const row =
  'flex min-h-[56px] cursor-pointer items-start gap-3 rounded-[var(--ka-radius-m)] border-2 px-4 py-3';

function SelectInput({ question, response, onAnswer, resolveMedia }: InputProps) {
  const { t } = useTranslation();
  const fields = question.fields as ChoiceFields;
  const options = useMemo(
    () => orderOptions(fields, createRng(question.seed)),
    [fields, question.seed],
  );
  const selected = (response?.['selected'] as readonly string[] | undefined) ?? [];
  const multiple = fields.kind === 'multiple';
  const toggle = (id: string) => {
    if (!multiple) onAnswer({ selected: [id] });
    else
      onAnswer({
        selected: selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id],
      });
  };
  return (
    <div className="flex flex-col gap-2">
      {fields.negated && (
        <div>
          <Pill>{t('cardTypes.choice.negatedPill')}</Pill>
        </div>
      )}
      <p className="text-sm text-muted">
        {t(multiple ? 'cardTypes.choice.hintMultiple' : 'cardTypes.choice.hintSingle')}
      </p>
      <div
        role={multiple ? 'group' : 'radiogroup'}
        aria-label={t('cardTypes.choice.options')}
        className="flex flex-col gap-2"
      >
        {options.map((option) => (
          <label
            key={option.id}
            className={`${row} ${selected.includes(option.id) ? 'border-primary bg-primary-soft' : 'border-line'}`}
          >
            <input
              type={multiple ? 'checkbox' : 'radio'}
              name={`mock-${question.cardId}`}
              checked={selected.includes(option.id)}
              onChange={() => toggle(option.id)}
              className="mt-1.5 h-5 w-5"
            />
            <div className="min-w-0 flex-1 text-lg">
              <Markdown source={option.text} resolveMedia={resolveMedia} />
            </div>
          </label>
        ))}
      </div>
    </div>
  );
}

function TextInput({ response, onAnswer }: InputProps) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="font-medium">
        {t('cardTypes.freeText.yourAnswer')}
      </label>
      <textarea
        id={id}
        rows={6}
        value={(response?.['text'] as string | undefined) ?? ''}
        onChange={(e) => onAnswer({ text: e.target.value })}
        className="ka-input"
      />
    </div>
  );
}

function OrderInput({ question, response, onAnswer, resolveMedia }: InputProps) {
  const { t } = useTranslation();
  const fields = question.fields as SequenceFields;
  const offered = useMemo(
    () => orderSteps(fields, createRng(question.seed)).map((s) => s.id),
    [fields, question.seed],
  );
  const order = (response?.['order'] as readonly string[] | undefined) ?? offered;
  const move = (from: number, by: number) => {
    const next = [...order];
    const [step] = next.splice(from, 1);
    next.splice(from + by, 0, step!);
    onAnswer({ order: next });
  };
  const last = order.length - 1;
  return (
    <ol aria-label={t('cardTypes.sequence.yourOrder')} className="flex flex-col gap-2">
      {order.map((stepId, i) => (
        <li
          key={stepId}
          className="flex items-center gap-2 rounded-[var(--ka-radius-m)] border-2 border-line p-2"
        >
          <div className="min-w-0 flex-1 text-lg">
            <Markdown
              source={fields.steps.find((s) => s.id === stepId)?.text ?? ''}
              resolveMedia={resolveMedia}
            />
          </div>
          <button
            type="button"
            className="ka-btn ka-btn--secondary ka-btn--icon"
            aria-label={t('cardTypes.sequence.up', { n: i + 1 })}
            disabled={i === 0}
            onClick={() => move(i, -1)}
          >
            <Icon name="up" size={16} />
          </button>
          <button
            type="button"
            className="ka-btn ka-btn--secondary ka-btn--icon"
            aria-label={t('cardTypes.sequence.down', { n: i + 1 })}
            disabled={i === last}
            onClick={() => move(i, 1)}
          >
            <Icon name="down" size={16} />
          </button>
        </li>
      ))}
    </ol>
  );
}

function AssignInput({ question, response, onAnswer, resolveMedia }: InputProps) {
  const { t } = useTranslation();
  const fields = question.fields as MatchFields;
  const rights = useMemo(
    () => orderRights(fields, createRng(question.seed)),
    [fields, question.seed],
  );
  const pairs = (response?.['pairs'] as Readonly<Record<string, string>> | undefined) ?? {};
  const choose = (left: string, right: string) => {
    // A right side belongs to one left side at a time.
    const rest = Object.entries(pairs).filter(([l, r]) => l !== left && r !== right);
    onAnswer({ pairs: Object.fromEntries(right === '' ? rest : [...rest, [left, right]]) });
  };
  return (
    <ul className="flex flex-col gap-3">
      {fields.pairs.map((pair) => (
        <li key={pair.id} className="flex flex-col gap-1">
          <label className="flex flex-col gap-1">
            <span className="text-lg">
              <Markdown source={pair.left} resolveMedia={resolveMedia} />
            </span>
            <select
              value={pairs[pair.id] ?? ''}
              onChange={(e) => choose(pair.id, e.target.value)}
              className="ka-input"
            >
              <option value="">{t('mockExam.run.choose')}</option>
              {rights.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.right}
                </option>
              ))}
            </select>
          </label>
        </li>
      ))}
    </ul>
  );
}

const INPUTS = { select: SelectInput, text: TextInput, order: OrderInput, assign: AssignInput };

/** The question and its own input: nothing here gives the solution away. */
export function MockQuestionView(props: Omit<InputProps, 'resolveMedia'>) {
  const resolveMedia = useQuestionMedia(props.question);
  const Input = INPUTS[props.question.kind.input];
  return (
    <div className="flex flex-col gap-4" data-testid="mock-question">
      <div className="text-[22px] leading-snug font-semibold">
        <Markdown
          source={props.question.kind.prompt(props.question.fields)}
          resolveMedia={resolveMedia}
        />
      </div>
      <Input {...props} resolveMedia={resolveMedia} />
    </div>
  );
}
