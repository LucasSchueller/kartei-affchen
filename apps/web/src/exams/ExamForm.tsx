import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Disclosure } from '../settings/Disclosure';
import { RowText } from '../settings/rows';
import { buildDeckTree, type Deck, type DeckTreeNode, type Exam } from '@kartei/core';
import { shiftDay } from '@kartei/scheduler';

export interface ExamDraft {
  name: string;
  date: string;
  deckIds: string[];
  tags: string[];
  targetRetention: number;
  shortTerm: boolean;
}

function flatten(nodes: readonly DeckTreeNode[], depth = 0): { deck: Deck; depth: number }[] {
  return nodes.flatMap((n) => [{ deck: n.deck, depth }, ...flatten(n.children, depth + 1)]);
}

const splitTags = (text: string): string[] =>
  text
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s !== '');

export interface ExamFormProps {
  decks: readonly Deck[];
  today: string;
  initial?: Exam;
  /** Shown above the buttons, e.g. why saving failed. */
  notice?: ReactNode;
  /** Saving is under way: no second submit. */
  busy?: boolean;
  onSubmit: (draft: ExamDraft) => void;
  onCancel: () => void;
}

/** Create or edit an exam. "Exam in 7 days" fills date and short-term mode (ADR 0019 section 6). */
export function ExamForm({
  decks,
  today,
  initial,
  notice,
  busy = false,
  onSubmit,
  onCancel,
}: ExamFormProps) {
  const { t } = useTranslation();
  const id = useId();
  const [name, setName] = useState(initial?.name ?? '');
  const [date, setDate] = useState(initial?.date ?? '');
  const [deckIds, setDeckIds] = useState<string[]>(initial?.scope.deckIds ?? []);
  const [tags, setTags] = useState((initial?.scope.tags ?? []).join(', '));
  const [percent, setPercent] = useState(
    String(Math.round((initial?.targetRetention ?? 0.9) * 100)),
  );
  const [shortTerm, setShortTerm] = useState(initial?.shortTerm ?? false);
  const [attempts, setAttempts] = useState(0);
  const [invalid, setInvalid] = useState<'name' | 'date' | 'scope' | 'retention' | null>(null);

  function submit() {
    setAttempts((n) => n + 1);
    const retention = Number(percent.replace(',', '.'));
    if (name.trim() === '') return setInvalid('name');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setInvalid('date');
    if (deckIds.length === 0 && splitTags(tags).length === 0) return setInvalid('scope');
    if (!Number.isFinite(retention) || retention < 70 || retention > 99)
      return setInvalid('retention');
    onSubmit({
      name: name.trim(),
      date,
      deckIds,
      tags: splitTags(tags),
      targetRetention: retention / 100,
      shortTerm,
    });
  }

  return (
    <form
      role="dialog"
      aria-labelledby={`${id}-title`}
      className="ka-dialog max-w-none"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <h3 id={`${id}-title`} className="text-lg font-semibold">
        {initial ? t('exams.form.editTitle') : t('exams.form.newTitle')}
      </h3>
      <label className="flex flex-col gap-1">
        <span>{t('exams.form.name')}</span>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-invalid={invalid === 'name'}
          className="ka-input"
        />
      </label>
      <label className="flex flex-col gap-1">
        <span>{t('exams.form.date')}</span>
        <input
          type="date"
          value={date}
          onChange={(e) => {
            setDate(e.target.value);
            // A date by hand is a different plan than "in 7 days".
            setShortTerm(false);
          }}
          aria-invalid={invalid === 'date'}
          className="ka-input"
        />
      </label>
      <button
        type="button"
        onClick={() => {
          setDate(shiftDay(today, 7));
          setShortTerm(true);
        }}
        className="ka-btn ka-btn--glass ka-btn--compact self-start"
      >
        {t('exams.form.inSevenDays')}
      </button>
      <fieldset className="flex flex-col gap-1">
        <legend className="font-medium">{t('exams.form.decks')}</legend>
        {flatten(buildDeckTree(decks)).map(({ deck, depth }) => (
          <label
            key={deck.id}
            className="flex items-center gap-2"
            style={{ paddingLeft: depth * 16 }}
          >
            <input
              type="checkbox"
              checked={deckIds.includes(deck.id)}
              onChange={(e) =>
                setDeckIds(
                  e.target.checked ? [...deckIds, deck.id] : deckIds.filter((d) => d !== deck.id),
                )
              }
            />
            <span>{deck.name}</span>
          </label>
        ))}
        <p className="text-sm text-muted">{t('exams.form.decksHint')}</p>
      </fieldset>
      <div className="rounded-[var(--ka-radius-m)] border border-line-subtle">
        <Disclosure
          icon="sliders"
          title={t('exams.form.more')}
          summary={[
            ...(shortTerm ? [t('exams.form.shortTerm')] : []),
            t('exams.form.moreSummary', { percent }),
            ...splitTags(tags),
          ].join(' · ')}
          openFor={invalid === 'retention' && attempts}
        >
          <div className="flex flex-col gap-4">
            <label className="flex cursor-pointer items-center justify-between gap-4">
              <RowText title={t('exams.form.shortTerm')} hint={t('exams.form.shortTermHint')} />
              <input
                type="checkbox"
                checked={shortTerm}
                onChange={(e) => setShortTerm(e.target.checked)}
                className="ka-switch"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span>{t('exams.form.tags')}</span>
              <input value={tags} onChange={(e) => setTags(e.target.value)} className="ka-input" />
            </label>
            <label className="flex flex-col gap-1">
              <span>{t('exams.form.retention')}</span>
              <input
                value={percent}
                inputMode="numeric"
                onChange={(e) => setPercent(e.target.value)}
                aria-invalid={invalid === 'retention'}
                className="ka-input w-32"
              />
              <span className="text-sm text-muted">{t('exams.form.retentionHint')}</span>
            </label>
          </div>
        </Disclosure>
      </div>
      {invalid && (
        <p role="alert" className="text-sm">
          {t(`exams.form.invalid.${invalid}`)}
        </p>
      )}
      {notice}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="ka-btn ka-btn--secondary">
          {t('common.cancel')}
        </button>
        <button type="submit" disabled={busy} className="ka-btn ka-btn--primary">
          {t('common.save')}
        </button>
      </div>
    </form>
  );
}
