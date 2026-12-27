import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Progress } from '@kartei/ui';
import { Markdown } from '../card-types/free-text/shared';
import { Mascot } from '../theme/mascot';
import { useQuestionMedia } from './MockInputs';
import { readMockList } from './mockList';
import type { MockExamState, MockQuestion } from './useMockExam';

function Question({ question, children }: { question: MockQuestion; children?: React.ReactNode }) {
  const { t } = useTranslation();
  const resolveMedia = useQuestionMedia(question);
  return (
    <li className="ka-glass flex flex-col gap-3 p-4" data-testid="mock-review">
      <div className="text-lg font-semibold">
        <Markdown source={question.kind.prompt(question.fields)} resolveMedia={resolveMedia} />
      </div>
      <div className="ka-notice p-3">
        <h4 className="font-medium">{t('mockExam.result.solution')}</h4>
        <Markdown source={question.kind.solution(question.fields)} resolveMedia={resolveMedia} />
      </div>
      {children}
    </li>
  );
}

/** Self-assessment of the free answers, next to the model answer. */
export function MockAssess({ state }: { state: MockExamState }) {
  const { t } = useTranslation();
  const { exam, answers, self } = state;
  if (!exam) return null;
  const list = exam.questions.filter(
    (q) => q.kind.selfAssessed && q.kind.answered(answers[q.cardId]),
  );
  const open = list.filter((q) => self[q.cardId] === undefined).length;
  return (
    <div className="flex flex-col gap-4">
      <p>{t('mockExam.assess.intro')}</p>
      <ul className="flex flex-col gap-4">
        {list.map((q) => (
          <Question key={q.cardId} question={q}>
            <div className="ka-notice p-3">
              <h4 className="font-medium">{t('cardTypes.freeText.yourAnswer')}</h4>
              <p className="whitespace-pre-wrap">{answers[q.cardId]?.['text'] as string}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {[true, false].map((known) => (
                <button
                  key={String(known)}
                  type="button"
                  aria-pressed={self[q.cardId] === known}
                  onClick={() => state.judge(q.cardId, known)}
                  className={`ka-btn ${self[q.cardId] === known ? 'ka-btn--primary' : 'ka-btn--secondary'}`}
                >
                  {t(known ? 'mockExam.assess.known' : 'mockExam.assess.notYet')}
                </button>
              ))}
            </div>
          </Question>
        ))}
      </ul>
      {open !== 0 && (
        <p className="text-sm text-muted">{t('mockExam.assess.open', { count: open })}</p>
      )}
      <button
        type="button"
        disabled={open !== 0}
        onClick={() => state.finish(self)}
        className="ka-btn ka-btn--primary ka-btn--l"
      >
        {t('mockExam.assess.finish')}
      </button>
    </div>
  );
}

export function MockResultView({ state }: { state: MockExamState }) {
  const { t } = useTranslation();
  const { exam, result, save } = state;
  if (!exam || !result) return null;
  const wrong = exam.questions.filter((q) => result.wrongIds.includes(q.cardId));
  const names = new Map(exam.questions.map((q) => [q.deckId, q.deckName]));
  const cheer = result.percent >= 80 ? 'great' : result.percent >= 50 ? 'good' : 'start';
  const practiceDeck = wrong[0]?.deckId;
  return (
    <div className="flex flex-col gap-4">
      <div className="ka-glass flex flex-col items-center gap-2 px-5 py-6 text-center">
        <Mascot mood="celebrate" size={130} label={t('aeffchen.celebrate')} />
        <h3 className="text-[32px] leading-tight font-semibold" data-testid="mock-score">
          {t('mockExam.result.percent', { percent: result.percent })}
        </h3>
        <p>{t('mockExam.result.tally', { correct: result.correct, count: result.total })}</p>
        <p>{t(`mockExam.result.cheer.${cheer}`)}</p>
      </div>
      {save === 'saved' && (
        <p role="status" className="text-sm text-muted">
          {t(exam.counts ? 'mockExam.result.savedCounted' : 'mockExam.result.savedNotCounted')}
        </p>
      )}
      {save === 'failed' && (
        <div role="alert" className="ka-notice ka-notice--warning">
          <p>{t('mockExam.result.saveFailed')}</p>
          <button type="button" onClick={state.retrySave} className="ka-btn ka-btn--primary">
            {t('mockExam.result.retry')}
          </button>
        </div>
      )}
      <section aria-labelledby="mock-decks" className="ka-glass flex flex-col gap-3 p-4">
        <h3 id="mock-decks" className="text-lg font-semibold">
          {t('mockExam.result.byDeck')}
        </h3>
        {result.byDeck.map((d) => (
          <div key={d.deckId} className="flex flex-col gap-1" data-testid="mock-deck">
            <p className="text-sm">
              {t('mockExam.result.deckLine', {
                name: names.get(d.deckId),
                correct: d.correct,
                total: d.total,
                percent: d.percent,
              })}
            </p>
            <Progress label={names.get(d.deckId) ?? ''} done={d.correct} total={d.total} />
          </div>
        ))}
      </section>
      {wrong.length !== 0 && (
        <section aria-labelledby="mock-wrong" className="flex flex-col gap-3">
          <h3 id="mock-wrong" className="text-lg font-semibold">
            {t('mockExam.result.toPractise')}
          </h3>
          {practiceDeck !== undefined && readMockList(exam.id).length !== 0 && save === 'saved' && (
            <Link
              to="/study/$deckId"
              params={{ deckId: practiceDeck }}
              search={{ list: `mock:${exam.id}` }}
              className="ka-btn ka-btn--primary ka-btn--l"
            >
              {t('mockExam.result.practise')}
            </Link>
          )}
          <ul className="flex flex-col gap-3">
            {wrong.map((q) => (
              <Question key={q.cardId} question={q} />
            ))}
          </ul>
        </section>
      )}
      <button type="button" onClick={state.reset} className="ka-btn ka-btn--secondary">
        {t('mockExam.result.again')}
      </button>
    </div>
  );
}
