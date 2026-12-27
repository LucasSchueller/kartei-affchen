import { CardTypeLabel } from '../card-types/CardTypeLabel';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { buildDeckTree, type Deck, type DeckTreeNode, type Exam } from '@kartei/core';
import { mockExamPool, type StudyContext } from '@kartei/session';
import { cardTypeRegistry } from '../card-types/registry';
import { MOCK_KINDS } from './mockKinds';
import { parseSetup } from './mockSetup';
import type { MockSetup } from './useMockExam';

function flatten(nodes: readonly DeckTreeNode[], depth = 0): { deck: Deck; depth: number }[] {
  return nodes.flatMap((n) => [{ deck: n.deck, depth }, ...flatten(n.children, depth + 1)]);
}

const checkRow = 'flex min-h-[44px] items-center gap-2';

/** Scope, card types, number of questions, time limit and whether it counts. */
export function MockSetupForm({
  ctx,
  exams,
  examId,
  onStart,
}: {
  ctx: StudyContext;
  exams: readonly Exam[];
  examId: string | undefined;
  onStart: (setup: MockSetup) => boolean;
}) {
  const { t } = useTranslation();
  const decks = flatten(buildDeckTree(ctx.decks.filter((d) => !d.archived)));
  const preset = exams.find((e) => e.id === examId);
  const [source, setSource] = useState(preset ? 'exam' : 'deck');
  const [deckId, setDeckId] = useState(decks[0]?.deck.id ?? '');
  const [chosenExam, setChosenExam] = useState(preset?.id ?? exams[0]?.id ?? '');
  const types = cardTypeRegistry.list().filter((d) => d.grade && MOCK_KINDS.has(d.id));
  const [selected, setSelected] = useState(
    () => new Set(types.filter((d) => MOCK_KINDS.get(d.id)!.defaultSelected).map((d) => d.id)),
  );
  const [count, setCount] = useState('20');
  const [limit, setLimit] = useState('');
  const [counts, setCounts] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const exam = exams.find((e) => e.id === chosenExam);
  const scope = source === 'exam' ? (exam?.scope ?? { deckIds: [] }) : { deckIds: [deckId] };
  const available = mockExamPool(ctx, scope, selected).length;

  function submit() {
    const parsed = parseSetup(count, limit);
    if (typeof parsed === 'string') return setProblem(parsed);
    if (available === 0) return setProblem('empty');
    setProblem(null);
    if (!onStart({ scope, types: selected, counts, ...parsed })) setProblem('empty');
  }

  return (
    <form
      className="ka-glass flex flex-col gap-4 p-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <p className="text-sm text-secondary">{t('mockExam.setup.intro')}</p>
      {exams.length !== 0 && (
        <fieldset className="flex flex-col">
          <legend className="font-medium">{t('mockExam.setup.scope')}</legend>
          {['deck', 'exam'].map((value) => (
            <label key={value} className={checkRow}>
              <input
                type="radio"
                name="mock-source"
                checked={source === value}
                onChange={() => setSource(value)}
              />
              <span>{t(`mockExam.setup.source.${value}`)}</span>
            </label>
          ))}
        </fieldset>
      )}
      {source === 'deck' ? (
        <label className="flex flex-col gap-1">
          <span>{t('mockExam.setup.deck')}</span>
          <select value={deckId} onChange={(e) => setDeckId(e.target.value)} className="ka-input">
            {decks.map(({ deck, depth }) => (
              <option key={deck.id} value={deck.id}>
                {`${'– '.repeat(depth)}${deck.name}`}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <label className="flex flex-col gap-1">
          <span>{t('mockExam.setup.exam')}</span>
          <select
            value={chosenExam}
            onChange={(e) => setChosenExam(e.target.value)}
            className="ka-input"
          >
            {exams.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <fieldset className="flex flex-col">
        <legend className="font-medium">{t('mockExam.setup.types')}</legend>
        {types.map((def) => (
          <label key={def.id} className={checkRow}>
            <input
              type="checkbox"
              checked={selected.has(def.id)}
              onChange={(e) => {
                const next = new Set(selected);
                if (e.target.checked) next.add(def.id);
                else next.delete(def.id);
                setSelected(next);
              }}
            />
            <CardTypeLabel typeId={def.id} />
          </label>
        ))}
      </fieldset>
      <p className="text-sm text-muted" data-testid="mock-available">
        {t('mockExam.setup.available', { count: available })}
      </p>
      <label className="flex flex-col gap-1">
        <span>{t('mockExam.setup.count')}</span>
        <input
          value={count}
          inputMode="numeric"
          onChange={(e) => setCount(e.target.value)}
          aria-invalid={problem === 'count'}
          className="ka-input w-32"
        />
      </label>
      <label className="flex flex-col gap-1">
        <span>{t('mockExam.setup.limit')}</span>
        <input
          value={limit}
          inputMode="numeric"
          onChange={(e) => setLimit(e.target.value)}
          aria-invalid={problem === 'limit'}
          className="ka-input w-32"
        />
        <span className="text-sm text-muted">{t('mockExam.setup.limitHint')}</span>
      </label>
      <div className="flex flex-col">
        <label className={checkRow}>
          <input type="checkbox" checked={counts} onChange={(e) => setCounts(e.target.checked)} />
          <span>{t('mockExam.setup.counts')}</span>
        </label>
        <p className="text-sm text-muted">{t('mockExam.setup.countsHint')}</p>
      </div>
      {problem && (
        <p role="alert" className="ka-notice">
          {t(`mockExam.setup.invalid.${problem}`)}
        </p>
      )}
      <button type="submit" className="ka-btn ka-btn--primary ka-btn--l">
        {t('mockExam.setup.start')}
      </button>
    </form>
  );
}
