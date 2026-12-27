import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { mockRemainingMs } from '@kartei/session';
import { Icon, Progress } from '@kartei/ui';
import { MockQuestionView } from './MockInputs';
import type { MockExam, MockExamState } from './useMockExam';

/** Quiet remaining time by the wall clock; hands in when it is over (also after a sleep). */
function TimeLeft({ exam, onExpire }: { exam: MockExam; onExpire: () => void }) {
  const { t } = useTranslation();
  const [now, setNow] = useState(() => Date.now());
  const left = mockRemainingMs(exam.startedAt, exam.limitMinutes, now);
  useEffect(() => {
    const update = () => setNow(Date.now());
    const id = window.setInterval(update, 1000);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  useEffect(() => {
    if (left === 0) onExpire();
  }, [left, onExpire]);
  if (left === null) return null;
  return (
    <p className="text-sm text-muted" data-testid="mock-time">
      {t('mockExam.run.timeLeft', { count: Math.ceil(left / 60_000) })}
    </p>
  );
}

export function MockRun({ state }: { state: MockExamState }) {
  const { t } = useTranslation();
  const { exam, index, answers } = state;
  const [confirm, setConfirm] = useState(false);
  const heading = useRef(null as HTMLParagraphElement | null);
  const shown = useRef(index);
  useEffect(() => {
    // Screen readers and keyboards start at the new question.
    if (shown.current !== index) heading.current?.focus();
    shown.current = index;
  }, [index]);
  if (!exam) return null;
  const total = exam.questions.length;
  const question = exam.questions[index]!;
  const open = exam.questions.filter((q) => !q.kind.answered(answers[q.cardId])).length;
  const last = index === total - 1;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <p ref={heading} tabIndex={-1} className="ka-focusable text-sm font-medium">
          {t('mockExam.run.progress', { position: index + 1, total })}
        </p>
        <TimeLeft exam={exam} onExpire={state.submit} />
      </div>
      <Progress label={t('mockExam.run.progressLabel')} done={total - open} total={total} />
      <div className="ka-glass px-5 py-6">
        <MockQuestionView
          key={question.cardId}
          question={question}
          response={answers[question.cardId]}
          onAnswer={(r) => state.answer(question.cardId, r)}
        />
      </div>
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          disabled={index === 0}
          onClick={() => state.goTo(index - 1)}
          className="ka-btn ka-btn--secondary"
        >
          <Icon name="left" size={16} />
          {t('mockExam.run.previous')}
        </button>
        {last ? null : (
          <button
            type="button"
            onClick={() => state.goTo(index + 1)}
            data-enter=""
            className="ka-btn ka-btn--primary"
          >
            {t('mockExam.run.next')}
          </button>
        )}
      </div>
      <button
        type="button"
        onClick={() => (open === 0 ? state.submit() : setConfirm(true))}
        className={`ka-btn ka-btn--l ${last ? 'ka-btn--primary' : 'ka-btn--glass'}`}
      >
        {t('mockExam.run.submit')}
      </button>
      {confirm && (
        <div
          role="alertdialog"
          aria-labelledby="mock-submit-title"
          className="ka-dialog max-w-none"
        >
          <h3 id="mock-submit-title" className="text-lg font-semibold">
            {t('mockExam.run.openTitle', { count: open })}
          </h3>
          <p>{t('mockExam.run.openBody')}</p>
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              autoFocus
              onClick={() => setConfirm(false)}
              className="ka-btn ka-btn--secondary"
            >
              {t('mockExam.run.back')}
            </button>
            <button type="button" onClick={state.submit} className="ka-btn ka-btn--primary">
              {t('mockExam.run.submitAnyway')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
