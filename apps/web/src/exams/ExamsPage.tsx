import { useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import type { Exam } from '@kartei/core';
import type { ExamOutlook } from '@kartei/scheduler';
import { Icon, Progress } from '@kartei/ui';
import { ModalScrim } from '../a11y/ModalScrim';
import { Mascot } from '../theme/mascot';
import { ActionErrorNotice } from '../errors/ActionErrorNotice';
import { useAction } from '../errors/useAction';
import { useStore } from '../store/StoreProvider';
import { useLive } from '../store/useLive';
import { formatDate } from '../planning/calendar';
import { useStudyPlan } from '../planning/studyPlan';
import { loadExamOverviews, type ExamOverview } from './examData';
import { ExamForm, type ExamDraft } from './ExamForm';
import { usePageTitle } from '../pageTitle';

function useMinute(): number {
  const [minute, setMinute] = useState(() => Math.floor(Date.now() / 60_000));
  useEffect(() => {
    const id = window.setInterval(() => setMinute(Math.floor(Date.now() / 60_000)), 60_000);
    return () => window.clearInterval(id);
  }, []);
  return minute;
}

function whenText(t: TFunction, daysToExam: number): string {
  if (daysToExam === 0) return t('exams.today');
  return daysToExam < 0 ? t('exams.past') : t('exams.inDays', { count: daysToExam });
}

function ExamCardView({
  overview,
  outlook,
  onEdit,
  onDelete,
}: {
  overview: ExamOverview;
  /** From the study plan, so both pages always say the same (ADR 0034). */
  outlook: ExamOutlook | undefined;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { t, i18n } = useTranslation();
  const { exam, plan, readiness, daysToExam } = overview;
  const percent = Math.round(readiness.readiness * 100);
  const when = whenText(t, daysToExam);
  const canStudy = overview.rootDeckId !== null && plan.sessionIds.length !== 0;
  return (
    <li className="ka-glass flex flex-col gap-3 p-4" data-testid="exam-card">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="truncate text-lg font-semibold">{exam.name}</h3>
          <p className="text-sm text-secondary">
            {formatDate(exam.date, i18n.language, {
              day: 'numeric',
              month: 'long',
              year: 'numeric',
            })}
            {' · '}
            {when}
            {exam.shortTerm ? ` · ${t('exams.shortTermTag')}` : ''}
          </p>
        </div>
        <div className="flex gap-1">
          <button
            type="button"
            onClick={onEdit}
            aria-label={t('exams.edit', { name: exam.name })}
            className="ka-btn ka-btn--glass ka-btn--icon"
          >
            <Icon name="edit" size={16} />
          </button>
          <button
            type="button"
            onClick={onDelete}
            aria-label={t('exams.delete', { name: exam.name })}
            className="ka-btn ka-btn--glass ka-btn--icon"
          >
            <Icon name="trash" size={16} />
          </button>
        </div>
      </div>
      <div className="flex flex-col gap-1">
        <p data-testid="exam-readiness">{t('exams.readiness', { percent })}</p>
        <Progress label={t('exams.readinessLabel')} done={percent} total={100} />
        <p className="text-sm text-muted">
          {t('exams.learned', { learned: readiness.learned, total: readiness.total })}
        </p>
      </div>
      {outlook && !outlook.beyond && outlook.newTotal > 0 && (
        <p className="text-sm" data-testid="exam-feasible">
          {outlook.introduced >= outlook.newTotal
            ? t('exams.feasible.all', { total: outlook.newTotal })
            : t('exams.feasible.some', {
                achievable: outlook.introduced,
                total: outlook.newTotal,
              })}
        </p>
      )}
      {outlook && !outlook.beyond && outlook.introduced < outlook.newTotal && (
        <p className="text-sm text-muted">{t('exams.feasible.hint')}</p>
      )}
      {plan.passed && <p className="text-sm text-muted">{t('exams.passedHint')}</p>}
      {!plan.passed && !canStudy && <p className="text-sm text-muted">{t('exams.nothingToday')}</p>}
      <Link
        to="/probeklausur"
        search={{ pruefung: exam.id }}
        className="ka-link self-start text-sm"
      >
        {t('mockExam.forExam')}
      </Link>
      {!plan.passed && canStudy && (
        <Link
          to="/study/$deckId"
          params={{ deckId: overview.rootDeckId! }}
          search={{ list: `exam:${exam.id}` }}
          className="ka-btn ka-btn--primary self-start"
        >
          {t('exams.study', { count: plan.sessionIds.length })}
        </Link>
      )}
    </li>
  );
}

type ExamDialog = { kind: 'new' } | { kind: 'edit'; exam: Exam } | { kind: 'delete'; exam: Exam };

/** Exams: list with readiness and plan, create, edit, delete (ADR 0019 section 6). */
export function ExamsPage() {
  const { t } = useTranslation();
  usePageTitle(t('exams.title'));
  const store = useStore();
  const minute = useMinute();
  const live = useLive(
    async (s) => ({
      ...(await loadExamOverviews(s, t)),
      decks: await s.decks.list(),
    }),
    [t],
    { critical: true, refresh: minute },
  );
  const studyPlan = useStudyPlan();
  const outlooks = studyPlan.status === 'ready' ? studyPlan.value.plan.exams : [];
  const [dialog, setDialog] = useState<ExamDialog | null>(null);
  const { error, run, runOnce, busy, clear } = useAction('exams');

  /** The form stays open until the exam is stored, so a failure never costs the input. */
  async function save(draft: ExamDraft, existing: Exam | undefined) {
    const current = dialog;
    const scope = {
      deckIds: draft.deckIds,
      ...(draft.tags.length > 0 ? { tags: draft.tags } : {}),
    };
    const fields = {
      name: draft.name,
      date: draft.date,
      scope,
      targetRetention: draft.targetRetention,
      shortTerm: draft.shortTerm,
    };
    const done = await runOnce(() =>
      existing ? store.exams.update(existing.id, fields) : store.exams.create(fields),
    );
    if (done) setDialog((d) => (d === current ? null : d));
  }

  function openDialog(next: ExamDialog | null) {
    clear();
    setDialog(next);
  }

  const data = live.status === 'ready' ? live.value : undefined;
  // Shown where the user looks: in the open form, otherwise above the list.
  const formOpen = dialog?.kind === 'new' || dialog?.kind === 'edit';
  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col">
          <Link to="/planung" className="ka-link text-sm">
            {t('exams.toPlanning')}
          </Link>
          <h2 className="text-2xl font-semibold">{t('exams.title')}</h2>
        </div>
        <div className="flex gap-3 whitespace-nowrap">
          <Link to="/probeklausur" className="ka-btn ka-btn--glass ka-btn--compact">
            {t('mockExam.entry')}
          </Link>
          <button
            type="button"
            onClick={() => openDialog({ kind: 'new' })}
            className="ka-btn ka-btn--primary ka-btn--compact"
          >
            <Icon name="plus" size={16} />
            {t('exams.new')}
          </button>
        </div>
      </div>
      {live.status === 'loading' && <p role="status">{t('store.loading')}</p>}
      {!formOpen && <ActionErrorNotice error={error} lead={t('exams.error')} />}
      {data && data.overviews.length === 0 && (
        <div className="ka-glass flex flex-col items-center gap-3 px-5 py-6 text-center">
          <Mascot mood="curious" size={120} label={t('aeffchen.curious')} />
          <p className="max-w-xs">{t('exams.empty')}</p>
        </div>
      )}
      {data && data.overviews.length > 0 && (
        <ul className="flex flex-col gap-4">
          {data.overviews.map((o) => (
            <ExamCardView
              key={o.exam.id}
              overview={o}
              outlook={outlooks.find((x) => x.id === o.exam.id)}
              onEdit={() => openDialog({ kind: 'edit', exam: o.exam })}
              onDelete={() => openDialog({ kind: 'delete', exam: o.exam })}
            />
          ))}
        </ul>
      )}
      {data && dialog?.kind === 'new' && (
        <ExamForm
          decks={data.decks}
          today={data.today}
          busy={busy}
          notice={<ActionErrorNotice error={error} lead={t('exams.error')} />}
          onSubmit={(d) => void save(d, undefined)}
          onCancel={() => openDialog(null)}
        />
      )}
      {data && dialog?.kind === 'edit' && (
        <ExamForm
          key={dialog.exam.id}
          decks={data.decks}
          today={data.today}
          initial={dialog.exam}
          busy={busy}
          notice={<ActionErrorNotice error={error} lead={t('exams.error')} />}
          onSubmit={(d) => void save(d, dialog.exam)}
          onCancel={() => openDialog(null)}
        />
      )}
      {dialog?.kind === 'delete' && (
        <ModalScrim onClose={() => setDialog(null)}>
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="exam-delete-title"
            className="ka-dialog"
          >
            <h3 id="exam-delete-title" className="text-lg font-semibold">
              {t('exams.deleteTitle', { name: dialog.exam.name })}
            </h3>
            <p>{t('exams.deleteBody')}</p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                autoFocus
                onClick={() => setDialog(null)}
                className="ka-btn ka-btn--secondary"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={() => {
                  const exam = dialog.exam;
                  setDialog(null);
                  void run(() => store.exams.softDelete(exam.id));
                }}
                className="ka-btn ka-btn--danger"
              >
                {t('exams.deleteConfirm')}
              </button>
            </div>
          </div>
        </ModalScrim>
      )}
    </section>
  );
}
