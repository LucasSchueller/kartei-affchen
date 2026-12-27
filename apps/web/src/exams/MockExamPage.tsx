import { useEffect } from 'react';
import { Link, useBlocker, useSearch } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { newId } from '@kartei/core';
import { dayOptionsOf, loadStudyContext, type StudyContext } from '@kartei/session';
import { useReportStudyRunning } from '../offline/studyGate';
import { useLive } from '../store/useLive';
import { ErrorPanel } from '../errors/ErrorPanel';
import { MockResultView, MockAssess } from './MockResultView';
import { MockRun } from './MockRun';
import { MockSetupForm } from './MockSetupForm';
import { drawQuestions, useMockExam, type MockSetup } from './useMockExam';
import { usePageTitle } from '../pageTitle';

/** Mock exam (concept 4.9): set up, answer without any solution, evaluate at the end. */
export function MockExamPage() {
  const { t } = useTranslation();
  usePageTitle(t('mockExam.title'));
  const { pruefung } = useSearch({ from: '/probeklausur' });
  const state = useMockExam();
  const live = useLive(
    async (s) => ({ ctx: await loadStudyContext(s, new Date()), exams: await s.exams.list() }),
    [],
  );
  const running = state.phase === 'run' || state.phase === 'assess';
  useReportStudyRunning(running);
  const unsaved = () => running || (state.phase === 'result' && state.save !== 'saved');
  useBlocker({
    shouldBlockFn: () => unsaved() && !window.confirm(t('mockExam.leave')),
    enableBeforeUnload: unsaved,
  });
  useEffect(() => {
    document.documentElement.scrollTop = 0;
  }, [state.phase]);

  function start(ctx: StudyContext, setup: MockSetup): boolean {
    const questions = drawQuestions(ctx, setup);
    if (questions.length === 0) return false;
    state.start({
      id: newId(),
      questions,
      startedAt: Date.now(),
      limitMinutes: setup.limitMinutes,
      counts: setup.counts,
      day: dayOptionsOf(ctx),
    });
    return true;
  }

  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-col">
        <Link to="/pruefungen" className="ka-link text-sm">
          {t('mockExam.toExams')}
        </Link>
        <h2 className="text-2xl font-semibold">{t('mockExam.title')}</h2>
      </div>
      {state.phase === 'setup' && live.status === 'loading' && (
        <p role="status">{t('store.loading')}</p>
      )}
      {state.phase === 'setup' && live.status === 'error' && <ErrorPanel error={live.error} />}
      {state.phase === 'setup' && live.status === 'ready' && (
        <MockSetupForm
          ctx={live.value.ctx}
          exams={live.value.exams}
          examId={pruefung}
          onStart={(setup) => start(live.value.ctx, setup)}
        />
      )}
      {state.phase === 'run' && <MockRun state={state} />}
      {state.phase === 'assess' && <MockAssess state={state} />}
      {state.phase === 'result' && <MockResultView state={state} />}
    </section>
  );
}
